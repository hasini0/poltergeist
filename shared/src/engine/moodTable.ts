import type { Mood, Outcome } from "../schema/spirit.ts";

export interface MoodTableEntry {
  readonly nextMood: Mood;
  readonly energyDelta: number;
  readonly trustDelta: number;
}

export const MOODS: readonly Mood[] = [
  "curious",
  "friendly",
  "suspicious",
  "angry",
  "frightened",
  "released",
];

export const OUTCOMES: readonly Outcome[] = [
  "interaction",
  "clueFound",
  "puzzleSolved",
  "puzzleFailed",
  "nicknameSet",
  "vesselLost",
  "recovered",
];

const e = (nextMood: Mood, energyDelta: number, trustDelta: number): MoodTableEntry => ({
  nextMood,
  energyDelta,
  trustDelta,
});

/** Data table: every (Mood x Outcome) pair has an entry. `released` is terminal. */
export const moodTable: Readonly<Record<Mood, Readonly<Record<Outcome, MoodTableEntry>>>> = {
  curious: {
    interaction: e("curious", 2, 1),
    clueFound: e("friendly", 5, 3),
    puzzleSolved: e("friendly", 6, 5),
    puzzleFailed: e("suspicious", -4, -3),
    nicknameSet: e("friendly", 2, 4),
    vesselLost: e("suspicious", -6, -2),
    recovered: e("curious", 4, 0),
  },
  friendly: {
    interaction: e("friendly", 2, 1),
    clueFound: e("friendly", 5, 3),
    puzzleSolved: e("friendly", 6, 6),
    puzzleFailed: e("suspicious", -5, -4),
    nicknameSet: e("friendly", 2, 5),
    vesselLost: e("frightened", -8, -3),
    recovered: e("friendly", 5, 2),
  },
  suspicious: {
    interaction: e("suspicious", 1, 0),
    clueFound: e("curious", 4, 2),
    puzzleSolved: e("curious", 5, 4),
    puzzleFailed: e("angry", -6, -5),
    nicknameSet: e("curious", 1, 3),
    vesselLost: e("angry", -8, -4),
    recovered: e("suspicious", 3, 1),
  },
  angry: {
    interaction: e("angry", 0, 0),
    clueFound: e("suspicious", 3, 1),
    puzzleSolved: e("suspicious", 4, 3),
    puzzleFailed: e("angry", -4, -4),
    nicknameSet: e("suspicious", 1, 2),
    vesselLost: e("angry", -6, -3),
    recovered: e("angry", 2, 0),
  },
  frightened: {
    interaction: e("suspicious", 1, 0),
    clueFound: e("curious", 3, 2),
    puzzleSolved: e("friendly", 5, 4),
    puzzleFailed: e("frightened", -5, -4),
    nicknameSet: e("friendly", 2, 3),
    vesselLost: e("frightened", -6, -2),
    recovered: e("curious", 4, 1),
  },
  released: {
    interaction: e("released", 0, 0),
    clueFound: e("released", 0, 0),
    puzzleSolved: e("released", 0, 0),
    puzzleFailed: e("released", 0, 0),
    nicknameSet: e("released", 0, 0),
    vesselLost: e("released", 0, 0),
    recovered: e("released", 0, 0),
  },
};

export const clamp100 = (n: number): number => Math.min(100, Math.max(0, Math.trunc(n)));

export interface MoodStep {
  readonly mood: Mood;
  readonly energy: number;
  readonly trust: number;
}

/** Applies the table, clamping energy and trust to [0, 100]. Pure and total. */
export function applyMoodTable(
  current: { readonly mood: Mood; readonly energy: number; readonly trust: number },
  outcome: Outcome,
): MoodStep {
  const entry = moodTable[current.mood][outcome];
  return {
    mood: entry.nextMood,
    energy: clamp100(current.energy + entry.energyDelta),
    trust: clamp100(current.trust + entry.trustDelta),
  };
}

