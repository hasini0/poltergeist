/**
 * Client-side lookup of built-in experience content (content/experiences/*.json, Claude-owned).
 *
 * WHY THIS EXISTS: the engine views do not yet carry spoken-line text, active puzzles or a title
 * (docs/integration-requests.md #1–#3). For BUILT-IN experiences the client already has the same
 * public document, so it can resolve those by id. Answers are never read here.
 * When Kiro adds `lastSaid` / `activePuzzles` / `title` to the views, prefer those and delete the fallbacks.
 */
import type { Experience, Intensity } from "@poltergeist/shared";
import hollowLantern from "../../../content/experiences/hollow-lantern.json";
import hollowLanternMeta from "../../../content/experiences/hollow-lantern.meta.json";
import masquerade from "../../../content/experiences/masquerade-guest.json";
import masqueradeMeta from "../../../content/experiences/masquerade-guest.meta.json";
import folklore from "../../../content/folklore/entries.json";

export interface ExperienceMeta {
  experienceId: string;
  title: string;
  synopsis: string;
  minutes: number;
  puzzles: Record<string, { role: "portrait" | "detector" | "radio"; prompt: string; inputLabel: string }>;
  radioBands: { frequency: number; interaction: string; message: string }[];
  ritual?: { role: "portrait"; knocks: number; interaction: string };
  ambient: Record<"knock" | "migrate" | "radio" | "lost", string>;
}

export interface BuiltIn {
  experience: Experience;
  meta: ExperienceMeta;
}

// The JSON is validated by Kiro's validateExperience before any session uses it (server-side on create).
export const BUILT_INS: Record<string, BuiltIn> = {
  "hollow-lantern": { experience: hollowLantern as unknown as Experience, meta: hollowLanternMeta as ExperienceMeta },
  "masquerade-guest": { experience: masquerade as unknown as Experience, meta: masqueradeMeta as ExperienceMeta },
};

export interface FolkloreEntry {
  id: string;
  title: string;
  history: string;
  legend: string | null;
  sources: { label: string; url: string }[];
  unlockedBy: string | null;
}
export const FOLKLORE: FolkloreEntry[] = folklore.entries;

export function builtIn(id: string | null | undefined): BuiltIn | null {
  return id ? (BUILT_INS[id] ?? null) : null;
}

/** Puzzles active at a story node, with public prompt data only. */
export function activePuzzles(story: BuiltIn, nodeId: string) {
  const node = story.experience.nodes.find((n) => n.id === nodeId);
  return (node?.activePuzzleIds ?? []).map((id) => ({ id, ...(story.meta.puzzles[id] ?? { role: "detector" as const, prompt: "Answer the spirit", inputLabel: "Your answer" }) }));
}

/** Pick a dialogue line for this viewer: exact (mood, intensity) → same intensity → first. */
export function lineFor(story: BuiltIn, dialogueId: string, mood: string, intensity: Intensity, nicknames: Record<string, string>, selfVesselId?: string): string | undefined {
  const d = story.experience.dialogues.find((x) => x.id === dialogueId);
  if (!d) return undefined;
  const v = d.variants.find((x) => x.mood === mood && x.intensity === intensity) ?? d.variants.find((x) => x.intensity === intensity) ?? d.variants[0];
  if (!v) return undefined;
  const name = (selfVesselId && nicknames[selfVesselId]) || Object.values(nicknames)[0] || "friend";
  return v.text.replaceAll("{{nickname}}", name);
}

/** The most recent `say` on entering a node: used to restore the current line after a reconnect. */
export function nodeLineId(story: BuiltIn, nodeId: string): string | undefined {
  const node = story.experience.nodes.find((n) => n.id === nodeId);
  const says = (node?.onEnter ?? []).filter((a): a is Extract<typeof a, { type: "say" }> => a.type === "say");
  return says.at(-1)?.dialogueId;
}
