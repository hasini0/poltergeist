import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Actor, Command, DomainEvent } from "@poltergeist/shared";
import { linearFixture } from "../../../shared/src/__fixtures__/experiences.ts";
import { ManualClock } from "./clock.ts";
import { CommandQueue } from "./commandQueue.ts";
import type { AcceptedInfo, CommandOutcome } from "./commandQueue.ts";
import { COMMAND_ID_CACHE_MAX, SessionStore } from "./sessionStore.ts";

/**
 * Property 14: Duplicate commandId idempotent.
 * **Validates: Requirements 19.3**
 */

const HOST: Actor = { kind: "host" };

function makeSession() {
  const clock = new ManualClock(1_000);
  const store = new SessionStore({ clock });
  const created = store.createSession({ experience: linearFixture, rateKey: "k" });
  if (!created.ok) throw new Error("create failed");
  const record = store.getRecord(created.value.sessionId)!;
  const v = store.addVessel(record.sessionId, created.value.joinToken);
  if (!v.ok) throw new Error("addVessel failed");
  const accepted: AcceptedInfo[] = [];
  let ids = 0;
  const queue = new CommandQueue({ clock, newId: () => `id${++ids}`, onAccepted: (i) => accepted.push(i) });
  return { record, queue, vesselId: v.value.vesselId, spiritId: record.state.spirit.id, accepted };
}
type Session = ReturnType<typeof makeSession>;

/** Strips the per-session random ids so two independent sessions can be compared. */
function normalize(s: Session, value: unknown): string {
  return JSON.stringify(value)
    .split(s.record.sessionId)
    .join("<S>")
    .split(s.vesselId)
    .join("<V>")
    .split(s.spiritId)
    .join("<P>");
}

// An op is a role-valid command (or one a vessel is forbidden to send, which gets rejected).
type Op =
  | { kind: "nick"; name: string }
  | { kind: "prefs"; captions: boolean }
  | { kind: "intensity"; value: "friendly" | "haunted" }
  | { kind: "pause" }
  | { kind: "resume" }
  | { kind: "forbidden" };
const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ kind: fc.constant("nick" as const), name: fc.constantFrom("Ada", "Bram", "Cleo", "Dov") }),
  fc.record({ kind: fc.constant("prefs" as const), captions: fc.boolean() }),
  fc.record({ kind: fc.constant("intensity" as const), value: fc.constantFrom("friendly" as const, "haunted" as const) }),
  fc.record({ kind: fc.constant("pause" as const) }),
  fc.record({ kind: fc.constant("resume" as const) }),
  fc.record({ kind: fc.constant("forbidden" as const) }), // vessel sends a host-only command
);

function build(op: Op, commandId: string, vesselId: string): { command: Command; actor: Actor } {
  const vessel: Actor = { kind: "vessel", vesselId };
  switch (op.kind) {
    case "nick":
      return { command: { type: "setNickname", commandId, nickname: op.name } as Command, actor: vessel };
    case "prefs":
      return { command: { type: "setPreferences", commandId, preferences: { captions: op.captions } } as Command, actor: vessel };
    case "intensity":
      return { command: { type: "setIntensity", commandId, intensity: op.value } as Command, actor: HOST };
    case "pause":
      return { command: { type: "pause", commandId } as Command, actor: HOST };
    case "resume":
      return { command: { type: "resume", commandId } as Command, actor: HOST };
    case "forbidden":
      return { command: { type: "setIntensity", commandId, intensity: "haunted" } as Command, actor: vessel };
  }
}

interface Step {
  readonly dupOf: number | null; // index of an earlier step whose id is reused
  readonly op: Op;
  readonly otherActor: boolean; // a duplicate may come from another actor / carry another payload
}
const stepArb: fc.Arbitrary<Step> = fc.record({
  dupOf: fc.option(fc.nat(), { nil: null }),
  op: opArb,
  otherActor: fc.boolean(),
});
const modeArb = fc.constantFrom("serial", "concurrent", "batched");

const idOf = (i: number) => `cmd-${String(i).padStart(8, "0")}`;

interface Submission {
  readonly command: Command;
  readonly actor: Actor;
  readonly stepIndex: number;
}

function resolve(steps: readonly Step[], vesselId: string): Submission[] {
  const firstSeen = new Map<number, Step>();
  return steps.map((s, i) => {
    let source = i;
    if (s.dupOf !== null && i > 0) source = s.dupOf % i;
    // Resolve chains so a duplicate always names the original step's id.
    const idIndex = source;
    if (!firstSeen.has(idIndex)) firstSeen.set(idIndex, s);
    const original = firstSeen.get(idIndex)!;
    const op = idIndex === i || s.otherActor ? s.op : original.op;
    return { ...build(op, idOf(idIndex), vesselId), stepIndex: i };
  });
}

async function runReal(s: Session, subs: readonly Submission[], mode: string): Promise<CommandOutcome[]> {
  const go = (x: Submission) => s.queue.submit(s.record, { command: x.command, actor: x.actor });
  if (mode === "concurrent") return Promise.all(subs.map(go));
  const out: CommandOutcome[] = [];
  if (mode === "serial") {
    for (const x of subs) out.push(await go(x));
    return out;
  }
  for (let i = 0; i < subs.length; i += 3) out.push(...(await Promise.all(subs.slice(i, i + 3).map(go))));
  return out;
}

describe("CommandQueue property: duplicate commandId idempotency", () => {
  it("Property 14: duplicates apply at most once and match a serial de-duplicated run", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(stepArb, { minLength: 1, maxLength: 40 }), modeArb, async (steps, mode) => {
        const real = makeSession();
        const subs = resolve(steps, real.vesselId);
        const results = await runReal(real, subs, mode);

        // Reference: serial run that skips any id already accepted (my own model of the cache).
        const ref = makeSession();
        const refAcceptedIds = new Set<string>();
        const refResults: (CommandOutcome | null)[] = [];
        for (const x of resolve(steps, ref.vesselId)) {
          if (refAcceptedIds.has(x.command.commandId)) {
            refResults.push(null);
            continue;
          }
          const r = await ref.queue.submit(ref.record, { command: x.command, actor: x.actor });
          if (r.ok) refAcceptedIds.add(x.command.commandId);
          refResults.push(r);
        }

        const originalRevision = new Map<string, number>();
        results.forEach((r, i) => {
          const id = subs[i]!.command.commandId;
          if (refResults[i] === null) {
            // duplicate of an accepted command
            expect(r).toEqual({ ok: true, duplicate: true, revision: originalRevision.get(id) });
          } else {
            expect(r.ok).toBe(refResults[i]!.ok);
            if (r.ok) {
              expect(r.duplicate).not.toBe(true);
              originalRevision.set(id, r.revision);
            }
          }
        });

        // onAccepted fires exactly once per accepted command, revisions consecutive
        const acceptedCount = results.filter((r) => r.ok && !r.duplicate).length;
        expect(real.accepted.map((a) => a.revision)).toEqual(Array.from({ length: acceptedCount }, (_, k) => k + 1));
        expect(new Set(real.accepted.map((a) => a.command.commandId)).size).toBe(acceptedCount);
        expect(real.record.state.revision).toBe(acceptedCount);

        // state and events identical to the serial reference
        expect(normalize(real, real.record.state)).toBe(normalize(ref, ref.record.state));
        const evs = (s: Session): DomainEvent[][] => s.accepted.map((a) => a.events);
        expect(normalize(real, evs(real))).toBe(normalize(ref, evs(ref)));
        expect(real.accepted.map((a) => a.command.commandId)).toEqual(ref.accepted.map((a) => a.command.commandId));

        // cache holds exactly the accepted ids with their original revisions; rejected ids are absent
        expect(real.record.commandIds.size).toBeLessThanOrEqual(COMMAND_ID_CACHE_MAX);
        expect([...real.record.commandIds]).toEqual(real.accepted.map((a) => [a.command.commandId, a.revision]));
      }),
      { numRuns: 100 },
    );
  });

  it("an immediate duplicate leaves the state object untouched and does not broadcast", async () => {
    await fc.assert(
      fc.asyncProperty(opArb.filter((o) => o.kind !== "forbidden"), fc.boolean(), async (op, otherActor) => {
        const s = makeSession();
        const { command, actor } = build(op, idOf(1), s.vesselId);
        const first = await s.queue.submit(s.record, { command, actor });
        fc.pre(first.ok);
        const before = s.record.state;
        const seen = s.accepted.length;
        const again = otherActor ? { command, actor: actor.kind === "host" ? ({ kind: "vessel", vesselId: s.vesselId } as Actor) : HOST } : { command, actor };
        const second = await s.queue.submit(s.record, again);
        expect(second).toEqual({ ok: true, duplicate: true, revision: first.ok ? first.revision : -1 });
        expect(s.record.state).toBe(before);
        expect(s.accepted.length).toBe(seen);
      }),
      { numRuns: 50 },
    );
  });

  it("rejected commands do not cache their id", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.nat(5), { minLength: 1, maxLength: 10 }), async (picks) => {
        const s = makeSession();
        for (const p of picks) {
          const id = idOf(p);
          const r = await s.queue.submit(s.record, {
            command: { type: "setIntensity", commandId: id, intensity: "haunted" } as Command,
            actor: { kind: "vessel", vesselId: s.vesselId },
          });
          expect(r).toMatchObject({ ok: false, error: { code: "forbidden" } });
          expect(s.record.commandIds.has(id)).toBe(false);
        }
        expect(s.record.state.revision).toBe(0);
        // Same id by a permitted actor is evaluated afresh, not treated as duplicate.
        const retry = await s.queue.submit(s.record, {
          command: { type: "setIntensity", commandId: idOf(picks[0]!), intensity: "haunted" } as Command,
          actor: HOST,
        });
        expect(retry).toMatchObject({ ok: true, revision: 1 });
        expect(retry.ok && retry.duplicate).not.toBe(true);
      }),
      { numRuns: 50 },
    );
  });

  it("cache stays <= 500, evicts the oldest accepted ids, and keeps the rest idempotent", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 60 }), fc.boolean(), async (extra, concurrent) => {
        const s = makeSession();
        const total = COMMAND_ID_CACHE_MAX + extra;
        const mk = (i: number): Command =>
          ({ type: "setPreferences", commandId: idOf(i), preferences: { captions: i % 2 === 0 } }) as Command;
        const actor: Actor = { kind: "vessel", vesselId: s.vesselId };
        const idxs = Array.from({ length: total }, (_, i) => i);
        if (concurrent) await Promise.all(idxs.map((i) => s.queue.submit(s.record, { command: mk(i), actor })));
        else for (const i of idxs) await s.queue.submit(s.record, { command: mk(i), actor });

        expect(s.record.commandIds.size).toBe(COMMAND_ID_CACHE_MAX);
        expect([...s.record.commandIds.keys()]).toEqual(idxs.slice(extra).map(idOf));
        expect(s.record.state.revision).toBe(total);

        // newest id still a duplicate with its original revision; revision unchanged
        const dup = await s.queue.submit(s.record, { command: mk(total - 1), actor: HOST });
        expect(dup).toEqual({ ok: true, duplicate: true, revision: total });
        expect(s.record.state.revision).toBe(total);
        expect(s.accepted.length).toBe(total);

        // oldest evicted id is no longer recognised (applies again, cache stays bounded)
        const again = await s.queue.submit(s.record, { command: mk(0), actor });
        expect(again.ok && again.duplicate).not.toBe(true);
        expect(s.record.commandIds.size).toBeLessThanOrEqual(COMMAND_ID_CACHE_MAX);
      }),
      { numRuns: 10 },
    );
  });
});
