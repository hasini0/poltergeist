import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MOODS, OUTCOMES, applyMoodTable, moodTable } from "../moodTable.ts";

// Feature: soul-engine, Property 4: Mood table totality
// **Validates: Requirements 8.4, 7.6**

const moodArb = fc.constantFrom(...MOODS);
const outcomeArb = fc.constantFrom(...OUTCOMES);
// Includes out-of-range (negative and > 100) and fractional values.
const levelArb = fc.oneof(
  fc.integer({ min: -1_000_000, max: 1_000_000 }),
  fc.double({ min: -1e9, max: 1e9, noNaN: true }),
  fc.constantFrom(-1, 0, 100, 101, Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER),
);

describe("Property 4: Mood table totality", () => {
  it("has an entry with a valid nextMood for every (mood, outcome)", () => {
    fc.assert(
      fc.property(moodArb, outcomeArb, (mood, outcome) => {
        const entry = moodTable[mood][outcome];
        expect(entry).toBeDefined();
        expect(MOODS).toContain(entry.nextMood);
        expect(Number.isFinite(entry.energyDelta)).toBe(true);
        expect(Number.isFinite(entry.trustDelta)).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it("applyMoodTable yields a valid mood and energy/trust in [0,100] for arbitrary inputs", () => {
    fc.assert(
      fc.property(moodArb, outcomeArb, levelArb, levelArb, (mood, outcome, energy, trust) => {
        const r = applyMoodTable({ mood, energy, trust }, outcome);
        expect(MOODS).toContain(r.mood);
        expect(Number.isFinite(r.energy)).toBe(true);
        expect(Number.isFinite(r.trust)).toBe(true);
        expect(r.energy).toBeGreaterThanOrEqual(0);
        expect(r.energy).toBeLessThanOrEqual(100);
        expect(r.trust).toBeGreaterThanOrEqual(0);
        expect(r.trust).toBeLessThanOrEqual(100);
      }),
      { numRuns: 100 },
    );
  });

  it("released is terminal: mood stays released and levels never change in range", () => {
    fc.assert(
      fc.property(
        outcomeArb,
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        (outcome, energy, trust) => {
          const r = applyMoodTable({ mood: "released", energy, trust }, outcome);
          expect(r).toEqual({ mood: "released", energy, trust });
        },
      ),
      { numRuns: 100 },
    );
  });

  it("released stays released for out-of-range inputs too", () => {
    fc.assert(
      fc.property(outcomeArb, levelArb, levelArb, (outcome, energy, trust) => {
        expect(applyMoodTable({ mood: "released", energy, trust }, outcome).mood).toBe("released");
      }),
      { numRuns: 100 },
    );
  });

  it("is deterministic and does not mutate its input", () => {
    fc.assert(
      fc.property(moodArb, outcomeArb, levelArb, levelArb, (mood, outcome, energy, trust) => {
        const input = { mood, energy, trust };
        const snapshot = { ...input };
        const a = applyMoodTable(input, outcome);
        const b = applyMoodTable({ mood, energy, trust }, outcome);
        expect(a).toEqual(b);
        expect(input).toEqual(snapshot);
      }),
      { numRuns: 100 },
    );
  });
});
