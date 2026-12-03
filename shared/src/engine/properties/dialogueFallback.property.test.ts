import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Dialogue, DialogueVariant } from "../../schema/experience.ts";
import type { SpiritMemory } from "../../schema/spirit.ts";
import { DEFAULT_NICKNAME, resolveDialogue, selectVariant, substituteTemplate } from "../dialogue.ts";

// Feature: soul-engine, Property 22: Dialogue variant fallback
// **Validates: Requirements 7.2, 7.3, 7.4**

const MOODS = ["curious", "friendly", "suspicious", "angry", "frightened", "released"] as const;
const INTENSITIES = ["friendly", "haunted"] as const;
type Mood = (typeof MOODS)[number];
type Intensity = (typeof INTENSITIES)[number];

const moodArb = fc.constantFrom(...MOODS);
const intensityArb = fc.constantFrom(...INTENSITIES);

/** Variants with unique ids, so identity comparison pins down "which" variant was chosen. */
const variantsArb = (opts: { minLength?: number } = {}) =>
  fc
    .array(
      fc.record({
        mood: moodArb,
        intensity: intensityArb,
        text: fc.string({ maxLength: 20 }),
      }),
      { minLength: opts.minLength ?? 1, maxLength: 12 },
    )
    .map((vs): DialogueVariant[] => vs.map((v, i) => ({ id: `v${i}`, ...v })));

const runs = { numRuns: 100 };

describe("Property 22: Dialogue variant fallback", () => {
  it("exact (mood, intensity) match wins; otherwise first same-intensity variant", () => {
    fc.assert(
      fc.property(variantsArb(), moodArb, intensityArb, (variants, mood, intensity) => {
        const got = selectVariant(variants, mood, intensity);
        const exact = variants.find((v) => v.mood === mood && v.intensity === intensity);
        const sameIntensity = variants.find((v) => v.intensity === intensity);
        expect(got).toBe(exact ?? sameIntensity);
      }),
      runs,
    );
  });

  it("without cross-intensity, never returns a different-intensity variant (default and explicit false)", () => {
    fc.assert(
      fc.property(variantsArb(), moodArb, intensityArb, (variants, mood, intensity) => {
        for (const got of [
          selectVariant(variants, mood, intensity),
          selectVariant(variants, mood, intensity, false),
        ]) {
          if (got !== undefined) expect(got.intensity).toBe(intensity);
          else expect(variants.some((v) => v.intensity === intensity)).toBe(false);
        }
      }),
      runs,
    );
  });

  it("with cross-intensity and no same-intensity variant: exact-mood other-intensity, then first variant; never undefined", () => {
    fc.assert(
      fc.property(variantsArb(), moodArb, intensityArb, (variants, mood, intensity) => {
        const got = selectVariant(variants, mood, intensity, true);
        expect(got).toBeDefined();
        const same = variants.some((v) => v.intensity === intensity);
        if (same) {
          expect(got).toBe(selectVariant(variants, mood, intensity, false));
        } else {
          expect(got).toBe(variants.find((v) => v.mood === mood) ?? variants[0]);
        }
      }),
      runs,
    );
  });

  it("is deterministic", () => {
    fc.assert(
      fc.property(variantsArb(), moodArb, intensityArb, fc.boolean(), (variants, mood, intensity, cross) => {
        expect(selectVariant(variants, mood, intensity, cross)).toBe(
          selectVariant(variants, mood, intensity, cross),
        );
      }),
      runs,
    );
  });

  it("covers every mood x intensity for a fixed sparse list", () => {
    const variants: DialogueVariant[] = [{ id: "a", mood: "angry", intensity: "haunted", text: "H" }];
    for (const mood of MOODS) {
      expect(selectVariant(variants, mood, "friendly")).toBeUndefined();
      expect(selectVariant(variants, mood, "friendly", true)?.id).toBe("a");
      expect(selectVariant(variants, mood, "haunted")?.id).toBe("a");
    }
  });
});

describe("Property 22: resolveDialogue", () => {
  const emptyMemory: SpiritMemory = { entries: [], nicknames: {}, discoveredClueIds: [] };

  it("essential dialogue yields non-empty lines for both intensities when any variant has text", () => {
    fc.assert(
      fc.property(
        variantsArb().map((vs) => {
          // Guarantee at least one variant has text, and that text is template-free.
          vs[0] = { ...vs[0]!, text: "x" + vs[0]!.text.replaceAll("{{", "") };
          return vs;
        }),
        moodArb,
        (variants, mood) => {
          // The cross-intensity fallback picks a variant; make every variant non-empty so
          // "any variant has text" is unambiguous for whichever one is chosen.
          const withText = variants.map((v) => ({ ...v, text: v.text === "" ? "t" : v.text }));
          const d: Dialogue = { id: "d", essential: true, variants: withText };
          const r = resolveDialogue(d, mood, emptyMemory);
          expect(r.lines.friendly.length).toBeGreaterThan(0);
          expect(r.lines.haunted.length).toBeGreaterThan(0);
        },
      ),
      runs,
    );
  });

  it("non-essential with no friendly variant: empty friendly line; haunted-only text never in friendly", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({ mood: moodArb, text: fc.string({ minLength: 1, maxLength: 20 }) }),
          { minLength: 1, maxLength: 8 },
        ),
        moodArb,
        (hv, mood) => {
          const variants: DialogueVariant[] = hv.map((v, i) => ({
            id: `v${i}`,
            mood: v.mood,
            intensity: "haunted",
            text: `HAUNTED-ONLY:${v.text}`,
          }));
          const r = resolveDialogue({ id: "d", essential: false, variants }, mood, emptyMemory);
          expect(r.lines.friendly).toBe("");
          for (const v of variants) expect(r.lines.friendly).not.toContain(v.text);
          expect(r.lines.haunted).toContain("HAUNTED-ONLY:");
        },
      ),
      runs,
    );
  });

  it("non-essential never yields a line from another intensity", () => {
    fc.assert(
      fc.property(variantsArb(), moodArb, (variants, mood) => {
        const r = resolveDialogue({ id: "d", essential: false, variants }, mood, emptyMemory);
        for (const i of INTENSITIES) {
          if (!variants.some((v) => v.intensity === i)) expect(r.lines[i]).toBe("");
        }
      }),
      runs,
    );
  });
});

describe("Property 22: {{nickname}} substitution", () => {
  // Ids start with a letter so Object.values keeps insertion order (no integer-like keys).
  const nicknamesArb = fc
    .uniqueArray(
      fc.record({
        id: fc.stringMatching(/^[a-z][a-z0-9]{0,6}$/),
        nick: fc.oneof(
          fc.string({ maxLength: 12 }),
          fc.constantFrom("{{nickname}}", "a{{", "{{x}}", "<b>hi</b>", "<script>alert(1)</script>", "&amp;"),
        ),
      }),
      { selector: (e) => e.id, maxLength: 6 },
    );

  const toMemory = (entries: { id: string; nick: string }[]): SpiritMemory => ({
    entries: [],
    nicknames: Object.fromEntries(entries.map((e) => [e.id, e.nick])),
    discoveredClueIds: [],
  });

  it("uses speaking vessel's nickname, else most recent, else 'visitor'", () => {
    fc.assert(
      fc.property(nicknamesArb, fc.nat(), fc.boolean(), (entries, pick, useUnknown) => {
        const memory = toMemory(entries);
        const tpl = "Hello {{nickname}}!";
        if (entries.length === 0) {
          expect(substituteTemplate(tpl, memory, "nobody")).toBe(`Hello ${DEFAULT_NICKNAME}!`);
          expect(substituteTemplate(tpl, memory)).toBe(`Hello ${DEFAULT_NICKNAME}!`);
          return;
        }
        const chosen = entries[pick % entries.length]!;
        expect(substituteTemplate(tpl, memory, chosen.id)).toBe(`Hello ${chosen.nick}!`);
        const last = entries[entries.length - 1]!;
        const unknownId = useUnknown ? "zz-unknown-vessel" : null;
        expect(substituteTemplate(tpl, memory, unknownId)).toBe(`Hello ${last.nick}!`);
        expect(substituteTemplate(tpl, memory)).toBe(`Hello ${last.nick}!`);
      }),
      runs,
    );
  });

  it("nicknames containing '{{' or HTML are inserted literally and never re-interpreted", () => {
    fc.assert(
      fc.property(
        fc.constantFrom("{{nickname}}", "{{", "a{{nickname}}b", "{{{{nickname}}}}", "<i>x</i>", "<img src=x onerror=1>"),
        fc.string({ maxLength: 8 }).filter((s) => !s.includes("{{")),
        (nick, prefix) => {
          const memory = toMemory([{ id: "v1", nick }]);
          const out = substituteTemplate(`${prefix}{{nickname}}|{{nickname}}`, memory, "v1");
          expect(out).toBe(`${prefix}${nick}|${nick}`);
        },
      ),
      runs,
    );
  });

  it("resolveDialogue applies substitution to both lines", () => {
    const memory = toMemory([{ id: "v1", nick: "{{nickname}}<b>" }]);
    const d: Dialogue = {
      id: "d",
      essential: false,
      variants: [
        { id: "a", mood: "curious", intensity: "friendly", text: "hi {{nickname}}" },
        { id: "b", mood: "curious", intensity: "haunted", text: "BOO {{nickname}}" },
      ],
    };
    const r = resolveDialogue(d, "curious", memory, "v1");
    expect(r.lines.friendly).toBe("hi {{nickname}}<b>");
    expect(r.lines.haunted).toBe("BOO {{nickname}}<b>");
  });
});

// Keep unused-type lint quiet for exported helper aliases.
export type _Unused = Mood | Intensity;
