import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { branchingFixture, linearFixture } from "../../__fixtures__/experiences.ts";
import type { Actor, Command } from "../../protocol/commands.ts";
import type { Experience } from "../../schema/experience.ts";
import type { SessionState } from "../../schema/sessionState.ts";
import type { Vessel } from "../../schema/vessel.ts";
import { createSessionState } from "../createSessionState.ts";
import type { Ctx } from "../ctx.ts";
import { reduce } from "../reduce.ts";

/**
 * Feature: soul-engine, Property: monotonic revision and deterministic event ids.
 * **Validates: Requirements 1.2**
 */

const SESSION_ID = "s1";
const VESSEL_IDS = ["a", "b", "c", "ghost"] as const;
const ROLES = ["portrait", "detector", "radio"] as const;

const mkVessel = (id: string, seq: number, role: Vessel["role"]): Vessel => ({
  vesselId: id,
  seq,
  role,
  virtual: false,
  connected: true,
  severed: false,
  preferences: { intensityOverride: "default", reducedMotion: false, captions: true, sound: true },
});

const initial = (exp: Experience): SessionState => {
  let n = 0;
  const ctx: Ctx = { now: 1000, newId: () => `id${++n}` };
  const s = createSessionState(exp, { sessionId: SESSION_ID }, ctx);
  const vessels = [mkVessel("a", 0, "portrait"), mkVessel("b", 1, "detector"), mkVessel("c", 2, "radio")];
  return { ...s, vessels, nextSeq: vessels.length };
};

const idArb = fc.constantFrom(...VESSEL_IDS);
const mkId = (i: number) => `cmd-${String(i).padStart(8, "0")}`;

// A command without commandId (assigned by position in the sequence).
type Draft = { actor: Actor; body: Record<string, unknown> };
const draftArb: fc.Arbitrary<Draft> = fc.oneof(
  { weight: 3, arbitrary: fc.constant<Draft>({ actor: { kind: "host" }, body: { type: "start" } }) },
  fc.constant<Draft>({ actor: { kind: "host" }, body: { type: "pause" } }),
  fc.constant<Draft>({ actor: { kind: "host" }, body: { type: "resume" } }),
  fc.constant<Draft>({ actor: { kind: "host" }, body: { type: "reset" } }),
  fc.constantFrom("friendly", "haunted", "default").map<Draft>((intensity) => ({
    actor: { kind: "host" },
    body: { type: "setIntensity", intensity },
  })),
  idArb.map<Draft>((targetVesselId) => ({ actor: { kind: "host" }, body: { type: "migrate", targetVesselId } })),
  fc.tuple(idArb, fc.constantFrom(...ROLES)).map<Draft>(([vesselId, role]) => ({
    actor: { kind: "host" },
    body: { type: "assignRole", vesselId, role },
  })),
  idArb.map<Draft>((vesselId) => ({ actor: { kind: "host" }, body: { type: "severVessel", vesselId } })),
  idArb.map<Draft>((vesselId) => ({ actor: { kind: "host" }, body: { type: "restoreVessel", vesselId } })),
  fc.tuple(idArb, fc.string({ maxLength: 12 })).map<Draft>(([vesselId, nickname]) => ({
    actor: { kind: "vessel", vesselId },
    body: { type: "setNickname", nickname },
  })),
  fc.tuple(idArb, fc.constantFrom("touch", "knock", "listen", "")).map<Draft>(([vesselId, kind]) => ({
    actor: { kind: "vessel", vesselId },
    body: { type: "interact", kind },
  })),
  fc
    .tuple(
      idArb,
      fc.constantFrom("puzzle-riddle", "puzzle-cipher", "puzzle-chant", "nope"),
      fc.string({ maxLength: 8 }),
    )
    .map<Draft>(([vesselId, puzzleId, answer]) => ({
      actor: { kind: "vessel", vesselId },
      body: { type: "submitPuzzle", puzzleId, answer },
    })),
  idArb.map<Draft>((vesselId) => ({
    actor: { kind: "vessel", vesselId },
    body: { type: "setPreferences", preferences: { captions: false } },
  })),
  idArb.map<Draft>((vesselId) => ({ actor: { kind: "system" }, body: { type: "vesselConnected", vesselId } })),
  fc.tuple(idArb, fc.constantFrom("deliberate", "network")).map<Draft>(([vesselId, cause]) => ({
    actor: { kind: "system" },
    body: { type: "vesselDisconnected", vesselId, cause },
  })),
  idArb.map<Draft>((vesselId) => ({ actor: { kind: "system" }, body: { type: "graceExpired", vesselId } })),
  // Deliberately wrong actor for a command (forces forbidden rejections).
  fc.constant<Draft>({ actor: { kind: "system" }, body: { type: "start" } }),
);

const runArb = fc.record({
  exp: fc.constantFrom(linearFixture, branchingFixture),
  drafts: fc.array(draftArb, { minLength: 1, maxLength: 40 }),
});

describe("Property: monotonic revision", () => {
  it("accepted commands bump revision by exactly 1; revision never decreases; events carry the new revision and deterministic unique ids", () => {
    fc.assert(
      fc.property(runArb, ({ exp, drafts }) => {
        let state = initial(exp);
        let n = 0;
        const ctx: Ctx = { now: 2000, newId: () => `x${++n}` };
        const seen = new Set<string>();
        let accepted = 0;

        drafts.forEach((d, i) => {
          const before = state.revision;
          const command = { ...d.body, commandId: mkId(i) } as Command;
          const r = reduce(state, command, d.actor, ctx);

          if (r.ok) {
            accepted++;
            expect(r.state.revision).toBe(before + 1);
            r.events.forEach((e, index) => {
              expect(e.revision).toBe(before + 1);
              expect(e.index).toBe(index);
              expect(e.eventId).toBe(`${SESSION_ID}:${before + 1}:${index}`);
              expect(seen.has(e.eventId)).toBe(false);
              seen.add(e.eventId);
            });
            const logIds = r.state.eventLog.map((e) => e.eventId);
            expect(new Set(logIds).size).toBe(logIds.length);
            state = r.state;
          } else {
            // Rejected commands leave the revision untouched (never decrease).
            expect(state.revision).toBe(before);
          }
          expect(state.revision).toBeGreaterThanOrEqual(before);
        });

        expect(state.revision).toBe(accepted);
      }),
      { numRuns: 100 },
    );
  });
});
