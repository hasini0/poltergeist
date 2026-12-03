import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type ActedCommand, fixtureArb, roleValidActedCommandArb } from "../../__fixtures__/arbitraries.ts";
import type { Actor, Command } from "../../protocol/commands.ts";
import type { Mood, Outcome, SpiritState } from "../../schema/spirit.ts";
import type { SessionState } from "../../schema/sessionState.ts";
import type { Vessel, VesselRole } from "../../schema/vessel.ts";
import { compatibleRolesOfScene, isCompatible } from "../recovery.ts";
import { createSessionState } from "../createSessionState.ts";
import { MEMORY_MAX_ENTRIES } from "../memory.ts";
import { applyMoodTable } from "../moodTable.ts";
import { reduce } from "../reduce.ts";

// Feature: soul-engine, Property 7: Memory preserved across migration
// (also covers recovery and pause/resume, as in Property 9)
// **Validates: Requirements 13.6, 15.6**

const POOL = ["v-a", "v-b", "v-c", "v-d"] as const;
const HOST: Actor = { kind: "host" };
const SYSTEM: Actor = { kind: "system" };

/** 2 to 4 connected vessels whose roles are drawn from the start scene's compatible roles. */
const vesselsArb = (roles: readonly VesselRole[]): fc.Arbitrary<Vessel[]> =>
  fc
    .subarray([...POOL], { minLength: 2, maxLength: 4 })
    .chain((ids) =>
      fc.tuple(
        ...ids.map((vesselId, seq) =>
          fc.constantFrom(...roles).map(
            (role): Vessel => ({
              vesselId,
              seq,
              role,
              virtual: false,
              connected: true,
              severed: false,
              preferences: { intensityOverride: "default", reducedMotion: false, captions: true, sound: true },
            }),
          ),
        ),
      ),
    );

const heavyCommandArb: fc.Arbitrary<ActedCommand> = fc.oneof(
  { weight: 3, arbitrary: roleValidActedCommandArb },
  {
    weight: 3,
    arbitrary: fc
      .constantFrom(...POOL.slice(0, 3))
      .map((vesselId): ActedCommand => ({
        actor: { kind: "vessel", vesselId },
        command: { type: "interact", commandId: "placeholder-id", kind: "greet" },
      })),
  },
  {
    weight: 2,
    arbitrary: fc.constantFrom(...POOL.slice(0, 3)).map((vesselId): ActedCommand => ({
      actor: { kind: "vessel", vesselId },
      command: { type: "setNickname", commandId: "placeholder-id", nickname: `nick ${vesselId}` },
    })),
  },
  {
    weight: 1,
    arbitrary: fc.constantFrom(...POOL).map((targetVesselId): ActedCommand => ({
      actor: HOST,
      command: { type: "migrate", commandId: "placeholder-id", targetVesselId },
    })),
  },
);

const stepArb = fc.tuple(
  fc.oneof({ weight: 2, arbitrary: roleValidActedCommandArb }, { weight: 3, arbitrary: heavyCommandArb }),
  fc.constantFrom(0, 500, 4000),
);

/** Mostly interactions (each appends a memory entry) with occasional nicknames, migrations and noise. */
const longStepArb = fc.tuple(
  fc.oneof(
    { weight: 12, arbitrary: heavyCommandArb.filter((a) => a.command.type === "interact") },
    { weight: 2, arbitrary: heavyCommandArb.filter((a) => a.command.type === "setNickname") },
    { weight: 1, arbitrary: heavyCommandArb.filter((a) => a.command.type === "migrate") },
    { weight: 1, arbitrary: roleValidActedCommandArb },
  ),
  fc.constantFrom(0, 500, 4000),
);

const scenarioArb = (maxSteps: number, minSteps = 0, step = stepArb) =>
  fixtureArb.chain((experience) =>
    fc.tuple(
      fc.constant(experience),
      vesselsArb(compatibleRolesOfScene(experience, experience.scenes[0]!.id)),
      fc.array(step, { minLength: minSteps, maxLength: maxSteps }),
    ),
  );

/** Fresh unique valid command ids so duplicates never matter; generated ids are replaced. */
function makeRunner() {
  let n = 0;
  const newId = () => `id${++n}`;
  const cid = () => `cmd-${String(++n).padStart(8, "0")}`;
  return { newId, cid };
}

function initial(experience: SessionState["experience"], vessels: Vessel[], newId: () => string): SessionState {
  return {
    ...createSessionState(experience, { sessionId: "s1" }, { now: 0, newId }),
    vessels,
    nextSeq: vessels.length,
  };
}

/** Entries are evicted oldest first: the surviving old entries must be a suffix of prev, kept in order as a prefix of next. */
function assertMemoryOrderedPrefix(prev: SpiritState, next: SpiritState, label: string): void {
  const pe = prev.memory.entries.map((e) => JSON.stringify(e));
  const ne = next.memory.entries.map((e) => JSON.stringify(e));
  if (ne.length > MEMORY_MAX_ENTRIES) throw new Error(`${label}: memory length ${ne.length} exceeds ${MEMORY_MAX_ENTRIES}`);
  let ok = false;
  // d = number of oldest entries evicted. With no eviction (<200 entries) d must be 0.
  const maxD = ne.length < MEMORY_MAX_ENTRIES ? 0 : pe.length;
  for (let d = 0; d <= maxD && !ok; d++) {
    const kept = pe.slice(d);
    if (kept.length <= ne.length && kept.every((e, i) => e === ne[i])) ok = true;
  }
  if (!ok) throw new Error(`${label}: previous memory entries are not an ordered prefix (after oldest-first eviction)`);
}

function assertIdentityPreserved(prev: SessionState, next: SessionState, label: string): void {
  const a = prev.spirit;
  const b = next.spirit;
  expect(b.id, `${label}: spirit id`).toBe(a.id);
  expect(b.name, `${label}: name`).toBe(a.name);
  expect(b.memory.nicknames, `${label}: nicknames`).toEqual(a.memory.nicknames);
  expect(b.memory.discoveredClueIds, `${label}: discovered clues`).toEqual(a.memory.discoveredClueIds);
  expect(b.unlockedClueIds, `${label}: unlocked clues`).toEqual(a.unlockedClueIds);
  expect(b.unlockedFolkloreIds, `${label}: folklore`).toEqual(a.unlockedFolkloreIds);
  expect(b.currentSceneId, `${label}: scene`).toBe(a.currentSceneId);
  expect(b.currentNodeId, `${label}: node`).toBe(a.currentNodeId);
  expect(next.solvedPuzzleIds, `${label}: solved puzzles`).toEqual(prev.solvedPuzzleIds);
  assertMemoryOrderedPrefix(a, b, label);
}

/** Mood, energy and trust change only through the mood table, applying `outcomes` in order. */
function assertMoodViaTable(prev: SpiritState, next: SpiritState, outcomes: Outcome[], label: string): void {
  let cur: { mood: Mood; energy: number; trust: number } = {
    mood: prev.mood,
    energy: prev.energy,
    trust: prev.trust,
  };
  for (const o of outcomes) cur = applyMoodTable(cur, o);
  expect({ mood: next.mood, energy: next.energy, trust: next.trust }, `${label}: mood table`).toEqual(cur);
}

const isActiveOk = (s: SessionState): boolean => {
  const v = s.vessels.find((x) => x.vesselId === s.spirit.activeVesselId);
  return (
    v !== undefined &&
    isCompatible(v, compatibleRolesOfScene(s.experience, s.spirit.currentSceneId))
  );
};

const connectedCompatible = (s: SessionState): Vessel[] => {
  const roles = compatibleRolesOfScene(s.experience, s.spirit.currentSceneId);
  return s.vessels.filter((v) => isCompatible(v, roles));
};

const seen = { migrate: 0, recover: 0, recoverPaused: 0, pauseResume: 0, resumeRecovered: 0, evicted: 0, states: 0 };

/** Runs a generated session, calling `visit` on every reachable state (after the accepted step). */
function walk(
  [experience, vessels, steps]: [SessionState["experience"], Vessel[], [ActedCommand, number][]],
  visit: (prev: SessionState, next: SessionState, now: number, cid: () => string, newId: () => string) => void,
  actAsActive = false,
): void {
  const { newId, cid } = makeRunner();
  let state = initial(experience, vessels, newId);
  let now = 0;
  const first: [ActedCommand, number] = [
    { actor: HOST, command: { type: "start", commandId: cid() } },
    0,
  ];
  for (const [acted, dt] of [first, ...steps]) {
    now += dt;
    const command = { ...acted.command, commandId: cid() } as Command;
    if (command.type === "reset") continue; // reset legitimately clears memory
    // Long runs: vessel commands are issued by the current active vessel so they get accepted.
    const active = state.spirit.activeVesselId;
    const actor: Actor =
      actAsActive && acted.actor.kind === "vessel" && active !== null
        ? { kind: "vessel", vesselId: active }
        : acted.actor;
    const result = reduce(state, "vesselId" in command && actor.kind === "vessel" ? ({ ...command, vesselId: actor.vesselId } as Command) : command, actor, { now, newId });
    if (!result.ok) continue;
    const prev = state;
    state = result.state;
    visit(prev, state, now, cid, newId);
  }
}

describe("Property 7: memory preserved across migration, recovery and pause/resume", () => {
  it("preserves identity, clues, scene/node, puzzles and ordered memory; mood changes only via the mood table", () => {
    fc.assert(
      fc.property(scenarioArb(60), (scenario) => {
        walk(scenario, (_prev, state, now, cid, newId) => {
          seen.states++;
          if (state.phase !== "running" || state.pendingRecovery !== null) return;
          const ctx = (t: number) => ({ now: t, newId });

          // 1. Host migrate to every compatible target other than the active vessel.
          for (const target of connectedCompatible(state)) {
            if (target.vesselId === state.spirit.activeVesselId) continue;
            const r = reduce(state, { type: "migrate", commandId: cid(), targetVesselId: target.vesselId }, HOST, ctx(now));
            if (!r.ok) continue;
            seen.migrate++;
            assertIdentityPreserved(state, r.state, "migrate");
            assertMoodViaTable(state.spirit, r.state.spirit, [], "migrate");
            expect(r.state.spirit.activeVesselId, "migrate: active vessel").toBe(target.vesselId);
            expect(isActiveOk(r.state), "migrate: active is compatible and connected").toBe(true);
            if (state.spirit.memory.entries.length === MEMORY_MAX_ENTRIES) seen.evicted++;
          }

          // 2. Active vessel lost, then graceExpired by the system actor.
          const lost = state.spirit.activeVesselId;
          if (lost !== null) {
            const d = reduce(
              state,
              { type: "vesselDisconnected", commandId: cid(), vesselId: lost, cause: "network" },
              SYSTEM,
              ctx(now),
            );
            if (d.ok && d.state.pendingRecovery !== null) {
              assertIdentityPreserved(state, d.state, "vesselDisconnected");
              assertMoodViaTable(state.spirit, d.state.spirit, ["vesselLost"], "vesselDisconnected");
              const t = d.state.pendingRecovery.graceDeadline;
              const g = reduce(d.state, { type: "graceExpired", commandId: cid(), vesselId: lost }, SYSTEM, ctx(t));
              expect(g.ok, "graceExpired at the deadline is accepted").toBe(true);
              if (g.ok) {
                assertIdentityPreserved(state, g.state, "recovery");
                if (g.state.phase === "running") {
                  seen.recover++;
                  assertMoodViaTable(state.spirit, g.state.spirit, ["vesselLost", "recovered"], "recovery");
                  expect(g.state.spirit.activeVesselId, "recovery: new active vessel").not.toBe(lost);
                  expect(isActiveOk(g.state), "recovery: active is compatible and connected").toBe(true);
                } else {
                  seen.recoverPaused++;
                  assertMoodViaTable(state.spirit, g.state.spirit, ["vesselLost"], "recovery paused");
                  expect(g.state.phase).toBe("paused");
                  expect(g.state.spirit.activeVesselId, "paused: no active vessel").toBeNull();
                  expect(connectedCompatible(g.state).length, "paused only when nobody is compatible").toBe(0);
                }
              }
            }
          }

          // 3. Host pause, then resume (also with the active vessel lost during the pause).
          const p = reduce(state, { type: "pause", commandId: cid() }, HOST, ctx(now));
          if (p.ok) {
            assertIdentityPreserved(state, p.state, "pause");
            assertMoodViaTable(state.spirit, p.state.spirit, [], "pause");
            const act = p.state.spirit.activeVesselId;
            expect(act === null || act === state.spirit.activeVesselId, "pause: active kept or null").toBe(true);
            const losePaused =
              act !== null
                ? reduce(p.state, { type: "vesselDisconnected", commandId: cid(), vesselId: act, cause: "deliberate" }, SYSTEM, ctx(now))
                : null;
            for (const variant of [p.state, ...(losePaused?.ok ? [losePaused.state] : [])]) {
              const resumeActive = variant.spirit.activeVesselId;
              const rr = reduce(variant, { type: "resume", commandId: cid() }, HOST, ctx(now + 1));
              if (!rr.ok) continue;
              seen.pauseResume++;
              assertIdentityPreserved(state, rr.state, "resume");
              if (rr.state.phase === "running") {
                const recovered = rr.state.spirit.activeVesselId !== resumeActive;
                if (recovered) seen.resumeRecovered++;
                assertMoodViaTable(state.spirit, rr.state.spirit, recovered ? ["recovered"] : [], "resume");
                expect(isActiveOk(rr.state), "resume: active is compatible and connected").toBe(true);
              } else {
                assertMoodViaTable(state.spirit, rr.state.spirit, [], "resume stays paused");
                expect(rr.state.spirit.activeVesselId, "paused: no active vessel").toBeNull();
              }
            }
          }
        });
      }),
      { numRuns: 100 },
    );
    expect(seen.states).toBeGreaterThan(0);
    expect(seen.migrate, "migrations were exercised").toBeGreaterThan(0);
    expect(seen.recover, "recoveries were exercised").toBeGreaterThan(0);
    expect(seen.pauseResume, "pause/resume was exercised").toBeGreaterThan(0);
  });

  it("memory never exceeds 200 entries; nicknames and discovered clues are never evicted over long sequences", () => {
    let reached200 = 0;
    fc.assert(
      fc.property(scenarioArb(500, 300, longStepArb), (scenario) => {
        let prevSpirit: SpiritState | null = null;
        walk(scenario, (_prev, state) => {
          const s = state.spirit;
          expect(s.memory.entries.length).toBeLessThanOrEqual(MEMORY_MAX_ENTRIES);
          if (s.memory.entries.length === MEMORY_MAX_ENTRIES) reached200++;
          if (prevSpirit !== null) {
            for (const [id] of Object.entries(prevSpirit.memory.nicknames)) {
              expect(s.memory.nicknames, `nickname for ${id} kept`).toHaveProperty(id);
            }
            for (const c of prevSpirit.memory.discoveredClueIds) {
              expect(s.memory.discoveredClueIds, `clue ${c} kept`).toContain(c);
            }
            assertMemoryOrderedPrefix(prevSpirit, s, "step");
          }
          prevSpirit = s;
        }, true);
      }),
      { numRuns: 100 },
    );
    expect(reached200, "long sequences must actually fill the memory cap").toBeGreaterThan(0);
  }, 60_000);
});
