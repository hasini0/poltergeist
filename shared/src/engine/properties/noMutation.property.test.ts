import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { reachableStateArb, roleValidActedCommandArb } from "../../__fixtures__/arbitraries.ts";
import type { SessionState } from "../../schema/sessionState.ts";
import { createSessionState } from "../createSessionState.ts";
import type { Ctx } from "../ctx.ts";
import { reduce } from "../reduce.ts";

// Feature: soul-engine, Property 2: No input mutation
// **Validates: Requirements 2.4**

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

const mkCtx = (now = 1_000_000): Ctx => {
  let n = 0;
  return { now, newId: () => `id${++n}` };
};

// States reached by folding accepted commands through the real reducer.
const reachable = reachableStateArb<SessionState>(
  (experience) => createSessionState(experience, { sessionId: "s1" }, mkCtx()),
  (state, { actor, command }) => {
    const r = reduce(state, command, actor, mkCtx());
    return r.ok ? { ok: true, state: r.state } : { ok: false };
  },
  30,
);

describe("Property 2: No input mutation", () => {
  it("reduce never mutates its state or command inputs", () => {
    fc.assert(
      fc.property(reachable, roleValidActedCommandArb, fc.integer({ min: 0, max: 2_000_000_000 }), (state0, acted, now) => {
        // Clone first so deep-freezing does not freeze the shared fixture objects.
        const state = deepFreeze(structuredClone(state0));
        const command = deepFreeze(structuredClone(acted.command));
        const actor = deepFreeze(structuredClone(acted.actor));
        const stateBefore = structuredClone(state);
        const commandBefore = structuredClone(command);

        // A frozen input makes any in-place write throw (ESM modules are strict).
        reduce(state, command, actor, mkCtx(now));

        expect(state).toEqual(stateBefore);
        expect(command).toEqual(commandBefore);
      }),
      { numRuns: 100 },
    );
  });
});
