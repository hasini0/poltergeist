/**
 * PREVIEW ONLY — placeholder copy and numbers for reviewing layouts.
 * Real story text comes from content/experiences/*.json via the engine. Real session data comes
 * from Kiro's snapshot contract. Nothing here is read by the runtime.
 */
import type { RadioBand } from "../vessels/SpiritRadio.tsx";

export const PREVIEW_SPIRIT = { name: "Eleanor Hollow", plaque: "c. 1890 · Hollow Manor" };

export const PREVIEW_LINES = {
  awaken: "The lantern remembers what the dead forget.",
  possessPhone: "You shouldn't have let me out.",
  recover: "You cannot kill what is already dead.",
  recoverFriendly: "Still here! It takes more than that to lose me.",
  detectorReading: "Find the flame that casts no shadow",
};

export const PREVIEW_RADIO_BANDS: RadioBand[] = [
  { frequency: 93.1, message: "Three knocks… then the lantern" },
  { frequency: 104.7, message: "She is not in the painting anymore" },
];

export interface PreviewVesselRow {
  id: string;
  device: "laptop" | "phone" | "tablet";
  role: "Portrait" | "Detector" | "Radio";
  holder: string;
  online: boolean;
  intensity: "friendly" | "haunted";
}

export const PREVIEW_VESSELS: PreviewVesselRow[] = [
  { id: "portrait", device: "laptop", role: "Portrait", holder: "Host laptop", online: true, intensity: "haunted" },
  { id: "detector", device: "phone", role: "Detector", holder: "Priya's phone", online: true, intensity: "haunted" },
  { id: "radio", device: "tablet", role: "Radio", holder: "Old tablet", online: true, intensity: "friendly" },
];

export const PREVIEW_ACTS = ["The Awakening", "The Possession", "The Lost Memory", "The Resurrection", "The Final Ritual"];

export const PREVIEW_MEMORY = [
  { when: "21:04", text: "Priya knocked three times on the portrait" },
  { when: "21:06", text: "Remembered the nickname “Lamplighter”" },
  { when: "21:09", text: "Found the clue: a flame that casts no shadow" },
  { when: "21:11", text: "Wrong answer at the mirror riddle (twice)" },
];

export const PREVIEW_CLUES = ["Flame without shadow", "Three knocks", "93.1 MHz"];
