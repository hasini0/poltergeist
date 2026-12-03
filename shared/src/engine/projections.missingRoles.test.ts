import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { branchingFixture, linearFixture } from "../__fixtures__/experiences.ts";
import type { Actor, Command } from "../protocol/commands.ts";
import { HostViewSchema, VesselViewSchema } from "../protocol/views.ts";
import type { Experience } from "../schema/experience.ts";
import type { SessionState } from "../schema/sessionState.ts";
import { VesselRoleSchema } from "../schema/vessel.ts";
import type { Vessel } from "../schema/vessel.ts";
import { createSessionState } from "./createSessionState.ts";
import type { Ctx } from "./ctx.ts";
import { projectForHost, projectForVessel } from "./projections.ts";
import { reduce } from "./reduce.ts";

// Feature: soul-engine, task 18.3: HostView.missingRoles (host only, additive, no reducer change).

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
const withVessel = (s: SessionState, id: string, patch: Partial<Vessel>): SessionState => ({
  ...s,
  vessels: s.vessels.map((v) => (v.vesselId === id ? { ...v, ...patch } : v)),
});
const missing = (s: SessionState) => projectForHost(s, "TOKEN").missingRoles;

/** Branching hall where the "knock" ritual only counts from a portrait vessel. */
const ritual: Experience = {
  ...branchingFixture,
  nodes: branchingFixture.nodes.map((n) =>
    n.id === "node-hall"
      ? {
          ...n,
          edges: n.edges.map((e) =>
            e.trigger.type === "interaction" && e.trigger.kind === "knock"
              ? { ...e, trigger: { ...e.trigger, role: "portrait" as const } }
              : e,
          ),
        }
      : n,
  ),
};

describe("HostView.missingRoles", () => {
  it("is empty when nothing blocks and parses / round-trips as JSON", () => {
    const s = step(init(ritual, [vessel("p", 0, "portrait"), vessel("r", 1, "radio")]), cmd("start"), HOST);
    const host = projectForHost(s, "TOKEN");
    expect(host.missingRoles).toEqual([]);
    expect(HostViewSchema.safeParse(host).success).toBe(true);
    expect(JSON.parse(JSON.stringify(host))).toEqual(host);
  });

  it("losing the only portrait before a knock ritual lists portrait; assignRole on another live vessel clears it", () => {
    let s = step(init(ritual, [vessel("p", 0, "portrait"), vessel("r", 1, "radio"), vessel("r2", 2, "radio")]), cmd("start"), HOST);
    s = withVessel(s, "p", { connected: false });
    const host = projectForHost(s, "TOKEN");
    expect(host.missingRoles).toEqual([{ role: "portrait", reason: "interaction" }]);
    expect(host.revision).toBe(s.revision);
    expect(HostViewSchema.safeParse(JSON.parse(JSON.stringify(host))).success).toBe(true);

    const fixed = step(s, cmd("assignRole", { vesselId: "r2", role: "portrait" }), HOST);
    expect(missing(fixed)).toEqual([]);
    // Reducer unchanged: a portrait knock now works from the reassigned vessel.
    const knocked = step(fixed, cmd("interact", { kind: "knock" }), as("r2"));
    expect(knocked.spirit.currentNodeId).toBe("node-study");
  });

  it("a severed portrait counts as missing too", () => {
    let s = step(init(ritual, [vessel("p", 0, "portrait"), vessel("r", 1, "radio")]), cmd("start"), HOST);
    s = withVessel(s, "p", { severed: true });
    expect(missing(s)).toEqual([{ role: "portrait", reason: "interaction" }]);
  });

  it("reports the scene's compatible roles when nobody can serve it (lobby: only sceneRole)", () => {
    const lobby = init(ritual, [vessel("d", 0, "detector")]);
    expect(missing(lobby)).toEqual([
      { role: "portrait", reason: "sceneRole" },
      { role: "radio", reason: "sceneRole" },
    ]);
    const solo = step(init(ritual, [vessel("p", 0, "portrait")]), cmd("start"), HOST);
    const gone = withVessel(solo, "p", { connected: false });
    expect(missing(gone).map((m) => [m.role, m.reason])).toEqual([
      ["portrait", "sceneRole"],
      ["radio", "sceneRole"],
      ["portrait", "interaction"],
    ]);
  });

  it("puzzle role missing but answerable through the fallback rule is not reported", () => {
    let s = step(init(linearFixture, [vessel("p", 0, "portrait"), vessel("d", 1, "detector")]), cmd("start"), HOST);
    s = step(s, cmd("interact", { kind: "greet" }), as("p")); // node-riddle: puzzle role portrait
    s = withVessel(s, "p", { connected: false });
    expect(missing(s)).toEqual([]);
    // The detector may answer the portrait puzzle (reducer fallback): confirm the premise.
    const r = reduce(s, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "piano" }), as("d"), mkCtx());
    expect(r.ok).toBe(true);
  });

  it("puzzle nobody can answer is reported with its id and prompt, never the answer", () => {
    let s = step(init(linearFixture, [vessel("p", 0, "portrait"), vessel("r", 1, "radio")]), cmd("start"), HOST);
    s = step(s, cmd("interact", { kind: "greet" }), as("p"));
    s = withVessel(s, "p", { connected: false });
    const list = missing(s);
    expect(list).toContainEqual({
      role: "portrait",
      reason: "puzzle",
      refId: "puzzle-riddle",
      label: "What has keys but opens no doors?",
    });
    const json = JSON.stringify(projectForHost(s, "TOKEN"));
    expect(json).not.toContain("acceptedAnswers");
    expect(json).not.toContain('"piano"');
  });

  it("solved puzzles and ended sessions report nothing", () => {
    let s = step(init(linearFixture, [vessel("p", 0, "portrait"), vessel("d", 1, "detector")]), cmd("start"), HOST);
    s = step(s, cmd("interact", { kind: "greet" }), as("p"));
    s = step(s, cmd("submitPuzzle", { puzzleId: "puzzle-riddle", answer: "piano" }), as("p"));
    expect(missing(withVessel(s, "p", { connected: false }))).toEqual([]);
    expect(missing({ ...s, phase: "ended" })).toEqual([]);
  });

  it("is host only: VesselView carries no missingRoles", () => {
    let s = step(init(ritual, [vessel("p", 0, "portrait"), vessel("r", 1, "radio")]), cmd("start"), HOST);
    s = withVessel(s, "p", { connected: false });
    const v = projectForVessel(s, "r");
    expect(JSON.stringify(v)).not.toContain("missingRoles");
    expect(Object.keys(VesselViewSchema.shape)).not.toContain("missingRoles");
  });

  it("property: never lists a role held by a connected, non-severed vessel; sceneRole only when no vessel serves the scene", () => {
    const vesselArb = fc.record({
      role: fc.option(fc.constantFrom(...VesselRoleSchema.options), { nil: null }),
      connected: fc.boolean(),
      severed: fc.boolean(),
    });
    const nodeArb = fc.constantFrom(...ritual.nodes.map((n) => n.id));
    fc.assert(
      fc.property(fc.array(vesselArb, { minLength: 0, maxLength: 5 }), nodeArb, fc.constantFrom("lobby", "running", "paused"), (vs, nodeId, phase) => {
        const base = init(ritual, vs.map((v, i) => vessel(`v${i}`, i, v.role, { connected: v.connected, severed: v.severed })));
        const node = ritual.nodes.find((n) => n.id === nodeId);
        const s: SessionState = {
          ...base,
          phase: phase as SessionState["phase"],
          spirit: { ...base.spirit, currentNodeId: nodeId, currentSceneId: node?.sceneId ?? base.spirit.currentSceneId },
        };
        const held = new Set(s.vessels.filter((v) => v.connected && !v.severed && v.role).map((v) => v.role));
        const scene = ritual.scenes.find((x) => x.id === node?.sceneId);
        const served = s.vessels.some((v) => v.connected && !v.severed && v.role && scene?.compatibleRoles.includes(v.role));
        const list = projectForHost(s, "TOKEN").missingRoles;
        for (const m of list) {
          if (m.reason === "sceneRole") expect(served).toBe(false);
          else expect(held.has(m.role)).toBe(false);
        }
        expect(HostViewSchema.safeParse(projectForHost(s, "TOKEN")).success).toBe(true);
      }),
      { numRuns: 100 },
    );
  });
});
