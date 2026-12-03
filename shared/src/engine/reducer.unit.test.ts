import { describe, expect, it } from "vitest";
import { linearFixture } from "../__fixtures__/experiences.ts";
import type { Actor, Command } from "../protocol/commands.ts";
import type { Experience } from "../schema/experience.ts";
import type { SessionState } from "../schema/sessionState.ts";
import type { Vessel } from "../schema/vessel.ts";
import { createSessionState } from "./createSessionState.ts";
import type { Ctx } from "./ctx.ts";
import { MEMORY_MAX_ENTRIES } from "./memory.ts";
import { moodTable } from "./moodTable.ts";
import { reduce } from "./reduce.ts";

// Gap-filling unit tests for the reducer (task 3.13). Complements reduce.test.ts, story.test.ts
// and recovery.test.ts; scenarios already covered there are not repeated.

const mkCtx = (now = 1000): Ctx => {
  let n = 0;
  return { now, newId: () => `id${++n}` };
};
const HOST: Actor = { kind: "host" };
const SYSTEM: Actor = { kind: "system" };
const as = (vesselId: string): Actor => ({ kind: "vessel", vesselId });
let cmdN = 0;
const cmd = (type: Command["type"], extra: Record<string, unknown> = {}): Command =>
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
const base = (vessels: Vessel[] = [], exp: Experience = linearFixture): SessionState => ({
  ...createSessionState(exp, { sessionId: "s1" }, mkCtx()),
  vessels,
  nextSeq: vessels.length,
});
const ok = (r: ReturnType<typeof reduce>) => {
  if (!r.ok) throw new Error(`rejected: ${r.error.code} ${r.error.message}`);
  return r;
};
const run = (s: SessionState, c: Command, a: Actor, now = 1000) => ok(reduce(s, c, a, mkCtx(now)));
const code = (s: SessionState, c: Command, a: Actor, now = 1000) => {
  const r = reduce(s, c, a, mkCtx(now));
  return r.ok ? "ok" : r.error.code;
};
const PD = () => [vessel("p", 0, "portrait"), vessel("d", 1, "detector")];
const started = (vs: Vessel[] = PD()) => run(base(vs), cmd("start"), HOST).state;
const atRiddle = (vs: Vessel[] = PD()) => run(started(vs), cmd("interact", { kind: "greet" }), as("p")).state;

describe("error codes", () => {
  it("forbidden: vessel cannot send host commands, host cannot send vessel commands", () => {
    const s = started();
    expect(code(s, cmd("pause"), as("p"))).toBe("forbidden");
    expect(code(s, cmd("migrate", { targetVesselId: "d" }), as("p"))).toBe("forbidden");
    expect(code(s, cmd("interact", { kind: "k" }), HOST)).toBe("forbidden");
    expect(code(s, cmd("setIntensity", { intensity: "haunted" }), as("p"))).toBe("forbidden");
    expect(code(s, cmd("setPreferences", { preferences: {} }), HOST)).toBe("forbidden");
  });

  it("invalidPhase: lifecycle commands in the wrong phase", () => {
    const lobby = base(PD());
    expect(code(lobby, cmd("pause"), HOST)).toBe("invalidPhase");
    expect(code(lobby, cmd("resume"), HOST)).toBe("invalidPhase");
    const running = started();
    expect(code(running, cmd("resume"), HOST)).toBe("invalidPhase");
    expect(code(running, cmd("start"), HOST)).toBe("invalidPhase");
    const paused = run(running, cmd("pause"), HOST).state;
    expect(code(paused, cmd("start"), HOST)).toBe("invalidPhase");
    expect(code(paused, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "piano" }), as("p"))).toBe("invalidPhase");
  });

  it("invalidTarget: unknown vessel for sever, restore, disconnect, connect and migrate", () => {
    const s = started();
    expect(code(s, cmd("severVessel", { vesselId: "zz" }), HOST)).toBe("invalidTarget");
    expect(code(s, cmd("restoreVessel", { vesselId: "zz" }), HOST)).toBe("invalidTarget");
    expect(code(s, cmd("vesselDisconnected", { vesselId: "zz" }), SYSTEM)).toBe("invalidTarget");
    expect(code(s, cmd("vesselConnected", { vesselId: "zz" }), SYSTEM)).toBe("invalidTarget");
    expect(code(s, cmd("migrate", { targetVesselId: "zz" }), HOST)).toBe("invalidTarget");
  });

  it("invalidTarget: redundant presence and sever transitions", () => {
    const s = started();
    expect(code(s, cmd("vesselConnected", { vesselId: "p" }), SYSTEM)).toBe("invalidTarget"); // already connected
    expect(code(s, cmd("restoreVessel", { vesselId: "p" }), HOST)).toBe("invalidTarget"); // not severed
    const sev = run(s, cmd("severVessel", { vesselId: "d" }), HOST).state;
    expect(code(sev, cmd("severVessel", { vesselId: "d" }), HOST)).toBe("invalidTarget");
    const off = run(s, cmd("vesselDisconnected", { vesselId: "d" }), SYSTEM).state;
    expect(code(off, cmd("vesselDisconnected", { vesselId: "d" }), SYSTEM)).toBe("invalidTarget");
  });

  it("roleConflict: active vessel cannot take a role outside the scene; inactive vessel can", () => {
    const s = started([...PD(), vessel("r", 2, "radio")]);
    expect(code(s, cmd("assignRole", { vesselId: "p", role: "radio" }), HOST)).toBe("roleConflict");
    expect(code(s, cmd("assignRole", { vesselId: "p", role: "detector" }), HOST)).toBe("ok"); // still compatible
    expect(code(s, cmd("assignRole", { vesselId: "r", role: "portrait" }), HOST)).toBe("ok");
  });

  it("noCompatibleVessel: start with only a severed, disconnected or role-less vessel", () => {
    for (const v of [
      vessel("p", 0, "portrait", { severed: true }),
      vessel("p", 0, "portrait", { connected: false }),
      vessel("p", 0, null),
    ]) {
      expect(code(base([v]), cmd("start"), HOST)).toBe("noCompatibleVessel");
    }
    expect(code(base([]), cmd("start"), HOST)).toBe("noCompatibleVessel");
  });

  it("vesselSevered: severed vessels cannot interact, submit or reconnect", () => {
    const s = started([...PD(), vessel("x", 2, "radio", { severed: true, connected: false })]);
    expect(code(s, cmd("interact", { kind: "k" }), as("x"))).toBe("vesselSevered");
    expect(code(s, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "a" }), as("x"))).toBe("vesselSevered");
    expect(code(s, cmd("vesselConnected", { vesselId: "x" }), SYSTEM)).toBe("vesselSevered");
  });

  it("invalidNickname: empty, whitespace only, too long, control chars, non-string", () => {
    const s = base(PD());
    for (const nickname of ["", "   ", "a".repeat(25), "bad\u0007name", "line\nbreak", 42 as unknown as string]) {
      expect(code(s, cmd("setNickname", { nickname }), as("p"))).toBe("invalidNickname");
    }
  });

  it("invalidCommand: unknown intensity, preferences and role", () => {
    const s = base(PD());
    expect(code(s, cmd("setIntensity", { intensity: "apocalyptic" }), HOST)).toBe("invalidCommand");
    expect(code(s, cmd("setPreferences", { preferences: { captions: "yes" } }), as("p"))).toBe("invalidCommand");
    expect(code(s, cmd("assignRole", { vesselId: "p", role: "toaster" }), HOST)).toBe("invalidCommand");
    expect(code(s, { type: "explode", commandId: "cmd-99999999" } as unknown as Command, HOST)).toBe("invalidCommand");
    expect(code(started(), cmd("interact", { kind: "" }), as("p"))).toBe("invalidCommand");
  });

  it("rejected commands return only an error: no state, events or revision change", () => {
    const s = base(PD());
    const r = reduce(s, cmd("pause"), HOST, mkCtx());
    expect(r).toEqual({ ok: false, error: { code: "invalidPhase", message: expect.any(String) } });
    expect(s.revision).toBe(0);
    expect(s.eventLog).toEqual([]);
  });
});

describe("puzzles", () => {
  it("unknown puzzle id is puzzleNotActive and changes nothing", () => {
    const s = atRiddle();
    expect(code(s, cmd("submitPuzzle", { puzzleId: "nope", answer: "piano" }), as("p"))).toBe("puzzleNotActive");
  });

  it("normalizes case, whitespace and accepted-answer variants", () => {
    const s = atRiddle();
    for (const answer of ["PIANO", "  piano\t", "A   Piano", "a piano"]) {
      const r = run(s, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer }), as("p"));
      expect(r.events.map((e) => e.type)).toContain("puzzleSolved");
    }
  });

  it("wrong answer: puzzleFailed event, mood from the table, memory entry, puzzle stays unsolved", () => {
    const s = atRiddle();
    const r = run(s, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "organ" }), as("p"));
    const expected = moodTable[s.spirit.mood].puzzleFailed;
    expect(r.state.spirit.mood).toBe(expected.nextMood);
    expect(r.state.spirit.energy).toBe(Math.max(0, s.spirit.energy + expected.energyDelta));
    expect(r.state.spirit.trust).toBe(Math.max(0, s.spirit.trust + expected.trustDelta));
    expect(r.events.map((e) => e.type)).toEqual(["puzzleFailed", "moodChanged"]);
    expect(r.state.solvedPuzzleIds).toEqual([]);
    expect(r.state.spirit.currentNodeId).toBe("node-riddle");
    expect(r.state.spirit.memory.entries.some((e) => e.kind === "puzzleFailed")).toBe(true);
    expect(r.state.revision).toBe(s.revision + 1);
  });

  it("correct answer: mood from the table, clue and trust from onSolve, solved recorded once", () => {
    const s = atRiddle();
    const r = run(s, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "piano" }), as("p"));
    expect(r.state.spirit.mood).toBe(moodTable[s.spirit.mood].puzzleSolved.nextMood);
    expect(r.state.solvedPuzzleIds).toEqual(["puzzle-riddle"]);
    expect(r.state.spirit.unlockedClueIds).toEqual(["clue-key"]);
    expect(r.state.spirit.trust).toBeGreaterThan(s.spirit.trust);
    expect(r.state.spirit.memory.entries.some((e) => e.kind === "puzzleSolved")).toBe(true);
  });

  it("duplicate solve is rejected without changing state, even with a wrong answer", () => {
    const solved = run(atRiddle(), cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "piano" }), as("p")).state;
    for (const answer of ["piano", "wrong"]) {
      expect(code(solved, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer }), as("p"))).toBe("puzzleNotActive");
    }
    expect(solved.solvedPuzzleIds).toEqual(["puzzle-riddle"]);
  });

  it("non-string answer counts as a wrong answer, not an error", () => {
    const r = run(atRiddle(), cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: 7 }), as("p"));
    expect(r.events.map((e) => e.type)).toContain("puzzleFailed");
  });
});

describe("happy paths for the remaining commands", () => {
  it("interact: records memory and a mood outcome without leaving the node when no edge matches", () => {
    const s = started();
    const r = run(s, cmd("interact", { kind: "poke" }), as("p"));
    expect(r.state.spirit.currentNodeId).toBe(s.spirit.currentNodeId);
    expect(r.state.spirit.memory.entries.at(-1)).toMatchObject({ kind: "interaction", vesselId: "p" });
    expect(r.state.revision).toBe(s.revision + 1);
  });

  it("severVessel on the active vessel: grace window, recovering lifecycle, vesselLost mood outcome", () => {
    const s = started();
    const r = run(s, cmd("severVessel", { vesselId: "p" }), HOST, 5000);
    expect(r.events.map((e) => e.type)).toEqual(expect.arrayContaining(["vesselSevered", "vesselLost"]));
    expect(r.state.vessels.find((v) => v.vesselId === "p")).toMatchObject({ severed: true, connected: false });
    expect(r.state.pendingRecovery).toEqual({ vesselId: "p", graceDeadline: 5000 + s.graceMs });
    expect(r.state.spirit.lifecycle).toBe("recovering");
    expect(r.state.spirit.mood).toBe(moodTable[s.spirit.mood].vesselLost.nextMood);
  });

  it("severing an inactive vessel leaves the spirit and recovery untouched", () => {
    const s = started();
    const r = run(s, cmd("severVessel", { vesselId: "d" }), HOST);
    expect(r.state.pendingRecovery).toBeNull();
    expect(r.state.spirit.activeVesselId).toBe("p");
    expect(r.state.spirit.lifecycle).toBe("manifested");
  });

  it("restoreVessel clears severed only; the vessel stays disconnected and the ghost does not move", () => {
    const sev = run(started(), cmd("severVessel", { vesselId: "d" }), HOST).state;
    const r = run(sev, cmd("restoreVessel", { vesselId: "d" }), HOST);
    expect(r.events.map((e) => e.type)).toEqual(["vesselRestored"]);
    expect(r.state.vessels.find((v) => v.vesselId === "d")).toMatchObject({ severed: false, connected: false });
    expect(r.state.spirit.activeVesselId).toBe("p");
  });

  it("vesselDisconnected then vesselConnected within grace cancels recovery", () => {
    const s = started();
    const lost = run(s, cmd("vesselDisconnected", { vesselId: "p" }), SYSTEM).state;
    expect(lost.pendingRecovery).not.toBeNull();
    const back = run(lost, cmd("vesselConnected", { vesselId: "p" }), SYSTEM);
    expect(back.state.pendingRecovery).toBeNull();
    expect(back.state.spirit.activeVesselId).toBe("p");
    expect(back.state.spirit.lifecycle).toBe("manifested");
    expect(back.events.map((e) => e.type)).toContain("spiritRecovered");
  });

  it("graceExpired: early is rejected; at the deadline the spirit moves to a fallback vessel", () => {
    const s = started();
    const lost = run(s, cmd("vesselDisconnected", { vesselId: "p" }), SYSTEM, 1000).state;
    const deadline = lost.pendingRecovery?.graceDeadline ?? 0;
    expect(code(lost, cmd("graceExpired", { vesselId: "p" }), SYSTEM, deadline - 1)).toBe("invalidPhase");
    expect(code(lost, cmd("graceExpired", { vesselId: "d" }), SYSTEM, deadline)).toBe("invalidPhase");
    const r = run(lost, cmd("graceExpired", { vesselId: "p" }), SYSTEM, deadline);
    expect(r.state.spirit.activeVesselId).toBe("d");
    expect(r.state.pendingRecovery).toBeNull();
    expect(r.state.phase).toBe("running");
  });

  it("graceExpired with no fallback pauses with noCompatibleVessel; assigning a role auto-resumes", () => {
    const s = started([vessel("p", 0, "portrait"), vessel("n", 1, null)]);
    const lost = run(s, cmd("vesselDisconnected", { vesselId: "p" }), SYSTEM).state;
    const paused = run(lost, cmd("graceExpired", { vesselId: "p" }), SYSTEM, lost.pendingRecovery?.graceDeadline).state;
    expect([paused.phase, paused.pauseReason, paused.spirit.activeVesselId]).toEqual(["paused", "noCompatibleVessel", null]);
    const resumed = run(paused, cmd("assignRole", { vesselId: "n", role: "detector" }), HOST).state;
    expect([resumed.phase, resumed.spirit.activeVesselId]).toEqual(["running", "n"]);
  });

  it("host resume is not allowed while paused for noCompatibleVessel", () => {
    const s = started([vessel("p", 0, "portrait")]);
    const lost = run(s, cmd("vesselDisconnected", { vesselId: "p" }), SYSTEM).state;
    const paused = run(lost, cmd("graceExpired", { vesselId: "p" }), SYSTEM, lost.pendingRecovery?.graceDeadline).state;
    expect(code(paused, cmd("resume"), HOST)).toBe("invalidPhase");
  });

  it("migrate is a host command that bumps the revision and keeps the phase running", () => {
    const s = started();
    const r = run(s, cmd("migrate", { targetVesselId: "d" }), HOST);
    expect([r.state.phase, r.state.spirit.activeVesselId, r.state.revision]).toEqual(["running", "d", s.revision + 1]);
  });
});

describe("setIntensity and setPreferences", () => {
  it("setIntensity changes only the session default, emits no events, and bumps the revision", () => {
    const s = base(PD());
    for (const intensity of ["friendly", "haunted"] as const) {
      const r = run(s, cmd("setIntensity", { intensity }), HOST);
      expect(r.state.sessionDefaultIntensity).toBe(intensity);
      expect(r.events).toEqual([]);
      expect(r.state.revision).toBe(1);
      expect(r.state.vessels).toEqual(s.vessels);
    }
  });

  it("setPreferences merges only the sender's vessel and keeps untouched fields", () => {
    const s = base(PD());
    const r = run(
      s,
      cmd("setPreferences", { preferences: { intensityOverride: "haunted", sound: false } }),
      as("d"),
    );
    expect(r.state.vessels[1]?.preferences).toEqual({
      intensityOverride: "haunted",
      reducedMotion: false,
      captions: true,
      sound: false,
    });
    expect(r.state.vessels[0]).toEqual(s.vessels[0]);
    expect(r.events).toEqual([]);
  });

  it("setPreferences merges cumulatively and an empty patch changes nothing", () => {
    let s = base(PD());
    s = run(s, cmd("setPreferences", { preferences: { captions: false } }), as("p")).state;
    s = run(s, cmd("setPreferences", { preferences: { reducedMotion: true } }), as("p")).state;
    const same = run(s, cmd("setPreferences", { preferences: {} }), as("p")).state;
    expect(same.vessels[0]?.preferences).toEqual({
      intensityOverride: "default",
      reducedMotion: true,
      captions: false,
      sound: true,
    });
  });

  it("setPreferences from an unregistered vessel is invalidTarget", () => {
    expect(code(base(PD()), cmd("setPreferences", { preferences: { sound: false } }), as("ghost"))).toBe("invalidTarget");
  });
});

describe("setNickname", () => {
  it("accepts exactly 24 code points (including astral characters) and trims", () => {
    const s = base(PD());
    const emoji = "👻".repeat(24);
    expect(run(s, cmd("setNickname", { nickname: emoji }), as("p")).state.spirit.memory.nicknames).toEqual({ p: emoji });
    expect(code(s, cmd("setNickname", { nickname: "👻".repeat(25) }), as("p"))).toBe("invalidNickname");
    expect(run(s, cmd("setNickname", { nickname: " \t Zed \n" }), as("p")).state.spirit.memory.nicknames.p).toBe("Zed");
  });

  it("while running the nickname triggers the nicknameSet mood outcome and moodChanged", () => {
    const s = started();
    const r = run(s, cmd("setNickname", { nickname: "Ann" }), as("p"));
    expect(r.state.spirit.mood).toBe(moodTable[s.spirit.mood].nicknameSet.nextMood);
    expect(r.events.map((e) => e.type)).toContain("moodChanged");
    expect(r.state.spirit.memory.nicknames).toEqual({ p: "Ann" });
  });

  it("a second nickname from the same vessel replaces the first", () => {
    let s = base(PD());
    s = run(s, cmd("setNickname", { nickname: "One" }), as("p")).state;
    s = run(s, cmd("setNickname", { nickname: "Two" }), as("p")).state;
    expect(s.spirit.memory.nicknames).toEqual({ p: "Two" });
  });
});

describe("memory eviction", () => {
  it("keeps the newest 200 entries, drops the oldest, and never evicts nicknames or clue ids", () => {
    let s = run(started(), cmd("setNickname", { nickname: "Ann" }), as("p")).state;
    s = run(s, cmd("interact", { kind: "first-marker" }), as("p")).state;
    for (let i = 0; i < MEMORY_MAX_ENTRIES + 20; i++) {
      s = run(s, cmd("interact", { kind: `poke-${i}` }), as("p")).state;
    }
    const entries = s.spirit.memory.entries;
    expect(entries).toHaveLength(MEMORY_MAX_ENTRIES);
    expect(entries.some((e) => e.kind === "nickname")).toBe(false); // entry evicted
    expect(JSON.stringify(entries)).not.toContain("first-marker");
    expect(JSON.stringify(entries.at(-1))).toContain(`poke-${MEMORY_MAX_ENTRIES + 19}`);
    expect(s.spirit.memory.nicknames).toEqual({ p: "Ann" }); // map survives
  });
});

describe("reset semantics", () => {
  it("returns to lobby, clears story progress, keeps vessels (role, severed, prefs), keeps log counters", () => {
    const vs = [
      vessel("p", 0, "portrait", { preferences: { intensityOverride: "haunted", reducedMotion: true, captions: false, sound: false } }),
      vessel("d", 1, "detector", { severed: true, connected: false }),
    ];
    let s = started(vs);
    s = run(s, cmd("interact", { kind: "greet" }), as("p")).state;
    s = run(s, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "piano" }), as("p")).state;
    expect(s.solvedPuzzleIds).not.toEqual([]);
    const r = run(s, cmd("reset"), HOST);
    expect(r.events).toEqual([]);
    expect(r.state.phase).toBe("lobby");
    expect(r.state.pauseReason).toBeNull();
    expect(r.state.pendingRecovery).toBeNull();
    expect(r.state.solvedPuzzleIds).toEqual([]);
    expect(r.state.lastSaid).toBeNull();
    expect(r.state.vessels).toEqual(vs);
    expect(r.state.spirit).toMatchObject({
      lifecycle: "dormant",
      activeVesselId: null,
      currentNodeId: linearFixture.startNodeId,
      currentSceneId: linearFixture.startSceneId,
      mood: linearFixture.initialMood,
      unlockedClueIds: [],
    });
    expect(r.state.revision).toBe(s.revision + 1);
    expect(r.state.nextSeq).toBe(s.nextSeq);
    expect(r.state.eventLog).toEqual(s.eventLog);
    expect(r.state.sessionId).toBe(s.sessionId);
  });

  it("reset is accepted in every phase for the host only, and the session can start again", () => {
    const lobby = base(PD());
    expect(code(lobby, cmd("reset"), HOST)).toBe("ok");
    expect(code(lobby, cmd("reset"), as("p"))).toBe("forbidden");
    const paused = run(started(), cmd("pause"), HOST).state;
    const again = run(run(paused, cmd("reset"), HOST).state, cmd("start"), HOST).state;
    expect(again.phase).toBe("running");
    expect(again.spirit.currentNodeId).toBe(linearFixture.startNodeId);
  });
});

describe("end of experience", () => {
  const ended = (): SessionState => {
    let s = atRiddle();
    s = run(s, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "piano" }), as("p")).state;
    return run(s, cmd("interact", { kind: "listen" }), as("d")).state;
  };

  it("endExperience releases the spirit and ends the phase with experienceEnded", () => {
    const s = ended();
    expect(s.phase).toBe("ended");
    expect(s.spirit.lifecycle).toBe("released");
  });

  it("rejects every host and vessel command except reset", () => {
    const s = ended();
    const attempts: Array<[Command, Actor]> = [
      [cmd("start"), HOST],
      [cmd("pause"), HOST],
      [cmd("resume"), HOST],
      [cmd("migrate", { targetVesselId: "p" }), HOST],
      [cmd("setIntensity", { intensity: "haunted" }), HOST],
      [cmd("assignRole", { vesselId: "p", role: "radio" }), HOST],
      [cmd("severVessel", { vesselId: "p" }), HOST],
      [cmd("restoreVessel", { vesselId: "p" }), HOST],
      [cmd("interact", { kind: "k" }), as("d")],
      [cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "piano" }), as("d")],
      [cmd("setNickname", { nickname: "x" }), as("d")],
      [cmd("setPreferences", { preferences: { sound: false } }), as("d")],
    ];
    for (const [c, a] of attempts) expect(code(s, c, a)).toBe("invalidPhase");
  });

  it("still accepts system presence commands, leaves the phase ended, and reset returns to lobby", () => {
    const s = ended();
    const off = run(s, cmd("vesselDisconnected", { vesselId: "d" }), SYSTEM).state;
    expect(off.phase).toBe("ended");
    expect(off.pendingRecovery).toBeNull();
    const back = run(off, cmd("vesselConnected", { vesselId: "d" }), SYSTEM).state;
    expect(back.phase).toBe("ended");
    const reset = run(back, cmd("reset"), HOST).state;
    expect([reset.phase, reset.spirit.lifecycle]).toEqual(["lobby", "dormant"]);
  });
});
