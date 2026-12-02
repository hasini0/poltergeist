/**
 * Haunt Architect options, read from the real template library (content/templates/library.json) via the
 * builder, so what the form offers is exactly what can be built.
 */
import { LIBRARY } from "../live/architect/buildExperience.ts";
import type { GhostMood } from "../spirit/view.ts";

export const THEMES = LIBRARY.themes.map(({ id, name, blurb }) => ({ id, name, blurb }));

export const TEMPERAMENTS = LIBRARY.temperaments.map(({ id, name, initialMood }) => ({ id, name, mood: initialMood as GhostMood }));

export const PUZZLES = LIBRARY.puzzles.map((p) => ({
  id: p.id,
  name: p.name,
  blurb: p.blurb,
  needs: [...new Set(p.steps.map((s) => s.role))] as string[],
  folklore: !!p.folkloreId,
  kinds: [...new Set(p.steps.map((s) => (s.trigger ? "knock ritual" : s.interaction === "dial" ? "radio dial" : s.interaction === "choice" ? "multiple choice" : "typed answer")))],
}));

export const VESSEL_TYPES = [
  { id: "portrait", name: "Haunted Portrait", device: "Laptop, TV or tablet", note: "Where the spirit is first seen. Visitors knock to wake it." },
  { id: "detector", name: "Spirit Detector", device: "Any phone", note: "Needle, lamps and decoded messages. Fictional, for play." },
  { id: "radio", name: "Spirit Radio", device: "Tablet or phone", note: "Tune the dial to hear hidden transmissions, always captioned." },
] as const;

export const DIFFICULTIES = ["Gentle", "Tricky", "Fiendish"] as const;
export const DURATIONS = [5, 10, 20] as const;
