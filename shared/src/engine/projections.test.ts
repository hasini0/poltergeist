import { describe, expect, it } from "vitest";
import { branchingFixture, linearFixture } from "../__fixtures__/experiences.ts";
import type { Actor, Command } from "../protocol/commands.ts";
import { HostViewSchema, VesselViewSchema } from "../protocol/views.ts";
import type { Experience } from "../schema/experience.ts";
import type { SessionState } from "../schema/sessionState.ts";
import type { Vessel } from "../schema/vessel.ts";
import { createSessionState } from "./createSessionState.ts";
import type { Ctx } from "./ctx.ts";
import { projectForHost, projectForVessel } from "./projections.ts";
import { reduce } from "./reduce.ts";

const mkCtx = (): Ctx => {
  let n = 0;
  return { now: 1000, newId: () => `id${++n}` };
};
const HOST: Actor = { kind: "host" };
const as = (vesselId: string): Actor => ({ kind: "vessel", vesselId });
let cmdN = 0;
const cmd = (type: Command["type"], extra: Record<string, unknown> = {}): Command =>
  ({ type, commandId: `cmd-${String(++cmdN).padStart(8, "0")}`, ...extra }) as Command;
const vessel = (id: string, seq: number, role: Vessel["role"], over: Partial<Vessel["preferences"]> = {}): Vessel => ({
  vesselId: id,
  seq,
  role,
  virtual: false,
  connected: true,
  severed: false,
  preferences: { intensityOverride: "default", reducedMotion: false, captions: true, sound: true, ...over },
});
const step = (s: SessionState, c: Command, a: Actor): SessionState => {
  const r = reduce(s, c, a, mkCtx());
  if (!r.ok) throw new Error(`rejected: ${r.error.code}`);
  return r.state;
};
const init = (exp: Experience, vessels: Vessel[]): SessionState => ({
  ...createSessionState(exp, { sessionId: "sess-1" }, mkCtx()),
  vessels,
  nextSeq: vessels.length,
});

// Credentials live in the server's SessionRecord, never in SessionState. These stand in for them.
const JOIN_TOKEN = "JOINTOKEN-0123456789abcdef";
const HOST_CRED = "HOSTCRED-fedcba9876543210";
const RECONNECT_CREDS = ["RECONNECT-aaaa1111bbbb2222", "RECONNECT-cccc3333dddd4444"];

/** Linear run: p (portrait, friendly override) and d (detector, haunted override). */
function linearRunning(): SessionState {
  let s = init(linearFixture, [
    vessel("p", 0, "portrait", { intensityOverride: "friendly" }),
    vessel("d", 1, "detector", { intensityOverride: "haunted" }),
  ]);
  s = step(s, cmd("start"), HOST);
  return s;
}

const HAUNTED_ONLY = ["Who disturbs the dust?", "Beneath the rot...", "Take it."];

describe("projections", () => {
  it("both views parse and keep the same revision", () => {
    const s = linearRunning();
    const host = projectForHost(s, JOIN_TOKEN);
    const vp = projectForVessel(s, "p");
    const vd = projectForVessel(s, "d");
    expect(HostViewSchema.safeParse(host).success).toBe(true);
    expect(VesselViewSchema.safeParse(vp).success).toBe(true);
    expect(VesselViewSchema.safeParse(vd).success).toBe(true);
    expect(host.revision).toBe(s.revision);
    expect(vp?.revision).toBe(s.revision);
    expect(vd?.revision).toBe(s.revision);
  });

  it("unknown vesselId returns null and does not throw", () => {
    expect(projectForVessel(linearRunning(), "nope")).toBeNull();
  });

  it("survives a JSON round trip unchanged", () => {
    let s = linearRunning();
    s = step(s, cmd("interact", { kind: "greet" }), as("p"));
    const views = [projectForHost(s, JOIN_TOKEN), projectForVessel(s, "p"), projectForVessel(s, "d")];
    for (const v of views) expect(JSON.parse(JSON.stringify(v))).toEqual(v);
  });

  it("is pure: same input gives equal output and does not mutate state", () => {
    const s = linearRunning();
    const before = JSON.stringify(s);
    expect(projectForVessel(s, "p")).toEqual(projectForVessel(s, "p"));
    expect(projectForHost(s, JOIN_TOKEN)).toEqual(projectForHost(s, JOIN_TOKEN));
    expect(JSON.stringify(s)).toBe(before);
  });

  it("never serializes answers, credentials, or the join token into vessel views", () => {
    let s = linearRunning();
    s = step(s, cmd("interact", { kind: "greet" }), as("p"));
    const answers = linearFixture.puzzles.flatMap((p) => p.acceptedAnswers);
    const allViews = [
      JSON.stringify(projectForHost(s, JOIN_TOKEN)),
      JSON.stringify(projectForVessel(s, "p")),
      JSON.stringify(projectForVessel(s, "d")),
    ];
    for (const json of allViews) {
      for (const a of answers) expect(json).not.toContain(`"${a}"`);
      for (const c of [HOST_CRED, ...RECONNECT_CREDS]) expect(json).not.toContain(c);
      expect(json).not.toContain("acceptedAnswers");
      expect(json).not.toContain("pendingRecovery");
      expect(json).not.toContain("commandId");
    }
    expect(allViews[0]).toContain(JOIN_TOKEN);
    expect(allViews[1]).not.toContain(JOIN_TOKEN);
    expect(allViews[2]).not.toContain(JOIN_TOKEN);
  });

  it("does not leak answers of a choice puzzle through ordering or marks", () => {
    const s0 = init(branchingFixture, [vessel("r", 0, "radio")]);
    // Put the spirit at the vault node, where the choice puzzle is active.
    const s: SessionState = {
      ...s0,
      spirit: { ...s0.spirit, currentNodeId: "node-vault", currentSceneId: "scene-vault" },
    };
    const v = projectForVessel(s, "r");
    const puzzle = v?.activePuzzles.find((p) => p.id === "puzzle-chant");
    expect(puzzle?.choices?.slice().sort()).toEqual(["Ashby", "Lowell", "Marrow"]);
    expect(Object.keys(puzzle ?? {}).sort()).toEqual(["choices", "hint", "id", "interaction", "prompt", "role", "status"]);
    // Deterministic across projections.
    expect(projectForHost(s, JOIN_TOKEN).activePuzzles).toEqual(v?.activePuzzles);
  });

  it("shows only puzzles available at the current node plus solved ones", () => {
    let s = linearRunning();
    expect(projectForVessel(s, "p")?.activePuzzles).toEqual([]);
    s = step(s, cmd("interact", { kind: "greet" }), as("p"));
    const open = projectForVessel(s, "p")?.activePuzzles ?? [];
    expect(open.map((p) => [p.id, p.status])).toEqual([["puzzle-riddle", "available"]]);
    s = step(s, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "piano" }), as("p"));
    const after = projectForVessel(s, "p");
    expect(after?.activePuzzles.map((p) => [p.id, p.status])).toEqual([["puzzle-riddle", "solved"]]);
    expect(after?.solvedPuzzleIds).toEqual(["puzzle-riddle"]);
  });

  it("omits undiscovered clues entirely and includes discovered ones", () => {
    const s0 = linearRunning();
    const before = JSON.stringify(projectForVessel(s0, "p"));
    expect(before).not.toContain("clue-key");
    expect(before).not.toContain("loose cellar stair");
    let s = step(s0, cmd("interact", { kind: "greet" }), as("p"));
    s = step(s, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "piano" }), as("p"));
    const v = projectForVessel(s, "d");
    expect(v?.clues).toEqual([
      { id: "clue-key", essential: true, title: "The brass key", body: expect.stringContaining("cellar stair") },
    ]);
  });

  it("includes the clue role only for discovered clues, and omits the key when the clue has none", () => {
    const roled: Experience = {
      ...linearFixture,
      clues: linearFixture.clues.map((c) => (c.id === "clue-key" ? { ...c, role: "detector" as const } : c)),
    };
    const start = init(roled, [vessel("p", 0, "portrait"), vessel("d", 1, "detector")]);
    const run = step(step(start, cmd("start"), HOST), cmd("interact", { kind: "greet" }), as("p"));
    // Undiscovered: nothing about the clue, including its role, is projected.
    expect(JSON.stringify(projectForVessel(run, "p"))).not.toContain("clue-key");
    expect(JSON.stringify(projectForHost(run, JOIN_TOKEN))).not.toContain("clue-key");
    const solved = step(run, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "piano" }), as("p"));
    expect(projectForVessel(solved, "p")?.clues[0]?.role).toBe("detector");
    expect(projectForHost(solved, JOIN_TOKEN).clues[0]?.role).toBe("detector");
    // A clue authored without a role carries no role key.
    let s2 = linearRunning();
    s2 = step(s2, cmd("interact", { kind: "greet" }), as("p"));
    s2 = step(s2, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "piano" }), as("p"));
    const plain = projectForVessel(s2, "p");
    expect(plain?.clues[0]).not.toHaveProperty("role");
  });
  it("Friendly view never contains haunted-only text; haunted view gets haunted text", () => {
    let s = linearRunning();
    s = step(s, cmd("interact", { kind: "greet" }), as("p"));
    s = step(s, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "piano" }), as("p"));
    const friendly = JSON.stringify(projectForVessel(s, "p"));
    const haunted = JSON.stringify(projectForVessel(s, "d"));
    for (const t of HAUNTED_ONLY) expect(friendly).not.toContain(t);
    expect(haunted).toContain("Take it. The brass key");
    // Essential text present for Friendly.
    const fv = projectForVessel(s, "p");
    expect(fv?.effectiveIntensity).toBe("friendly");
    expect(fv?.suppressFrightEffects).toBe(true);
    expect(fv?.latestDialogue?.text).toBe("The brass key is hidden behind the loose cellar stair.");
    expect(fv?.latestDialogue?.essential).toBe(true);
    expect(projectForVessel(s, "d")?.suppressFrightEffects).toBe(false);
  });

  it("host uses the session default intensity, including in the event log", () => {
    let s = linearRunning();
    s = step(s, cmd("interact", { kind: "greet" }), as("p"));
    s = step(s, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "piano" }), as("p"));
    expect(s.sessionDefaultIntensity).toBe("friendly");
    const host = JSON.stringify(projectForHost(s, JOIN_TOKEN));
    for (const t of HAUNTED_ONLY) expect(host).not.toContain(t);
    const hauntedHost = JSON.stringify(projectForHost({ ...s, sessionDefaultIntensity: "haunted" }, JOIN_TOKEN));
    expect(hauntedHost).toContain("Take it. The brass key");
  });

  it("preferences change only presentation fields, not clues, puzzles or progress", () => {
    let s = linearRunning();
    s = step(s, cmd("interact", { kind: "greet" }), as("p"));
    const a = projectForVessel(s, "p");
    const s2: SessionState = {
      ...s,
      vessels: s.vessels.map((v) =>
        v.vesselId === "p"
          ? { ...v, preferences: { intensityOverride: "haunted", reducedMotion: true, captions: false, sound: false } }
          : v,
      ),
    };
    const b = projectForVessel(s2, "p");
    expect(b?.clues).toEqual(a?.clues);
    expect(b?.activePuzzles).toEqual(a?.activePuzzles);
    expect(b?.solvedPuzzleIds).toEqual(a?.solvedPuzzleIds);
    expect(b?.spirit).toEqual(a?.spirit);
    expect(b?.revision).toBe(a?.revision);
    expect(b?.suppressFrightEffects).toBe(false);
  });
});
