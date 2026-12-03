import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { reachableStateArb, roleValidActedCommandArb, roleValidSequenceArb, fixtureArb } from "../../__fixtures__/arbitraries.ts";
import type { ActedCommand } from "../../__fixtures__/arbitraries.ts";
import type { SessionState } from "../../schema/sessionState.ts";
import { createSessionState } from "../createSessionState.ts";
import type { Ctx } from "../ctx.ts";
import { reduce } from "../reduce.ts";

// Feature: soul-engine, Property 1: Reducer determinism
// **Validates: Requirements 2.2**

/** Two independent ctx objects that behave identically: same now, same id sequence. */
const mkCtx = (now: number, prefix: string): Ctx => {
  let n = 0;
  return { now, newId: () => `${prefix}${++n}` };
};

const nowArb = fc.integer({ min: 0, max: 2_000_000_000_000 });
const prefixArb = fc.constantFrom("id", "x-", "sess_");

const step = (state: SessionState, { actor, command }: ActedCommand) => {
  const r = reduce(state, command, actor, mkCtx(1000, "id"));
  return r.ok ? { ok: true as const, state: r.state } : { ok: false as const };
};

const stateArb = reachableStateArb<SessionState>(
  (experience) => createSessionState(experience, { sessionId: "s1" }, mkCtx(1000, "init")),
  step,
  20,
);

describe("Property 1: Reducer determinism", () => {
  it("Property 1: reduce called twice with equal inputs returns equal outputs", () => {
    fc.assert(
      fc.property(stateArb, roleValidActedCommandArb, nowArb, prefixArb, (state, acted, now, prefix) => {
        const a = reduce(state, acted.command, acted.actor, mkCtx(now, prefix));
        const b = reduce(state, acted.command, acted.actor, mkCtx(now, prefix));
        expect(b).toEqual(a);
      }),
      { numRuns: 100 },
    );
  });

  it("Property 1: replaying a whole sequence from the same initial state gives equal results", () => {
    fc.assert(
      fc.property(fixtureArb, roleValidSequenceArb(30), nowArb, (experience, seq, now) => {
        const run = () => {
          const ctx = mkCtx(now, "id");
          let state = createSessionState(experience, { sessionId: "s1" }, ctx);
          const results: unknown[] = [];
          for (const { actor, command } of seq) {
            const r = reduce(state, command, actor, ctx);
            results.push(r);
            if (r.ok) state = r.state;
          }
          return { results, state };
        };
        expect(run()).toEqual(run());
      }),
      { numRuns: 100 },
    );
  });
});
