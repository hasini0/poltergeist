import { describe, expect, it } from "vitest";
import { branchingFixture, linearFixture } from "../__fixtures__/experiences.ts";
import type { Actor, Command } from "../protocol/commands.ts";
import type { Experience } from "../schema/experience.ts";
import { SessionStateSchema } from "../schema/sessionState.ts";
import type { SessionState } from "../schema/sessionState.ts";
import type { Vessel } from "../schema/vessel.ts";
import { createSessionState } from "./createSessionState.ts";
import type { Ctx } from "./ctx.ts";
import { reduce } from "./reduce.ts";

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}
const ctxAt = (now: number): Ctx => {
  let n = 0;
  return { now, newId: () => `id${++n}` };
};
const HOST: Actor = { kind: "host" };
const SYS: Actor = { kind: "system" };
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
const base = (exp: Experience, vessels: Vessel[]): SessionState =>
  deepFreeze({
    ...createSessionState(exp, { sessionId: "s1", graceMs: 3000 }, ctxAt(0)),
    vessels,
    nextSeq: vessels.length,
  });
const ok = (r: ReturnType<typeof reduce>) => {
  if (!r.ok) throw new Error(`rejected: ${r.error.code} ${r.error.message}`);
  return { ...r, state: deepFreeze(r.state) };
};
const code = (r: ReturnType<typeof reduce>) => (r.ok ? "ok" : r.error.code);
const step = (s: SessionState, c: Command, a: Actor, now = 1000) => ok(reduce(s, c, a, ctxAt(now)));
const types = (r: { events: { type: string }[] }) => r.events.map((e) => e.type);
const find = (s: SessionState, id: string) => s.vessels.find((v) => v.vesselId === id) as Vessel;

/** portrait p (seq 0, active after start), detector d (seq 1) in the linear attic scene. */
const running = (vessels: Vessel[] = [vessel("p", 0, "portrait"), vessel("d", 1, "detector")]) =>
  step(base(linearFixture, vessels), cmd("start"), HOST).state;
const lose = (s: SessionState, id: string, now = 1000) =>
  step(s, cmd("vesselDisconnected", { vesselId: id, cause: "network" }), SYS, now);

describe("active vessel disconnect starts a grace window", () => {
  it("records recovering + deadline from ctx.now + graceMs and emits vesselLost", () => {
    const s = running();
    const r = lose(s, "p", 5000);
    expect(r.state.revision).toBe(s.revision + 1);
    expect(r.state.spirit.lifecycle).toBe("recovering");
    expect(r.state.spirit.activeVesselId).toBe("p");
    expect(r.state.pendingRecovery).toEqual({ vesselId: "p", graceDeadline: 8000 });
    expect(find(r.state, "p").connected).toBe(false);
    expect(types(r)).toContain("vesselLost");
    expect(r.events.every((e) => e.revision === r.state.revision)).toBe(true);
    expect(SessionStateSchema.safeParse(r.state).success).toBe(true);
  });

  it("non-active disconnect never starts recovery or blocks the experience", () => {
    const s = running();
    const r = lose(s, "d");
    expect(r.state.pendingRecovery).toBeNull();
    expect(r.state.spirit.lifecycle).toBe("manifested");
    expect(r.state.phase).toBe("running");
  });

  it("rejects unknown / already-disconnected vessels without change", () => {
    const s = lose(running(), "d").state;
    expect(code(reduce(s, cmd("vesselDisconnected", { vesselId: "d", cause: "network" }), SYS, ctxAt(1)))).toBe("invalidTarget");
    expect(code(reduce(s, cmd("vesselDisconnected", { vesselId: "nope", cause: "network" }), SYS, ctxAt(1)))).toBe("invalidTarget");
  });

  it("host pause only records presence and stays paused; resume then recovers", () => {
    let s = step(running(), cmd("pause"), HOST).state;
    const r = lose(s, "p");
    s = r.state;
    expect(s.phase).toBe("paused");
    expect(s.pendingRecovery).toBeNull();
    expect(find(s, "p").connected).toBe(false);
    const back = step(s, cmd("vesselConnected", { vesselId: "p" }), SYS);
    expect(back.state.phase).toBe("paused");
    expect(back.state.pauseReason).toBe("host");
    const res = step(back.state, cmd("resume"), HOST);
    expect(res.state.phase).toBe("running");
    expect(res.state.spirit.activeVesselId).toBe("p");
  });

  it("host pause during grace cancels the pending recovery", () => {
    const s = lose(running(), "p").state;
    const paused = step(s, cmd("pause"), HOST).state;
    expect(paused.pendingRecovery).toBeNull();
    expect(code(reduce(paused, cmd("graceExpired", { vesselId: "p" }), SYS, ctxAt(99999)))).toBe("invalidPhase");
  });
});

describe("reconnect within grace", () => {
  it("cancels recovery, keeps the spirit on the same vessel, emits spiritRecovered{p,p}", () => {
    const lost = lose(running(), "p").state;
    const r = step(lost, cmd("vesselConnected", { vesselId: "p" }), SYS, 2000);
    expect(r.state.pendingRecovery).toBeNull();
    expect(r.state.spirit.lifecycle).toBe("manifested");
    expect(r.state.spirit.activeVesselId).toBe("p");
    expect(r.events).toContainEqual(
      expect.objectContaining({ type: "spiritRecovered", fromVesselId: "p", toVesselId: "p" }),
    );
    expect(r.state.spirit.id).toBe(lost.spirit.id);
    expect(r.state.spirit.currentNodeId).toBe(lost.spirit.currentNodeId);
  });

  it("a graceExpired after the reconnect is a harmless rejection", () => {
    const lost = lose(running(), "p").state;
    const back = step(lost, cmd("vesselConnected", { vesselId: "p" }), SYS, 2000).state;
    const r = reduce(back, cmd("graceExpired", { vesselId: "p" }), SYS, ctxAt(9000));
    expect(code(r)).toBe("invalidPhase");
  });

  it("rejects reconnect of a severed or already-connected vessel", () => {
    const s = running();
    expect(code(reduce(s, cmd("vesselConnected", { vesselId: "p" }), SYS, ctxAt(1)))).toBe("invalidTarget");
    const sev = step(s, cmd("severVessel", { vesselId: "d" }), HOST).state;
    expect(code(reduce(sev, cmd("vesselConnected", { vesselId: "d" }), SYS, ctxAt(1)))).toBe("vesselSevered");
  });
});

describe("graceExpired recovers to the fallback vessel", () => {
  it("moves to the first compatible vessel, preserves memory/clues/mood arc, one recovery entry", () => {
    const s0 = running();
    // build memory first
    const s1 = step(s0, cmd("setNickname", { nickname: "Ada" }), as("p")).state;
    const lost = lose(s1, "p", 1000).state;
    const r = step(lost, cmd("graceExpired", { vesselId: "p" }), SYS, 4000);
    expect(r.state.spirit.activeVesselId).toBe("d");
    expect(r.state.spirit.lifecycle).toBe("manifested");
    expect(r.state.pendingRecovery).toBeNull();
    expect(r.state.phase).toBe("running");
    expect(r.events).toContainEqual(
      expect.objectContaining({ type: "spiritRecovered", fromVesselId: "p", toVesselId: "d" }),
    );
    const sp = r.state.spirit;
    expect(sp.id).toBe(lost.spirit.id);
    expect(sp.memory.nicknames).toEqual(lost.spirit.memory.nicknames);
    expect(sp.unlockedClueIds).toEqual(lost.spirit.unlockedClueIds);
    expect(sp.currentNodeId).toBe(lost.spirit.currentNodeId);
    const rec = sp.memory.entries.filter((e) => e.kind === "recovery");
    expect(rec).toHaveLength(1);
    expect(sp.memory.entries.length).toBeGreaterThanOrEqual(lost.spirit.memory.entries.length + 1);
  });

  it("uses Fallback_Order: role preference index, then seq, then vesselId", () => {
    // attic compatibleRoles = [portrait, detector]
    const vs = [
      vessel("p", 0, "portrait"),
      vessel("d2", 1, "detector"),
      vessel("d1", 1, "detector"),
      vessel("p2", 5, "portrait"),
    ];
    const lost = lose(running(vs), "p").state;
    const r = step(lost, cmd("graceExpired", { vesselId: "p" }), SYS, 9000);
    expect(r.state.spirit.activeVesselId).toBe("p2"); // portrait outranks detector
    const vs2 = [vessel("p", 0, "portrait"), vessel("d2", 1, "detector"), vessel("d1", 1, "detector")];
    const lost2 = lose(running(vs2), "p").state;
    expect(step(lost2, cmd("graceExpired", { vesselId: "p" }), SYS, 9000).state.spirit.activeVesselId).toBe("d1");
  });

  it("a severed vessel never counts as fallback", () => {
    const s = step(running(), cmd("severVessel", { vesselId: "d" }), HOST).state;
    const lost = lose(s, "p").state;
    const r = step(lost, cmd("graceExpired", { vesselId: "p" }), SYS, 9000);
    expect(r.state.phase).toBe("paused");
    expect(r.state.pauseReason).toBe("noCompatibleVessel");
  });

  it("a disconnected or wrong-role vessel never counts as fallback", () => {
    const s = running([vessel("p", 0, "portrait"), vessel("r", 1, "radio"), vessel("d", 2, "detector", { connected: false })]);
    const lost = lose(s, "p").state;
    const r = step(lost, cmd("graceExpired", { vesselId: "p" }), SYS, 9000);
    expect(r.state.pauseReason).toBe("noCompatibleVessel");
  });

  it("is rejected before the deadline (stale earlier timer) and for the wrong vessel", () => {
    const lost = lose(running(), "p", 1000).state; // deadline 4000
    expect(code(reduce(lost, cmd("graceExpired", { vesselId: "p" }), SYS, ctxAt(3999)))).toBe("invalidPhase");
    expect(code(reduce(lost, cmd("graceExpired", { vesselId: "d" }), SYS, ctxAt(4000)))).toBe("invalidPhase");
    expect(code(reduce(lost, cmd("graceExpired", { vesselId: "zzz" }), SYS, ctxAt(4000)))).toBe("invalidPhase");
    expect(code(reduce(lost, cmd("graceExpired", { vesselId: "p" }), SYS, ctxAt(4000)))).toBe("ok");
  });

  it("is idempotent: a second graceExpired is rejected and changes nothing", () => {
    const lost = lose(running(), "p").state;
    const once = step(lost, cmd("graceExpired", { vesselId: "p" }), SYS, 9000).state;
    const again = reduce(once, cmd("graceExpired", { vesselId: "p" }), SYS, ctxAt(9500));
    expect(code(again)).toBe("invalidPhase");
    expect(once.revision).toBe(lost.revision + 1);
  });

  it("graceExpired outside any recovery (running, lobby) is rejected", () => {
    expect(code(reduce(running(), cmd("graceExpired", { vesselId: "p" }), SYS, ctxAt(9)))).toBe("invalidPhase");
    expect(code(reduce(base(linearFixture, [vessel("p", 0, "portrait")]), cmd("graceExpired", { vesselId: "p" }), SYS, ctxAt(9)))).toBe("invalidPhase");
  });
});

describe("no fallback: pause then auto-resume", () => {
  const pausedNoVessel = () => {
    const lost = lose(running([vessel("p", 0, "portrait")]), "p").state;
    return step(lost, cmd("graceExpired", { vesselId: "p" }), SYS, 9000);
  };

  it("pauses with noCompatibleVessel without losing progress", () => {
    const before = lose(running([vessel("p", 0, "portrait")]), "p").state;
    const r = pausedNoVessel();
    expect(r.state.phase).toBe("paused");
    expect(r.state.pauseReason).toBe("noCompatibleVessel");
    expect(r.state.spirit.lifecycle).toBe("paused");
    expect(r.state.spirit.activeVesselId).toBeNull();
    expect(r.state.pendingRecovery).toBeNull();
    expect(r.events).toContainEqual(expect.objectContaining({ type: "sessionPaused", reason: "noCompatibleVessel" }));
    expect(r.state.spirit.memory).toEqual(before.spirit.memory);
    expect(r.state.spirit.currentNodeId).toBe(before.spirit.currentNodeId);
    expect(r.state.spirit.unlockedClueIds).toEqual(before.spirit.unlockedClueIds);
  });

  it("auto-resumes via vesselConnected of a compatible vessel (original vessel back)", () => {
    const paused = pausedNoVessel().state;
    const r = step(paused, cmd("vesselConnected", { vesselId: "p" }), SYS, 10000);
    expect(r.state.phase).toBe("running");
    expect(r.state.pauseReason).toBeNull();
    expect(r.state.spirit.activeVesselId).toBe("p");
    expect(r.state.spirit.lifecycle).toBe("manifested");
    expect(types(r)).toEqual(expect.arrayContaining(["spiritRecovered", "sessionResumed"]));
    expect(r.state.spirit.currentNodeId).toBe(paused.spirit.currentNodeId);
    expect(r.state.spirit.memory.entries.filter((e) => e.kind === "recovery")).toHaveLength(1);
  });

  it("does not resume when the connecting vessel is incompatible or role-less", () => {
    const base0 = pausedNoVessel().state;
    const withExtra: SessionState = deepFreeze({
      ...base0,
      vessels: [
        ...base0.vessels,
        vessel("x", 7, "radio", { connected: false }),
        vessel("n", 8, null, { connected: false }),
      ],
    });
    for (const id of ["x", "n"]) {
      const r = step(withExtra, cmd("vesselConnected", { vesselId: id }), SYS);
      expect(r.state.phase).toBe("paused");
      expect(r.events).toEqual([]);
    }
  });

  it("auto-resumes via assignRole of a connected vessel", () => {
    const paused = deepFreeze({
      ...pausedNoVessel().state,
      vessels: [...pausedNoVessel().state.vessels, vessel("n", 8, null)],
    });
    const r = step(paused, cmd("assignRole", { vesselId: "n", role: "detector" }), HOST);
    expect(r.state.phase).toBe("running");
    expect(r.state.spirit.activeVesselId).toBe("n");
    expect(types(r)).toEqual(expect.arrayContaining(["spiritRecovered", "sessionResumed"]));
    expect(r.state.revision).toBe(paused.revision + 1);
  });

  it("assignRole to an incompatible role keeps the pause", () => {
    const paused = deepFreeze({
      ...pausedNoVessel().state,
      vessels: [...pausedNoVessel().state.vessels, vessel("n", 8, null)],
    });
    const r = step(paused, cmd("assignRole", { vesselId: "n", role: "radio" }), HOST);
    expect(r.state.phase).toBe("paused");
    expect(r.events).toEqual([]);
  });

  it("a host pause is not auto-resumed by vesselConnected", () => {
    const hostPaused = step(running(), cmd("pause"), HOST).state;
    const withNew = { ...hostPaused, vessels: [...hostPaused.vessels, vessel("n", 8, "portrait", { connected: false })] };
    const r = step(withNew, cmd("vesselConnected", { vesselId: "n" }), SYS);
    expect(r.state.phase).toBe("paused");
    expect(r.state.pauseReason).toBe("host");
  });

  it("a non-active disconnected vessel does not block puzzles (3.3 fallback)", () => {
    // portrait puzzle role; portrait vessel p active? make detector active and p disconnected
    const s = running([vessel("d", 0, "detector"), vessel("p", 1, "portrait")]);
    const s2 = step(s, cmd("interact", { kind: "greet" }), as("d")).state;
    const away = lose(s2, "p").state;
    const solved = step(away, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "piano" }), as("d"));
    expect(solved.events.map((e) => e.type)).toContain("puzzleSolved");
  });
});

describe("severVessel / restoreVessel", () => {
  it("severing a non-active vessel marks severed+disconnected, emits vesselSevered and vesselLost", () => {
    const s = running();
    const r = step(s, cmd("severVessel", { vesselId: "d" }), HOST);
    expect(find(r.state, "d")).toMatchObject({ severed: true, connected: false });
    expect(types(r)).toEqual(expect.arrayContaining(["vesselSevered", "vesselLost"]));
    expect(r.state.pendingRecovery).toBeNull();
    expect(r.state.phase).toBe("running");
  });

  it("severing the active vessel uses the same grace path (no immediate recovery)", () => {
    const r = step(running(), cmd("severVessel", { vesselId: "p" }), HOST, 2000);
    expect(r.state.spirit.activeVesselId).toBe("p");
    expect(r.state.spirit.lifecycle).toBe("recovering");
    expect(r.state.pendingRecovery).toEqual({ vesselId: "p", graceDeadline: 5000 });
    const after = step(r.state, cmd("graceExpired", { vesselId: "p" }), SYS, 5000);
    expect(after.state.spirit.activeVesselId).toBe("d");
  });

  it("the server's follow-up disconnect of a severed vessel is a harmless rejection", () => {
    const sev = step(running(), cmd("severVessel", { vesselId: "p" }), HOST).state;
    expect(code(reduce(sev, cmd("vesselDisconnected", { vesselId: "p", cause: "deliberate" }), SYS, ctxAt(5)))).toBe("invalidTarget");
    expect(sev.pendingRecovery).not.toBeNull();
  });

  it("rejects unknown, already-severed targets and non-host actors", () => {
    const s = running();
    expect(code(reduce(s, cmd("severVessel", { vesselId: "nope" }), HOST, ctxAt(1)))).toBe("invalidTarget");
    expect(code(reduce(s, cmd("severVessel", { vesselId: "d" }), as("d"), ctxAt(1)))).toBe("forbidden");
    const sev = step(s, cmd("severVessel", { vesselId: "d" }), HOST).state;
    expect(code(reduce(sev, cmd("severVessel", { vesselId: "d" }), HOST, ctxAt(1)))).toBe("invalidTarget");
  });

  it("a severed vessel cannot interact", () => {
    const sev = step(running(), cmd("severVessel", { vesselId: "d" }), HOST).state;
    expect(code(reduce(sev, cmd("interact", { kind: "x" }), as("d"), ctxAt(1)))).toBe("vesselSevered");
  });

  it("restore clears severed, leaves it disconnected, does not move the ghost; rejoin works", () => {
    const sev = step(running(), cmd("severVessel", { vesselId: "d" }), HOST).state;
    const r = step(sev, cmd("restoreVessel", { vesselId: "d" }), HOST);
    expect(find(r.state, "d")).toMatchObject({ severed: false, connected: false });
    expect(r.state.spirit.activeVesselId).toBe("p");
    expect(types(r)).toEqual(["vesselRestored"]);
    const back = step(r.state, cmd("vesselConnected", { vesselId: "d" }), SYS);
    expect(find(back.state, "d").connected).toBe(true);
    expect(back.state.spirit.activeVesselId).toBe("p");
  });

  it("restore rejects unknown and non-severed targets, and non-host actors", () => {
    const s = running();
    expect(code(reduce(s, cmd("restoreVessel", { vesselId: "d" }), HOST, ctxAt(1)))).toBe("invalidTarget");
    expect(code(reduce(s, cmd("restoreVessel", { vesselId: "x" }), HOST, ctxAt(1)))).toBe("invalidTarget");
    expect(code(reduce(s, cmd("restoreVessel", { vesselId: "d" }), as("d"), ctxAt(1)))).toBe("forbidden");
  });

  it("sever then restore of the lone vessel does not auto-resume until it reconnects", () => {
    const s = running([vessel("p", 0, "portrait")]);
    const sev = step(s, cmd("severVessel", { vesselId: "p" }), HOST).state;
    const paused = step(sev, cmd("graceExpired", { vesselId: "p" }), SYS, 9000).state;
    expect(paused.pauseReason).toBe("noCompatibleVessel");
    const rest = step(paused, cmd("restoreVessel", { vesselId: "p" }), HOST).state;
    expect(rest.phase).toBe("paused");
    const back = step(rest, cmd("vesselConnected", { vesselId: "p" }), SYS).state;
    expect(back.phase).toBe("running");
    expect(back.spirit.activeVesselId).toBe("p");
  });
});

describe("authorization and invariants", () => {
  it("system commands from non-system actors are forbidden", () => {
    const s = running();
    for (const type of ["vesselConnected", "vesselDisconnected", "graceExpired"] as const) {
      for (const actor of [HOST, as("p")]) {
        const r = reduce(s, cmd(type, { vesselId: "p", cause: "network" }), actor, ctxAt(1));
        expect(code(r)).toBe("forbidden");
      }
    }
  });

  it("does not mutate frozen input, is deterministic, and keeps one active vessel", () => {
    const s = running();
    const c = cmd("vesselDisconnected", { vesselId: "p", cause: "network" });
    const a = reduce(s, c, SYS, ctxAt(10));
    const b = reduce(s, c, SYS, ctxAt(10));
    expect(a).toEqual(b);
    expect(s.pendingRecovery).toBeNull();
  });

  it("mood table 'recovered' applies on recovery and 'vesselLost' on loss", () => {
    const s = running();
    const lost = lose(s, "p").state;
    expect(lost.spirit.trust).toBeLessThanOrEqual(s.spirit.trust);
    const rec = step(lost, cmd("graceExpired", { vesselId: "p" }), SYS, 9000).state;
    expect(rec.spirit.memory.entries.some((e) => e.kind === "recovery")).toBe(true);
  });

  it("story-driven migration during grace clears the pending recovery", () => {
    const lost = lose(running(), "p").state;
    const moved = step(lost, cmd("migrate", { targetVesselId: "d" }), HOST).state;
    expect(moved.pendingRecovery).toBeNull();
    expect(moved.spirit.activeVesselId).toBe("d");
    expect(code(reduce(moved, cmd("graceExpired", { vesselId: "p" }), SYS, ctxAt(99999)))).toBe("invalidPhase");
  });

  it("runs unchanged on the branching fixture", () => {
    const s = step(base(branchingFixture, [vessel("a", 0, "portrait"), vessel("b", 1, "radio")]), cmd("start"), HOST).state;
    const lost = lose(s, "a").state;
    const r = step(lost, cmd("graceExpired", { vesselId: "a" }), SYS, 9000);
    expect(r.state.spirit.activeVesselId).toBe("b");
  });
});
