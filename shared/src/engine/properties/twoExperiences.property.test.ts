import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { roleValidActedCommandArb, VESSEL_IDS } from "../../__fixtures__/arbitraries.ts";
import type { ActedCommand } from "../../__fixtures__/arbitraries.ts";
import { branchingFixture, linearFixture } from "../../__fixtures__/experiences.ts";
import type { Command } from "../../protocol/commands.ts";
import { HostViewSchema, VesselViewSchema } from "../../protocol/views.ts";
import type { Experience } from "../../schema/experience.ts";
import type { SessionState } from "../../schema/sessionState.ts";
import type { Vessel, VesselRole } from "../../schema/vessel.ts";
import { createSessionState } from "../createSessionState.ts";
import { projectForHost, projectForVessel } from "../projections.ts";
import { reduce } from "../reduce.ts";
import { validateExperience } from "../validateExperience.ts";

// Feature: soul-engine, Property 5: Two experiences run unchanged
// **Validates: Requirements 10.8**

// ---------------------------------------------------------------------------------------------
// Third fixture: structured mutation of branchingFixture (renamed ids, rotated roles, extra scene)
// ---------------------------------------------------------------------------------------------

const ROLES: readonly VesselRole[] = ["portrait", "detector", "radio"];

function collectIds(exp: Experience): Set<string> {
  const ids = new Set<string>([exp.id]);
  for (const list of [exp.scenes, exp.nodes, exp.puzzles, exp.clues, exp.dialogues, exp.folklore]) {
    for (const item of list) ids.add(item.id);
  }
  return ids;
}

/** Renames every id (and reference) with `prefix` and rotates every role by `shift`. */
function mutate(base: Experience, prefix: string, shift: number): Experience {
  const ids = collectIds(base);
  const rotate = (r: string): string => {
    const i = ROLES.indexOf(r as VesselRole);
    return i < 0 ? r : ROLES[(i + shift) % ROLES.length]!;
  };
  const walk = (value: unknown, key: string | null): unknown => {
    if (typeof value === "string") {
      if (key === "role") return rotate(value);
      return ids.has(value) ? `${prefix}${value}` : value;
    }
    if (Array.isArray(value)) {
      if (key === "compatibleRoles") return value.map((r) => rotate(String(r)));
      return value.map((v) => walk(v, null));
    }
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, k)]));
    }
    return value;
  };
  const renamed = walk(base, null) as Experience;
  return {
    ...renamed,
    title: `${prefix}mutant`,
    spiritName: "Echo",
    scenes: [...renamed.scenes, { id: `${prefix}scene-extra`, compatibleRoles: [...ROLES] }],
  };
}

const mutatedFixture: Experience = mutate(branchingFixture, "m-", 1);

const fixturesUnderTest: readonly Experience[] = [linearFixture, branchingFixture, mutatedFixture];
const experienceArb = fc.constantFrom(...fixturesUnderTest);

// ---------------------------------------------------------------------------------------------
// Harness (the same reduce / createSessionState / projections for every fixture)
// ---------------------------------------------------------------------------------------------

const mkVessel = (vesselId: string, seq: number, role: VesselRole): Vessel => ({
  vesselId,
  seq,
  role,
  virtual: false,
  connected: true,
  severed: false,
  preferences: { intensityOverride: "default", reducedMotion: false, captions: true, sound: true },
});

const initialState = (experience: Experience, newId: () => string): SessionState => {
  const vessels = VESSEL_IDS.map((id, i) => mkVessel(id, i, ROLES[i]!));
  return { ...createSessionState(experience, { sessionId: "s1" }, { now: 0, newId }), vessels, nextSeq: vessels.length };
};

/** Answers are read from the fixture data the state carries; nothing is hardcoded here. */
function scriptedNext(state: SessionState, cmdId: string): ActedCommand | null {
  if (state.phase === "ended") return null;
  if (state.phase === "lobby") return { actor: { kind: "host" }, command: { type: "start", commandId: cmdId } };
  if (state.phase !== "running") return null;
  const exp = state.experience;
  const node = exp.nodes.find((n) => n.id === state.spirit.currentNodeId);
  if (!node) return null;
  const usable = (v: Vessel) => v.connected && !v.severed;
  const byRole = (role: VesselRole | undefined): Vessel | undefined =>
    state.vessels.find((v) => usable(v) && (role === undefined ? v.vesselId === state.spirit.activeVesselId : v.role === role));
  for (const pid of node.activePuzzleIds) {
    if (state.solvedPuzzleIds.includes(pid)) continue;
    const puzzle = exp.puzzles.find((p) => p.id === pid);
    const sender = puzzle ? byRole(puzzle.role) : undefined;
    if (!puzzle || !sender) return null;
    return {
      actor: { kind: "vessel", vesselId: sender.vesselId },
      command: { type: "submitPuzzle", commandId: cmdId, puzzleId: pid, answer: puzzle.acceptedAnswers[0]! },
    };
  }
  for (const edge of node.edges) {
    if (edge.trigger.type !== "interaction") continue;
    const sender = byRole(edge.trigger.role) ?? byRole(undefined);
    if (!sender) return null;
    return {
      actor: { kind: "vessel", vesselId: sender.vesselId },
      command: { type: "interact", commandId: cmdId, kind: edge.trigger.kind },
    };
  }
  return null;
}

const cmdId = (n: number) => `cmd-${String(n).padStart(8, "0")}`;

function activeVesselProblem(state: SessionState): string | null {
  const id = state.spirit.activeVesselId;
  if (id === null) return null;
  const matches = state.vessels.filter((v) => v.vesselId === id);
  if (matches.length !== 1) return `activeVesselId ${id} matches ${matches.length} vessels`;
  if (state.spirit.lifecycle === "recovering" || state.pendingRecovery !== null) return null;
  // `ended` is terminal: reduce deliberately starts no grace window for a vessel lost after the
  // end (vesselDisconnected guards on phase !== "ended"), so only the one-match rule applies.
  if (state.phase === "ended") return null;
  const v = matches[0]!;
  if (!v.connected || v.severed) return `active vessel ${id} is not usable`;
  return null;
}

function checkProjections(state: SessionState): void {
  expect(HostViewSchema.safeParse(projectForHost(state, "tok")).success).toBe(true);
  for (const v of state.vessels) {
    const view = projectForVessel(state, v.vesselId);
    expect(view).not.toBeNull();
    expect(VesselViewSchema.safeParse(view).success).toBe(true);
  }
}

/** Runs a mixed generated/guided sequence and checks every engine invariant after each step. */
function runAndCheck(experience: Experience, steps: readonly { guided: boolean; acted: ActedCommand; dt: number }[]) {
  let n = 0;
  const newId = () => `id${++n}`;
  let state = initialState(experience, newId);
  let now = 0;
  let cmd = 0;
  const stats = { accepted: 0, rejected: 0 };
  for (const step of steps) {
    now += step.dt;
    const id = cmdId(++cmd);
    const scripted = step.guided ? scriptedNext(state, id) : null;
    const { actor, command } = scripted ?? step.acted;
    const before = structuredClone(state);
    const result = reduce(state, command as Command, actor, { now, newId });
    if (result.ok) {
      stats.accepted++;
      expect(result.state.revision).toBe(before.revision + 1);
      const problem = activeVesselProblem(result.state);
      expect(problem).toBeNull();
      checkProjections(result.state);
      state = result.state;
    } else {
      stats.rejected++;
      expect(state).toEqual(before);
    }
  }
  return stats;
}

const stepArb = fc.record({
  guided: fc.boolean(),
  acted: roleValidActedCommandArb,
  dt: fc.constantFrom(0, 500, 4000),
});

// ---------------------------------------------------------------------------------------------

describe("Property 5: Two experiences run unchanged", () => {
  it("Property 5: all fixtures, including the mutated one, pass validateExperience", () => {
    for (const exp of fixturesUnderTest) {
      const r = validateExperience(exp);
      expect(r.errors, `${exp.id}: ${JSON.stringify(r.errors)}`).toEqual([]);
      expect(r.ok).toBe(true);
    }
  });

  it("Property 5: the mutated fixture differs structurally from its base", () => {
    expect(mutatedFixture.id).not.toBe(branchingFixture.id);
    expect(mutatedFixture.scenes.length).toBe(branchingFixture.scenes.length + 1);
    expect(mutatedFixture.scenes[0]!.compatibleRoles).not.toEqual(branchingFixture.scenes[0]!.compatibleRoles);
    expect(collectIds(mutatedFixture).has(mutatedFixture.startNodeId)).toBe(true);
  });

  it("Property 5: engine invariants hold for every fixture over generated role-valid sequences", () => {
    const totals = { accepted: 0, rejected: 0 };
    fc.assert(
      fc.property(experienceArb, fc.array(stepArb, { maxLength: 40 }), (experience, steps) => {
        const s = runAndCheck(experience, steps);
        totals.accepted += s.accepted;
        totals.rejected += s.rejected;
      }),
      { numRuns: 100 },
    );
    // Not vacuous: both outcomes were exercised.
    expect(totals.accepted).toBeGreaterThan(0);
    expect(totals.rejected).toBeGreaterThan(0);
  });

  for (const experience of fixturesUnderTest) {
    it(`Property 5: ${experience.id} can be played to ended by a scripted valid path`, () => {
      let n = 0;
      const newId = () => `id${++n}`;
      let state = initialState(experience, newId);
      let now = 0;
      for (let i = 1; i <= 50 && state.phase !== "ended"; i++) {
        const next = scriptedNext(state, cmdId(i));
        expect(next, `${experience.id}: script stuck at node ${state.spirit.currentNodeId}`).not.toBeNull();
        const before = state.revision;
        const r = reduce(state, next!.command, next!.actor, { now: (now += 100), newId });
        expect(r.ok, `${experience.id}: ${JSON.stringify(next)} -> ${JSON.stringify(r)}`).toBe(true);
        if (!r.ok) return;
        expect(r.state.revision).toBe(before + 1);
        expect(activeVesselProblem(r.state)).toBeNull();
        checkProjections(r.state);
        state = r.state;
      }
      expect(state.phase).toBe("ended");
      // Every puzzle reachable on the path was solved with the fixture's own answers.
      expect(state.solvedPuzzleIds.length).toBeGreaterThan(0);
    });
  }

  it("Property 5: renamed and rotated variants of the branching fixture validate and reach ended", () => {
    fc.assert(
      fc.property(fc.constantFrom("a-", "zz_", "x9-"), fc.integer({ min: 0, max: 2 }), (prefix, shift) => {
        const exp = mutate(branchingFixture, prefix, shift);
        expect(validateExperience(exp).ok).toBe(true);
        let n = 0;
        const newId = () => `id${++n}`;
        let state = initialState(exp, newId);
        for (let i = 1; i <= 50 && state.phase !== "ended"; i++) {
          const next = scriptedNext(state, cmdId(i));
          expect(next).not.toBeNull();
          const r = reduce(state, next!.command, next!.actor, { now: i * 100, newId });
          expect(r.ok).toBe(true);
          if (!r.ok) return;
          state = r.state;
        }
        expect(state.phase).toBe("ended");
      }),
      { numRuns: 100 },
    );
  });
});
