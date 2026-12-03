import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  type ActedCommand,
  VESSEL_IDS,
  commandIdArb,
  fixtureArb,
  roleValidActedCommandArb,
} from "../../__fixtures__/arbitraries.ts";
import type { Intensity, PresentationPreferences } from "../../schema/preferences.ts";
import type { SessionState } from "../../schema/sessionState.ts";
import type { Vessel, VesselRole } from "../../schema/vessel.ts";
import { createSessionState } from "../createSessionState.ts";
import type { Ctx } from "../ctx.ts";
import { substituteTemplate } from "../dialogue.ts";
import { projectForVessel } from "../projections.ts";
import { reduce } from "../reduce.ts";

// Feature: soul-engine, Property 6: Presentation independence
// Feature: soul-engine, Property 18: Preferences never remove essential text
// **Validates: Requirements 12.5, 12.6, 12.8**

const mkCtx = (): Ctx => {
  let n = 0;
  return { now: 1000, newId: () => `id${++n}` };
};

const prefsArb: fc.Arbitrary<PresentationPreferences> = fc.record({
  intensityOverride: fc.constantFrom("friendly", "haunted", "default" as const),
  reducedMotion: fc.boolean(),
  captions: fc.boolean(),
  sound: fc.boolean(),
});
const defaultPrefs: PresentationPreferences = {
  intensityOverride: "default",
  reducedMotion: false,
  captions: true,
  sound: true,
};
const intensityArb = fc.constantFrom<Intensity>("friendly", "haunted");

const isPresentationCommand = (a: ActedCommand) =>
  a.command.type === "setIntensity" || a.command.type === "setPreferences";

const baseSeqArb = fc
  .array(roleValidActedCommandArb, { maxLength: 30 })
  .map((s) => s.filter((a) => !isPresentationCommand(a)));

/** A vessel's own setPreferences command, injected between base commands in session B. */
const injectedPrefsArb: fc.Arbitrary<ActedCommand> = fc
  .tuple(fc.constantFrom(...VESSEL_IDS), commandIdArb, prefsArb)
  .map(([vesselId, commandId, preferences]) => ({
    actor: { kind: "vessel", vesselId },
    command: { type: "setPreferences", commandId, preferences },
  }));

const rolesArb = fc.tuple(
  ...VESSEL_IDS.map(() => fc.constantFrom<VesselRole | null>("portrait", "detector", "radio", null)),
);

const mkVessels = (
  roles: (VesselRole | null)[],
  prefs: PresentationPreferences[],
  connected: boolean[],
): Vessel[] =>
  VESSEL_IDS.map((vesselId, seq) => ({
    vesselId,
    seq,
    role: roles[seq] ?? null,
    virtual: false,
    connected: connected[seq] ?? true,
    severed: false,
    preferences: prefs[seq] ?? defaultPrefs,
  }));

function run(
  state: SessionState,
  seq: readonly ActedCommand[],
  injected: readonly ActedCommand[],
): SessionState {
  const ctx = mkCtx();
  let s = state;
  seq.forEach((acted, i) => {
    const r = reduce(s, acted.command, acted.actor, ctx);
    if (r.ok) s = r.state;
    const extra = injected[i];
    if (extra) {
      const r2 = reduce(s, extra.command, extra.actor, ctx);
      if (r2.ok) s = r2.state;
    }
  });
  return s;
}

/** Everything that is shared progress: nothing presentation-only, no revision counters. */
function sharedProgress(s: SessionState) {
  return {
    phase: s.phase,
    pauseReason: s.pauseReason,
    spirit: s.spirit,
    solvedPuzzleIds: s.solvedPuzzleIds,
    // lastSaid.revision and pendingRecovery stamps are revision counters; a preference command is an accepted command that bumps them.
    lastSaid: s.lastSaid ? { ...s.lastSaid, revision: 0 } : null,
    pendingRecovery: s.pendingRecovery ? JSON.parse(JSON.stringify(s.pendingRecovery, (k, v) => (k === "revision" ? 0 : v))) : null,
    vessels: s.vessels.map(({ preferences: _p, ...rest }) => rest),
    events: s.eventLog.map(({ eventId: _e, revision: _r, index: _i, ...rest }) => rest),
  };
}

const withPrefs = (s: SessionState, vesselId: string, preferences: PresentationPreferences): SessionState => ({
  ...s,
  vessels: s.vessels.map((v) => (v.vesselId === vesselId ? { ...v, preferences } : v)),
});

const allPrefCombos: PresentationPreferences[] = (["friendly", "haunted", "default"] as const).flatMap(
  (intensityOverride) =>
    [false, true].flatMap((reducedMotion) =>
      [false, true].flatMap((captions) =>
        [false, true].map((sound) => ({ intensityOverride, reducedMotion, captions, sound })),
      ),
    ),
);

const experienceInputArb = fc.record({
  experience: fixtureArb,
  seq: baseSeqArb,
  injected: fc.array(injectedPrefsArb, { maxLength: 30 }),
  roles: rolesArb,
  connected: fc.tuple(...VESSEL_IDS.map(() => fc.boolean())),
  initialPrefsB: fc.tuple(...VESSEL_IDS.map(() => prefsArb)),
  intensityA: intensityArb,
  intensityB: intensityArb,
});

describe("Property 6: Presentation independence", () => {
  it("Property 6: preferences and session default intensity never change shared progress", () => {
    fc.assert(
      fc.property(experienceInputArb, (i) => {
        const mk = (intensity: Intensity, prefs: PresentationPreferences[]): SessionState => ({
          ...createSessionState(i.experience, { sessionId: "s1", intensity }, mkCtx()),
          vessels: mkVessels(i.roles, prefs, i.connected),
        });
        const a = run(mk(i.intensityA, []), i.seq, []);
        const b = run(mk(i.intensityB, i.initialPrefsB), i.seq, i.injected);
        expect(sharedProgress(b)).toEqual(sharedProgress(a));
      }),
      { numRuns: 100 },
    );
  });
});

describe("Property 18: Preferences never remove essential text", () => {
  it("Property 18: essential text is in every vessel view under every preference combination, and friendly views hold no haunted-only text", () => {
    fc.assert(
      fc.property(
        fixtureArb,
        baseSeqArb,
        rolesArb,
        intensityArb,
        (experience, seq, roles, sessionIntensity) => {
          const initial: SessionState = {
            ...createSessionState(experience, { sessionId: "s1", intensity: sessionIntensity }, mkCtx()),
            vessels: mkVessels(roles, [], [true, true, true]),
          };
          const state = run(initial, seq, []);

          // Texts that exist only as haunted variants of non-essential dialogue (or of dialogue that also has a friendly variant).
          const hauntedOnly = new Set<string>();
          for (const d of state.experience.dialogues) {
            const friendly = d.variants.filter((v) => v.intensity === "friendly");
            if (d.essential && friendly.length === 0) continue; // cross-intensity fallback is allowed here
            const friendlyTexts = new Set(
              friendly.flatMap((v) => [v.text, substituteTemplate(v.text, state.spirit.memory)]),
            );
            for (const v of d.variants.filter((x) => x.intensity === "haunted")) {
              if (!friendlyTexts.has(v.text)) hauntedOnly.add(v.text);
            }
          }

          const node = state.experience.nodes.find((n) => n.id === state.spirit.currentNodeId);
          const expectedPuzzles = state.experience.puzzles.filter(
            (p) => state.solvedPuzzleIds.includes(p.id) || (node?.activePuzzleIds ?? []).includes(p.id),
          );
          const found = new Set([...state.spirit.unlockedClueIds, ...state.spirit.memory.discoveredClueIds]);
          const expectedClues = state.experience.clues.filter((c) => found.has(c.id));

          for (const vessel of state.vessels) {
            for (const prefs of allPrefCombos) {
              const s = withPrefs(state, vessel.vesselId, prefs);
              const view = projectForVessel(s, vessel.vesselId);
              expect(view).not.toBeNull();
              if (!view) continue;

              // Essential dialogue, puzzle prompts and clue bodies are present.
              if (s.lastSaid?.essential) {
                const line = s.lastSaid.lines[view.effectiveIntensity];
                expect(line).not.toBe("");
                expect(view.latestDialogue?.text).toBe(line);
                expect(view.lastSaid?.lines[view.effectiveIntensity]).toBe(line);
              }
              for (const p of expectedPuzzles) {
                expect(view.activePuzzles.find((v) => v.id === p.id)?.prompt).toBe(p.prompt);
              }
              for (const c of expectedClues) {
                expect(view.clues.find((v) => v.id === c.id)?.body).toBe(c.body);
              }

              // Identical to the view produced with default preferences at the same effective intensity.
              const baseline = projectForVessel(
                withPrefs(s, vessel.vesselId, { ...defaultPrefs, intensityOverride: view.effectiveIntensity }),
                vessel.vesselId,
              );
              expect(view.latestDialogue).toEqual(baseline?.latestDialogue);
              expect(view.clues).toEqual(baseline?.clues);
              expect(view.activePuzzles).toEqual(baseline?.activePuzzles);

              // Friendly views never carry haunted-only text.
              if (view.effectiveIntensity === "friendly") {
                const serialized = JSON.stringify(view);
                for (const t of hauntedOnly) {
                  expect(serialized).not.toContain(JSON.stringify(t).slice(1, -1));
                  if (t.includes("{{nickname}}")) {
                    const sub = substituteTemplate(t, state.spirit.memory, vessel.vesselId);
                    expect(serialized).not.toContain(JSON.stringify(sub).slice(1, -1));
                  }
                }
              }
            }
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
