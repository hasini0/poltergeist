import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { branchingFixture, linearFixture } from "../../__fixtures__/experiences.ts";
import type { Command } from "../../protocol/commands.ts";
import { SessionStateSchema } from "../../schema/sessionState.ts";
import type { Vessel } from "../../schema/vessel.ts";
import { type CreateSessionOpts, createSessionState } from "../createSessionState.ts";
import type { Ctx } from "../ctx.ts";
import { reduce } from "../reduce.ts";

/**
 * Feature: soul-engine, Property 20: createSessionState determinism and invariants
 * **Validates: Requirements 2.7, 3.10**
 */

afterEach(() => {
  vi.restoreAllMocks();
});

const expArb = fc.constantFrom(linearFixture, branchingFixture);
const idStr = fc.stringMatching(/^[a-z0-9-]{1,32}$/);

const optsArb: fc.Arbitrary<CreateSessionOpts> = fc.record(
  {
    intensity: fc.constantFrom("friendly", "haunted"),
    graceMs: fc.oneof(
      fc.integer({ min: 1000, max: 60000 }),
      fc.double({ noNaN: true }), // includes +-Infinity, +-MAX_VALUE, fractions
      fc.integer({ min: -1_000_000, max: 1_000_000 }),
    ),
    sessionId: idStr,
  },
  { requiredKeys: [] },
);

const ctxArgsArb = fc.record({ now: fc.integer({ min: 0, max: 2 ** 40 }), prefix: idStr });

const mkCtx = (now: number, prefix: string): { ctx: Ctx; issued: string[] } => {
  let n = 0;
  const issued: string[] = [];
  return {
    issued,
    ctx: {
      now,
      newId: () => {
        const id = `${prefix}-${++n}`;
        issued.push(id);
        return id;
      },
    },
  };
};

const mkVessel = (id: string, seq: number, role: Vessel["role"]): Vessel => ({
  vesselId: id,
  seq,
  role,
  virtual: false,
  connected: true,
  severed: false,
  preferences: { intensityOverride: "default", reducedMotion: false, captions: true, sound: true },
});

describe("Property 20: createSessionState", () => {
  it("is deterministic: equal inputs give equal states and the same newId sequence", () => {
    fc.assert(
      fc.property(expArb, optsArb, ctxArgsArb, (exp, opts, { now, prefix }) => {
        const a = mkCtx(now, prefix);
        const b = mkCtx(now, prefix);
        const s1 = createSessionState(exp, opts, a.ctx);
        const s2 = createSessionState(exp, opts, b.ctx);
        expect(s2).toEqual(s1);
        expect(b.issued).toEqual(a.issued);
      }),
      { numRuns: 100 },
    );
  });

  it("returns a schema-valid lobby state at revision 0 with a dormant spirit and nothing else populated", () => {
    fc.assert(
      fc.property(expArb, optsArb, ctxArgsArb, (exp, opts, { now, prefix }) => {
        const s = createSessionState(exp, opts, mkCtx(now, prefix).ctx);
        expect(SessionStateSchema.safeParse(s).success).toBe(true);
        expect(s.revision).toBe(0);
        expect(s.phase).toBe("lobby");
        expect(s.spirit.lifecycle).toBe("dormant");
        expect(s.spirit.name).toBe(exp.spiritName);
        expect(s.spirit.mood).toBe(exp.initialMood);
        expect(s.spirit.currentSceneId).toBe(exp.startSceneId);
        expect(s.spirit.currentNodeId).toBe(exp.startNodeId);
        expect(s.spirit.activeVesselId).toBeNull();
        expect(s.spirit.energy).toBeGreaterThanOrEqual(0);
        expect(s.spirit.energy).toBeLessThanOrEqual(100);
        expect(s.spirit.trust).toBeGreaterThanOrEqual(0);
        expect(s.spirit.trust).toBeLessThanOrEqual(100);
        expect(s.vessels).toEqual([]);
        expect(s.pendingRecovery).toBeNull();
        expect(s.lastSaid).toBeNull();
        expect(s.sessionDefaultIntensity).toBe(opts.intensity ?? "friendly");
      }),
      { numRuns: 100 },
    );
  });

  it("clamps graceMs into 1000..60000 and keeps in-range integers unchanged", () => {
    fc.assert(
      fc.property(expArb, optsArb, ctxArgsArb, (exp, opts, { now, prefix }) => {
        const s = createSessionState(exp, opts, mkCtx(now, prefix).ctx);
        expect(Number.isInteger(s.graceMs)).toBe(true);
        expect(s.graceMs).toBeGreaterThanOrEqual(1000);
        expect(s.graceMs).toBeLessThanOrEqual(60000);
        if (opts.graceMs !== undefined && Number.isInteger(opts.graceMs) && opts.graceMs >= 1000 && opts.graceMs <= 60000) {
          expect(s.graceMs).toBe(opts.graceMs);
        }
        if (opts.graceMs === undefined) expect(s.graceMs).toBe(3000);
      }),
      { numRuns: 100 },
    );
  });

  it("uses opts.sessionId when given, else ctx.newId()", () => {
    fc.assert(
      fc.property(expArb, optsArb, ctxArgsArb, (exp, opts, { now, prefix }) => {
        const { ctx, issued } = mkCtx(now, prefix);
        const s = createSessionState(exp, opts, ctx);
        if (opts.sessionId !== undefined) {
          expect(s.sessionId).toBe(opts.sessionId);
        } else {
          expect(s.sessionId).toBe(issued[0]);
        }
      }),
      { numRuns: 100 },
    );
  });

  it("never reads Date or Math.random", () => {
    fc.assert(
      fc.property(expArb, optsArb, ctxArgsArb, (exp, opts, { now, prefix }) => {
        const rand = vi.spyOn(Math, "random").mockImplementation(() => {
          throw new Error("Math.random called");
        });
        const dateNow = vi.spyOn(Date, "now").mockImplementation(() => {
          throw new Error("Date.now called");
        });
        try {
          createSessionState(exp, opts, mkCtx(now, prefix).ctx);
        } finally {
          rand.mockRestore();
          dateNow.mockRestore();
        }
      }),
      { numRuns: 100 },
    );
  });

  it("supports a role-valid command sequence with revision +1 per accepted command", () => {
    const stepArb = fc.oneof(
      fc.record({ kind: fc.constant("nick" as const), v: fc.constantFrom("a", "b"), text: fc.string({ maxLength: 12 }) }),
      fc.record({ kind: fc.constant("prefs" as const), v: fc.constantFrom("a", "b"), captions: fc.boolean() }),
      fc.record({ kind: fc.constant("pause" as const) }),
      fc.record({ kind: fc.constant("resume" as const) }),
      fc.record({ kind: fc.constant("start" as const) }),
    );
    fc.assert(
      fc.property(expArb, optsArb, ctxArgsArb, fc.array(stepArb, { minLength: 1, maxLength: 25 }), (exp, opts, { now, prefix }, steps) => {
        const base = createSessionState(exp, opts, mkCtx(now, prefix).ctx);
        const vessels = [mkVessel("a", 0, "portrait"), mkVessel("b", 1, "detector")];
        let state = { ...base, vessels, nextSeq: vessels.length };
        const { ctx } = mkCtx(now, "x");
        let accepted = 0;
        steps.forEach((step, i) => {
          const commandId = `cmd-${String(i).padStart(8, "0")}`;
          let command: Command;
          let actor: Parameters<typeof reduce>[2];
          switch (step.kind) {
            case "nick":
              command = { type: "setNickname", nickname: step.text, commandId } as Command;
              actor = { kind: "vessel", vesselId: step.v };
              break;
            case "prefs":
              command = { type: "setPreferences", preferences: { captions: step.captions }, commandId } as Command;
              actor = { kind: "vessel", vesselId: step.v };
              break;
            default:
              command = { type: step.kind, commandId } as Command;
              actor = { kind: "host" };
          }
          const before = state.revision;
          const r = reduce(state, command, actor, ctx);
          if (r.ok) {
            accepted++;
            expect(r.state.revision).toBe(before + 1);
            state = r.state;
          } else {
            expect(state.revision).toBe(before);
          }
        });
        expect(state.revision).toBe(accepted);
        expect(SessionStateSchema.safeParse(state).success).toBe(true);
      }),
      { numRuns: 100 },
    );
  });
});
