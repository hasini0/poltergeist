import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { VESSEL_IDS, fixtureArb } from "../../__fixtures__/arbitraries.ts";
import type { Actor, Command } from "../../protocol/commands.ts";
import type { DomainEvent } from "../../protocol/events.ts";
import type { SessionState } from "../../schema/sessionState.ts";
import type { Vessel, VesselRole } from "../../schema/vessel.ts";
import { createSessionState } from "../createSessionState.ts";
import { reduce } from "../reduce.ts";

// Feature: soul-engine, Property 8: Recover-or-pause on active disconnect
// **Validates: Requirements 15.5**
// Also covers 15.1, 15.2, 15.3, 15.4 (reconnect cancel, stale/early/repeated graceExpired).

const HOST: Actor = { kind: "host" };
const SYS: Actor = { kind: "system" };
const ROLES: VesselRole[] = ["portrait", "detector", "radio"];

let cmdN = 0;
const cmd = (type: string, extra: Record<string, unknown> = {}): Command =>
  ({ type, commandId: `prop-cmd-${++cmdN}-xxxxxxxx`, ...extra }) as Command;

const mkCtx = (now: number) => {
  let n = 0;
  return { now, newId: () => `id${++n}` };
};

type Spec = { vesselId: string; seq: number; role: VesselRole | null; connected: boolean; severed: boolean };

const specsArb: fc.Arbitrary<Spec[]> = fc
  .subarray([...VESSEL_IDS], { minLength: 1 })
  .chain((ids) =>
    fc.tuple(
      ...ids.map((vesselId) =>
        fc
          .record({
            seq: fc.integer({ min: 0, max: 2 }), // duplicates exercise the vesselId tiebreak
            role: fc.constantFrom<VesselRole | null>(...ROLES, null),
            connected: fc.boolean(),
            severed: fc.boolean(),
          })
          // a severed vessel is never connected
          .map((r): Spec => ({ vesselId, ...r, connected: r.severed ? false : r.connected })),
      ),
    ),
  );

const toVessel = (s: Spec): Vessel => ({
  vesselId: s.vesselId,
  seq: s.seq,
  role: s.role,
  virtual: false,
  connected: s.connected,
  severed: s.severed,
  preferences: { intensityOverride: "default", reducedMotion: false, captions: true, sound: true },
});

const rolesOf = (state: SessionState): readonly VesselRole[] =>
  state.experience.scenes.find((s) => s.id === state.spirit.currentSceneId)!.compatibleRoles;

/** Independent oracle for the Fallback_Order head (role-pref index, then seq, then vesselId). */
function expectedHead(state: SessionState, exclude: string | null): string | null {
  const roles = rolesOf(state);
  const cands = state.vessels.filter(
    (v) => v.vesselId !== exclude && v.connected && !v.severed && v.role !== null && roles.includes(v.role),
  );
  let best: Vessel | null = null;
  for (const v of cands) {
    if (best === null) {
      best = v;
      continue;
    }
    const a = [roles.indexOf(v.role!), v.seq] as const;
    const b = [roles.indexOf(best.role!), best.seq] as const;
    if (
      a[0] < b[0] ||
      (a[0] === b[0] && (a[1] < b[1] || (a[1] === b[1] && v.vesselId < best.vesselId)))
    ) {
      best = v;
    }
  }
  return best === null ? null : best.vesselId;
}

const progress = (s: SessionState) => ({
  scene: s.spirit.currentSceneId,
  node: s.spirit.currentNodeId,
  memory: s.spirit.memory,
  clues: s.spirit.unlockedClueIds,
  folklore: s.spirit.unlockedFolkloreIds,
  solved: s.solvedPuzzleIds,
});

const eventTypes = (events: readonly DomainEvent[] | readonly { type: string }[]) => events.map((e) => e.type);

type Running = { state: SessionState; active: string; t0: number };

/** Builds a running session whose active vessel is the oracle's head, or null if none can start. */
function startRunning(experience: Parameters<typeof createSessionState>[0], specs: Spec[], t0: number): Running | null {
  const base = createSessionState(experience, { sessionId: "s1", graceMs: 3000 }, mkCtx(0));
  const seeded: SessionState = { ...base, vessels: specs.map(toVessel), nextSeq: 3 };
  const started = reduce(seeded, cmd("start"), HOST, mkCtx(t0));
  if (!started.ok) return null;
  const active = started.state.spirit.activeVesselId;
  if (active === null) return null;
  return { state: started.state, active, t0 };
}

const lossArb = fc.constantFrom<"disconnect" | "sever">("disconnect", "sever");

function lose(run: Running, how: "disconnect" | "sever", at: number) {
  const command =
    how === "disconnect"
      ? cmd("vesselDisconnected", { vesselId: run.active, cause: "network" })
      : cmd("severVessel", { vesselId: run.active });
  return reduce(run.state, command, how === "disconnect" ? SYS : HOST, mkCtx(at));
}

const scenarioArb = fc.record({
  experience: fixtureArb,
  specs: specsArb,
  t0: fc.integer({ min: 0, max: 100_000 }),
  how: lossArb,
  extra: fc.integer({ min: 0, max: 20_000 }),
});

describe("Property 8: recover-or-pause on active disconnect", () => {
  it("graceExpired after losing the active vessel recovers to the Fallback_Order head or pauses, never both", () => {
    const seen = { recovered: 0, paused: 0 };
    fc.assert(
      fc.property(scenarioArb, ({ experience, specs, t0, how, extra }) => {
        const run = startRunning(experience, specs, t0);
        fc.pre(run !== null);
        const lostAt = t0 + 10;
        const lostRes = lose(run!, how, lostAt);
        expect(lostRes.ok).toBe(true);
        if (!lostRes.ok) return;
        const lost = lostRes.state;
        expect(lost.spirit.lifecycle).toBe("recovering");
        expect(lost.pendingRecovery?.vesselId).toBe(run!.active);

        const deadline = lost.pendingRecovery!.graceDeadline;
        const res = reduce(lost, cmd("graceExpired", { vesselId: run!.active }), SYS, mkCtx(deadline + extra));
        expect(res.ok).toBe(true);
        if (!res.ok) return;
        const after = res.state;
        const head = expectedHead(lost, run!.active);
        const types = eventTypes(res.events);

        expect(after.revision).toBe(lost.revision + 1);
        expect(after.pendingRecovery).toBeNull();
        expect(after.spirit.currentSceneId).toBe(lost.spirit.currentSceneId);
        expect(after.spirit.currentNodeId).toBe(lost.spirit.currentNodeId);
        expect(after.spirit.unlockedClueIds).toEqual(lost.spirit.unlockedClueIds);
        expect(after.solvedPuzzleIds).toEqual(lost.solvedPuzzleIds);

        const recoveredEvents = res.events.filter((e) => e.type === "spiritRecovered");
        const pausedEvents = res.events.filter((e) => e.type === "sessionPaused");
        // never both
        expect(recoveredEvents.length + pausedEvents.length).toBe(1);

        if (head !== null) {
          seen.recovered++;
          expect(after.phase).toBe("running");
          expect(after.pauseReason).toBeNull();
          expect(after.spirit.lifecycle).toBe("manifested");
          expect(after.spirit.activeVesselId).toBe(head);
          expect(recoveredEvents).toHaveLength(1);
          expect(recoveredEvents[0]).toMatchObject({
            type: "spiritRecovered",
            fromVesselId: run!.active,
            toVesselId: head,
          });
          expect(types).not.toContain("sessionPaused");
          // identity and prior memory preserved; one recovery entry appended
          expect(after.spirit.id).toBe(lost.spirit.id);
          expect(after.spirit.name).toBe(lost.spirit.name);
          expect(after.spirit.memory.nicknames).toEqual(lost.spirit.memory.nicknames);
          expect(after.spirit.unlockedFolkloreIds).toEqual(lost.spirit.unlockedFolkloreIds);
        } else {
          seen.paused++;
          expect(after.phase).toBe("paused");
          expect(after.pauseReason).toBe("noCompatibleVessel");
          expect(after.spirit.lifecycle).toBe("paused");
          expect(after.spirit.activeVesselId).toBeNull();
          expect(pausedEvents).toHaveLength(1);
          expect(pausedEvents[0]).toMatchObject({ type: "sessionPaused", reason: "noCompatibleVessel" });
          expect(types).not.toContain("spiritRecovered");
          expect(progress(after)).toEqual(progress(lost));
        }

        // never a dead vessel as active
        const id = after.spirit.activeVesselId;
        if (id !== null) {
          const v = after.vessels.find((x) => x.vesselId === id)!;
          expect(v.connected && !v.severed).toBe(true);
          expect(v.role !== null && rolesOf(after).includes(v.role)).toBe(true);
          expect(id).not.toBe(run!.active);
        }
      }),
      { numRuns: 100 },
    );
    expect(seen.recovered).toBeGreaterThan(0);
    expect(seen.paused).toBeGreaterThan(0);
  });

  it("after a pause, a vesselConnected/assignRole that makes a compatible vessel available auto-resumes with identical progress", () => {
    const seen = { resumed: 0 };
    fc.assert(
      fc.property(
        scenarioArb,
        fc.nat(),
        fc.nat(),
        ({ experience, specs, t0, how, extra }, pick, rolePick) => {
          const run = startRunning(experience, specs, t0);
          fc.pre(run !== null);
          const lostRes = lose(run!, how, t0 + 10);
          if (!lostRes.ok) return;
          const lost = lostRes.state;
          const gr = reduce(
            lost,
            cmd("graceExpired", { vesselId: run!.active }),
            SYS,
            mkCtx(lost.pendingRecovery!.graceDeadline + extra),
          );
          if (!gr.ok) return;
          const paused = gr.state;
          fc.pre(paused.phase === "paused");
          const roles = rolesOf(paused);

          type Action = { command: Command; actor: Actor; apply: (vs: Vessel[]) => Vessel[] };
          const actions: Action[] = [];
          for (const v of paused.vessels) {
            if (!v.severed && !v.connected && v.role !== null && roles.includes(v.role)) {
              actions.push({
                command: cmd("vesselConnected", { vesselId: v.vesselId }),
                actor: SYS,
                apply: (vs) => vs.map((x) => (x.vesselId === v.vesselId ? { ...x, connected: true } : x)),
              });
            }
            if (!v.severed && v.connected) {
              const role = roles[rolePick % roles.length]!;
              actions.push({
                command: cmd("assignRole", { vesselId: v.vesselId, role }),
                actor: HOST,
                apply: (vs) => vs.map((x) => (x.vesselId === v.vesselId ? { ...x, role } : x)),
              });
            }
          }
          fc.pre(actions.length > 0);
          const action = actions[pick % actions.length]!;
          const res = reduce(paused, action.command, action.actor, mkCtx(lost.pendingRecovery!.graceDeadline + extra + 5));
          expect(res.ok).toBe(true);
          if (!res.ok) return;
          const after = res.state;
          const expectedState = { ...paused, vessels: action.apply(paused.vessels) };
          const head = expectedHead(expectedState, null);
          expect(head).not.toBeNull();
          seen.resumed++;

          expect(after.phase).toBe("running");
          expect(after.pauseReason).toBeNull();
          expect(after.spirit.lifecycle).toBe("manifested");
          expect(after.spirit.activeVesselId).toBe(head);
          expect(eventTypes(res.events)).toContain("sessionResumed");
          // identical progress; memory only gains the recovery entry
          const { memory: _m1, ...p1 } = progress(paused);
          const { memory: _m2, ...p2 } = progress(after);
          expect(p2).toEqual(p1);
          expect(after.spirit.memory.nicknames).toEqual(paused.spirit.memory.nicknames);
          expect(after.spirit.memory.discoveredClueIds).toEqual(paused.spirit.memory.discoveredClueIds);
          expect(after.spirit.memory.entries.slice(0, paused.spirit.memory.entries.length)).toEqual(
            paused.spirit.memory.entries,
          );
        },
      ),
      { numRuns: 100 },
    );
    expect(seen.resumed).toBeGreaterThan(0);
  });

  it("reconnecting the lost vessel before graceExpired cancels recovery", () => {
    let cancelled = 0;
    fc.assert(
      fc.property(fc.record({ experience: fixtureArb, specs: specsArb, t0: fc.integer({ min: 0, max: 100_000 }) }), ({ experience, specs, t0 }) => {
        const run = startRunning(experience, specs, t0);
        fc.pre(run !== null);
        const lostRes = lose(run!, "disconnect", t0 + 10);
        expect(lostRes.ok).toBe(true);
        if (!lostRes.ok) return;
        const lost = lostRes.state;
        const deadline = lost.pendingRecovery!.graceDeadline;
        const back = reduce(lost, cmd("vesselConnected", { vesselId: run!.active }), SYS, mkCtx(t0 + 20));
        expect(back.ok).toBe(true);
        if (!back.ok) return;
        cancelled++;
        expect(back.state.pendingRecovery).toBeNull();
        expect(back.state.phase).toBe("running");
        expect(back.state.spirit.lifecycle).toBe("manifested");
        expect(back.state.spirit.activeVesselId).toBe(run!.active);
        expect(back.state.vessels.find((v) => v.vesselId === run!.active)!.connected).toBe(true);
        const { memory: _a, ...pa } = progress(lost);
        const { memory: _b, ...pb } = progress(back.state);
        expect(pb).toEqual(pa);

        // The timer that was already scheduled now fires: harmless, rejected, state unchanged.
        const late = reduce(back.state, cmd("graceExpired", { vesselId: run!.active }), SYS, mkCtx(deadline + 1000));
        expect(late.ok).toBe(false);
      }),
      { numRuns: 100 },
    );
    expect(cancelled).toBeGreaterThan(0);
  });

  it("early, stale, wrong-vessel and repeated graceExpired are rejected and leave state unchanged", () => {
    fc.assert(
      fc.property(scenarioArb, fc.integer({ min: 1, max: 3000 }), ({ experience, specs, t0, how, extra }, early) => {
        const run = startRunning(experience, specs, t0);
        fc.pre(run !== null);

        // stale: nothing pending at all
        const snapshot0 = structuredClone(run!.state);
        const none = reduce(run!.state, cmd("graceExpired", { vesselId: run!.active }), SYS, mkCtx(t0 + 1_000_000));
        expect(none.ok).toBe(false);
        expect(run!.state).toEqual(snapshot0);

        const lostRes = lose(run!, how, t0 + 10);
        expect(lostRes.ok).toBe(true);
        if (!lostRes.ok) return;
        const lost = lostRes.state;
        const before = structuredClone(lost);
        const deadline = lost.pendingRecovery!.graceDeadline;

        // early: strictly before the deadline
        const earlyRes = reduce(lost, cmd("graceExpired", { vesselId: run!.active }), SYS, mkCtx(deadline - early));
        expect(earlyRes.ok).toBe(false);
        expect(lost).toEqual(before);

        // wrong vessel
        const other = VESSEL_IDS.find((id) => id !== run!.active)!;
        const wrong = reduce(lost, cmd("graceExpired", { vesselId: other }), SYS, mkCtx(deadline + extra));
        expect(wrong.ok).toBe(false);
        expect(lost).toEqual(before);

        // on time: accepted once, then every repeat is rejected with state unchanged
        const first = reduce(lost, cmd("graceExpired", { vesselId: run!.active }), SYS, mkCtx(deadline + extra));
        expect(first.ok).toBe(true);
        if (!first.ok) return;
        const afterFirst = structuredClone(first.state);
        const again = reduce(first.state, cmd("graceExpired", { vesselId: run!.active }), SYS, mkCtx(deadline + extra + 1));
        expect(again.ok).toBe(false);
        expect(first.state).toEqual(afterFirst);
      }),
      { numRuns: 100 },
    );
  });
});
