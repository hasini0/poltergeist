/**
 * The spirit's current spoken line for one viewer, as text.
 * Source of truth: `said` events (dialogueId) + the latest snapshot (mood, nicknames, node).
 * Built-in experiences only, until views carry line text (integration request #1).
 */
import { useEffect, useState } from "react";
import type { DomainEvent, Intensity } from "@poltergeist/shared";
import { lineFor, nodeLineId, type BuiltIn } from "./story.ts";

export function useSpokenLine(
  story: BuiltIn | null,
  spirit: { mood: string; currentNodeId: string; memory: { nicknames: Record<string, string> } } | null,
  intensity: Intensity,
  selfVesselId: string | undefined,
  onEvent: (cb: (e: DomainEvent) => void) => () => void,
): string | undefined {
  const [dialogueId, setDialogueId] = useState<string | undefined>();
  const nodeId = spirit?.currentNodeId;

  // On (re)connect or node change, restore the node's entry line.
  useEffect(() => {
    if (story && nodeId) setDialogueId(nodeLineId(story, nodeId));
  }, [story, nodeId]);

  useEffect(() => onEvent((e) => e.type === "said" && setDialogueId(e.dialogueId)), [onEvent]);

  if (!story || !spirit || !dialogueId) return undefined;
  return lineFor(story, dialogueId, spirit.mood, intensity, spirit.memory.nicknames, selfVesselId);
}
