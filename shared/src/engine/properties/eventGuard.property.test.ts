import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { VESSEL_IDS, fixtureArb, roleValidSequenceArb } from "../../__fixtures__/arbitraries.ts";
import type { ActedCommand } from "../../__fixtures__/arbitraries.ts";
import type { Actor, Command } from "../../protocol/commands.ts";
import type { DomainEvent } from "../../protocol/events.ts";
import { eventGuard, snapshotGuard } from "../../protocol/views.ts";
import type { SessionState } from "../../schema/sessionState.ts";
import type { Vessel } from "../../schema/vessel.ts";
import { createSessionState } from "../createSessionState.ts";
import type { Ctx } from "../ctx.ts";
import { projectForHost } from "../projections.ts";
import { reduce } from "../reduce.ts";

// Feature: soul-engine, Property 19: Event guard
// **Validates: Requirements 17.9, 17.10, 17.11**

const JOIN_TOKEN = "JOINTOKEN-0123456789abcdef";
const SESSION_ID = "s1";

const mkCtx = (): Ctx => {
  let n = 0;
  return { now: 1_000_000, newId: () => `id${++n}` };
};

// ---------------------------------------------------------------- pure guard properties

const revArb = fc.integer({ min: 0, max: 1000 });
const idArb = fc.string({ minLength: 1, maxLength: 20 });
const seenArb = fc.uniqueArray(idArb, { maxLength: 8 }).map((ids) => new Set(ids));

describe("Property 19: eventGuard decisions", () => {
  it("revision == latest => apply; < latest => drop; > latest or latest null => hold (id unseen)", () => {
    fc.assert(
      fc.property(revArb, revArb, idArb, seenArb, (latest, revision, eventId, seen) => {
        fc.pre(!seen.has(eventId));
        const decision = eventGuard(latest, { eventId, revision }, seen);
        if (revision === latest) expect(decision).toBe("apply");
        else if (revision < latest) expect(decision).toBe("drop");
        else expect(decision).toBe("hold");
        expect(eventGuard(null, { eventId, revision }, seen)).toBe("hold");
      }),
      { numRuns: 100 },
    );
  });

  it("a duplicate eventId is dropped regardless of revision or snapshot state", () => {
    fc.assert(
      fc.property(fc.option(revArb, { nil: null }), revArb, idArb, seenArb, (latest, revision, eventId, seen) => {
        const withId = new Set(seen).add(eventId);
        expect(eventGuard(latest, { eventId, revision }, withId)).toBe("drop");
      }),
      { numRuns: 100 },
    );
  });
});

// ---------------------------------------------------------------- client simulator

interface Step {
  readonly revision: number;
  readonly activeVesselId: string | null;
  readonly events: readonly DomainEvent[];
}

type Msg =
  | { readonly kind: "snapshot"; readonly step: Step }
  | { readonly kind: "event"; readonly event: DomainEvent };

const HOST: Actor = { kind: "host" };
const prefixCmd = (i: number, c: Record<string, unknown>): Command =>
  ({ commandId: `prefix-cmd-${String(i).padStart(4, "0")}`, ...c }) as Command;

/** Joins happen outside the reducer, so the vessels are seeded; `start` then runs through reduce. */
const seedVessels = (): Vessel[] =>
  (["portrait", "detector", "radio"] as const).map((role, seq) => ({
    vesselId: VESSEL_IDS[seq] as string,
    seq,
    role,
    virtual: false,
    connected: true,
    severed: false,
    preferences: { intensityOverride: "default", reducedMotion: false, captions: true, sound: true },
  }));

const PREFIX: readonly ActedCommand[] = [{ actor: HOST, command: prefixCmd(13, { type: "start" }) }];

/** Real reduce-generated stream: the initial snapshot, then one step per accepted command. */
const stepsArb: fc.Arbitrary<Step[]> = fc.tuple(fixtureArb, roleValidSequenceArb(25)).map(([experience, commands]) => {
  const vessels = seedVessels();
  let state: SessionState = {
    ...createSessionState(experience, { sessionId: SESSION_ID }, mkCtx()),
    vessels,
    nextSeq: vessels.length,
  };
  const steps: Step[] = [
    { revision: state.revision, activeVesselId: projectForHost(state, JOIN_TOKEN).spirit.activeVesselId, events: [] },
  ];
  for (const { actor, command } of [...PREFIX, ...commands]) {
    const r = reduce(state, command, actor, mkCtx());
    if (!r.ok) continue;
    state = r.state;
    steps.push({
      revision: state.revision,
      activeVesselId: projectForHost(state, JOIN_TOKEN).spirit.activeVesselId,
      events: r.events,
    });
  }
  return steps;
});

/** Each step is emitted as snapshot(R) then events(R); the pool is every such message. */
const poolOf = (steps: readonly Step[]): Msg[] =>
  steps.flatMap((step) => [
    { kind: "snapshot", step } as Msg,
    ...step.events.map((event) => ({ kind: "event", event }) as Msg),
  ]);

interface Played {
  readonly eventId: string;
  readonly eventRevision: number;
  readonly latestAtPlay: number;
}

class Client {
  latest: number | null = null;
  location: string | null = null;
  readonly seen = new Set<string>();
  readonly held = new Map<string, DomainEvent>();
  readonly played: Played[] = [];

  private decide(event: DomainEvent): void {
    const decision = eventGuard(this.latest, event, this.seen);
    if (decision === "apply") {
      this.seen.add(event.eventId);
      this.held.delete(event.eventId);
      this.played.push({ eventId: event.eventId, eventRevision: event.revision, latestAtPlay: this.latest as number });
    } else if (decision === "hold") {
      this.held.set(event.eventId, event);
    }
    // "drop": nothing; events never touch `location`.
  }

  receive(msg: Msg): void {
    if (msg.kind === "event") {
      this.decide(msg.event);
      return;
    }
    if (!snapshotGuard(this.latest, msg.step.revision)) return;
    this.latest = msg.step.revision;
    this.location = msg.step.activeVesselId;
    // Re-evaluate held events against the new snapshot: apply, drop (stale) or keep holding.
    for (const held of [...this.held.values()]) {
      const d = eventGuard(this.latest, held, this.seen);
      if (d === "hold") continue;
      this.held.delete(held.eventId);
      if (d === "apply") this.decide(held);
    }
  }
}

/** Arbitrary deliveries: any order, with repeats (replays/duplicates), drawn from the pool. */
const scenarioArb = stepsArb.chain((steps) => {
  const pool = poolOf(steps);
  return fc
    .array(fc.nat({ max: pool.length - 1 }), { maxLength: pool.length * 3 })
    .map((picks) => ({ steps, deliveries: picks.map((i) => pool[i] as Msg) }));
});

describe("Property 19: client simulator under arbitrary interleavings", () => {
  it("never plays an event twice, never loses a held event, drops stale ones, and location tracks the latest snapshot", () => {
    fc.assert(
      fc.property(scenarioArb, ({ deliveries }) => {
        const client = new Client();
        let maxRev: number | null = null;
        let maxRevActive: string | null = null;
        // Independent oracle: time at which `latest` first exceeds a revision (Infinity if never).
        const supersededAt = new Map<number, number>();
        const firstDelivery = new Map<string, number>();
        const revisionOf = new Map<string, number>();
        const snapshotSeenAt = new Map<number, number>(); // revision -> first time accepted as latest

        deliveries.forEach((msg, t) => {
          const prevMax = maxRev;
          if (msg.kind === "snapshot") {
            if (maxRev === null || msg.step.revision > maxRev) {
              maxRev = msg.step.revision;
              maxRevActive = msg.step.activeVesselId;
              snapshotSeenAt.set(maxRev, t);
              if (prevMax !== null) supersededAt.set(prevMax, t);
            }
          } else {
            if (!firstDelivery.has(msg.event.eventId)) firstDelivery.set(msg.event.eventId, t);
            revisionOf.set(msg.event.eventId, msg.event.revision);
          }
          client.receive(msg);

          // Displayed location always equals the latest accepted snapshot's activeVesselId.
          expect(client.latest).toBe(maxRev);
          if (maxRev !== null) expect(client.location).toBe(maxRevActive);
        });

        // Never twice.
        const ids = client.played.map((p) => p.eventId);
        expect(new Set(ids).size).toBe(ids.length);

        // Never played stale or early: each event is played only while its revision is the latest.
        for (const p of client.played) expect(p.latestAtPlay).toBe(p.eventRevision);

        // Exactly the events that were deliverable: their snapshot became latest, and the event
        // had been delivered (held or not) before a newer snapshot superseded it.
        const expected = new Set<string>();
        for (const [eventId, t1] of firstDelivery) {
          const rev = revisionOf.get(eventId) as number;
          if (!snapshotSeenAt.has(rev)) continue; // its snapshot never became latest => stays held
          const end = supersededAt.get(rev) ?? Number.POSITIVE_INFINITY;
          if (t1 < end) expected.add(eventId);
        }
        expect(new Set(ids)).toEqual(expected);
      }),
      { numRuns: 100 },
    );
  });

  it("an event arriving before its snapshot is held, then applied exactly once when the snapshot arrives", () => {
    fc.assert(
      fc.property(
        stepsArb.filter((steps) => steps.some((s) => s.events.length > 0)),
        fc.nat({ max: 3 }),
        (steps, dupes) => {
          const target = steps.find((s) => s.events.length > 0) as Step;
          const client = new Client();
          // Snapshot of the initial state is not the target's, so the events precede their snapshot.
          for (const event of target.events) {
            for (let i = 0; i <= dupes; i++) client.receive({ kind: "event", event });
          }
          expect(client.played).toHaveLength(0);
          client.receive({ kind: "snapshot", step: target });
          expect(client.played.map((p) => p.eventId)).toEqual(target.events.map((e) => e.eventId));
          // Replays after application are dropped.
          for (const event of target.events) client.receive({ kind: "event", event });
          client.receive({ kind: "snapshot", step: target });
          expect(client.played).toHaveLength(target.events.length);
          expect(client.location).toBe(target.activeVesselId);
        },
      ),
      { numRuns: 100 },
    );
  });
});
