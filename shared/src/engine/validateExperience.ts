import type { Action, Experience, Puzzle, StoryNode } from "../schema/experience.ts";
import { ExperienceSchema } from "../schema/experience.ts";
import { normalizeAnswer } from "./answer.ts";
import { MAX_AUTO_STEPS } from "./story.ts";

/**
 * The Validation_Gate: the single, replaceable function every Experience must pass before a
 * session can use it. This is the boundary the future Haunt Compiler extends or replaces.
 * Pure: it treats the input as data, executes nothing from it, and never throws.
 */

/** Maximum size of an Experience, measured as the UTF-8 byte length of its JSON string. */
export const MAX_EXPERIENCE_BYTES = 256 * 1024;

export interface ValidationIssue {
  /** Dotted/indexed path into the experience, e.g. `nodes[2].edges[0].targetNodeId`. */
  readonly path: string;
  readonly message: string;
}

export type ValidationResult =
  | {
      readonly ok: true;
      readonly experience: Experience;
      readonly errors: readonly [];
      readonly warnings: readonly ValidationIssue[];
    }
  | {
      readonly ok: false;
      readonly errors: readonly ValidationIssue[];
      readonly warnings: readonly ValidationIssue[];
    };

function utf8Length(s: string): number {
  let bytes = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0) ?? 0;
    bytes += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return bytes;
}

const pathOf = (path: readonly (string | number)[]): string =>
  path.reduce<string>((acc, p) => (typeof p === "number" ? `${acc}[${p}]` : acc ? `${acc}.${p}` : p), "") || "(root)";

function duplicates(ids: readonly string[]): Map<string, number[]> {
  const seen = new Map<string, number[]>();
  ids.forEach((id, i) => seen.set(id, [...(seen.get(id) ?? []), i]));
  for (const [id, at] of seen) if (at.length < 2) seen.delete(id);
  return seen;
}

/** The node an automatic jump leads to: first `goToNode` reached before any `endExperience`. */
function jumpOf(actions: readonly Action[]): string | null {
  for (const a of actions) {
    if (a.type === "endExperience") return null;
    if (a.type === "goToNode") return a.nodeId;
  }
  return null;
}

export function validateExperience(input: unknown): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const err = (path: string, message: string): void => void errors.push({ path, message });
  const warn = (path: string, message: string): void => void warnings.push({ path, message });
  const fail = (): ValidationResult => ({ ok: false, errors, warnings });

  // 1. Size cap, measured on the JSON string.
  let json: string | undefined;
  try {
    json = JSON.stringify(input);
  } catch {
    err("(root)", "Experience is not serializable JSON");
    return fail();
  }
  if (json === undefined) {
    err("(root)", "Experience is not serializable JSON");
    return fail();
  }
  // UTF-16 length is a lower bound of the byte length (and length * 3 an upper bound), so the
  // common cases are decided without walking the string.
  const size = json.length > MAX_EXPERIENCE_BYTES ? json.length : json.length * 3 <= MAX_EXPERIENCE_BYTES ? json.length : utf8Length(json);
  if (size > MAX_EXPERIENCE_BYTES) {
    err("(root)", `Experience is ${size} bytes; the maximum is ${MAX_EXPERIENCE_BYTES}`);
    return fail();
  }

  // 2. Schema (strict shape, allow-listed trigger/action types, roles, non-empty lists).
  const parsed = ExperienceSchema.safeParse(JSON.parse(json));
  if (!parsed.success) {
    for (const issue of parsed.error.issues) err(pathOf(issue.path), issue.message);
    return fail();
  }
  const exp = parsed.data;

  // 3. Unique ids per collection.
  const collections: [string, readonly { id: string }[]][] = [
    ["scenes", exp.scenes],
    ["nodes", exp.nodes],
    ["puzzles", exp.puzzles],
    ["clues", exp.clues],
    ["dialogues", exp.dialogues],
    ["folklore", exp.folklore],
  ];
  for (const [name, items] of collections) {
    for (const [id, at] of duplicates(items.map((i) => i.id))) {
      err(`${name}[${at[1]}].id`, `Duplicate id "${id}" in ${name}`);
    }
  }
  exp.dialogues.forEach((d, di) => {
    for (const [id, at] of duplicates(d.variants.map((v) => v.id))) {
      err(`dialogues[${di}].variants[${at[1]}].id`, `Duplicate variant id "${id}"`);
    }
  });

  const sceneById = new Map(exp.scenes.map((s) => [s.id, s]));
  const nodeById = new Map(exp.nodes.map((n) => [n.id, n]));
  const puzzleById = new Map(exp.puzzles.map((p) => [p.id, p]));
  const clueById = new Map(exp.clues.map((c) => [c.id, c]));
  const dialogueById = new Map(exp.dialogues.map((d) => [d.id, d]));
  const folkloreIds = new Set(exp.folklore.map((f) => f.id));

  // 4. Start position.
  if (!sceneById.has(exp.startSceneId)) err("startSceneId", `Start scene "${exp.startSceneId}" does not exist`);
  const startNode = nodeById.get(exp.startNodeId);
  if (!startNode) err("startNodeId", `Start node "${exp.startNodeId}" does not exist`);
  else if (startNode.sceneId !== exp.startSceneId) {
    err("startNodeId", `Start node "${exp.startNodeId}" belongs to scene "${startNode.sceneId}", not the start scene`);
  }

  // 5. Scenes.
  exp.scenes.forEach((s, i) => {
    if (s.compatibleRoles.length === 0) err(`scenes[${i}].compatibleRoles`, "Scene lists no compatible role");
    else if (new Set(s.compatibleRoles).size === 1) {
      warn(`scenes[${i}].compatibleRoles`, `Scene "${s.id}" lists only one compatible role; add another for resilience`);
    }
  });

  // 6. References inside actions, edges, puzzles and dialogues.
  const checkActions = (actions: readonly Action[], base: string): void => {
    actions.forEach((a, ai) => {
      const p = `${base}[${ai}]`;
      switch (a.type) {
        case "unlockClue":
          if (!clueById.has(a.clueId)) err(`${p}.clueId`, `Unknown clue "${a.clueId}"`);
          break;
        case "unlockFolklore":
          if (!folkloreIds.has(a.folkloreId)) err(`${p}.folkloreId`, `Unknown folklore "${a.folkloreId}"`);
          break;
        case "say":
          if (!dialogueById.has(a.dialogueId)) err(`${p}.dialogueId`, `Unknown dialogue "${a.dialogueId}"`);
          break;
        case "goToNode":
          if (!nodeById.has(a.nodeId)) err(`${p}.nodeId`, `Unknown node "${a.nodeId}"`);
          break;
        default:
          break;
      }
    });
  };
  exp.nodes.forEach((n, ni) => {
    if (!sceneById.has(n.sceneId)) err(`nodes[${ni}].sceneId`, `Unknown scene "${n.sceneId}"`);
    n.activePuzzleIds.forEach((id, i) => {
      if (!puzzleById.has(id)) err(`nodes[${ni}].activePuzzleIds[${i}]`, `Unknown puzzle "${id}"`);
    });
    checkActions(n.onEnter, `nodes[${ni}].onEnter`);
    n.edges.forEach((e, ei) => {
      const p = `nodes[${ni}].edges[${ei}]`;
      if (!nodeById.has(e.targetNodeId)) err(`${p}.targetNodeId`, `Edge target node "${e.targetNodeId}" does not exist`);
      if (e.trigger.type === "puzzleSolved") {
        if (!puzzleById.has(e.trigger.puzzleId)) err(`${p}.trigger.puzzleId`, `Unknown puzzle "${e.trigger.puzzleId}"`);
        else if (!n.activePuzzleIds.includes(e.trigger.puzzleId)) {
          warn(`${p}.trigger.puzzleId`, `Puzzle "${e.trigger.puzzleId}" is not active at node "${n.id}"; this edge may never fire`);
        }
      } else if (e.trigger.type === "clueUnlocked" && !clueById.has(e.trigger.clueId)) {
        err(`${p}.trigger.clueId`, `Unknown clue "${e.trigger.clueId}"`);
      }
    });
  });
  exp.puzzles.forEach((pz, pi) => {
    checkActions(pz.onSolve, `puzzles[${pi}].onSolve`);
    checkPuzzle(pz, pi, err, warn);
  });
  exp.dialogues.forEach((d, di) => {
    if (d.variants.length === 0) err(`dialogues[${di}].variants`, `Dialogue "${d.id}" has no variant`);
    if (d.revealsClueId !== undefined && !clueById.has(d.revealsClueId)) {
      err(`dialogues[${di}].revealsClueId`, `Unknown clue "${d.revealsClueId}"`);
    }
    if (d.essential) {
      for (const level of ["friendly", "haunted"] as const) {
        if (!d.variants.some((v) => v.intensity === level && v.text.trim() !== "")) {
          err(`dialogues[${di}].variants`, `Essential dialogue "${d.id}" has no text for intensity "${level}"`);
        }
      }
    }
    const revealed = d.revealsClueId === undefined ? undefined : clueById.get(d.revealsClueId);
    if (revealed?.essential) {
      for (const level of ["friendly", "haunted"] as const) {
        if (!d.variants.some((v) => v.intensity === level)) {
          err(`dialogues[${di}].variants`, `Dialogue "${d.id}" reveals essential clue "${revealed.id}" but has no "${level}" text`);
        }
      }
      d.variants.forEach((v, vi) => {
        if (!v.text.toLowerCase().includes(revealed.body.trim().toLowerCase())) {
          err(`dialogues[${di}].variants[${vi}].text`, `Variant must contain the text of essential clue "${revealed.id}"`);
        }
      });
    }
  });
  exp.clues.forEach((c, ci) => {
    if (c.essential && (c.body.trim() === "" || c.title.trim() === "")) {
      err(`clues[${ci}]`, `Essential clue "${c.id}" needs a title and a body`);
    }
  });

  // Structural graph checks need resolvable references; stop here if any are broken.
  if (errors.length > 0 || !startNode) return fail();

  // 7. Reachability (conservative: any edge, goToNode or on-solve jump can be followed).
  const reachable = new Set<string>([startNode.id]);
  const queue: StoryNode[] = [startNode];
  const activeAt = new Map<string, StoryNode[]>(); // puzzleId -> reachable nodes activating it
  const solvedJumps = new Set<string>();
  while (queue.length > 0) {
    const n = queue.pop() as StoryNode;
    const targets: string[] = n.edges.map((e) => e.targetNodeId);
    for (const a of n.onEnter) if (a.type === "goToNode") targets.push(a.nodeId);
    for (const pid of n.activePuzzleIds) {
      activeAt.set(pid, [...(activeAt.get(pid) ?? []), n]);
      const pz = puzzleById.get(pid);
      if (pz && !solvedJumps.has(pid)) {
        solvedJumps.add(pid);
        for (const a of pz.onSolve) if (a.type === "goToNode") targets.push(a.nodeId);
      }
    }
    for (const t of targets) {
      const next = nodeById.get(t);
      if (next && !reachable.has(t)) {
        reachable.add(t);
        queue.push(next);
      }
    }
  }
  const reachableNodes = exp.nodes.filter((n) => reachable.has(n.id));
  exp.nodes.forEach((n, i) => {
    if (!reachable.has(n.id)) warn(`nodes[${i}]`, `Node "${n.id}" is unreachable from the start node`);
  });

  const reachableActions: Action[] = [
    ...reachableNodes.flatMap((n) => n.onEnter),
    ...[...activeAt.keys()].flatMap((id) => puzzleById.get(id)?.onSolve ?? []),
  ];
  const unlocked = new Set(reachableActions.flatMap((a) => (a.type === "unlockClue" ? [a.clueId] : [])));
  const spoken = new Set(reachableActions.flatMap((a) => (a.type === "say" ? [a.dialogueId] : [])));

  exp.dialogues.forEach((d, i) => {
    if (spoken.has(d.id)) return;
    if (d.essential) err(`dialogues[${i}]`, `Essential dialogue "${d.id}" is never spoken by any reachable node or puzzle`);
    else warn(`dialogues[${i}]`, `Dialogue "${d.id}" is never spoken by any reachable node or puzzle`);
  });
  exp.clues.forEach((c, i) => {
    if (unlocked.has(c.id)) return;
    if (c.essential) err(`clues[${i}]`, `Essential clue "${c.id}" can never be unlocked`);
    else warn(`clues[${i}]`, `Clue "${c.id}" is never unlocked`);
  });

  // 8. Puzzles: completable and reachable.
  const essentialPuzzleIds = new Set<string>();
  for (const n of reachableNodes) {
    for (const e of n.edges) if (e.trigger.type === "puzzleSolved") essentialPuzzleIds.add(e.trigger.puzzleId);
  }
  for (const pz of exp.puzzles) {
    if (pz.onSolve.some((a) => a.type === "endExperience" || a.type === "goToNode")) essentialPuzzleIds.add(pz.id);
    if (pz.onSolve.some((a) => a.type === "unlockClue" && clueById.get(a.clueId)?.essential)) {
      essentialPuzzleIds.add(pz.id);
    }
  }
  exp.puzzles.forEach((pz, i) => {
    const path = `puzzles[${i}]`;
    const essential = essentialPuzzleIds.has(pz.id);
    const nodes = activeAt.get(pz.id) ?? [];
    if (nodes.length === 0) {
      const msg = `Puzzle "${pz.id}" is not active at any reachable node`;
      if (essential) err(path, `${msg}; it cannot be solved`);
      else warn(path, msg);
      return;
    }
    const roleScenes = nodes.map((n) => sceneById.get(n.sceneId)).filter((s) => s !== undefined);
    const serving = roleScenes.filter((s) => s.compatibleRoles.includes(pz.role));
    if (serving.length === 0) {
      const msg = `Puzzle "${pz.id}" needs role "${pz.role}", which no reachable scene hosting it lists as compatible`;
      if (essential) err(`${path}.role`, `${msg}; it cannot be completed`);
      else warn(`${path}.role`, msg);
    } else if (serving.every((s) => s.compatibleRoles.every((r) => r === pz.role))) {
      warn(`${path}.role`, `Puzzle "${pz.id}" role "${pz.role}" has no fallback role in its scene`);
    }
  });

  // 9. Unconditional goToNode cycles and over-long automatic chains (see MAX_AUTO_STEPS).
  const jump = (n: StoryNode): string | null => jumpOf(n.onEnter);
  const state = new Map<string, 0 | 1 | 2>(); // 1 = on current walk, 2 = done
  const depth = new Map<string, number>();
  const reported = new Set<string>();
  exp.nodes.forEach((start) => {
    const walk: StoryNode[] = [];
    let cur: StoryNode | undefined = start;
    while (cur && !state.get(cur.id)) {
      state.set(cur.id, 1);
      walk.push(cur);
      const next = jump(cur);
      cur = next === null ? undefined : nodeById.get(next);
    }
    let base = 0;
    if (cur && state.get(cur.id) === 1) {
      const cycle = walk.slice(walk.indexOf(cur));
      const key = cycle.map((n) => n.id).sort().join("|");
      if (!reported.has(key)) {
        reported.add(key);
        const where = `nodes[${exp.nodes.indexOf(cur)}].onEnter`;
        const text = `Unconditional goToNode cycle (${cycle.map((n) => n.id).join(" -> ")} -> ${cur.id}); the reducer would reject it after ${MAX_AUTO_STEPS} automatic steps`;
        if (cycle.some((n) => reachable.has(n.id))) err(where, text);
        else warn(where, text);
      }
      for (const n of cycle) depth.set(n.id, 0);
    } else if (cur) base = depth.get(cur.id) ?? 0;
    for (let i = walk.length - 1; i >= 0; i--) {
      const n = walk[i] as StoryNode;
      if (!depth.has(n.id)) {
        base += 1;
        depth.set(n.id, base);
      } else base = depth.get(n.id) ?? base;
      state.set(n.id, 2);
    }
  });
  for (const n of reachableNodes) {
    if ((depth.get(n.id) ?? 0) > MAX_AUTO_STEPS) {
      err(`nodes[${exp.nodes.indexOf(n)}].onEnter`, `Automatic goToNode chain from "${n.id}" exceeds ${MAX_AUTO_STEPS} steps`);
    }
  }

  return errors.length > 0 ? fail() : { ok: true, experience: exp, errors: [], warnings };
}

function checkPuzzle(
  pz: Puzzle,
  i: number,
  err: (path: string, message: string) => void,
  warn: (path: string, message: string) => void,
): void {
  const p = `puzzles[${i}]`;
  if (pz.prompt.trim() === "") err(`${p}.prompt`, `Puzzle "${pz.id}" has an empty prompt`);
  if (pz.acceptedAnswers.length === 0 || pz.acceptedAnswers.some((a) => normalizeAnswer(a) === "")) {
    err(`${p}.acceptedAnswers`, `Puzzle "${pz.id}" needs non-empty accepted answers`);
  }
  if (pz.interaction === "choice") {
    const choices = pz.choices ?? [];
    if (choices.length < 2 || choices.some((c) => c.trim() === "")) {
      err(`${p}.choices`, `Choice puzzle "${pz.id}" needs at least two non-empty choices`);
    } else if (!pz.acceptedAnswers.some((a) => choices.some((c) => normalizeAnswer(c) === normalizeAnswer(a)))) {
      err(`${p}.acceptedAnswers`, `Choice puzzle "${pz.id}" accepts no answer that is one of its choices`);
    }
  } else if (pz.choices !== undefined && pz.choices.length > 0) {
    warn(`${p}.choices`, `Puzzle "${pz.id}" is not a choice puzzle; its choices are ignored`);
  }
}
