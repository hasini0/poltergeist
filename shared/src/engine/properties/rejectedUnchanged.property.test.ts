import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  clientCommandArb,
  commandIdArb,
  fixtureArb,
  roleValidActedCommandArb,
  systemCommandArb,
  VESSEL_IDS,
} from "../../__fixtures__/arbitraries.ts";
import type { Actor, Command } from "../../protocol/commands.ts";
import { ClientCommandSchema } from "../../protocol/commands.ts";
import type { Experience } from "../../schema/experience.ts";
import type { SessionState } from "../../schema/sessionState.ts";
import type { Vessel } from "../../schema/vessel.ts";
import { createSessionState } from "../createSessionState.ts";
import type { Ctx } from "../ctx.ts";
import { reduce } from "../reduce.ts";

// Feature: soul-engine, Property 11: Rejected commands leave state unchanged
// **Validates: Requirements 17.3**

const NUM_RUNS = 100;

const mkCtx = (now: number): Ctx => {
  let n = 0;
  return { now, newId: () => `id${++n}` };
};

const roleArb = fc.constantFrom("portrait", "detector", "radio" as const);

const vesselArb = (vesselId: string, seq: number): fc.Arbitrary<Vessel> =>
  fc
    .record({
      role: roleArb,
      connected: fc.boolean(),
      severed: fc.boolean(),
    })
    .map(({ role, connected, severed }) => ({
      vesselId,
      seq,
      role,
      virtual: false,
      connected: connected && !severed,
      severed,
      preferences: { intensityOverride: "default", reducedMotion: false, captions: true, sound: true },
    }));

/** Initial state with a random subset of the vessel pool registered. */
const initialStateArb: fc.Arbitrary<SessionState> = fc
  .tuple(fixtureArb, vesselArb("v-a", 0), vesselArb("v-b", 1), vesselArb("v-c", 2), fc.integer({ min: 1, max: 3 }))
  .map(([exp, a, b, c, count]: [Experience, Vessel, Vessel, Vessel, number]) => {
    const vessels = [a, b, c].slice(0, count);
    return {
      ...createSessionState(exp, { sessionId: "s1" }, mkCtx(1000)),
      vessels,
      nextSeq: vessels.length,
    };
  });

/** Reachable states: fold accepted role-valid commands from a populated initial state. */
const reachableArb: fc.Arbitrary<SessionState> = fc
  .tuple(initialStateArb, fc.array(fc.tuple(roleValidActedCommandArb, fc.integer({ min: 0, max: 5000 })), { maxLength: 25 }))
  .map(([initial, steps]) => {
    let state = initial;
    let now = 1000;
    for (const [{ command, actor }, dt] of steps) {
      now += dt;
      const r = reduce(state, command, actor, mkCtx(now));
      if (r.ok) state = r.state;
    }
    return state;
  });

const actorArb: fc.Arbitrary<Actor> = fc.oneof(
  fc.constant<Actor>({ kind: "host" }),
  fc.constant<Actor>({ kind: "system" }),
  fc.constantFrom(...VESSEL_IDS, "v-unknown").map((vesselId): Actor => ({ kind: "vessel", vesselId })),
);

/** Client and system commands, plus ones aimed at unknown targets and unknown command types. */
const anyCommandArb: fc.Arbitrary<Command> = fc.oneof(
  clientCommandArb,
  systemCommandArb,
  fc.record({ type: fc.constant("migrate" as const), commandId: commandIdArb, targetVesselId: fc.constant("v-unknown") }),
  fc.record({ type: fc.constant("severVessel" as const), commandId: commandIdArb, vesselId: fc.constant("v-unknown") }),
  fc.record({ type: fc.constant("graceExpired" as const), commandId: commandIdArb, vesselId: fc.constant("v-unknown") }),
  fc.record({
    type: fc.constant("submitPuzzle" as const),
    commandId: commandIdArb,
    puzzleId: fc.constant("no-such-puzzle"),
    answer: fc.constant("x"),
  }),
  fc.record({ type: fc.constantFrom("bogus", "__proto__", ""), commandId: commandIdArb }).map((c) => c as unknown as Command),
);

describe("Property 11: rejected commands leave state unchanged", () => {
  it("a rejected command does not mutate state, emits no events, and is repeatable", () => {
    let rejectedSeen = 0;
    fc.assert(
      fc.property(reachableArb, anyCommandArb, actorArb, fc.integer({ min: 0, max: 100_000 }), (state, command, actor, now) => {
        const before = structuredClone(state);
        const result = reduce(state, command, actor, mkCtx(now));
        // Reducer must never mutate its input, whatever the result.
        expect(state).toEqual(before);
        if (result.ok) return;
        rejectedSeen++;
        expect(result).not.toHaveProperty("state");
        expect(result).not.toHaveProperty("events");
        expect(state.revision).toBe(before.revision);
        // Re-reducing the same state afterwards gives the identical result.
        const again = reduce(state, command, actor, mkCtx(now));
        expect(again).toEqual(result);
        expect(state).toEqual(before);
      }),
      { numRuns: NUM_RUNS },
    );
    expect(rejectedSeen).toBeGreaterThan(0);
  });

  it("system commands from host or vessel actors are always rejected forbidden", () => {
    const nonSystemActorArb = actorArb.filter((a) => a.kind !== "system");
    fc.assert(
      fc.property(reachableArb, systemCommandArb, nonSystemActorArb, (state, command, actor) => {
        const before = structuredClone(state);
        const result = reduce(state, command, actor, mkCtx(5000));
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error.code).toBe("forbidden");
        expect(state).toEqual(before);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("server-only command types never parse through ClientCommandSchema", () => {
    fc.assert(
      fc.property(systemCommandArb, (command) => {
        expect(ClientCommandSchema.safeParse(command).success).toBe(false);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
