import { describe, expect, it } from "vitest";
import { branchingFixture, linearFixture } from "../__fixtures__/experiences.ts";
import type { Actor, Command } from "../protocol/commands.ts";
import type { Experience, StoryNode } from "../schema/experience.ts";
import { SessionStateSchema } from "../schema/sessionState.ts";
import type { SessionState } from "../schema/sessionState.ts";
import type { Vessel } from "../schema/vessel.ts";
import { createSessionState } from "./createSessionState.ts";
import type { Ctx } from "./ctx.ts";
import { reduce } from "./reduce.ts";
import { MAX_AUTO_STEPS } from "./story.ts";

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
    ...createSessionState(exp, { sessionId: "s1" }, mkCtx()),
    vessels,
    nextSeq: vessels.length,
  });
const ok = (r: ReturnType<typeof reduce>) => {
  if (!r.ok) throw new Error(`rejected: ${r.error.code} ${r.error.message}`);
  return { ...r, state: deepFreeze(r.state) };
};
const code = (r: ReturnType<typeof reduce>) => (r.ok ? "ok" : r.error.code);
const run = (s: SessionState, c: Command, a: Actor) => ok(reduce(s, c, a, mkCtx()));

const linearStart = (vessels: Vessel[]) => run(base(linearFixture, vessels), cmd("start"), HOST).state;
const PD = () => [vessel("p", 0, "portrait"), vessel("d", 1, "detector")];

/** Inline experience built from nodes (data only; nothing from content/). */
function inline(nodes: StoryNode[], startNodeId = nodes[0]?.id ?? "n"): Experience {
  return {
    ...linearFixture,
    id: "inline",
    startSceneId: "scene-attic",
    startNodeId,
    scenes: [{ id: "scene-attic", compatibleRoles: ["portrait"] }],
    nodes,
    puzzles: [],
    clues: [],
    dialogues: [],
    folklore: [],
  };
}
const node = (id: string, onEnter: StoryNode["onEnter"], edges: StoryNode["edges"] = []): StoryNode => ({
  id,
  sceneId: "scene-attic",
  onEnter,
  activePuzzleIds: [],
  edges,
});

describe("start runs the start node's onEnter", () => {
  it("emits said with both lines, stores lastSaid, stamps ids, bumps revision once", () => {
    const r = run(base(linearFixture, PD()), cmd("start"), HOST);
    expect(r.state.revision).toBe(1);
    expect(r.events.map((e) => e.type)).toEqual(["sessionStarted", "spiritMigrated", "said"]);
    expect(r.events.map((e) => e.eventId)).toEqual(["s1:1:0", "s1:1:1", "s1:1:2"]);
    const said = r.events[2];
    expect(said?.type === "said" && said.lines).toEqual({
      friendly: "Hello, visitor. Is someone there?",
      haunted: "Who disturbs the dust?",
    });
    expect(r.state.lastSaid).toEqual({
      dialogueId: "dlg-greet",
      revision: 1,
      lines: { friendly: "Hello, visitor. Is someone there?", haunted: "Who disturbs the dust?" },
      essential: false,
    });
    expect(SessionStateSchema.safeParse(r.state).success).toBe(true);
  });

  it("does not emit said (or touch lastSaid) when both lines are empty", () => {
    const exp: Experience = {
      ...inline([node("n", [{ type: "say", dialogueId: "d" }])]),
      dialogues: [
        {
          id: "d",
          essential: false,
          variants: [{ id: "v", mood: "angry", intensity: "haunted", text: "x" }],
        },
      ],
    };
    // curious mood: no exact match, but same-intensity fallback only for haunted -> haunted line exists.
    const r1 = run(base(exp, [vessel("p", 0, "portrait")]), cmd("start"), HOST);
    const said = r1.events.find((e) => e.type === "said");
    expect(said?.type === "said" && said.lines).toEqual({ friendly: "", haunted: "x" }); // Friendly never gets Haunted text
    const empty: Experience = {
      ...exp,
      dialogues: [{ id: "d", essential: false, variants: [{ id: "v", mood: "angry", intensity: "haunted", text: "" }] }],
    };
    const r2 = run(base(empty, [vessel("p", 0, "portrait")]), cmd("start"), HOST);
    expect(r2.events.some((e) => e.type === "said")).toBe(false);
    expect(r2.state.lastSaid).toBeNull();
  });
});

describe("interact, puzzles and story flow (linear fixture)", () => {
  it("runs the whole chain, with scene-change migration, migrationSkipped and endExperience", () => {
    let s = linearStart(PD());
    expect(s.spirit.activeVesselId).toBe("p");

    const greet = run(s, cmd("interact", { kind: "greet" }), as("p"));
    s = greet.state;
    expect(s.spirit.currentNodeId).toBe("node-riddle");
    expect(s.spirit.memory.entries.some((e) => e.kind === "interaction")).toBe(true);

    const wrong = run(s, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "forte" }), as("p"));
    expect(wrong.events.map((e) => e.type)).toEqual(["puzzleFailed", "moodChanged"]);
    expect(wrong.state.solvedPuzzleIds).toEqual([]);
    s = wrong.state;

    const right = run(s, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "  A   PIANO " }), as("p"));
    s = right.state;
    expect(s.solvedPuzzleIds).toEqual(["puzzle-riddle"]);
    expect(s.spirit.unlockedClueIds).toEqual(["clue-key"]);
    expect(s.spirit.memory.discoveredClueIds).toEqual(["clue-key"]);
    // Entered the cellar: portrait is not compatible there, so the spirit moved to the detector.
    expect(s.spirit.currentNodeId).toBe("node-cellar");
    expect(s.spirit.activeVesselId).toBe("d");
    const types = right.events.map((e) => e.type);
    expect(types).toContain("puzzleSolved");
    expect(types).toContain("clueDiscovered");
    expect(types).toContain("spiritMigrated");
    expect(types).toContain("migrationSkipped"); // the detector is already the active vessel
    expect(types).toContain("said");
    expect(right.state.revision).toBe(s.revision);
    expect(new Set(right.events.map((e) => e.revision))).toEqual(new Set([s.revision]));
    expect(right.events.map((e) => e.index)).toEqual(right.events.map((_, i) => i));

    const end = run(s, cmd("interact", { kind: "listen" }), as("d"));
    expect(end.state.phase).toBe("ended");
    expect(end.state.spirit.lifecycle).toBe("released");
    expect(end.events.map((e) => e.type)).toContain("experienceEnded");
    expect(code(reduce(end.state, cmd("interact", { kind: "x" }), as("d"), mkCtx()))).toBe("invalidPhase");
  });

  it("never stores the submitted or accepted answers in events, memory or lastSaid", () => {
    const s = run(linearStart(PD()), cmd("interact", { kind: "greet" }), as("p")).state;
    const w = run(s, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "zzsecretguess" }), as("p"));
    const r = run(w.state, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "piano" }), as("p"));
    for (const out of [w, r]) {
      const blob = JSON.stringify([out.events, out.state.spirit.memory, out.state.lastSaid, out.state.eventLog]);
      expect(blob).not.toContain("zzsecretguess");
      expect(blob.toLowerCase()).not.toContain("piano");
    }
  });

  it("puzzleNotActive for unknown, inactive and solved puzzles; rejection changes nothing", () => {
    const s0 = linearStart(PD());
    for (const id of ["nope", "puzzle-riddle"]) {
      // node-intro has no active puzzles
      const r = reduce(s0, cmd("submitPuzzle", { puzzleId: id, answer: "piano" }), as("p"), mkCtx());
      expect(code(r)).toBe("puzzleNotActive");
    }
    const s1 = run(s0, cmd("interact", { kind: "greet" }), as("p")).state;
    const solved = run(s1, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "piano" }), as("p")).state;
    expect(code(reduce(solved, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "piano" }), as("d"), mkCtx()))).toBe(
      "puzzleNotActive",
    );
    expect(s0.revision).toBe(1);
  });

  it("pauses with noCompatibleVessel when a scene change finds no compatible vessel", () => {
    let s = linearStart([vessel("p", 0, "portrait")]);
    s = run(s, cmd("interact", { kind: "greet" }), as("p")).state;
    const r = run(s, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "piano" }), as("p"));
    expect(r.state.phase).toBe("paused");
    expect(r.state.pauseReason).toBe("noCompatibleVessel");
    expect(r.state.spirit.activeVesselId).toBeNull();
    expect(r.events.map((e) => e.type)).toContain("sessionPaused");
    expect(SessionStateSchema.safeParse(r.state).success).toBe(true);
  });

  it("interact edges respect the sender's role and the first listed edge wins", () => {
    const exp = inline([
      node(
        "a",
        [],
        [
          { trigger: { type: "interaction", kind: "k", role: "radio" }, targetNodeId: "r" },
          { trigger: { type: "interaction", kind: "k" }, targetNodeId: "first" },
          { trigger: { type: "interaction", kind: "k" }, targetNodeId: "second" },
        ],
      ),
      node("r", []),
      node("first", []),
      node("second", []),
    ]);
    const s = run(base(exp, [vessel("p", 0, "portrait")]), cmd("start"), HOST).state;
    const r = run(s, cmd("interact", { kind: "k" }), as("p"));
    expect(r.state.spirit.currentNodeId).toBe("first");
    const stay = run(s, cmd("interact", { kind: "other" }), as("p"));
    expect(stay.state.spirit.currentNodeId).toBe("a");
  });

  it("unlocks clues and folklore exactly once and a clueUnlocked edge fires", () => {
    const exp: Experience = {
      ...inline([
        node(
          "a",
          [
            { type: "unlockClue", clueId: "c" },
            { type: "unlockClue", clueId: "c" },
            { type: "unlockFolklore", folkloreId: "f" },
            { type: "unlockFolklore", folkloreId: "f" },
          ],
          [{ trigger: { type: "clueUnlocked", clueId: "c" }, targetNodeId: "b" }],
        ),
        node("b", []),
      ]),
      clues: [{ id: "c", essential: false, title: "t", body: "b" }],
      folklore: [{ id: "f", title: "t", source: "s" }],
    };
    const r = run(base(exp, [vessel("p", 0, "portrait")]), cmd("start"), HOST);
    expect(r.state.spirit.unlockedClueIds).toEqual(["c"]);
    expect(r.state.spirit.unlockedFolkloreIds).toEqual(["f"]);
    expect(r.events.filter((e) => e.type === "clueDiscovered")).toHaveLength(1);
    expect(r.events.filter((e) => e.type === "folkloreUnlocked")).toHaveLength(1);
    expect(r.state.spirit.currentNodeId).toBe("b");
  });

  it("memory stays bounded at 200 and trust/energy stay clamped", () => {
    const exp = inline([node("a", [{ type: "adjustTrust", delta: 1000 }, { type: "adjustEnergy", delta: -1000 }])]);
    let s = run(base(exp, [vessel("p", 0, "portrait")]), cmd("start"), HOST).state;
    expect([s.spirit.trust, s.spirit.energy]).toEqual([100, 0]);
    for (let i = 0; i < 230; i++) s = run(s, cmd("interact", { kind: "x".repeat(500) }), as("p")).state;
    expect(s.spirit.memory.entries.length).toBeLessThanOrEqual(200);
    expect(s.spirit.memory.entries.every((e) => JSON.stringify(e.data).length < 200)).toBe(true);
    expect(s.spirit.trust).toBeLessThanOrEqual(100);
  });

  it("interact rejects unknown and severed vessels and non-running phases", () => {
    const s = linearStart([vessel("p", 0, "portrait"), vessel("x", 1, "radio", { severed: true })]);
    expect(code(reduce(s, cmd("interact", { kind: "k" }), as("zz"), mkCtx()))).toBe("invalidTarget");
    expect(code(reduce(s, cmd("interact", { kind: "k" }), as("x"), mkCtx()))).toBe("vesselSevered");
    const paused = run(s, cmd("pause"), HOST).state;
    expect(code(reduce(paused, cmd("interact", { kind: "k" }), as("p"), mkCtx()))).toBe("invalidPhase");
  });

  it("runs the branching fixture through the same reducer", () => {
    const vs = [vessel("p", 0, "portrait"), vessel("d", 1, "detector"), vessel("r", 2, "radio")];
    let s = run(base(branchingFixture, vs), cmd("start"), HOST).state;
    expect(s.spirit.unlockedFolkloreIds).toEqual(["folk-athens"]);
    s = run(s, cmd("interact", { kind: "knock" }), as("p")).state;
    expect(s.spirit.currentNodeId).toBe("node-study");
    expect(s.spirit.activeVesselId).toBe("d");
    s = run(s, cmd("submitPuzzle", { puzzleId: "puzzle-cipher", answer: "1893" }), as("d")).state;
    expect(s.spirit.currentNodeId).toBe("node-vault"); // clueUnlocked edge
    expect(s.spirit.activeVesselId).toBe("r");
    expect(s.spirit.mood).toBe("friendly");
  });
});

describe("automatic step cap", () => {
  const cyc = inline([node("a", [{ type: "goToNode", nodeId: "b" }]), node("b", [{ type: "goToNode", nodeId: "a" }])]);

  it("rejects a cyclic start deterministically with invalidExperience and changes nothing", () => {
    const s = base(cyc, [vessel("p", 0, "portrait")]);
    const a = reduce(s, cmd("start"), HOST, mkCtx());
    const b = reduce(s, cmd("start"), HOST, mkCtx());
    expect(a).toEqual(b);
    expect(code(a)).toBe("invalidExperience");
    expect(s.phase).toBe("lobby");
    expect(s.revision).toBe(0);
  });

  it("rejects a cycle reached through an interaction edge; state, revision and events untouched", () => {
    const exp = inline([
      node("s", [], [{ trigger: { type: "interaction", kind: "go" }, targetNodeId: "a" }]),
      node("a", [{ type: "goToNode", nodeId: "b" }]),
      node("b", [{ type: "say", dialogueId: "none" }, { type: "goToNode", nodeId: "a" }]),
    ]);
    const s = run(base(exp, [vessel("p", 0, "portrait")]), cmd("start"), HOST).state;
    const r = reduce(s, cmd("interact", { kind: "go" }), as("p"), mkCtx());
    expect(code(r)).toBe("invalidExperience");
    expect(s.revision).toBe(1);
    expect(s.spirit.currentNodeId).toBe("s");
    // Still playable: other commands keep working.
    expect(run(s, cmd("interact", { kind: "noop" }), as("p")).state.revision).toBe(2);
  });

  it("allows exactly MAX_AUTO_STEPS node entries and rejects one more", () => {
    const chain = (n: number): Experience =>
      inline(
        Array.from({ length: n }, (_, i) =>
          node(`n${i}`, i < n - 1 ? [{ type: "goToNode", nodeId: `n${i + 1}` }] : []),
        ),
      );
    const okRun = run(base(chain(MAX_AUTO_STEPS), [vessel("p", 0, "portrait")]), cmd("start"), HOST);
    expect(okRun.state.spirit.currentNodeId).toBe(`n${MAX_AUTO_STEPS - 1}`);
    const over = reduce(base(chain(MAX_AUTO_STEPS + 1), [vessel("p", 0, "portrait")]), cmd("start"), HOST, mkCtx());
    expect(code(over)).toBe("invalidExperience");
  });

  it("goToNode skips the remaining on-enter actions", () => {
    const exp = inline([
      node("a", [{ type: "goToNode", nodeId: "b" }, { type: "adjustTrust", delta: 50 }]),
      node("b", []),
    ]);
    const s = run(base(exp, [vessel("p", 0, "portrait")]), cmd("start"), HOST).state;
    expect(s.spirit.currentNodeId).toBe("b");
    expect(s.spirit.trust).toBe(20);
  });
});

describe("wrong-vessel puzzles and disconnected vessels", () => {
  // linear puzzle role: portrait; node-riddle scene-attic compatibleRoles: portrait, detector.
  const atRiddle = (vs: Vessel[]) => {
    const s = linearStart(vs);
    return run(s, cmd("interact", { kind: "greet" }), as(vs[0]?.vesselId ?? "p")).state;
  };
  const submit = (s: SessionState, who: string) =>
    reduce(s, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "piano" }), as(who), mkCtx());

  it("rejects a compatible other-role vessel while the puzzle's role vessel is connected", () => {
    const s = atRiddle(PD());
    expect(code(submit(s, "d"))).toBe("forbidden");
  });

  it("allows a connected compatible vessel when the puzzle's role vessel is disconnected", () => {
    const s0 = atRiddle(PD());
    const s = deepFreeze({ ...s0, vessels: s0.vessels.map((v) => (v.vesselId === "p" ? { ...v, connected: false } : v)) });
    const r = submit(s, "d");
    expect(r.ok).toBe(true);
    expect(r.ok && r.state.solvedPuzzleIds).toEqual(["puzzle-riddle"]);
  });

  it("allows it when the puzzle's role vessel is severed, but not from a disconnected/severed/incompatible submitter", () => {
    const s0 = atRiddle([...PD(), vessel("r", 2, "radio")]);
    const sev = deepFreeze({ ...s0, vessels: s0.vessels.map((v) => (v.vesselId === "p" ? { ...v, severed: true } : v)) });
    expect(submit(sev, "d").ok).toBe(true);
    expect(code(submit(sev, "r"))).toBe("forbidden"); // radio is not compatible with the attic scene
    expect(code(submit(sev, "p"))).toBe("vesselSevered");
  });

  it("does not let a vessel with no role answer", () => {
    const s0 = atRiddle([...PD(), vessel("n", 2, null)]);
    const gone = deepFreeze({ ...s0, vessels: s0.vessels.map((v) => (v.vesselId === "p" ? { ...v, connected: false } : v)) });
    expect(code(submit(gone, "n"))).toBe("forbidden");
  });
});

describe("migrate", () => {
  it("moves atomically, preserves the spirit and appends one migration entry", () => {
    const s = linearStart([vessel("p", 0, "portrait"), vessel("d", 1, "detector")]);
    const r = run(s, cmd("migrate", { targetVesselId: "d" }), HOST);
    expect(r.state.revision).toBe(s.revision + 1);
    expect(r.state.spirit.activeVesselId).toBe("d");
    expect(r.state.spirit.lifecycle).toBe("manifested");
    expect(r.events).toEqual([
      expect.objectContaining({ type: "spiritMigrated", fromVesselId: "p", toVesselId: "d" }),
    ]);
    const { activeVesselId: _a, memory: m1, ...rest1 } = s.spirit;
    const { activeVesselId: _b, memory: m2, ...rest2 } = r.state.spirit;
    expect(rest2).toEqual(rest1);
    expect(m2.nicknames).toEqual(m1.nicknames);
    expect(m2.discoveredClueIds).toEqual(m1.discoveredClueIds);
    expect(m2.entries.slice(0, m1.entries.length)).toEqual(m1.entries);
    expect(m2.entries).toHaveLength(m1.entries.length + 1);
    expect(m2.entries.at(-1)?.kind).toBe("migration");
  });

  it("rejects self, unknown, disconnected, severed and incompatible targets and non-running phases", () => {
    const vs = [
      vessel("p", 0, "portrait"),
      vessel("off", 1, "detector", { connected: false }),
      vessel("sev", 2, "detector", { severed: true }),
      vessel("rad", 3, "radio"),
      vessel("none", 4, null),
    ];
    const s = linearStart(vs);
    for (const t of ["p", "zz", "off", "sev", "rad", "none"]) {
      expect(code(reduce(s, cmd("migrate", { targetVesselId: t }), HOST, mkCtx()))).toBe("invalidTarget");
    }
    const paused = run(s, cmd("pause"), HOST).state;
    expect(code(reduce(paused, cmd("migrate", { targetVesselId: "p" }), HOST, mkCtx()))).toBe("invalidPhase");
    expect(code(reduce(s, cmd("migrate", { targetVesselId: "p" }), as("p"), mkCtx()))).toBe("forbidden");
  });

  it("migrateToRole action moves to the first vessel with that role and keeps memory", () => {
    const exp = inline([node("a", [{ type: "migrateToRole", role: "detector" }])]);
    const withScene: Experience = {
      ...exp,
      scenes: [{ id: "scene-attic", compatibleRoles: ["portrait", "detector"] }],
    };
    const s = run(
      base(withScene, [vessel("p", 0, "portrait"), vessel("d2", 2, "detector"), vessel("d1", 1, "detector")]),
      cmd("start"),
      HOST,
    ).state;
    expect(s.spirit.activeVesselId).toBe("d1");
    expect(s.spirit.memory.entries.at(-1)?.kind).toBe("migration");
  });
});

describe("accepted-command accounting", () => {
  it("bumps revision exactly once and does not mutate frozen inputs", () => {
    const s = linearStart(PD());
    const s1 = run(s, cmd("interact", { kind: "greet" }), as("p")).state;
    const r = run(s1, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "piano" }), as("p"));
    expect(r.events.length).toBeGreaterThan(3);
    expect(r.state.revision).toBe(s1.revision + 1);
    expect(r.state.eventLog.slice(-r.events.length)).toEqual(r.events);
  });
});
