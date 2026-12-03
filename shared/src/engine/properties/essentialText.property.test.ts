import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  VESSEL_IDS,
  fixtureArb,
  roleValidActedCommandArb,
} from "../../__fixtures__/arbitraries.ts";
import type { PresentationPreferences } from "../../schema/preferences.ts";
import type { SessionState } from "../../schema/sessionState.ts";
import type { Vessel, VesselRole } from "../../schema/vessel.ts";
import { createSessionState } from "../createSessionState.ts";
import type { Ctx } from "../ctx.ts";
import { projectForHost, projectForVessel } from "../projections.ts";
import { reduce } from "../reduce.ts";
// Feature: soul-engine, Property 18: Preferences never remove essential text
// **Validates: Requirements 12.5, 12.6, 12.8**
const mkCtx = (): Ctx => {
  let n = 0;
  return { now: 1000, newId: () => `id${++n}` };
};
const combos: PresentationPreferences[] = (["friendly", "haunted", "default"] as const).flatMap(
  (intensityOverride) =>
    [false, true].flatMap((reducedMotion) =>
      [false, true].flatMap((captions) =>
        [false, true].map((sound) => ({ intensityOverride, reducedMotion, captions, sound })),
      ),
    ),
);
const rolesArb = fc.tuple(
  ...VESSEL_IDS.map(() => fc.constantFrom<VesselRole | null>("portrait", "detector", "radio", null)),
);
const mkVessels = (roles: (VesselRole | null)[]): Vessel[] =>
  VESSEL_IDS.map((vesselId, seq) => ({
    vesselId,
    seq,
    role: roles[seq] ?? null,
    virtual: false,
    connected: true,
    severed: false,
    preferences: { intensityOverride: "default", reducedMotion: false, captions: true, sound: true },
  }));

describe("Property 18: essential text is never removed by preferences", () => {
  it("every spoken essential line, discovered clue body and available puzzle prompt is visible in every vessel and host view", () => {
    fc.assert(
      fc.property(
        fixtureArb,
        fc.array(roleValidActedCommandArb, { maxLength: 30 }),
        rolesArb,
        fc.constantFrom("friendly", "haunted" as const),
        (experience, seq, roles, sessionIntensity) => {
          const ctx = mkCtx();
          let state: SessionState = {
            ...createSessionState(experience, { sessionId: "s1", intensity: sessionIntensity }, ctx),
            vessels: mkVessels(roles),
          };
          for (const a of seq) {
            const r = reduce(state, a.command, a.actor, ctx);
            if (r.ok) state = r.state;
          }
          const node = state.experience.nodes.find((n) => n.id === state.spirit.currentNodeId);
          const puzzles = state.experience.puzzles.filter((p) =>
            (node?.activePuzzleIds ?? []).includes(p.id) && !state.solvedPuzzleIds.includes(p.id),
          );
          const found = new Set([...state.spirit.unlockedClueIds, ...state.spirit.memory.discoveredClueIds]);
          const clues = state.experience.clues.filter((c) => found.has(c.id) && c.essential);

          const check = (view: NonNullable<ReturnType<typeof projectForVessel>>, intensity: "friendly" | "haunted") => {
            if (state.lastSaid?.essential) {
              const line = state.lastSaid.lines[intensity];
              expect(line.trim()).not.toBe("");
              expect(view.latestDialogue?.text).toBe(line);
              expect(view.latestDialogue?.text.trim()).not.toBe("");
              expect(view.lastSaid?.lines[intensity]).toBe(line);
            }
            for (const c of clues) {
              expect(view.clues.find((v) => v.id === c.id)?.body).toBe(c.body);
              expect(c.body.trim()).not.toBe("");
            }
            for (const p of puzzles) {
              expect(view.activePuzzles.find((v) => v.id === p.id)?.prompt).toBe(p.prompt);
            }
          };

          const host = projectForHost(state, "tok");
          check(host as never, state.sessionDefaultIntensity);

          for (const vessel of state.vessels) {
            for (const prefs of combos) {
              const s: SessionState = {
                ...state,
                vessels: state.vessels.map((v) => (v.vesselId === vessel.vesselId ? { ...v, preferences: prefs } : v)),
              };
              const view = projectForVessel(s, vessel.vesselId);
              expect(view).not.toBeNull();
              if (!view) continue;
              check(view, view.effectiveIntensity);
            }
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
