/**
 * PRESENTATION-ONLY view types for visual components.
 *
 * These describe what a screen should *show*, not the authoritative game state.
 * They are not the engine's schema. When Kiro's Soul Engine contracts land in `shared/`,
 * a small adapter will map the real snapshot onto these props. Do not send these over the network.
 */

/** How the spirit appears in one vessel at this moment. */
export type Presence = "absent" | "arriving" | "present" | "leaving" | "recovering";

/** Visual temperament of the ghost (colour, eyes, motion). */
export type GhostMood = "dormant" | "curious" | "friendly" | "suspicious" | "angry" | "frightened" | "released";

export const GHOST_MOODS: GhostMood[] = ["dormant", "curious", "friendly", "suspicious", "angry", "frightened", "released"];

/** Durations shared by every vessel so migrations line up across screens (ms). */
export const SPIRIT_TIMING = {
  leave: 1300,
  travel: 1100,
  arrive: 1700,
  recover: 2200,
} as const;
