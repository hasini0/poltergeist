import type { Dialogue, DialogueVariant } from "../schema/experience.ts";
import type { Intensity, IntensityOverride } from "../schema/preferences.ts";
import type { Mood, SpiritMemory } from "../schema/spirit.ts";

/** override === "default" ? sessionDefault : override */
export function effectiveIntensity(
  sessionDefault: Intensity,
  override: IntensityOverride,
): Intensity {
  return override === "default" ? sessionDefault : override;
}

/**
 * Variant fallback: exact (mood, intensity), then first same-intensity variant in
 * declaration order. Cross-intensity fallback is OFF by default so Friendly never receives
 * Haunted-only text. Pass `allowCrossIntensity` (essential dialogue only) to fall back to an
 * exact-mood variant of the other intensity, then the first variant, so required
 * information is never lost. Returns undefined when nothing qualifies.
 */
export function selectVariant(
  variants: readonly DialogueVariant[],
  mood: Mood,
  intensity: Intensity,
  allowCrossIntensity = false,
): DialogueVariant | undefined {
  const same =
    variants.find((v) => v.mood === mood && v.intensity === intensity) ??
    variants.find((v) => v.intensity === intensity);
  if (same || !allowCrossIntensity) return same;
  return variants.find((v) => v.mood === mood) ?? variants[0];
}
export const DEFAULT_NICKNAME = "visitor";

/**
 * Replaces `{{nickname}}` with plain text. Uses `vesselId`'s nickname when given and set,
 * otherwise the most recently added nickname in the map, otherwise "visitor".
 * No markup is interpreted; the result is plain text.
 */
export function substituteTemplate(
  text: string,
  memory: SpiritMemory,
  vesselId?: string | null,
): string {
  if (!text.includes("{{nickname}}")) return text;
  const own = vesselId ? memory.nicknames[vesselId] : undefined;
  const all = Object.values(memory.nicknames);
  const nickname = own ?? all[all.length - 1] ?? DEFAULT_NICKNAME;
  return text.split("{{nickname}}").join(nickname);
}

export interface ResolvedDialogue {
  readonly dialogueId: string;
  readonly essential: boolean;
  readonly lines: { readonly friendly: string; readonly haunted: string };
}

/**
 * Resolves both intensities for a dialogue. A non-essential dialogue with no variant for an
 * intensity resolves to an empty line for that intensity (the line is skipped, never
 * replaced by the other intensity's text).
 */
export function resolveDialogue(
  dialogue: Dialogue,
  mood: Mood,
  memory: SpiritMemory,
  vesselId?: string | null,
): ResolvedDialogue {
  const line = (i: Intensity): string =>
    substituteTemplate(
      selectVariant(dialogue.variants, mood, i, dialogue.essential)?.text ?? "",
      memory,
      vesselId,
    );
  return {
    dialogueId: dialogue.id,
    essential: dialogue.essential,
    lines: { friendly: line("friendly"), haunted: line("haunted") },
  };
}
