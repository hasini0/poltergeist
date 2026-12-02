/**
 * The spirit's current line as text for one viewer.
 * Source of truth: `view.latestDialogue` (Kiro's contract; essential lines are always present).
 * For built-in stories the client re-picks the variant for THIS viewer's effective intensity, because the
 * engine may resolve `text` with the session default (see docs/integration-requests.md, status #1).
 */
import type { Intensity } from "@poltergeist/shared";
import { lineFor, type BuiltIn } from "./story.ts";

interface ViewLike {
  latestDialogue: { dialogueId: string; text: string } | null;
  spirit: { mood: string; memory: { nicknames: Record<string, string> } };
}

export function spokenLine(view: ViewLike | null, story: BuiltIn | null, intensity: Intensity, selfVesselId?: string): string | undefined {
  const d = view?.latestDialogue;
  if (!d) return undefined;
  if (story) return lineFor(story, d.dialogueId, view.spirit.mood, intensity, view.spirit.memory.nicknames, selfVesselId) ?? d.text;
  return d.text;
}
