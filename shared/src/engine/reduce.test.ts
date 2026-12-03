import { describe, expect, it } from "vitest";
import { branchingFixture, linearFixture } from "../__fixtures__/experiences.ts";
import type { Actor, Command } from "../protocol/commands.ts";
import type { Experience } from "../schema/experience.ts";
import type { SessionState } from "../schema/sessionState.ts";
import type { Vessel } from "../schema/vessel.ts";
import { createSessionState } from "./createSessionState.ts";
import type { Ctx } from "./ctx.ts";
import { resolveDialogue, selectVariant } from "./dialogue.ts";
import { emptyMemory, setNicknameInMemory } from "./memory.ts";
import { reduce } from "./reduce.ts";
import { stampEvents } from "./stampEvents.ts";

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

const mkCtx = (): Ctx => {
  let n = 0;
  return { now: 1000, newId: () => `id${++n}` };
};
const HOST: Actor = { kind: "host" };
const as = (vesselId: string): Actor => ({ kind: "vessel", vesselId });
let cmdN = 0;
const cmd = <T extends Command["type"]>(type: T, extra: Record<string, unknown> = {}): Command =>
  ({ type, commandId: `cmd-${String(++cmdN).padStart(8, "0")}`, ...extra }) as Command;

const vessel = (id: string, seq: number, role: Vessel["role"], over: Partial<Vessel> = {}): Vessel => ({
  vesselId: id,
  seq,
  role,
  virtual: false,
  connected: true,
  severed: false,
  preferences: { intensityOverride: "default", reducedMotion: false, captions: true, sound: true },
  ...over,
});

const base = (exp: Experience = linearFixture, vessels: Vessel[] = []): SessionState =>
  deepFreeze({
    ...createSessionState(exp, { sessionId: "s1" }, mkCtx()),
    vessels,
    nextSeq: vessels.length,
  });

const ok = (r: ReturnType<typeof reduce>) => {
  if (!r.ok) throw new Error(`rejected: ${r.error.code} ${r.error.message}`);
  return r;
};

describe("reduce core", () => {
  it("rejects wrong actor kinds with forbidden", () => {
    const s = base(linearFixture, [vessel("a", 0, "portrait")]);
    for (const [c, actor] of [
      [cmd("start"), as("a")],
      [cmd("setNickname", { nickname: "x" }), HOST],
      [cmd("pause"), { kind: "system" } as Actor],
      [cmd("graceExpired", { vesselId: "a" }), HOST],
    ] as const) {
      const r = reduce(s, c, actor, mkCtx());
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("forbidden");
    }
  });

  it("rejects a vessel acting for another vessel", () => {
    const s = base(linearFixture, [vessel("a", 0, "portrait"), vessel("b", 1, "detector")]);
    const r = reduce(s, cmd("setNickname", { nickname: "x", vesselId: "b" }), as("a"), mkCtx());
    expect(r.ok === false && r.error.code).toBe("forbidden");
  });

  it("starts: bumps revision by 1, stamps events, picks fallback vessel", () => {
    const s = base(linearFixture, [vessel("z", 5, "detector"), vessel("a", 1, "portrait")]);
    const r = ok(reduce(s, cmd("start"), HOST, mkCtx()));
    expect(r.state.revision).toBe(1);
    expect(r.state.phase).toBe("running");
    expect(r.state.spirit.lifecycle).toBe("manifested");
    expect(r.state.spirit.activeVesselId).toBe("a"); // portrait is first in scene preference
    expect(r.events.map((e) => e.eventId)).toEqual(["s1:1:0", "s1:1:1", "s1:1:2"]); // third: start node's say
    expect(r.events.every((e) => e.revision === 1)).toBe(true);
    expect(r.state.eventLog).toEqual(r.events);
    expect(s.revision).toBe(0);
  });

  it("start without compatible vessel and double start are rejected, state untouched", () => {
    const s = base(linearFixture, [vessel("r", 0, "radio")]);
    const r = reduce(s, cmd("start"), HOST, mkCtx());
    expect(r.ok === false && r.error.code).toBe("noCompatibleVessel");
    const running = ok(reduce(base(linearFixture, [vessel("a", 0, "portrait")]), cmd("start"), HOST, mkCtx())).state;
    const again = reduce(running, cmd("start"), HOST, mkCtx());
    expect(again.ok === false && again.error.code).toBe("invalidPhase");
  });

  it("pause and resume", () => {
    const s0 = base(linearFixture, [vessel("a", 0, "portrait")]);
    const s1 = ok(reduce(s0, cmd("start"), HOST, mkCtx())).state;
    const s2 = ok(reduce(s1, cmd("pause"), HOST, mkCtx())).state;
    expect([s2.phase, s2.pauseReason, s2.spirit.lifecycle]).toEqual(["paused", "host", "paused"]);
    expect(reduce(s2, cmd("pause"), HOST, mkCtx()).ok).toBe(false);
    const s3 = ok(reduce(s2, cmd("resume"), HOST, mkCtx())).state;
    expect([s3.phase, s3.pauseReason, s3.spirit.lifecycle]).toEqual(["running", null, "manifested"]);
    expect(s3.revision).toBe(3);
  });

  it("resume recovers to another vessel when the active one is gone, else stays paused", () => {
    const s0 = base(linearFixture, [vessel("a", 0, "portrait"), vessel("d", 1, "detector")]);
    const s2 = ok(reduce(ok(reduce(s0, cmd("start"), HOST, mkCtx())).state, cmd("pause"), HOST, mkCtx())).state;
    const gone = deepFreeze({ ...s2, vessels: s2.vessels.map((v) => (v.vesselId === "a" ? { ...v, connected: false } : v)) });
    const r = ok(reduce(gone, cmd("resume"), HOST, mkCtx()));
    expect(r.state.spirit.activeVesselId).toBe("d");
    expect(r.state.phase).toBe("running");
    expect(r.state.spirit.memory.entries.some((e) => e.kind === "recovery")).toBe(true);
    const none = deepFreeze({ ...gone, vessels: gone.vessels.map((v) => ({ ...v, connected: false })) });
    const r2 = ok(reduce(none, cmd("resume"), HOST, mkCtx()));
    expect([r2.state.phase, r2.state.pauseReason]).toEqual(["paused", "noCompatibleVessel"]);
  });

  it("pause during grace clears the dead active vessel; resume recovers and keeps memory", () => {
    const s0 = base(linearFixture, [vessel("a", 0, "portrait"), vessel("d", 1, "detector")]);
    const started = ok(reduce(s0, cmd("start"), HOST, mkCtx())).state;
    const lost = ok(reduce(started, cmd("vesselDisconnected", { vesselId: "a" }), { kind: "system" }, mkCtx())).state;
    expect(lost.pendingRecovery).not.toBeNull();
    const paused = ok(reduce(lost, cmd("pause"), HOST, mkCtx())).state;
    expect([paused.spirit.activeVesselId, paused.pendingRecovery, paused.spirit.lifecycle]).toEqual([null, null, "paused"]);
    expect(paused.spirit.currentSceneId).toBe(lost.spirit.currentSceneId);
    expect(paused.spirit.currentNodeId).toBe(lost.spirit.currentNodeId);
    const r = ok(reduce(paused, cmd("resume"), HOST, mkCtx()));
    expect([r.state.phase, r.state.spirit.activeVesselId]).toEqual(["running", "d"]);
    expect(r.state.spirit.memory.entries.length).toBeGreaterThanOrEqual(paused.spirit.memory.entries.length);
    expect(r.state.spirit.memory.entries.some((e) => e.kind === "recovery")).toBe(true);
  });
  it("pause during grace with no other vessel: resume pauses with noCompatibleVessel, memory preserved", () => {
    const s0 = base(linearFixture, [vessel("a", 0, "portrait")]);
    const started = ok(reduce(s0, cmd("start"), HOST, mkCtx())).state;
    const lost = ok(reduce(started, cmd("severVessel", { vesselId: "a" }), HOST, mkCtx())).state;
    const paused = ok(reduce(lost, cmd("pause"), HOST, mkCtx())).state;
    expect(paused.spirit.activeVesselId).toBeNull();
    const r = ok(reduce(paused, cmd("resume"), HOST, mkCtx()));
    expect([r.state.phase, r.state.pauseReason, r.state.spirit.activeVesselId]).toEqual(["paused", "noCompatibleVessel", null]);
    expect(r.state.spirit.memory).toEqual(paused.spirit.memory);
  });
  it("losing the active vessel while host-paused clears the id; resume recovers", () => {
    const s0 = base(linearFixture, [vessel("a", 0, "portrait"), vessel("d", 1, "detector"), vessel("e", 2, "detector")]);
    const paused = ok(reduce(ok(reduce(s0, cmd("start"), HOST, mkCtx())).state, cmd("pause"), HOST, mkCtx())).state;
    expect(paused.spirit.activeVesselId).toBe("a");
    const dropped = ok(reduce(paused, cmd("vesselDisconnected", { vesselId: "a" }), { kind: "system" }, mkCtx())).state;
    expect([dropped.spirit.activeVesselId, dropped.pendingRecovery]).toEqual([null, null]);
    const severed = ok(reduce(base(linearFixture, s0.vessels), cmd("start"), HOST, mkCtx())).state;
    const sp = ok(reduce(ok(reduce(severed, cmd("pause"), HOST, mkCtx())).state, cmd("severVessel", { vesselId: "a" }), HOST, mkCtx())).state;
    expect(sp.spirit.activeVesselId).toBeNull();
    const r = ok(reduce(sp, cmd("resume"), HOST, mkCtx()));
    expect([r.state.phase, r.state.spirit.activeVesselId]).toEqual(["running", "d"]);
  });
  it("reset keeps vessels, roles, prefs and default intensity; restores spirit", () => {
    const s0 = base(linearFixture, [vessel("a", 0, "portrait")]);
    let s = ok(reduce(s0, cmd("setIntensity", { intensity: "haunted" }), HOST, mkCtx())).state;
    s = ok(reduce(s, cmd("setPreferences", { preferences: { captions: false } }), as("a"), mkCtx())).state;
    s = ok(reduce(s, cmd("setNickname", { nickname: "Ann" }), as("a"), mkCtx())).state;
    s = ok(reduce(s, cmd("start"), HOST, mkCtx())).state;
    const r = ok(reduce(s, cmd("reset"), HOST, mkCtx()));
    expect(r.state.phase).toBe("lobby");
    expect(r.state.spirit.lifecycle).toBe("dormant");
    expect(r.state.spirit.id).toBe(s.spirit.id);
    expect(r.state.spirit.memory).toEqual(emptyMemory());
    expect(r.state.vessels).toEqual(s.vessels);
    expect(r.state.sessionDefaultIntensity).toBe("haunted");
    expect(r.state.revision).toBe(s.revision + 1);
  });

  it("setPreferences merges partially and ignores unknown keys", () => {
    const s = base(linearFixture, [vessel("a", 0, "portrait")]);
    const r = ok(reduce(s, cmd("setPreferences", { preferences: { reducedMotion: true, bogus: 1 } }), as("a"), mkCtx()));
    expect(r.state.vessels[0]?.preferences).toEqual({
      intensityOverride: "default",
      reducedMotion: true,
      captions: true,
      sound: true,
    });
  });

  it("setNickname stores nickname and memory entry; invalid rejected; unknown vessel is an error", () => {
    const s = base(linearFixture, [vessel("a", 0, "portrait")]);
    const r = ok(reduce(s, cmd("setNickname", { nickname: "  Ann  " }), as("a"), mkCtx()));
    expect(r.state.spirit.memory.nicknames).toEqual({ a: "Ann" });
    expect(r.state.spirit.memory.entries.map((e) => e.kind)).toEqual(["nickname"]);
    expect(r.state.spirit.mood).toBe(s.spirit.mood); // dormant: no mood reaction
    const bad = reduce(s, cmd("setNickname", { nickname: "bad\u0000" }), as("a"), mkCtx());
    expect(bad.ok === false && bad.error.code).toBe("invalidNickname");
    const ghost = reduce(s, cmd("setNickname", { nickname: "x" }), as("nobody"), mkCtx());
    expect(ghost.ok === false && ghost.error.code).toBe("invalidTarget");
  });

  it("assignRole: unsupported role, unknown vessel, active-vessel conflict", () => {
    const s0 = base(linearFixture, [vessel("a", 0, "portrait"), vessel("r", 1, null)]);
    expect(ok(reduce(s0, cmd("assignRole", { vesselId: "r", role: "radio" }), HOST, mkCtx())).state.vessels[1]?.role).toBe("radio");
    const portal = reduce(s0, cmd("assignRole", { vesselId: "r", role: "portal" }), HOST, mkCtx());
    expect(portal.ok === false && portal.error.code).toBe("invalidCommand");
    const unknown = reduce(s0, cmd("assignRole", { vesselId: "zz", role: "radio" }), HOST, mkCtx());
    expect(unknown.ok === false && unknown.error.code).toBe("invalidTarget");
    const s1 = ok(reduce(s0, cmd("start"), HOST, mkCtx())).state;
    const conflict = reduce(s1, cmd("assignRole", { vesselId: "a", role: "radio" }), HOST, mkCtx());
    expect(conflict.ok === false && conflict.error.code).toBe("roleConflict");
  });

  it("ended phase rejects everything but reset and system commands", () => {
    const s = deepFreeze({ ...base(linearFixture, [vessel("a", 0, "portrait")]), phase: "ended" as const });
    for (const [c, a] of [[cmd("start"), HOST], [cmd("pause"), HOST], [cmd("setNickname", { nickname: "x" }), as("a")]] as const) {
      const r = reduce(s, c, a, mkCtx());
      expect(r.ok === false && r.error.code).toBe("invalidPhase");
    }
    expect(reduce(s, cmd("reset"), HOST, mkCtx()).ok).toBe(true);
  });

  it("event log is bounded at 50 and rejected commands change nothing", () => {
    let s = base(linearFixture, [vessel("a", 0, "portrait")]);
    for (let i = 0; i < 60; i++) s = deepFreeze(ok(reduce(s, cmd("setIntensity", { intensity: i % 2 ? "haunted" : "friendly" }), HOST, mkCtx())).state);
    expect(s.revision).toBe(60);
    let t = deepFreeze(ok(reduce(s, cmd("start"), HOST, mkCtx())).state);
    for (let i = 0; i < 60; i++) t = deepFreeze(ok(reduce(t, cmd(i % 2 ? "resume" : "pause"), HOST, mkCtx())).state);
    expect(t.eventLog).toHaveLength(50);
    expect(t.eventLog[49]?.revision).toBe(t.revision);
    const rej = reduce(s, cmd("pause"), HOST, mkCtx());
    expect(rej.ok).toBe(false);
    expect(s.revision).toBe(60);
  });

  it("story commands are invalidPhase in the lobby", () => {
    const s = base(linearFixture, [vessel("a", 0, "portrait")]);
    for (const [c, a] of [
      [cmd("interact", { kind: "x" }), as("a")],
      [cmd("submitPuzzle", { puzzleId: "p", answer: "x" }), as("a")],
      [cmd("migrate", { targetVesselId: "a" }), HOST],
    ] as const) {
      const r = reduce(s, c, a, mkCtx());
      expect(r.ok === false && r.error.code).toBe("invalidPhase");
    }
  });
  it("is deterministic and runs on the branching fixture unchanged", () => {
    const s = base(branchingFixture, [vessel("a", 0, "portrait")]);
    const c = cmd("start");
    const a = reduce(s, c, HOST, mkCtx());
    const b = reduce(s, c, HOST, mkCtx());
    expect(a).toEqual(b);
    expect(a.ok && a.state.spirit.currentSceneId).toBe("scene-hall");
  });
});

describe("stampEvents", () => {
  it("builds ids from session, new revision and emission index", () => {
    const e = stampEvents("sx", 7, [{ type: "sessionResumed" }, { type: "sessionStarted" }]);
    expect(e.map((x) => [x.eventId, x.revision, x.index])).toEqual([
      ["sx:7:0", 7, 0],
      ["sx:7:1", 7, 1],
    ]);
  });
});

describe("dialogue intensity fallback", () => {
  const onlyHaunted = [{ id: "v1", mood: "curious" as const, intensity: "haunted" as const, text: "BOO {{nickname}}" }];
  it("never gives Friendly Haunted text for non-essential dialogue", () => {
    expect(selectVariant(onlyHaunted, "curious", "friendly")).toBeUndefined();
    const r = resolveDialogue({ id: "d", essential: false, variants: onlyHaunted }, "curious", emptyMemory());
    expect(r.lines).toEqual({ friendly: "", haunted: "BOO visitor" });
  });
  it("falls back across intensity for essential dialogue only", () => {
    const r = resolveDialogue({ id: "d", essential: true, variants: onlyHaunted }, "curious", emptyMemory());
    expect(r.lines.friendly).toBe("BOO visitor");
  });
  it("prefers same intensity over exact mood of the other intensity", () => {
    const vs = [
      { id: "a", mood: "angry" as const, intensity: "haunted" as const, text: "H" },
      { id: "b", mood: "friendly" as const, intensity: "friendly" as const, text: "F" },
    ];
    expect(selectVariant(vs, "angry", "friendly", true)?.text).toBe("F");
  });
  it("uses the most recent nickname", () => {
    let m = setNicknameInMemory(emptyMemory(), "a", "A");
    m = setNicknameInMemory(m, "b", "B");
    m = setNicknameInMemory(m, "a", "A2");
    const r = resolveDialogue(
      { id: "d", essential: false, variants: [{ id: "x", mood: "curious", intensity: "friendly", text: "{{nickname}}" }] },
      "curious",
      m,
    );
    expect(r.lines.friendly).toBe("A2");
  });
});
