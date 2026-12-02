/**
 * The Haunt Architect's template builder (deterministic, no AI).
 *
 * Turns the creator's choices into a complete `Experience` in Kiro's shared schema and runs Kiro's real
 * `validateExperience` (schema, references, start/end, allowed types, size) on it. The same runtime
 * executes it: it is sent inline with `session:create`. Everything a player needs (title, prompts,
 * puzzle placement, dial/choice data, clues) lives in the document itself, so custom stories need no
 * side files. Nothing story-specific lives in the engine or the UI.
 */
import { validateExperience, type Experience, type Mood, type VesselRole } from "@poltergeist/shared";
import library from "../../../../content/templates/library.json";
import folklore from "../../../../content/folklore/entries.json";

const MOODS: Mood[] = ["curious", "friendly", "suspicious", "angry", "frightened", "released"];
const ROLE_ORDER: VesselRole[] = ["portrait", "detector", "radio"];

export interface ArchitectDraft {
  title: string;
  theme: string;
  minutes: number;
  spiritName: string;
  temperament: string;
  vessels: VesselRole[];
  difficulty: "Gentle" | "Tricky" | "Fiendish";
  puzzles: string[];
}

export type BuildResult =
  | { ok: true; experience: Experience; notes: string[]; warnings: string[] }
  | { ok: false; issues: string[]; notes: string[] };

type Line = { haunted: string; friendly: string };

/** Shape of content/templates/library.json (Claude's content format, not an engine contract). */
interface Step {
  role: VesselRole;
  interaction?: "text" | "choice" | "dial";
  /** A vessel interaction that advances the story instead of an answer (e.g. "ritual" = three knocks). */
  trigger?: string;
  prompt?: string;
  answers?: string[];
  answersFromSpiritName?: boolean;
  choices?: string[];
  clue: { title: string; body: string };
  hint?: string;
  line: Line;
  revealOnSolve?: { title: string; body: string };
}
interface PuzzleTemplate {
  id: string;
  name: string;
  blurb: string;
  folkloreId?: string;
  steps: Step[];
}
const PUZZLES = library.puzzles as PuzzleTemplate[];
export const LIBRARY = { ...library, puzzles: PUZZLES };

export function buildExperience(d: ArchitectDraft, uniqueSuffix: string): BuildResult {
  const notes: string[] = [];
  const theme = library.themes.find((t) => t.id === d.theme) ?? library.themes[0]!;
  const temperament = library.temperaments.find((t) => t.id === d.temperament) ?? library.temperaments[0]!;
  const spirit = d.spiritName.trim() || "The Nameless One";
  const roles = ROLE_ORDER.filter((r) => d.vessels.includes(r));
  if (roles.length === 0) notes.push("Choose at least one vessel.");

  const picked = d.puzzles
    .map((id) => PUZZLES.find((p) => p.id === id))
    .filter((p): p is PuzzleTemplate => !!p)
    .filter((p) => {
      const missing = [...new Set(p.steps.map((s) => s.role))].filter((r) => !roles.includes(r));
      if (missing.length) notes.push(`"${p.name}" needs a ${missing.join(" and a ")}, which isn't in this haunting. It was left out.`);
      return missing.length === 0;
    });
  if (picked.length === 0) notes.push("Add at least one puzzle whose vessels you have.");

  const fill = (s: string) => s.replaceAll("{spirit}", spirit);
  const compat = (first: VesselRole): VesselRole[] => [first, ...roles.filter((r) => r !== first)];
  const showHints = d.difficulty !== "Fiendish";
  const hintInClue = d.difficulty === "Gentle";

  const scenes: Experience["scenes"] = [];
  const nodes: Experience["nodes"] = [];
  const puzzles: Experience["puzzles"] = [];
  const clues: Experience["clues"] = [];
  const dialogues: Experience["dialogues"] = [];
  const folkloreIds = new Set<string>();

  const say = (id: string, line: Line) => {
    // One variant per mood x intensity; every builder line is an instruction or the ending (essential).
    dialogues.push({
      id,
      essential: true,
      variants: MOODS.flatMap((mood) => [
        { id: `${id}-${mood}-h`, mood, intensity: "haunted" as const, text: fill(line.haunted) },
        { id: `${id}-${mood}-f`, mood, intensity: "friendly" as const, text: fill(line.friendly) },
      ]),
    });
    return { type: "say" as const, dialogueId: id };
  };

  const hasPortrait = roles.includes("portrait");
  const intro = say("d-intro", theme.intro);
  if (hasPortrait) {
    scenes.push({ id: "s-start", compatibleRoles: compat("portrait") });
    nodes.push({ id: "n-start", sceneId: "s-start", onEnter: [intro], activePuzzleIds: [], edges: [] });
  }

  // Flatten templates into numbered steps; each step is one scene + node.
  const steps = picked.flatMap((p) => p.steps.map((s, i) => ({ s, tpl: p, last: i === p.steps.length - 1 })));
  steps.forEach(({ s, tpl, last }, i) => {
    const n = i + 1;
    const nodeId = `n-${n}`;
    const sceneId = `s-${n}`;
    const next = n < steps.length ? `n-${n + 1}` : "n-end";
    scenes.push({ id: sceneId, compatibleRoles: compat(s.role) });
    clues.push({ id: `c-${n}`, role: s.role, essential: true, title: s.clue.title, body: fill(`${s.clue.body}${hintInClue && s.hint ? ` (${s.hint})` : ""}`) });

    const onEnter: Experience["nodes"][number]["onEnter"] = [];
    if (!hasPortrait && i === 0) onEnter.push(intro);
    onEnter.push({ type: "migrateToRole", role: s.role }, say(`d-${n}`, s.line), { type: "unlockClue", clueId: `c-${n}` });

    if (s.trigger) {
      nodes.push({ id: nodeId, sceneId, onEnter, activePuzzleIds: [], edges: [{ trigger: { type: "interaction", kind: s.trigger, role: s.role }, targetNodeId: next }] });
      return;
    }
    const puzzleId = `p-${n}`;
    const onSolve: Experience["puzzles"][number]["onSolve"] = [{ type: "adjustTrust", delta: 10 }];
    if (s.revealOnSolve) {
      clues.push({ id: `c-${n}-reveal`, role: s.role, essential: true, title: s.revealOnSolve.title, body: fill(s.revealOnSolve.body) });
      onSolve.push({ type: "unlockClue", clueId: `c-${n}-reveal` });
    }
    if (last && tpl.folkloreId) {
      onSolve.push({ type: "unlockFolklore", folkloreId: tpl.folkloreId });
      folkloreIds.add(tpl.folkloreId);
    }
    const answers = s.answersFromSpiritName ? [spirit, spirit.split(/\s+/)[0]!] : (s.answers ?? []);
    puzzles.push({
      id: puzzleId,
      prompt: fill(s.prompt ?? "Answer the spirit."),
      role: s.role,
      interaction: s.interaction ?? "text",
      ...(showHints && s.hint ? { hint: fill(s.hint) } : {}),
      ...(s.choices ? { choices: s.choices } : {}),
      acceptedAnswers: [...new Set(answers)],
      onSolve,
    });
    nodes.push({ id: nodeId, sceneId, onEnter, activePuzzleIds: [puzzleId], edges: [{ trigger: { type: "puzzleSolved", puzzleId }, targetNodeId: next }] });
  });

  if (hasPortrait) nodes[0]!.edges.push({ trigger: { type: "interaction", kind: "knock", role: "portrait" }, targetNodeId: steps.length ? "n-1" : "n-end" });

  folkloreIds.add(theme.folkloreId);
  const startRole = roles[0] ?? "portrait";
  scenes.push({ id: "s-end", compatibleRoles: compat(startRole) });
  nodes.push({
    id: "n-end",
    sceneId: "s-end",
    onEnter: [
      ...(steps.length === 0 && !hasPortrait ? [intro] : []),
      say("d-outro", theme.outro),
      { type: "unlockFolklore" as const, folkloreId: theme.folkloreId },
      { type: "endExperience" as const },
    ],
    activePuzzleIds: [],
    edges: [],
  });

  const title = (d.title.trim() || `The ${theme.name}`).slice(0, 80);
  const candidate = {
    id: `custom-${slug(title)}-${uniqueSuffix}`.slice(0, 64),
    title,
    synopsis: `${theme.blurb} A ${d.difficulty.toLowerCase()} haunting of about ${d.minutes} minutes starring ${spirit}.`.slice(0, 300),
    spiritName: spirit,
    initialMood: temperament.initialMood as Mood,
    startSceneId: nodes[0]!.sceneId,
    startNodeId: nodes[0]!.id,
    scenes,
    nodes,
    puzzles,
    clues,
    dialogues,
    folklore: folklore.entries
      .filter((f) => folkloreIds.has(f.id))
      .map((f) => ({ id: f.id, title: f.title, source: f.sources[0]?.label ?? 'Wikipedia, "Halloween"' })),
  };

  const v = validateExperience(candidate);
  if (!v.ok) return { ok: false, issues: v.errors.map((i) => `${i.path}: ${i.message}`), notes };
  return { ok: true, experience: v.experience, notes, warnings: v.warnings.map((w) => `${w.path}: ${w.message}`) };
}

function slug(s: string) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32);
}
