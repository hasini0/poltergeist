import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { linearFixture } from "../../__fixtures__/experiences.ts";
import type { Actor, Command } from "../../protocol/commands.ts";
import type { SessionState } from "../../schema/sessionState.ts";
import type { Vessel } from "../../schema/vessel.ts";
import { normalizeAnswer } from "../answer.ts";
import { createSessionState } from "../createSessionState.ts";
import type { Ctx } from "../ctx.ts";
import { reduce } from "../reduce.ts";

// Feature: soul-engine, Property 21: Answer normalization
// **Validates: Requirements 11.3**

const NUM_RUNS = 100;

const anyString = fc.oneof(fc.string({ unit: "binary", maxLength: 40 }), fc.string({ unit: "grapheme", maxLength: 40 }));

const WS = [" ", "  ", "\t", "\n", "\u00A0", "\u2003", " \t "];
const wsArb = fc.constantFrom(...WS);
const APOS = ["'", "\u2019", "\u2018", "\u2032", "\u201B"];
const HYPH = ["-", "\u2010", "\u2011", "\u2013", "\u2014", "\u2212"];
const aposArb = fc.constantFrom(...APOS);
const hyphArb = fc.constantFrom(...HYPH);

/** Plain words: ASCII letters separated by single spaces. */
const phraseArb = fc
  .array(fc.stringMatching(/^[a-z]{1,8}$/), { minLength: 1, maxLength: 4 })
  .map((ws) => ws.join(" "));

/** Randomly changes case per character. */
const caseVariant = (s: string, flips: boolean[]): string =>
  [...s].map((c, i) => (flips[i % Math.max(flips.length, 1)] ? c.toUpperCase() : c)).join("");

/**
 * Any spelling variant of a plain phrase: random case, apostrophes/hyphens inserted inside
 * words, runs of whitespace between words, surrounding whitespace.
 */
const variantOf = (phrase: string): fc.Arbitrary<string> => {
  const words = phrase.split(" ");
  return fc
    .record({
      flips: fc.array(fc.boolean(), { minLength: 1, maxLength: 12 }),
      seps: fc.array(wsArb, { minLength: words.length, maxLength: words.length }),
      lead: fc.oneof(fc.constant(""), wsArb),
      trail: fc.oneof(fc.constant(""), wsArb),
      inserts: fc.array(
        fc.record({
          pos: fc.nat(100),
          ch: fc.oneof(aposArb, hyphArb),
        }),
        { maxLength: 4 },
      ),
    })
    .map(({ flips, seps, lead, trail, inserts }) => {
      let ws = words.map((w) => w);
      for (const { pos, ch } of inserts) {
        const wi = pos % ws.length;
        const w = ws[wi]!;
        const at = pos % (w.length + 1);
        ws[wi] = w.slice(0, at) + ch + w.slice(at);
      }
      ws = ws.map((w, i) => (i === 0 ? w : seps[i]! + w));
      return caseVariant(lead + ws.join("") + trail, flips);
    });
};

describe("Property 21: answer normalization", () => {
  it("is idempotent and never throws on arbitrary unicode", () => {
    fc.assert(
      fc.property(anyString, (s) => {
        const once = normalizeAnswer(s);
        expect(normalizeAnswer(once)).toBe(once);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("has no leading, trailing or repeated whitespace and is lower-case stable", () => {
    fc.assert(
      fc.property(anyString, (s) => {
        const r = normalizeAnswer(s);
        expect(r).toBe(r.trim());
        expect(r).not.toMatch(/\s\s/u);
        expect(r).not.toMatch(/[^\S ]/u); // only plain spaces remain
        expect(r.toLowerCase()).toBe(r);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("treats case, whitespace, curly/straight quotes, apostrophes and hyphens as equal", () => {
    fc.assert(
      fc.property(
        phraseArb.chain((p) => fc.tuple(fc.constant(p), variantOf(p), variantOf(p))),
        ([phrase, a, b]) => {
          expect(normalizeAnswer(a)).toBe(phrase);
          expect(normalizeAnswer(a)).toBe(normalizeAnswer(b));
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("treats curly and straight quote characters alike", () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^[a-z ]{0,6}$/),
        fc.stringMatching(/^[a-z ]{0,6}$/),
        (x, y) => {
          const pairs: [string, string][] = [
            ["'", "\u2019"],
            ["'", "\u2018"],
            ['"', "\u201C"],
            ['"', "\u201D"],
          ];
          for (const [straight, curly] of pairs) {
            expect(normalizeAnswer(x + straight + y)).toBe(normalizeAnswer(x + curly + y));
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("treats NFC and NFD forms of the same text as equal", () => {
    const piece = fc.constantFrom("e", "\u00E9", "a", "\u00E1", "\u00F1", "\u00FC", "\u00E7", "x", " ", "-", "'", "\u00C5", "\u1E9B\u0323");
    fc.assert(
      fc.property(fc.array(piece, { maxLength: 12 }).map((p) => p.join("")), (s) => {
        expect(normalizeAnswer(s.normalize("NFC"))).toBe(normalizeAnswer(s.normalize("NFD")));
      }),
      { numRuns: NUM_RUNS },
    );
    fc.assert(
      fc.property(anyString, (s) => {
        expect(normalizeAnswer(s.normalize("NFC"))).toBe(normalizeAnswer(s.normalize("NFD")));
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("keeps diacritics: accented and unaccented text differ", () => {
    expect(normalizeAnswer("\u00E9")).not.toBe(normalizeAnswer("e"));
    const pairs: [string, string][] = [
      ["e", "\u00E9"],
      ["a", "\u00E1"],
      ["n", "\u00F1"],
      ["u", "\u00FC"],
      ["c", "\u00E7"],
    ];
    fc.assert(
      fc.property(
        fc.constantFrom(...pairs),
        fc.stringMatching(/^[a-z]{0,5}$/),
        fc.stringMatching(/^[a-z]{0,5}$/),
        fc.constantFrom("NFC", "NFD" as const),
        ([plain, accented], pre, post, form) => {
          const unaccented = pre + plain + post;
          const accentedWord = (pre + accented + post).normalize(form);
          expect(normalizeAnswer(accentedWord)).not.toBe(normalizeAnswer(unaccented));
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});

describe("Property 21: acceptedAnswers matching through the reducer", () => {
  const puzzle = linearFixture.puzzles.find((p) => p.id === "puzzle-riddle")!;
  const accepted = puzzle.acceptedAnswers;

  const mkCtx = (): Ctx => {
    let n = 0;
    return { now: 1000, newId: () => `id${++n}` };
  };
  const HOST: Actor = { kind: "host" };
  const VESSEL: Actor = { kind: "vessel", vesselId: "a" };
  const vessel: Vessel = {
    vesselId: "a",
    seq: 0,
    role: puzzle.role,
    virtual: false,
    connected: true,
    severed: false,
    preferences: { intensityOverride: "default", reducedMotion: false, captions: true, sound: true },
  };
  let n = 0;
  const cmd = (type: string, extra: Record<string, unknown> = {}): Command =>
    ({ type, commandId: `cmd-${String(++n).padStart(8, "0")}`, ...extra }) as Command;

  /** A running session whose current node has the puzzle active. */
  const puzzleState = (): SessionState => {
    const initial: SessionState = {
      ...createSessionState(linearFixture, { sessionId: "s1" }, mkCtx()),
      vessels: [vessel],
      nextSeq: 1,
    };
    const started = reduce(initial, cmd("start"), HOST, mkCtx());
    if (!started.ok) throw new Error(`start rejected: ${started.error.code}`);
    const moved = reduce(started.state, cmd("interact", { kind: "greet" }), VESSEL, mkCtx());
    if (!moved.ok) throw new Error(`interact rejected: ${moved.error.code}`);
    return moved.state;
  };
  const submit = (answer: string) => reduce(puzzleState(), cmd("submitPuzzle", { puzzleId: puzzle.id, answer }), VESSEL, mkCtx());

  it("fixture precondition: puzzle is active and answerable", () => {
    expect(accepted.length).toBeGreaterThan(0);
    expect(puzzleState().spirit.currentNodeId).toBe("node-riddle");
    expect(submit(accepted[0]!).ok).toBe(true);
  });

  it("solves for any spelling variant of an accepted answer", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...accepted).chain((a) => variantOf(a)),
        (answer) => {
          const r = submit(answer);
          expect(r.ok).toBe(true);
          if (r.ok) {
            expect(r.state.solvedPuzzleIds).toContain(puzzle.id);
            expect(r.events.some((e) => e.type === "puzzleSolved")).toBe(true);
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("does not solve for a different word", () => {
    const acceptedNorm = new Set(accepted.map(normalizeAnswer));
    fc.assert(
      fc.property(
        fc.stringMatching(/^[a-z]{1,10}$/).filter((w) => !acceptedNorm.has(normalizeAnswer(w))),
        (word) => {
          const r = submit(word);
          expect(r.ok).toBe(true);
          if (r.ok) {
            expect(r.state.solvedPuzzleIds).not.toContain(puzzle.id);
            expect(r.events.some((e) => e.type === "puzzleSolved")).toBe(false);
            expect(r.events.some((e) => e.type === "puzzleFailed")).toBe(true);
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
