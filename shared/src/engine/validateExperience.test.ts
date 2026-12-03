import { describe, expect, it } from "vitest";
import { allFixtures, branchingFixture, linearFixture } from "../__fixtures__/experiences.ts";
import type { Experience } from "../schema/experience.ts";
import { MAX_AUTO_STEPS } from "./story.ts";
import { MAX_EXPERIENCE_BYTES, validateExperience } from "./validateExperience.ts";

const clone = (e: Experience): Experience => structuredClone(e);
const paths = (r: ReturnType<typeof validateExperience>): string[] => r.errors.map((e) => e.path);

describe("validateExperience", () => {
  it("accepts both built-in fixtures", () => {
    for (const f of allFixtures) {
      const r = validateExperience(f);
      expect(r.ok).toBe(true);
      expect(r.errors).toEqual([]);
    }
  });

  it("warns (but accepts) on single compatible role and a puzzle role without fallback", () => {
    const r = validateExperience(branchingFixture);
    expect(r.ok).toBe(true);
    expect(r.warnings.some((w) => w.path === "scenes[1].compatibleRoles")).toBe(true);
    expect(r.warnings.some((w) => w.path === "puzzles[0].role")).toBe(true);
  });

  it("rejects bad references with paths", () => {
    const e = clone(linearFixture);
    e.nodes[0]!.edges[0]!.targetNodeId = "nope";
    e.nodes[1]!.activePuzzleIds = ["ghost"];
    e.startSceneId = "missing-scene";
    const r = validateExperience(e);
    expect(r.ok).toBe(false);
    expect(paths(r)).toEqual(
      expect.arrayContaining(["nodes[0].edges[0].targetNodeId", "nodes[1].activePuzzleIds[0]", "startSceneId"]),
    );
  });

  it("rejects duplicate ids and a start node outside the start scene", () => {
    const e = clone(linearFixture);
    e.scenes[1]!.id = e.scenes[0]!.id;
    e.startNodeId = "node-cellar";
    const r = validateExperience(e);
    expect(r.ok).toBe(false);
    expect(paths(r)).toContain("scenes[1].id");
    expect(paths(r)).toContain("startNodeId");
  });

  it("rejects disallowed types, roles, empty roles and unknown keys", () => {
    const e = clone(linearFixture) as unknown as { scenes: { compatibleRoles: string[] }[]; nodes: { onEnter: unknown[] }[] };
    e.scenes[0]!.compatibleRoles = ["grimoire"];
    e.scenes[1]!.compatibleRoles = [];
    e.nodes[0]!.onEnter = [{ type: "playAudio" }];
    const r = validateExperience(e);
    expect(r.ok).toBe(false);
    expect(paths(r)).toEqual(
      expect.arrayContaining(["scenes[0].compatibleRoles[0]", "scenes[1].compatibleRoles"]),
    );
    expect(validateExperience({ ...linearFixture, extra: 1 }).ok).toBe(false);
  });

  it("rejects missing essential dialogue intensity and dialogue without variants", () => {
    const e = clone(linearFixture);
    e.dialogues[1]!.variants = e.dialogues[1]!.variants.filter((v) => v.intensity === "friendly");
    expect(validateExperience(e).ok).toBe(false);
    const f = clone(linearFixture);
    f.dialogues[0]!.variants = [];
    expect(paths(validateExperience(f))).toContain("dialogues[0].variants");
  });

  it("rejects an oversized payload and non-JSON input", () => {
    const e = clone(linearFixture);
    e.synopsis = undefined;
    e.spiritName = "x".repeat(MAX_EXPERIENCE_BYTES + 1);
    const r = validateExperience(e);
    expect(r.ok).toBe(false);
    expect(r.errors[0]?.message).toContain("maximum");
    expect(validateExperience(undefined).ok).toBe(false);
    expect(validateExperience(null).ok).toBe(false);
  });

  it("rejects an unconditional goToNode cycle", () => {
    const e = clone(linearFixture);
    e.nodes[0]!.onEnter = [{ type: "goToNode", nodeId: "node-riddle" }];
    e.nodes[1]!.onEnter = [{ type: "goToNode", nodeId: "node-intro" }];
    const r = validateExperience(e);
    expect(r.ok).toBe(false);
    expect(r.errors.some((x) => x.message.includes("cycle"))).toBe(true);
  });

  it("rejects an automatic chain longer than MAX_AUTO_STEPS", () => {
    const e = clone(linearFixture);
    const extra = Array.from({ length: MAX_AUTO_STEPS }, (_, i) => ({
      id: `c${i}`,
      sceneId: "scene-attic",
      onEnter: i < MAX_AUTO_STEPS - 1 ? [{ type: "goToNode" as const, nodeId: `c${i + 1}` }] : [],
      activePuzzleIds: [],
      edges: [],
    }));
    e.nodes[0]!.onEnter = [{ type: "goToNode", nodeId: "c0" }];
    e.nodes.push(...extra);
    expect(validateExperience(e).errors.some((x) => x.message.includes("exceeds"))).toBe(true);
  });

  it("rejects an essential puzzle whose role no hosting scene supports", () => {
    const e = clone(linearFixture);
    e.puzzles[0]!.role = "radio"; // node-riddle is in scene-attic: portrait, detector
    const r = validateExperience(e);
    expect(r.ok).toBe(false);
    expect(paths(r)).toContain("puzzles[0].role");
  });

  it("rejects an essential puzzle that is never reachable", () => {
    const e = clone(linearFixture);
    e.nodes[1]!.activePuzzleIds = [];
    const r = validateExperience(e);
    expect(r.ok).toBe(false);
    expect(paths(r)).toContain("puzzles[0]");
  });

  it("rejects bad puzzle data (empty answers, choice without valid choices)", () => {
    const e = clone(branchingFixture);
    e.puzzles[1]!.choices = ["Ashby", "Lowell"];
    expect(paths(validateExperience(e))).toContain("puzzles[1].acceptedAnswers");
    const f = clone(branchingFixture);
    f.puzzles[0]!.acceptedAnswers = [];
    expect(validateExperience(f).ok).toBe(false);
  });
});
