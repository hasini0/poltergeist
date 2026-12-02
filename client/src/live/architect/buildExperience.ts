/**
 * The Haunt Architect's template builder (deterministic, no AI).
 *
 * Turns the creator's choices into a real `Experience` document in Kiro's schema, plus the public
 * presentation metadata the views don't carry yet. The SAME runtime executes it: the result is sent
 * inline with `session:create` and validated by Kiro's `validateExperience` on both client and server.
 * Nothing story-specific lives in the engine or the UI components; it all comes from content/templates.
 */
import type { Experience } from "@poltergeist/shared";
import library from "../../../../content/templates/library.json";
import folklore from "../../../../content/folklore/entries.json";
import type { ExperienceMeta } from "../story.ts";

type Role = "portrait" | "detector" | "radio";
type Mood = Experience["initialMood"];
const MOODS: Mood[] = ["curious", "friendly", "suspicious", "angry", "frightened", "released"];
const ROLE_ORDER: Role[] = ["portrait", "detector", "radio"];

export interface ArchitectDraft {
  title: string;
  theme: string;
  minutes: number;
  spiritName: string;
  temperament: string;
  vessels: Role[];
  difficulty: "Gentle" | "Tricky" | "Fiendish";
  puzzles: string[];
}

export interface BuildResult {
  experience: Experience;
  meta: ExperienceMeta;
  /** Problems the builder can already see (the compiler/validation gate does the full check). */
  notes: string[];
}

type Line = { haunted: string; friendly: string };

/** Shape of content/templates/library.json puzzles (Claude's content format, not an engine contract). */
interface PuzzleTemplate {
  id: string;
  name: string;
  role: Role;
  kind: "answer" | "interaction";
  blurb: string;
  prompt: string;
  inputLabel?: string;
  answers?: string[];
  /** Answer is the spirit's own name (personal to each haunting). */
  answersFromSpiritName?: boolean;
  interaction?: string;
  clue: { title: string; body: string };
  hint?: string;
  line: Line;
  folkloreId?: string;
  radioBand?: { frequency: number; message: string };
  ritual?: { knocks: number };
}
const PUZZLE_LIBRARY = library.puzzles as PuzzleTemplate[];

export const LIBRARY = library;

export function buildExperience(d: ArchitectDraft, uniqueSuffix: string): BuildResult {
  const notes: string[] = [];
  const theme = library.themes.find((t) => t.id === d.theme) ?? library.themes[0]!;
  const temperament = library.temperaments.find((t) => t.id === d.temperament) ?? library.temperaments[0]!;
  const spirit = d.spiritName.trim() || "The Nameless One";
  const roles = ROLE_ORDER.filter((r) => d.vessels.includes(r));
  if (roles.length === 0) notes.push("Choose at least one vessel.");

  const picked = d.puzzles
    .map((id) => PUZZLE_LIBRARY.find((p) => p.id === id))
    .filter((p): p is PuzzleTemplate => !!p)
    .filter((p) => {
      const ok = roles.includes(p.role as Role);
      if (!ok) notes.push(`"${p.name}" needs a ${p.role}, which isn't in this haunting. It was left out.`);
      return ok;
    });
  if (picked.length === 0) notes.push("Add at least one puzzle whose vessel you have.");

  const fill = (s: string) => s.replaceAll("{spirit}", spirit);
  const compat = (first: Role): Role[] => [first, ...roles.filter((r) => r !== first)];
  const dialogues: Experience["dialogues"] = [];
  const say = (id: string, line: Line) => {
    // One variant per mood x intensity, so selection never misses (integration request #6).
    // Every builder line carries an instruction or the ending, so all are essential text.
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

  const scenes: Experience["scenes"] = [];
  const nodes: Experience["nodes"] = [];
  const puzzles: Experience["puzzles"] = [];
  const clues: Experience["clues"] = [];
  const folkloreIds = new Set<string>();
  const meta: ExperienceMeta = {
    experienceId: "",
    title: d.title.trim() || `The ${theme.name}`,
    synopsis: theme.blurb,
    minutes: d.minutes,
    puzzles: {},
    radioBands: [],
    ambient: { knock: "[a knock on wood]", migrate: "[a rush of cold air]", radio: "[the radio crackles]", lost: "[a screen goes dark]" },
  };

  const startRole: Role = roles[0] ?? "portrait";
  const hasPortrait = roles.includes("portrait");
  const intro = say("d-intro", theme.intro);

  // Optional awakening node: knock on the portrait to begin.
  if (hasPortrait) {
    scenes.push({ id: "s-start", compatibleRoles: compat("portrait") });
    nodes.push({ id: "n-start", sceneId: "s-start", onEnter: [intro], activePuzzleIds: [], edges: [] });
  }

  picked.forEach((p, i) => {
    const role = p.role as Role;
    const sceneId = `s-${i + 1}`;
    const nodeId = `n-${i + 1}`;
    const clueId = `c-${i + 1}`;
    scenes.push({ id: sceneId, compatibleRoles: compat(role) });
    const hint = d.difficulty === "Gentle" && p.hint ? ` (${p.hint})` : "";
    clues.push({ id: clueId, essential: true, title: p.clue.title, body: fill(`${p.clue.body}${hint}`) });
    if (p.radioBand) meta.radioBands.push({ frequency: p.radioBand.frequency, interaction: p.interaction ?? "tuned", message: fill(p.radioBand.message) });

    const onEnter: Experience["nodes"][number]["onEnter"] = [];
    if (!hasPortrait && i === 0) onEnter.push(intro);
    onEnter.push({ type: "migrateToRole", role }, say(`d-p${i + 1}`, p.line), { type: "unlockClue", clueId });

    const next = i + 1 < picked.length ? `n-${i + 2}` : "n-end";
    if (p.kind === "answer") {
      const puzzleId = `p-${i + 1}`;
      const onSolve: Experience["puzzles"][number]["onSolve"] = [{ type: "adjustTrust", delta: 10 }];
      if (p.folkloreId) {
        onSolve.push({ type: "unlockFolklore", folkloreId: p.folkloreId });
        folkloreIds.add(p.folkloreId);
      }
      const answers = p.answersFromSpiritName ? [spirit.toLowerCase(), spirit.split(/\s+/)[0]!.toLowerCase()] : (p.answers ?? []);
      puzzles.push({ id: puzzleId, prompt: fill(p.prompt), acceptedAnswers: [...new Set(answers)], onSolve });
      meta.puzzles[puzzleId] = { role, prompt: fill(p.prompt), inputLabel: p.inputLabel ?? "Your answer" };
      nodes.push({ id: nodeId, sceneId, onEnter, activePuzzleIds: [puzzleId], edges: [{ trigger: { type: "puzzleSolved", puzzleId }, targetNodeId: next }] });
    } else {
      const kind = p.interaction ?? "touch";
      if (p.ritual) meta.ritual = { role: "portrait", knocks: p.ritual.knocks, interaction: kind };
      nodes.push({ id: nodeId, sceneId, onEnter, activePuzzleIds: [], edges: [{ trigger: { type: "interaction", kind, role }, targetNodeId: next }] });
    }
  });

  if (hasPortrait && nodes[0]) nodes[0].edges.push({ trigger: { type: "interaction", kind: "knock", role: "portrait" }, targetNodeId: picked.length ? "n-1" : "n-end" });

  // Ending: release, unlock the theme's folklore page, end everywhere.
  folkloreIds.add(theme.folkloreId);
  scenes.push({ id: "s-end", compatibleRoles: compat(startRole) });
  nodes.push({
    id: "n-end",
    sceneId: "s-end",
    onEnter: [say("d-outro", theme.outro), { type: "unlockFolklore", folkloreId: theme.folkloreId }, { type: "endExperience" }],
    activePuzzleIds: [],
    edges: [],
  });

  const id = `custom-${slug(meta.title)}-${uniqueSuffix}`.slice(0, 64);
  meta.experienceId = id;
  const experience: Experience = {
    id,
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
      .map((f) => ({ id: f.id, title: f.title, source: f.sources[0]?.label ?? "Wikipedia, \"Halloween\"" })),
  };
  return { experience, meta, notes };
}

function slug(s: string) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32);
}
