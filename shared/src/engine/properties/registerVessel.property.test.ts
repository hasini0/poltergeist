import fc from "fast-check";
import { describe, it } from "vitest";
import { expect } from "vitest";
import { linearFixture } from "../../__fixtures__/experiences.ts";
import type { Command } from "../../protocol/commands.ts";
import { SessionStateSchema } from "../../schema/sessionState.ts";
import type { SessionState } from "../../schema/sessionState.ts";
import { createSessionState } from "../createSessionState.ts";
import type { Ctx } from "../ctx.ts";
import { reduce } from "../reduce.ts";
import { MAX_VESSELS_PER_SESSION, registerVessel } from "../registerVessel.ts";

// Feature: soul-engine, task 18.1: registerVessel is pure, bounded and keeps the state valid
// **Validates: Requirements 3.10, 4.5, 4.6, 4.8, 4.11, 6.4**

const ctx: Ctx = { now: 1000, newId: () => "unused" };
const base = (): SessionState => createSessionState(linearFixture, {}, { now: 1000, newId: () => "sess-1" });

// A sequence of attempts: ids drawn from a small pool force duplicates; length > 16 forces capacity.
const attemptsArb = fc.array(
  fc.record({ id: fc.integer({ min: 0, max: 24 }), virtual: fc.boolean() }),
  { minLength: 1, maxLength: 40 },
);

describe("Property: registerVessel", () => {
  it("is deterministic, non-mutating, monotonic in seq, bounded, schema-valid and leaves reduce working", () => {
    fc.assert(
      fc.property(attemptsArb, (attempts) => {
        let state = base();
        let lastSeq = state.nextSeq - 1;
        for (const a of attempts) {
          const input = { vesselId: `v${a.id}`, virtual: a.virtual };
          const before = JSON.stringify(state);
          const r1 = registerVessel(state, input, ctx);
          const r2 = registerVessel(state, input, ctx);
          expect(r1).toEqual(r2);
          expect(JSON.stringify(state)).toBe(before);

          const exists = state.vessels.some((v) => v.vesselId === input.vesselId);
          if (r1.ok) {
            expect(exists).toBe(false);
            expect(state.vessels.length).toBeLessThan(MAX_VESSELS_PER_SESSION);
            const added = r1.state.vessels.at(-1)!;
            expect(added.seq).toBeGreaterThan(lastSeq);
            expect(r1.state.nextSeq).toBe(added.seq + 1);
            expect(r1.state.revision).toBe(state.revision);
            lastSeq = added.seq;
            state = r1.state;
          } else if (exists) {
            expect(r1.error.code).toBe("invalidTarget");
          } else {
            expect(r1.error.code).toBe("capacity");
            expect(state.vessels).toHaveLength(MAX_VESSELS_PER_SESSION);
          }
          expect(state.vessels.length).toBeLessThanOrEqual(MAX_VESSELS_PER_SESSION);
        }
        expect(SessionStateSchema.safeParse(state).success).toBe(true);
        for (const v of state.vessels) {
          const cmd = { type: "vesselConnected", commandId: "cmd-00000001", vesselId: v.vesselId } as Command;
          expect(reduce(state, cmd, { kind: "system" }, ctx).ok).toBe(true);
        }
      }),
      { numRuns: 100 },
    );
  });
});
