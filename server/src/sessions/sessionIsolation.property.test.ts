import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Actor, Command, Experience } from "@poltergeist/shared";
import { allFixtures } from "../../../shared/src/__fixtures__/experiences.ts";
import { ManualClock } from "./clock.ts";
import { CommandQueue } from "./commandQueue.ts";
import type { AcceptedInfo } from "./commandQueue.ts";
import { ExpirySweeper } from "./expirySweeper.ts";
import { createPresence } from "./presence.ts";
import { SessionStore } from "./sessionStore.ts";
import type { SessionRecord } from "./sessionStore.ts";

/**
 * Property 15: Session isolation.
 * **Validates: Requirements 21.4**
 *
 * Real SessionStore + CommandQueue + presence + ManualClock, no sockets. Several sessions share one
 * store, one queue and one clock. Each session's final state must equal what a fresh, lone session
 * reaches by running only its own commands.
 */

const START = 1_000;
const VESSELS_PER_SESSION = 2;
const ROLES = ["portrait", "detector", "radio"] as const;

// ---- Operations -----------------------------------------------------------------------------

type Op =
  | { k: "assignRole"; v: number; role: (typeof ROLES)[number] }
  | { k: "start" | "pause" | "resume" | "reset" }
  | { k: "setIntensity"; value: "friendly" | "haunted" }
  | { k: "migrate" | "sever" | "restore" | "connect"; v: number }
  | { k: "disconnect"; v: number; cause: "deliberate" | "network" }
  | { k: "nick"; v: number; name: string }
  | { k: "interact"; v: number; kind: string }
  | { k: "puzzle"; v: number; answer: string }
  | { k: "prefs"; v: number; captions: boolean };

const vIdx = fc.nat(VESSELS_PER_SESSION - 1);
const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ k: fc.constant("assignRole" as const), v: vIdx, role: fc.constantFrom(...ROLES) }),
  fc.record({ k: fc.constantFrom("start" as const, "pause" as const, "resume" as const, "reset" as const) }),
  fc.record({ k: fc.constant("setIntensity" as const), value: fc.constantFrom("friendly" as const, "haunted" as const) }),
  fc.record({ k: fc.constantFrom("migrate" as const, "sever" as const, "restore" as const, "connect" as const), v: vIdx }),
  fc.record({ k: fc.constant("disconnect" as const), v: vIdx, cause: fc.constantFrom("deliberate" as const, "network" as const) }),
  fc.record({ k: fc.constant("nick" as const), v: vIdx, name: fc.constantFrom("Ada", "Bram", "Cleo") }),
  fc.record({
    k: fc.constant("interact" as const),
    v: vIdx,
    kind: fc.constantFrom("greet", "listen", "knock", "call", "nonsense"),
  }),
  fc.record({
    k: fc.constant("puzzle" as const),
    v: vIdx,
    answer: fc.constantFrom("piano", "1893", "Marrow", "wrong"),
  }),
  fc.record({ k: fc.constant("prefs" as const), v: vIdx, captions: fc.boolean() }),
);

interface SessionSpec {
  readonly fixture: number;
  readonly graceMs: number;
  readonly ops: readonly Op[];
}
const specArb: fc.Arbitrary<SessionSpec> = fc.record({
  fixture: fc.nat(allFixtures.length - 1),
  graceMs: fc.constantFrom(1000, 2500, 5000),
  ops: fc.array(opArb, { minLength: 0, maxLength: 14 }),
});
const specsArb = fc.array(specArb, { minLength: 2, maxLength: 4 });
const scheduleArb = fc.array(fc.nat(1000), { minLength: 0, maxLength: 80 });
const modeArb = fc.constantFrom("serial", "concurrent");
const advanceArb = fc.constantFrom(0, 500, 1000, 2600, 5100, 70_000);

// ---- World ----------------------------------------------------------------------------------

interface Sess {
  readonly record: SessionRecord;
  readonly sessionId: string;
  readonly joinToken: string;
  readonly hostCredential: string;
  readonly vesselIds: string[];
  readonly reconnect: string[];
  readonly accepted: AcceptedInfo[];
  readonly outcomes: string[];
  readonly spec: SessionSpec;
}

function makeWorld(specs: readonly SessionSpec[], opts: { idleExpiryMs?: number } = {}) {
  const clock = new ManualClock(START);
  const store = new SessionStore({ clock, maxSessions: 100, createRateMax: 1000 });
  const sessions: Sess[] = [];
  const bySessionId = new Map<string, Sess>();
  let ids = 0;
  let sys = 0;
  const queue = new CommandQueue({
    clock,
    newId: () => `id${++ids}`,
    onAccepted: (info) => {
      bySessionId.get(info.record.sessionId)?.accepted.push(info);
      presence.sync(info.record);
    },
  });
  const presence = createPresence({ queue, store, clock, newCommandId: () => `sys${++sys}` });
  const sweeper = new ExpirySweeper({ store, clock, idleExpiryMs: opts.idleExpiryMs, sweepIntervalMs: 1_000_000 });

  for (const spec of specs) {
    const created = store.createSession({ experience: allFixtures[spec.fixture] as Experience, graceMs: spec.graceMs, rateKey: "k" });
    if (!created.ok) throw new Error(`create failed: ${created.error.message}`);
    const record = store.getRecord(created.value.sessionId)!;
    const vesselIds: string[] = [];
    const reconnect: string[] = [];
    for (let i = 0; i < VESSELS_PER_SESSION; i++) {
      const v = store.addVessel(record.sessionId, created.value.joinToken);
      if (!v.ok) throw new Error("addVessel failed");
      vesselIds.push(v.value.vesselId);
      reconnect.push(v.value.reconnectCredential);
    }
    const s: Sess = {
      record,
      sessionId: record.sessionId,
      joinToken: created.value.joinToken,
      hostCredential: created.value.hostCredential,
      vesselIds,
      reconnect,
      accepted: [],
      outcomes: [],
      spec,
    };
    sessions.push(s);
    bySessionId.set(s.sessionId, s);
  }
  return { clock, store, queue, presence, sweeper, sessions };
}
type World = ReturnType<typeof makeWorld>;

const HOST: Actor = { kind: "host" };

/** Start one op. Returns synchronously after enqueueing, so call order == per-session queue order. */
function exec(w: World, s: Sess, op: Op, n: number): Promise<void> {
  const commandId = `c${n}`; // identical ids across sessions on purpose
  const vessel = (v: number): Actor => ({ kind: "vessel", vesselId: s.vesselIds[v]! });
  const submit = (command: Command, actor: Actor) =>
    w.queue.submit(s.record, { command, actor }).then((o) => {
      s.outcomes.push(o.ok ? (o.duplicate ? "dup" : "ok") : o.error.code);
    });
  const sysDone = (p: Promise<{ ok: boolean }>) =>
    p.then((o) => {
      s.outcomes.push(o.ok ? "ok" : "rej");
    });
  switch (op.k) {
    case "assignRole":
      return submit({ type: "assignRole", commandId, vesselId: s.vesselIds[op.v]!, role: op.role }, HOST);
    case "start":
    case "pause":
    case "resume":
    case "reset":
      return submit({ type: op.k, commandId }, HOST);
    case "setIntensity":
      return submit({ type: "setIntensity", commandId, intensity: op.value }, HOST);
    case "migrate":
      return submit({ type: "migrate", commandId, targetVesselId: s.vesselIds[op.v]! }, HOST);
    case "sever":
      return submit({ type: "severVessel", commandId, vesselId: s.vesselIds[op.v]! }, HOST);
    case "restore":
      return submit({ type: "restoreVessel", commandId, vesselId: s.vesselIds[op.v]! }, HOST);
    case "connect":
      return sysDone(w.presence.onVesselConnected(s.record, s.vesselIds[op.v]!));
    case "disconnect":
      return sysDone(w.presence.onVesselDisconnected(s.record, s.vesselIds[op.v]!, op.cause));
    case "nick":
      return submit({ type: "setNickname", commandId, nickname: op.name }, vessel(op.v));
    case "interact":
      return submit({ type: "interact", commandId, kind: op.kind }, vessel(op.v));
    case "puzzle": {
      const puzzleId = s.record.state.experience.puzzles[0]?.id ?? "none";
      return submit({ type: "submitPuzzle", commandId, puzzleId, answer: op.answer }, vessel(op.v));
    }
    case "prefs":
      return submit({ type: "setPreferences", commandId, preferences: { captions: op.captions } }, vessel(op.v));
  }
}

/** Setup shared by real and reference runs: connect everyone and give two vessels roles, start the haunting
 * so disconnects exercise recovery and grace timers. */
async function setup(w: World): Promise<void> {
  for (const s of w.sessions) {
    for (let i = 0; i < VESSELS_PER_SESSION; i++) {
      await w.presence.onVesselConnected(s.record, s.vesselIds[i]!);
      await w.queue.submit(s.record, {
        command: { type: "assignRole", commandId: `setup${i}`, vesselId: s.vesselIds[i]!, role: i === 0 ? "portrait" : "detector" },
        actor: HOST,
      });
    }
    await w.queue.submit(s.record, { command: { type: "start", commandId: "setup-start" }, actor: HOST });
  }
}

const settle = async () => {
  for (let i = 0; i < 3; i++) await new Promise<void>((r) => setImmediate(r));
};

/** Global interleaving: the schedule picks which session with ops left goes next. */
function interleave(specs: readonly SessionSpec[], schedule: readonly number[]): Array<{ s: number; i: number }> {
  const next = specs.map(() => 0);
  const out: Array<{ s: number; i: number }> = [];
  let k = 0;
  for (;;) {
    const live = specs.map((_, i) => i).filter((i) => next[i]! < specs[i]!.ops.length);
    if (live.length === 0) break;
    const pick = live[(schedule[k++] ?? 0) % live.length]!;
    out.push({ s: pick, i: next[pick]!++ });
  }
  return out;
}

async function runInterleaved(w: World, plan: Array<{ s: number; i: number }>, mode: string): Promise<void> {
  if (mode === "serial") {
    for (const { s, i } of plan) await exec(w, w.sessions[s]!, w.sessions[s]!.spec.ops[i]!, i);
  } else {
    await Promise.all(plan.map(({ s, i }) => exec(w, w.sessions[s]!, w.sessions[s]!.spec.ops[i]!, i)));
  }
}

// ---- Normalisation and snapshots --------------------------------------------------------------

/** Replace random ids with stable names and counter ids (idN / sysN) by order of first appearance. */
function canon(s: Sess, value: unknown): string {
  let text = JSON.stringify(value);
  text = text.split(s.sessionId).join("<S>").split(s.record.state.spirit.id).join("<P>");
  s.vesselIds.forEach((id, i) => {
    text = text.split(id).join(`<V${i}>`);
  });
  const seen = new Map<string, string>();
  return text.replace(/\b(id|sys)\d+\b/g, (m) => {
    if (!seen.has(m)) seen.set(m, `${m.startsWith("id") ? "id" : "sys"}#${seen.size}`);
    return seen.get(m)!;
  });
}

function snapshot(s: Sess): string {
  const r = s.record;
  return canon(s, {
    state: r.state,
    commandIds: [...r.commandIds],
    graceTimers: r.graceTimers.size,
    creds: [...r.vesselCredentials.keys()].length,
    hostSocketId: r.hostSocketId,
    vesselSockets: [...r.vesselSocketIds],
    lastActivityAt: r.lastActivityAt,
    outcomes: s.outcomes,
  });
}

function expectMatchesFresh(real: Sess, ref: Sess): void {
  expect(real.record.state.revision).toBe(ref.record.state.revision);
  expect(canon(real, real.record.state)).toBe(canon(ref, ref.record.state));
  expect(canon(real, [...real.record.commandIds])).toBe(canon(ref, [...ref.record.commandIds]));
  expect(real.record.graceTimers.size).toBe(ref.record.graceTimers.size);
  expect(real.outcomes).toEqual(ref.outcomes);
  expect(canon(real, real.accepted.map((a) => [a.revision, a.events]))).toBe(canon(ref, ref.accepted.map((a) => [a.revision, a.events])));
  // revisions: consecutive from 1 per session, regardless of what the others did
  const revs = real.accepted.map((a) => a.revision);
  expect(revs).toEqual(revs.map((_, k) => k + 1));
  expect(real.record.state.revision).toBe(revs.length);
}

/** Every object/array/Map/Set reachable from a value (by reference). */
function reach(root: unknown, into = new Set<object>()): Set<object> {
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const v = stack.pop();
    if (typeof v !== "object" || v === null || into.has(v)) continue;
    into.add(v);
    if (v instanceof Map) {
      for (const [k, x] of v) stack.push(k, x);
    } else if (v instanceof Set) {
      for (const x of v) stack.push(x);
    } else {
      for (const x of Object.values(v)) stack.push(x);
    }
  }
  return into;
}

const secrets = (w: World) => w.sessions.flatMap((s) => [s.joinToken, s.hostCredential, ...s.reconnect]);

// ---- Properties -------------------------------------------------------------------------------

describe("Property 15: session isolation", () => {
  it("each session's final state equals running only its own commands in a fresh session (serial and concurrent)", async () => {
    await fc.assert(
      fc.asyncProperty(specsArb, scheduleArb, modeArb, advanceArb, async (specs, schedule, mode, advance) => {
        // Real: all sessions share one store, queue, presence and clock, commands interleaved.
        const real = makeWorld(specs);
        await setup(real);
        await runInterleaved(real, interleave(specs, schedule), mode);
        real.clock.advance(advance);
        await settle();

        // Reference: one fresh world per session, only its own ops, serial.
        for (let k = 0; k < specs.length; k++) {
          const ref = makeWorld([specs[k]!]);
          await setup(ref);
          for (let i = 0; i < specs[k]!.ops.length; i++) await exec(ref, ref.sessions[0]!, specs[k]!.ops[i]!, i);
          ref.clock.advance(advance);
          await settle();
          expectMatchesFresh(real.sessions[k]!, ref.sessions[0]!);
        }
        expect(real.queue.activeSessions).toBe(0);
      }),
      { numRuns: 100 },
    );
  });

  it("credentials and tokens from one session never authorize another", async () => {
    await fc.assert(
      fc.asyncProperty(specsArb, scheduleArb, modeArb, async (specs, schedule, mode) => {
        const w = makeWorld(specs);
        await setup(w);
        await runInterleaved(w, interleave(specs, schedule), mode);
        const all = new Set(secrets(w));
        expect(all.size).toBe(w.sessions.length * (2 + VESSELS_PER_SESSION)); // nothing collides
        for (const a of w.sessions) {
          expect(w.store.authorizeHost(a.sessionId, a.hostCredential).ok).toBe(true);
          expect(w.store.authorizeJoin(a.sessionId, a.joinToken).ok).toBe(true);
          for (let i = 0; i < VESSELS_PER_SESSION; i++) {
            const own = w.store.authenticateVessel(a.sessionId, a.vesselIds[i], a.reconnect[i]);
            // a severed vessel with a valid credential gets vesselSevered; never notAuthorized
            if (!own.ok) expect(own.error.code).toBe("vesselSevered");
          }
          for (const b of w.sessions) {
            if (a === b) continue;
            expect(w.store.authorizeHost(a.sessionId, b.hostCredential).ok).toBe(false);
            expect(w.store.authorizeHost(a.sessionId, b.joinToken).ok).toBe(false);
            expect(w.store.authorizeJoin(a.sessionId, b.joinToken).ok).toBe(false);
            expect(w.store.authorizeJoin(a.sessionId, b.hostCredential).ok).toBe(false);
            for (let i = 0; i < VESSELS_PER_SESSION; i++) {
              for (const cred of [b.reconnect[i]!, b.hostCredential, b.joinToken]) {
                for (const vid of [a.vesselIds[i], b.vesselIds[i]]) {
                  const r = w.store.authenticateVessel(a.sessionId, vid, cred);
                  expect(r.ok).toBe(false);
                  if (!r.ok) expect(r.error.code).toBe("notAuthorized");
                }
              }
            }
            // addVessel with another session's token is refused and changes nothing
            const before = a.record.state.vessels.length;
            expect(w.store.addVessel(a.sessionId, b.joinToken).ok).toBe(false);
            expect(a.record.state.vessels.length).toBe(before);
          }
        }
      }),
      { numRuns: 50 },
    );
  });

  it("deleting one session leaves the others (state, caches, timers, vessels) untouched", async () => {
    await fc.assert(
      fc.asyncProperty(specsArb, scheduleArb, modeArb, fc.nat(), advanceArb, async (specs, schedule, mode, victimPick, advance) => {
        const w = makeWorld(specs);
        await setup(w);
        await runInterleaved(w, interleave(specs, schedule), mode);
        const victim = w.sessions[victimPick % w.sessions.length]!;
        const others = w.sessions.filter((s) => s !== victim);
        const before = new Map(others.map((s) => [s, snapshot(s)]));
        const victimRev = victim.record.state.revision;
        const victimSnap = snapshot(victim);
        const pendingBefore = w.clock.pendingCount;
        const victimTimers = victim.record.graceTimers.size;
        const countBefore = w.store.sessionCount;

        expect(w.store.deleteSession(victim.sessionId)).toBe(victim.record);

        expect(w.store.sessionCount).toBe(countBefore - 1);
        expect(w.store.getRecord(victim.sessionId)).toBeUndefined();
        expect(victim.record.graceTimers.size).toBe(0);
        expect(w.clock.pendingCount).toBe(pendingBefore - victimTimers);
        for (const s of others) {
          expect(w.store.getRecord(s.sessionId)).toBe(s.record);
          expect(snapshot(s)).toBe(before.get(s));
          expect(w.store.authorizeHost(s.sessionId, s.hostCredential).ok).toBe(true);
          expect(w.store.authorizeHost(victim.sessionId, s.hostCredential).ok).toBe(false);
        }
        expect(w.store.authorizeHost(victim.sessionId, victim.hostCredential).ok).toBe(false);

        // Others' timers still run and match a lone fresh run; the deleted session never changes again.
        w.clock.advance(advance);
        await settle();
        expect(victim.record.state.revision).toBe(victimRev);
        expect(victim.record.graceTimers.size).toBe(0);
        // timers are cleared on delete by design, so ignore that field
        const strip = (x: string) => x.replace(/"lastActivityAt":\d+/, "").replace(/"graceTimers":\d+/, "");
        expect(strip(snapshot(victim))).toBe(strip(victimSnap));
        for (const s of others) {
          const ref = makeWorld([s.spec]);
          await setup(ref);
          for (let i = 0; i < s.spec.ops.length; i++) await exec(ref, ref.sessions[0]!, s.spec.ops[i]!, i);
          ref.clock.advance(advance);
          await settle();
          expect(canon(s, s.record.state)).toBe(canon(ref.sessions[0]!, ref.sessions[0]!.record.state));
          expect(s.record.graceTimers.size).toBe(ref.sessions[0]!.record.graceTimers.size);
        }
      }),
      { numRuns: 50 },
    );
  });

  it("expiring one session through the sweeper leaves the others untouched", async () => {
    await fc.assert(
      fc.asyncProperty(specsArb, scheduleArb, modeArb, fc.nat(), async (specs, schedule, mode, victimPick) => {
        const IDLE = 400; // shorter than the minimum grace period (1000 ms), so no grace timer fires
        const w = makeWorld(specs, { idleExpiryMs: IDLE });
        await setup(w);
        await runInterleaved(w, interleave(specs, schedule), mode);
        const victim = w.sessions[victimPick % w.sessions.length]!;
        const others = w.sessions.filter((s) => s !== victim);

        w.clock.advance(IDLE);
        for (const s of others) w.store.touch(s.sessionId); // others are active, the victim is idle
        const expired: string[] = [];
        const swept = new ExpirySweeper({ store: w.store, clock: w.clock, idleExpiryMs: IDLE, onExpire: (r) => expired.push(r.sessionId) });
        const before = new Map(others.map((s) => [s, snapshot(s)]));
        const pendingBefore = w.clock.pendingCount;
        const victimTimers = victim.record.graceTimers.size;

        expect(swept.sweep()).toEqual([victim.sessionId]);
        expect(expired).toEqual([victim.sessionId]);
        expect(w.clock.pendingCount).toBe(pendingBefore - victimTimers);
        expect(victim.record.graceTimers.size).toBe(0);
        for (const s of others) {
          expect(w.store.getRecord(s.sessionId)).toBe(s.record);
          expect(snapshot(s)).toBe(before.get(s));
        }
        expect(w.store.sessionCount).toBe(others.length);
      }),
      { numRuns: 50 },
    );
  });

  it("session records share no mutable objects, and mutating one record leaves the others unchanged", async () => {
    await fc.assert(
      fc.asyncProperty(specsArb, scheduleArb, modeArb, async (specs, schedule, mode) => {
        const w = makeWorld(specs);
        await setup(w);
        await runInterleaved(w, interleave(specs, schedule), mode);

        const reached = w.sessions.map((s) => reach(s.record));
        for (let a = 0; a < w.sessions.length; a++) {
          const ra = w.sessions[a]!.record;
          for (let b = a + 1; b < w.sessions.length; b++) {
            const rb = w.sessions[b]!.record;
            // direct reference inequality
            expect(ra.state).not.toBe(rb.state);
            expect(ra.state.vessels).not.toBe(rb.state.vessels);
            expect(ra.state.spirit).not.toBe(rb.state.spirit);
            expect(ra.state.spirit.memory).not.toBe(rb.state.spirit.memory);
            expect(ra.commandIds).not.toBe(rb.commandIds);
            expect(ra.vesselCredentials).not.toBe(rb.vesselCredentials);
            expect(ra.vesselSocketIds).not.toBe(rb.vesselSocketIds);
            expect(ra.graceTimers).not.toBe(rb.graceTimers);
            ra.state.vessels.forEach((va, i) => expect(va).not.toBe(rb.state.vessels[i]));
            // deep: no object reachable from both records
            const shared = [...reached[a]!].filter((o) => reached[b]!.has(o));
            expect(shared.length).toBe(0);
          }
        }

        // Mutate every nested object of record 0 in place; every other record must not change.
        const victim = w.sessions[0]!;
        const others = w.sessions.slice(1);
        const before = new Map(others.map((s) => [s, snapshot(s)]));
        const deepMutate = (o: object) => {
          for (const k of Object.keys(o)) {
            const cur = (o as Record<string, unknown>)[k];
            try {
              if (typeof cur === "string") (o as Record<string, unknown>)[k] = `${cur}-x`;
              else if (typeof cur === "number") (o as Record<string, unknown>)[k] = cur + 1;
              else if (typeof cur === "boolean") (o as Record<string, unknown>)[k] = !cur;
            } catch {
              // frozen objects cannot be mutated, which is also isolation-safe
            }
          }
        };
        for (const o of reached[0]!) {
          if (o instanceof Map) o.set("mutated", 1 as never);
          else if (Array.isArray(o)) {
            try {
              o.push("mutated");
            } catch {
              // frozen
            }
          } else if (!(o instanceof Set)) deepMutate(o);
        }
        for (const s of others) expect(snapshot(s)).toBe(before.get(s));
        expect(w.store.getRecord(victim.sessionId)).toBe(victim.record);
      }),
      { numRuns: 50 },
    );
  });
});
