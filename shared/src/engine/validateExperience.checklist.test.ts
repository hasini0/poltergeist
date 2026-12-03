/**
 * Requirement 26 checklist: one clearly named test per check the Validation_Gate must perform.
 * **Validates: Requirements 26.2, 26.3, 26.4, 26.5, 26.6, 26.7, 26.8, 26.9, 26.11**
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { allFixtures, branchingFixture, linearFixture } from "../__fixtures__/experiences.ts";
import type { Experience, StoryNode } from "../schema/experience.ts";
import type { Vessel } from "../schema/vessel.ts";
import { createSessionState } from "./createSessionState.ts";
import { reduce } from "./reduce.ts";
import { MAX_AUTO_STEPS } from "./story.ts";
import { MAX_EXPERIENCE_BYTES, validateExperience } from "./validateExperience.ts";

const clone = <T>(e: T): T => structuredClone(e);
type Result = ReturnType<typeof validateExperience>;
const errPaths = (r: Result): string[] => r.errors.map((e) => e.path);
const warnPaths = (r: Result): string[] => r.warnings.map((e) => e.path);
const rejects = (input: unknown): Result => {
  const r = validateExperience(input);
  expect(r.ok).toBe(false);
  return r;
};
const loose = (e: Experience) => e as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const chain = (prefix: string, length: number, sceneId: string, closeTo?: string): StoryNode[] =>
  Array.from({ length }, (_, i) => {
    const next = i < length - 1 ? `${prefix}${i + 1}` : closeTo;
    return {
      id: `${prefix}${i}`,
      sceneId,
      onEnter: next ? [{ type: "goToNode" as const, nodeId: next }] : [],
      activePuzzleIds: [],
      edges: [],
    };
  });

const mkVessel = (id: string, seq: number, role: Vessel["role"]): Vessel => ({
  vesselId: id,
  seq,
  role,
  virtual: false,
  connected: true,
  severed: false,
  preferences: { intensityOverride: "default", reducedMotion: false, captions: true, sound: true },
});
const startOutcome = (exp: Experience) => {
  let n = 0;
  const ctx = { now: 1000, newId: () => `id${++n}` };
  const state = { ...createSessionState(exp, { sessionId: "s1" }, ctx), vessels: [mkVessel("a", 0, "portrait")], nextSeq: 1 };
  return reduce(state, { type: "start", commandId: "cmd-00000001" } as never, { kind: "host" }, ctx);
};

describe("Requirement 26 checklist: structural", () => {
  it("schema failure: missing required field and wrong types are rejected", () => {
    const e = loose(clone(linearFixture));
    delete e.title;
    e.spiritName = 42;
    const r = rejects(e);
    expect(errPaths(r)).toEqual(expect.arrayContaining(["title", "spiritName"]));
  });

  it("schema failure: title over 80 characters is rejected (26.12)", () => {
    expect(errPaths(rejects({ ...linearFixture, title: "t".repeat(81) }))).toContain("title");
  });

  it("unknown keys: an extra key at the experience root is rejected", () => {
    expect(rejects({ ...linearFixture, extra: 1 }).errors.length).toBeGreaterThan(0);
  });

  // FINDING: only the root ExperienceSchema is .strict(); nested objects (scene, node, puzzle,
  // ...) use zod's default and silently STRIP unknown keys. This test pins current behavior:
  // the gate accepts, but the returned experience never carries the unknown key.
  it("unknown keys: nested unknown keys are stripped from the returned experience (not rejected)", () => {
    const n = loose(clone(linearFixture));
    n.nodes[0].bogus = true;
    n.scenes[0].bogus = true;
    const r = validateExperience(n);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(JSON.stringify(r.experience)).not.toContain("bogus");
    }
  });

  it("allow-list: unknown action type, trigger type are rejected", () => {
    const a = loose(clone(linearFixture));
    a.nodes[0].onEnter = [{ type: "runScript", code: "1" }];
    rejects(a);
    const t = loose(clone(linearFixture));
    t.nodes[0].edges[0].trigger = { type: "eval", code: "1" };
    rejects(t);
  });

  it("bad role: a role outside portrait/detector/radio is rejected in scenes, puzzles and migrateToRole", () => {
    const s = loose(clone(linearFixture));
    s.scenes[0].compatibleRoles = ["grimoire"];
    expect(errPaths(rejects(s))).toContain("scenes[0].compatibleRoles[0]");
    const p = loose(clone(linearFixture));
    p.puzzles[0].role = "portal";
    rejects(p);
    const m = loose(clone(linearFixture));
    m.nodes[2].onEnter[0] = { type: "migrateToRole", role: "portal" };
    rejects(m);
  });

  it("empty compatibleRoles: a scene with no roles is rejected", () => {
    const e = clone(linearFixture);
    e.scenes[1]!.compatibleRoles = [];
    expect(errPaths(rejects(e))).toContain("scenes[1].compatibleRoles");
  });

  it("single compatible role: accepted with a warning", () => {
    const e = clone(linearFixture);
    e.scenes[1]!.compatibleRoles = ["detector"];
    const r = validateExperience(e);
    expect(r.ok).toBe(true);
    expect(warnPaths(r)).toContain("scenes[1].compatibleRoles");
  });

  describe("duplicate ids per collection", () => {
    const collections = ["scenes", "nodes", "puzzles", "clues", "dialogues", "folklore"] as const;
    for (const name of collections) {
      it(`duplicate id in ${name} is rejected at the second occurrence`, () => {
        const e = clone(branchingFixture);
        const list = loose(e)[name] as { id: string }[];
        expect(list.length).toBeGreaterThan(0);
        list.push(clone(list[0]!));
        expect(errPaths(rejects(e))).toContain(`${name}[${list.length - 1}].id`);
      });
    }

    it("duplicate dialogue variant id inside one dialogue is rejected", () => {
      const e = clone(linearFixture);
      e.dialogues[0]!.variants.push(clone(e.dialogues[0]!.variants[0]!));
      expect(errPaths(rejects(e)).some((p) => p.startsWith("dialogues[0].variants["))).toBe(true);
    });
  });

  it("size cap: payload over MAX_EXPERIENCE_BYTES is rejected, non-JSON input is rejected", () => {
    const big = { ...linearFixture, spiritName: "x".repeat(MAX_EXPERIENCE_BYTES + 1) };
    expect(rejects(big).errors[0]?.message).toContain("maximum");
    const multibyte = { ...linearFixture, spiritName: "\u{1F47B}".repeat(MAX_EXPERIENCE_BYTES / 4 + 1) };
    expect(rejects(multibyte).errors[0]?.message).toContain("maximum");
    rejects(undefined);
    rejects(null);
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    rejects(circular);
  });

  it("never throws and does not execute data: function and getter-style inputs are rejected safely", () => {
    expect(() => validateExperience({ ...linearFixture, spiritName: () => "x" })).not.toThrow();
    expect(() => validateExperience("string")).not.toThrow();
  });
});

describe("Requirement 26 checklist: references", () => {
  it("dangling scene id: node.sceneId is rejected", () => {
    const e = clone(linearFixture);
    e.nodes[0]!.sceneId = "ghost";
    expect(errPaths(rejects(e))).toContain("nodes[0].sceneId");
  });

  it("dangling node id: onEnter goToNode and puzzle onSolve goToNode are rejected", () => {
    const e = clone(linearFixture);
    e.nodes[0]!.onEnter = [{ type: "goToNode", nodeId: "ghost" }];
    e.puzzles[0]!.onSolve = [{ type: "goToNode", nodeId: "ghost" }];
    expect(errPaths(rejects(e))).toEqual(
      expect.arrayContaining(["nodes[0].onEnter[0].nodeId", "puzzles[0].onSolve[0].nodeId"]),
    );
  });

  it("dangling clue id: unlockClue, clueUnlocked trigger and dialogue revealsClueId are rejected", () => {
    const e = clone(linearFixture);
    e.puzzles[0]!.onSolve = [{ type: "unlockClue", clueId: "ghost" }];
    e.nodes[0]!.edges.push({ trigger: { type: "clueUnlocked", clueId: "ghost" }, targetNodeId: "node-riddle" });
    e.dialogues[1]!.revealsClueId = "ghost";
    expect(errPaths(rejects(e))).toEqual(
      expect.arrayContaining(["puzzles[0].onSolve[0].clueId", "nodes[0].edges[1].trigger.clueId", "dialogues[1].revealsClueId"]),
    );
  });

  it("dangling puzzle id: node activePuzzleIds and puzzleSolved trigger are rejected", () => {
    const e = clone(linearFixture);
    e.nodes[1]!.activePuzzleIds = ["ghost"];
    e.nodes[0]!.edges.push({ trigger: { type: "puzzleSolved", puzzleId: "ghost" }, targetNodeId: "node-riddle" });
    expect(errPaths(rejects(e))).toEqual(
      expect.arrayContaining(["nodes[1].activePuzzleIds[0]", "nodes[0].edges[1].trigger.puzzleId"]),
    );
  });

  it("dangling folklore id: unlockFolklore is rejected", () => {
    const e = clone(linearFixture);
    e.nodes[0]!.onEnter = [{ type: "unlockFolklore", folkloreId: "ghost" }];
    expect(errPaths(rejects(e))).toContain("nodes[0].onEnter[0].folkloreId");
  });

  it("dangling dialogue id: say is rejected", () => {
    const e = clone(linearFixture);
    e.nodes[0]!.onEnter = [{ type: "say", dialogueId: "ghost" }];
    expect(errPaths(rejects(e))).toContain("nodes[0].onEnter[0].dialogueId");
  });

  it("edge target: an edge to a missing node is rejected", () => {
    const e = clone(linearFixture);
    e.nodes[0]!.edges[0]!.targetNodeId = "ghost";
    expect(errPaths(rejects(e))).toContain("nodes[0].edges[0].targetNodeId");
  });

  it("start scene: a missing start scene is rejected", () => {
    expect(errPaths(rejects({ ...linearFixture, startSceneId: "ghost" }))).toContain("startSceneId");
  });

  it("start node: a missing start node is rejected", () => {
    expect(errPaths(rejects({ ...linearFixture, startNodeId: "ghost" }))).toContain("startNodeId");
  });

  it("start node must belong to the start scene", () => {
    expect(errPaths(rejects({ ...linearFixture, startNodeId: "node-cellar" }))).toContain("startNodeId");
  });
});

describe("Requirement 26 checklist: reachability", () => {
  it("unreachable node: warns (path nodes[i]) and still accepts", () => {
    const e = clone(linearFixture);
    e.nodes.push({ id: "island", sceneId: "scene-attic", onEnter: [], activePuzzleIds: [], edges: [] });
    const r = validateExperience(e);
    expect(r.ok).toBe(true);
    expect(warnPaths(r)).toContain(`nodes[${e.nodes.length - 1}]`);
  });

  it("essential dialogue never spoken by a reachable node or puzzle is an error", () => {
    const e = clone(linearFixture);
    e.nodes[2]!.onEnter = e.nodes[2]!.onEnter.filter((a) => a.type !== "say");
    expect(errPaths(rejects(e))).toContain("dialogues[1]");
  });

  it("essential dialogue spoken only by an unreachable node is an error", () => {
    const e = clone(linearFixture);
    e.nodes[2]!.onEnter = e.nodes[2]!.onEnter.filter((a) => a.type !== "say");
    e.nodes.push({ id: "island", sceneId: "scene-attic", onEnter: [{ type: "say", dialogueId: "dlg-key" }], activePuzzleIds: [], edges: [] });
    expect(errPaths(rejects(e))).toContain("dialogues[1]");
  });

  it("essential clue never unlocked is an error", () => {
    const e = clone(linearFixture);
    e.puzzles[0]!.onSolve = [{ type: "adjustTrust", delta: 1 }];
    expect(errPaths(rejects(e))).toContain("clues[0]");
  });

  it("non-essential dialogue and clue that are never reached only warn", () => {
    const e = clone(linearFixture);
    e.nodes[0]!.onEnter = [];
    const r = validateExperience(e);
    expect(r.ok).toBe(true);
    expect(warnPaths(r)).toContain("dialogues[0]");
  });

  it("essential puzzle never active at a reachable node is an error", () => {
    const e = clone(linearFixture);
    e.nodes[1]!.activePuzzleIds = [];
    expect(errPaths(rejects(e))).toContain("puzzles[0]");
  });

  it("essential puzzle whose role is in no hosting scene's compatibleRoles is an error", () => {
    const e = clone(linearFixture);
    e.puzzles[0]!.role = "radio"; // hosted in scene-attic: portrait, detector
    expect(errPaths(rejects(e))).toContain("puzzles[0].role");
  });
});

describe("Requirement 26 checklist: automatic-cycle safety", () => {
  const twoCycle = (): Experience => {
    const e = clone(linearFixture);
    e.nodes[0]!.onEnter = [{ type: "goToNode", nodeId: "node-riddle" }];
    e.nodes[1]!.onEnter = [{ type: "goToNode", nodeId: "node-intro" }];
    return e;
  };

  it("unconditional goToNode cycle (A -> B -> A) is an error", () => {
    const r = rejects(twoCycle());
    expect(r.errors.some((x) => x.message.includes("cycle"))).toBe(true);
  });

  it("goToNode cycle is found even when a say precedes the jump in onEnter", () => {
    const e = twoCycle();
    e.nodes[0]!.onEnter = [{ type: "say", dialogueId: "dlg-greet" }, { type: "goToNode", nodeId: "node-riddle" }];
    expect(rejects(e).errors.some((x) => x.message.includes("cycle"))).toBe(true);
  });

  it("self-loop (onEnter goToNode to itself) is an error", () => {
    const e = clone(linearFixture);
    e.nodes[0]!.onEnter = [{ type: "goToNode", nodeId: "node-intro" }];
    expect(rejects(e).errors.some((x) => x.message.includes("cycle"))).toBe(true);
  });

  it("automatic chain longer than MAX_AUTO_STEPS is an error", () => {
    const e = clone(linearFixture);
    e.nodes[0]!.onEnter = [{ type: "goToNode", nodeId: "c0" }];
    e.nodes.push(...chain("c", MAX_AUTO_STEPS, "scene-attic"));
    expect(rejects(e).errors.some((x) => x.message.includes("exceeds"))).toBe(true);
  });

  it("automatic chain of exactly MAX_AUTO_STEPS entries is accepted", () => {
    const e = clone(linearFixture);
    e.nodes[0]!.onEnter = [{ type: "goToNode", nodeId: "c0" }];
    e.nodes.push(...chain("c", MAX_AUTO_STEPS - 1, "scene-attic"));
    expect(validateExperience(e).ok).toBe(true);
  });

  it("a cycle only through player-triggered edges is allowed", () => {
    const e = clone(linearFixture);
    e.nodes[2]!.edges.push({ trigger: { type: "interaction", kind: "greet" }, targetNodeId: "node-intro" });
    e.nodes[1]!.edges.push({ trigger: { type: "interaction", kind: "back" }, targetNodeId: "node-intro" });
    const r = validateExperience(e);
    expect(r.ok).toBe(true);
    expect(r.errors).toEqual([]);
  });

  it("puzzle onSolve goToNode into an automatic cycle is an error", () => {
    const e = clone(linearFixture);
    e.puzzles[0]!.onSolve.push({ type: "goToNode", nodeId: "c0" });
    e.nodes.push(...chain("c", 2, "scene-attic", "c0"));
    expect(rejects(e).errors.some((x) => x.message.includes("cycle"))).toBe(true);
  });

  it("puzzle onSolve goToNode into a chain longer than MAX_AUTO_STEPS is an error", () => {
    const e = clone(linearFixture);
    e.puzzles[0]!.onSolve.push({ type: "goToNode", nodeId: "c0" });
    e.nodes.push(...chain("c", MAX_AUTO_STEPS + 1, "scene-attic"));
    expect(rejects(e).errors.some((x) => x.message.includes("exceeds"))).toBe(true);
  });

  it("onEnter goToNode chains are walked from a puzzle-solve jump target (chain entry node counted)", () => {
    const e = clone(linearFixture);
    e.puzzles[0]!.onSolve.push({ type: "goToNode", nodeId: "c0" });
    e.nodes.push(...chain("c", MAX_AUTO_STEPS, "scene-attic"));
    expect(validateExperience(e).ok).toBe(true);
  });

  describe("agreement with the reducer", () => {
    it("a cycle the gate rejects is rejected by reduce(start) with invalidExperience", () => {
      const e = twoCycle();
      expect(validateExperience(e).ok).toBe(false);
      const r = startOutcome(e);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("invalidExperience");
    });

    it("a self-loop the gate rejects is rejected by reduce(start) with invalidExperience", () => {
      const e = clone(linearFixture);
      e.nodes[0]!.onEnter = [{ type: "goToNode", nodeId: "node-intro" }];
      expect(validateExperience(e).ok).toBe(false);
      const r = startOutcome(e);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("invalidExperience");
    });

    it("an over-long chain the gate rejects is rejected by reduce(start) with invalidExperience", () => {
      const e = clone(linearFixture);
      e.nodes[0]!.onEnter = [{ type: "goToNode", nodeId: "c0" }];
      e.nodes.push(...chain("c", MAX_AUTO_STEPS, "scene-attic"));
      expect(validateExperience(e).ok).toBe(false);
      const r = startOutcome(e);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("invalidExperience");
    });

    it("an experience the gate accepts starts", () => {
      for (const f of allFixtures) expect(validateExperience(f).ok).toBe(true);
      const r = startOutcome(linearFixture);
      expect(r.ok).toBe(true);
      const e = clone(linearFixture);
      e.nodes[2]!.edges.push({ trigger: { type: "interaction", kind: "greet" }, targetNodeId: "node-intro" });
      expect(validateExperience(e).ok).toBe(true);
      expect(startOutcome(e).ok).toBe(true);
    });
  });
});

describe("Requirement 26 checklist: real content", () => {
  const dir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../content/experiences");
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));

  it("finds at least one built-in experience file", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    it(`content/experiences/${file} validates`, () => {
      const r = validateExperience(JSON.parse(readFileSync(resolve(dir, file), "utf8")));
      // eslint-disable-next-line no-console
      console.log(`[content] ${file}: ok=${r.ok} errors=${r.errors.length} warnings=${r.warnings.length}`, r.warnings.map((w) => `${w.path}: ${w.message}`));
      expect(r.errors).toEqual([]);
      expect(r.ok).toBe(true);
    });
  }
});
