import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { allFixtures } from "../../__fixtures__/experiences.ts";
import type { Experience } from "../../schema/experience.ts";
import type { Vessel, VesselRole } from "../../schema/vessel.ts";
import { createSessionState } from "../createSessionState.ts";
import { reduce } from "../reduce.ts";
import { MAX_EXPERIENCE_BYTES, validateExperience } from "../validateExperience.ts";

// Feature: soul-engine, Property 16: Validation gate accepts built-ins
// **Validates: Requirements 26.2, 26.3, 26.4, 26.5, 26.6, 26.7, 26.8, 26.11**

const NUM_RUNS = 100;
const ROLES: readonly VesselRole[] = ["portrait", "detector", "radio"];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

const clone = (exp: Experience): Json => structuredClone(exp);
const fixtureArb = fc.constantFrom(...allFixtures);

const COLLECTIONS = ["scenes", "nodes", "puzzles", "clues", "dialogues", "folklore"] as const;

function describeIssues(r: ReturnType<typeof validateExperience>): string {
  return JSON.stringify({ errors: r.errors, warnings: r.warnings });
}

function safeJson(v: unknown): string | undefined {
  try {
    return JSON.stringify(v);
  } catch {
    return "(unserializable)";
  }
}

function expectRejected(input: unknown): void {
  const r = validateExperience(input);
  expect(r.ok, `expected rejection, got accepted: ${String(safeJson(input)).slice(0, 300)}`).toBe(false);
  expect(r.errors.length).toBeGreaterThan(0);
  for (const e of r.errors) {
    expect(typeof e.path).toBe("string");
    expect(e.path.length).toBeGreaterThan(0);
    expect(typeof e.message).toBe("string");
  }
}

// ---------------------------------------------------------------------------------------------
// Structure-preserving mutations
// ---------------------------------------------------------------------------------------------

function allIds(exp: Experience): Set<string> {
  const ids = new Set<string>([exp.id]);
  for (const name of COLLECTIONS) for (const item of exp[name]) ids.add(item.id);
  for (const d of exp.dialogues) for (const v of d.variants) ids.add(v.id);
  return ids;
}

/** Renames every id and every reference to it (consistently) by adding a prefix. */
function renameIds(exp: Experience, prefix: string): Experience {
  const ids = allIds(exp);
  const walk = (value: unknown): unknown => {
    if (typeof value === "string") return ids.has(value) ? `${prefix}${value}` : value;
    if (Array.isArray(value)) return value.map(walk);
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v)]));
    }
    return value;
  };
  return walk(exp) as Experience;
}

const prefixArb = fc
  .array(fc.constantFrom(..."abcdefghijklmnopqrstuvwxyz0123456789_-".split("")), { minLength: 1, maxLength: 8 })
  .map((cs) => cs.join(""));

const shuffled = <T>(items: readonly T[]): fc.Arbitrary<T[]> =>
  fc.shuffledSubarray([...items], { minLength: items.length, maxLength: items.length });

const extraNodesArb = (exp: Experience) =>
  fc.array(
    fc.record({
      suffix: fc.stringMatching(/^[a-z0-9]{1,8}$/),
      sceneIndex: fc.nat({ max: exp.scenes.length - 1 }),
      pointsAtIndex: fc.option(fc.nat({ max: exp.nodes.length - 1 }), { nil: undefined }),
    }),
    { maxLength: 3 },
  );

const structurePreservingArb: fc.Arbitrary<Experience> = fixtureArb.chain((exp) =>
  fc
    .record({
      prefix: prefixArb,
      scenes: shuffled(exp.scenes),
      nodes: shuffled(exp.nodes),
      puzzles: shuffled(exp.puzzles),
      clues: shuffled(exp.clues),
      dialogues: shuffled(exp.dialogues),
      folklore: shuffled(exp.folklore),
      extras: extraNodesArb(exp),
    })
    .map(({ prefix, extras, ...arrays }) => {
      const base: Experience = { ...exp, ...arrays };
      const renamed = renameIds(base, prefix);
      const extraNodes = extras.map((x, i) => ({
        id: `${prefix}orphan-${i}-${x.suffix}`,
        sceneId: renamed.scenes[x.sceneIndex]!.id,
        onEnter: [],
        activePuzzleIds: [],
        edges:
          x.pointsAtIndex === undefined
            ? []
            : [{ trigger: { type: "interaction" as const, kind: "wander" }, targetNodeId: base.nodes[x.pointsAtIndex]!.id }].map(
                (e) => ({ ...e, targetNodeId: `${prefix}${e.targetNodeId}` }),
              ),
      }));
      return { ...renamed, nodes: [...renamed.nodes, ...extraNodes] };
    }),
);

// ---------------------------------------------------------------------------------------------
// Single-fault mutations
// ---------------------------------------------------------------------------------------------

const REF_KEYS = {
  scene: ["sceneId", "startSceneId"],
  node: ["nodeId", "targetNodeId", "startNodeId"],
  clue: ["clueId", "revealsClueId"],
  puzzle: ["puzzleId"],
  folklore: ["folkloreId"],
  dialogue: ["dialogueId"],
} as const;
type RefCategory = keyof typeof REF_KEYS;

interface Loc {
  readonly parent: Json;
  readonly key: string | number;
}

function referenceLocations(exp: Json, category: RefCategory): Loc[] {
  const locs: Loc[] = [];
  const keys: readonly string[] = REF_KEYS[category];
  const walk = (value: Json): void => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (value === null || typeof value !== "object") return;
    for (const [k, v] of Object.entries(value)) {
      if (keys.includes(k) && typeof v === "string") locs.push({ parent: value, key: k });
      if (category === "puzzle" && k === "activePuzzleIds" && Array.isArray(v)) {
        v.forEach((_, i) => locs.push({ parent: v, key: i }));
      }
      walk(v);
    }
  };
  walk(exp);
  return locs;
}

const danglingArb = fc.stringMatching(/^[a-z]{3,10}$/).map((s) => `dangling-${s}`);

const danglingRefArb = fc
  .record({
    exp: fixtureArb,
    category: fc.constantFrom<RefCategory>("scene", "node", "clue", "puzzle", "folklore", "dialogue"),
    pick: fc.nat(),
    bogus: danglingArb,
  })
  .map(({ exp, category, pick, bogus }) => {
    const out = clone(exp);
    const locs = referenceLocations(out, category);
    return { category, out, locs, pick, bogus };
  })
  .filter(({ locs }) => locs.length > 0)
  .map(({ out, locs, pick, bogus, category }) => {
    const loc = locs[pick % locs.length]!;
    loc.parent[loc.key] = bogus;
    return { label: `dangling ${category} ${String(loc.key)}`, exp: out as Json };
  });

const duplicateIdArb = fc
  .record({
    exp: fixtureArb,
    name: fc.constantFrom(...COLLECTIONS),
    pick: fc.nat(),
  })
  .filter(({ exp, name }) => exp[name].length > 0)
  .map(({ exp, name, pick }) => {
    const out = clone(exp);
    out[name].push(structuredClone(out[name][pick % out[name].length]));
    return { label: `duplicate id in ${name}`, exp: out as Json };
  });

const startNodeElsewhereArb = fc
  .record({ exp: fixtureArb, pick: fc.nat() })
  .map(({ exp, pick }) => {
    const others = exp.nodes.filter((n) => n.sceneId !== exp.startSceneId);
    return { exp, others, pick };
  })
  .filter(({ others }) => others.length > 0)
  .map(({ exp, others, pick }) => {
    const out = clone(exp);
    out.startNodeId = others[pick % others.length]!.id;
    return { label: "start node not in start scene", exp: out as Json };
  });

const badRoleArb = fc.string().filter((s) => !ROLES.includes(s as VesselRole));

const badRoleMutationArb = fc
  .record({ exp: fixtureArb, where: fc.constantFrom("puzzle", "scene"), pick: fc.nat(), bad: badRoleArb })
  .map(({ exp, where, pick, bad }) => {
    const out = clone(exp);
    if (where === "puzzle") {
      out.puzzles[pick % out.puzzles.length].role = bad;
    } else {
      const scene = out.scenes[pick % out.scenes.length];
      scene.compatibleRoles[pick % scene.compatibleRoles.length] = bad;
    }
    return { label: `role outside portrait|detector|radio (${where})`, exp: out as Json };
  });

const emptyRolesArb = fc.record({ exp: fixtureArb, pick: fc.nat() }).map(({ exp, pick }) => {
  const out = clone(exp);
  out.scenes[pick % out.scenes.length].compatibleRoles = [];
  return { label: "empty compatibleRoles", exp: out as Json };
});

const cycleArb = fc.record({ exp: fixtureArb, length: fc.nat({ max: 6 }), order: fc.nat() }).map(({ exp, length, order }) => {
  const out = clone(exp);
  const start = out.nodes.find((n: Json) => n.id === out.startNodeId);
  const others = out.nodes.filter((n: Json) => n.id !== out.startNodeId);
  const ring = [start, ...others.slice(order % Math.max(1, others.length)).concat(others).slice(0, Math.min(length, others.length))];
  ring.forEach((node, i) => {
    node.onEnter.unshift({ type: "goToNode", nodeId: ring[(i + 1) % ring.length].id });
  });
  return { label: `unconditional goToNode cycle of ${ring.length}`, exp: out as Json };
});

const missingVariantArb = fc
  .record({
    exp: fixtureArb,
    pick: fc.nat(),
    level: fc.constantFrom("friendly", "haunted"),
  })
  .map(({ exp, pick, level }) => {
    const out = clone(exp);
    const d = out.dialogues[pick % out.dialogues.length];
    d.essential = true;
    d.variants = d.variants.filter((v: Json) => v.intensity !== level);
    return { label: `essential dialogue missing ${level}`, exp: out as Json };
  });

const emptyAnswersArb = fc.record({ exp: fixtureArb, pick: fc.nat() }).map(({ exp, pick }) => {
  const out = clone(exp);
  out.puzzles[pick % out.puzzles.length].acceptedAnswers = [];
  return { label: "puzzle with empty acceptedAnswers", exp: out as Json };
});

const singleFaultArb = fc.oneof(
  danglingRefArb,
  duplicateIdArb,
  startNodeElsewhereArb,
  badRoleMutationArb,
  emptyRolesArb,
  cycleArb,
  missingVariantArb,
  emptyAnswersArb,
);

// ---------------------------------------------------------------------------------------------
// Harness for gate/reducer agreement
// ---------------------------------------------------------------------------------------------

const mkVessel = (vesselId: string, seq: number, role: VesselRole): Vessel => ({
  vesselId,
  seq,
  role,
  virtual: false,
  connected: true,
  severed: false,
  preferences: { intensityOverride: "default", reducedMotion: false, captions: true, sound: true },
});

function startSession(experience: Experience): ReturnType<typeof reduce> {
  let n = 0;
  const newId = () => `id${++n}`;
  const vessels = ROLES.map((role, i) => mkVessel(`v-${role}`, i, role));
  const state = {
    ...createSessionState(experience, { sessionId: "s1" }, { now: 0, newId }),
    vessels,
    nextSeq: vessels.length,
  };
  return reduce(state, { type: "start", commandId: "cmd-00000001" }, { kind: "host" }, { now: 100, newId });
}

/** Re-roles scenes and puzzles of a fixture; the result may or may not pass the gate. */
const rerolledArb: fc.Arbitrary<Experience> = fixtureArb.chain((exp) =>
  fc
    .record({
      sceneRoles: fc.array(fc.subarray([...ROLES], { minLength: 1 }), {
        minLength: exp.scenes.length,
        maxLength: exp.scenes.length,
      }),
      puzzleRoles: fc.array(fc.constantFrom(...ROLES), { minLength: exp.puzzles.length, maxLength: exp.puzzles.length }),
    })
    .map(({ sceneRoles, puzzleRoles }) => ({
      ...exp,
      scenes: exp.scenes.map((s, i) => ({ ...s, compatibleRoles: sceneRoles[i]! })),
      puzzles: exp.puzzles.map((p, i) => ({ ...p, role: puzzleRoles[i]! })),
    })),
);

// ---------------------------------------------------------------------------------------------

describe("Property 16: Validation gate accepts built-ins", () => {
  it("Property 16: both fixtures validate ok", () => {
    for (const exp of allFixtures) {
      const r = validateExperience(exp);
      expect(r.ok, `${exp.id}: ${describeIssues(r)}`).toBe(true);
      expect(r.errors).toEqual([]);
    }
  });

  it("Property 16: structure-preserving mutations (renamed ids, shuffled arrays, unreachable nodes) validate ok", () => {
    fc.assert(
      fc.property(structurePreservingArb, (exp) => {
        const r = validateExperience(exp);
        expect(r.ok, describeIssues(r)).toBe(true);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("Property 16: every generated single-fault mutation is rejected with issue paths", () => {
    const seen = new Set<string>();
    fc.assert(
      fc.property(singleFaultArb, ({ label, exp }) => {
        seen.add(label.split(" (")[0]!.replace(/ \d+$/, ""));
        expectRejected(exp);
      }),
      { numRuns: NUM_RUNS },
    );
    expect(seen.size).toBeGreaterThan(4);
  });

  it("Property 16: each single-fault family is individually rejected", () => {
    const families = {
      danglingRefArb,
      duplicateIdArb,
      startNodeElsewhereArb,
      badRoleMutationArb,
      emptyRolesArb,
      cycleArb,
      missingVariantArb,
      emptyAnswersArb,
    };
    for (const [name, arb] of Object.entries(families)) {
      fc.assert(
        fc.property(arb, ({ exp }) => {
          expectRejected(exp);
        }),
        { numRuns: NUM_RUNS },
      );
      expect(name.length).toBeGreaterThan(0);
    }
  });

  it("Property 16: never throws and rejects arbitrary JSON garbage", () => {
    for (const arb of [fc.anything(), fc.jsonValue(), fc.object(), fc.array(fc.jsonValue())]) {
      fc.assert(
        fc.property(arb, (garbage) => {
          const r = validateExperience(garbage);
          expect(r.ok).toBe(false);
          expect(r.errors.length).toBeGreaterThan(0);
        }),
        { numRuns: NUM_RUNS },
      );
    }
  });

  it("Property 16: never throws on unserializable inputs", () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    const throwing = {
      toJSON() {
        throw new Error("boom");
      },
    };
    for (const input of [undefined, () => 1, Symbol("x"), 10n, circular, throwing, null, NaN]) {
      expectRejected(input);
    }
  });

  it("Property 16: oversize payloads (> 256 KB) are rejected", () => {
    fc.assert(
      fc.property(
        fixtureArb,
        fc.integer({ min: MAX_EXPERIENCE_BYTES, max: MAX_EXPERIENCE_BYTES + 50_000 }),
        fc.constantFrom("a", "é", "€", "😀"),
        (exp, extra, ch) => {
          const bytes = new TextEncoder().encode(ch).length;
          const out = clone(exp);
          out.synopsis = ch.repeat(Math.ceil(extra / bytes));
          expect(new TextEncoder().encode(JSON.stringify(out)).length).toBeGreaterThan(MAX_EXPERIENCE_BYTES);
          expectRejected(out);
          expect(validateExperience(out).errors[0]!.message).toContain(String(MAX_EXPERIENCE_BYTES));
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("Property 16: whatever validates ok can be started by the reducer (gate and reducer agree)", () => {
    let accepted = 0;
    fc.assert(
      fc.property(fc.oneof(structurePreservingArb, rerolledArb), (exp) => {
        const gate = validateExperience(exp);
        if (!gate.ok) return;
        accepted++;
        const started = startSession(gate.experience);
        expect(started.ok, `gate ok but start failed: ${JSON.stringify(started).slice(0, 400)}`).toBe(true);
        if (started.ok) expect(started.state.phase).toBe("running");
      }),
      { numRuns: NUM_RUNS },
    );
    expect(accepted).toBeGreaterThan(0);
  });
});
