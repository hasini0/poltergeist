import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { VESSEL_IDS, fixtureArb, roleValidActedCommandArb } from "../../__fixtures__/arbitraries.ts";
import type { Experience } from "../../schema/experience.ts";
import type { PresentationPreferences } from "../../schema/preferences.ts";
import type { SessionState } from "../../schema/sessionState.ts";
import type { Vessel, VesselRole } from "../../schema/vessel.ts";
import { createSessionState } from "../createSessionState.ts";
import type { Ctx } from "../ctx.ts";
import { substituteTemplate } from "../dialogue.ts";
import { normalizeAnswer } from "../answer.ts";
import { projectForHost, projectForVessel } from "../projections.ts";
import { reduce } from "../reduce.ts";

// Feature: soul-engine, Property 17: Projection privacy
// **Validates: Requirements 28.3, 28.4, 28.6, 5.8**
//
// Carve-outs (documented, not weakenings):
//  - Puzzle answers: an answer string is checked by VALUE only when it is not a substring of any
//    public experience text (title, synopsis, spirit name, prompt, hint, choice, clue text,
//    dialogue text, folklore). E.g. the choice answer "Marrow" is also a legitimate choice and the
//    spirit's name, so for such answers only KEY absence is asserted (no acceptedAnswers/answers key).
//  - Future dialogue: a line of a never-spoken dialogue is checked only when it is not contained in,
//    and does not contain, another public text (e.g. dlg-key's text equals the clue-key body, which
//    is legitimately public once the clue is unlocked) and is not equal to a spoken variant text.
//  - Undiscovered clues: id/title/body are checked by value except where the same string is
//    legitimately public as spoken dialogue text, a prompt, hint or choice.

const mkCtx = (): Ctx => {
  let n = 0;
  return { now: 1000, newId: () => `id${++n}` };
};

const hex = fc.stringMatching(/^[0-9a-f]{20}$/);
const prefsArb: fc.Arbitrary<PresentationPreferences> = fc.record({
  intensityOverride: fc.constantFrom("friendly", "haunted", "default" as const),
  reducedMotion: fc.boolean(),
  captions: fc.boolean(),
  sound: fc.boolean(),
});

const inputArb = fc.record({
  experience: fixtureArb,
  seq: fc.array(roleValidActedCommandArb, { maxLength: 40 }),
  sessionIntensity: fc.constantFrom("friendly", "haunted" as const),
  roles: fc.tuple(...VESSEL_IDS.map(() => fc.constantFrom<VesselRole | null>("portrait", "detector", "radio", null))),
  prefs: fc.tuple(...VESSEL_IDS.map(() => prefsArb)),
  connected: fc.tuple(...VESSEL_IDS.map(() => fc.boolean())),
  secrets: fc.record({ join: hex, host: hex, reconnect: fc.tuple(...VESSEL_IDS.map(() => hex)) }),
});

const KEY_FORBIDDEN = /credential|token|reconnect/i;
const ANSWER_KEY = /^(acceptedAnswers|answers?|solutions?)$/i;

function collectKeys(value: unknown, path: string[] = [], out: string[][] = []): string[][] {
  if (Array.isArray(value)) value.forEach((v, i) => collectKeys(v, [...path, String(i)], out));
  else if (value !== null && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      out.push([...path, k]);
      collectKeys(v, [...path, k], out);
    }
  }
  return out;
}

/** Strings that are legitimately visible to players regardless of progress. */
function publicTexts(e: Experience): string[] {
  return [
    e.title,
    e.synopsis ?? "",
    e.spiritName,
    ...e.puzzles.flatMap((p) => [p.prompt, p.hint ?? "", ...(p.choices ?? [])]),
    ...e.clues.flatMap((c) => [c.title, c.body]),
    ...e.dialogues.flatMap((d) => d.variants.map((v) => v.text)),
    ...e.folklore.map((f) => f.title),
  ]
    .filter((t) => t !== "")
    .map((t) => t.toLowerCase());
}

const esc = (s: string): string => JSON.stringify(s).slice(1, -1);

function spokenDialogueIds(s: SessionState): Set<string> {
  const ids = new Set<string>();
  for (const ev of s.eventLog) if (ev.type === "said") ids.add(ev.dialogueId);
  if (s.lastSaid) ids.add(s.lastSaid.dialogueId);
  return ids;
}

function textForms(text: string, s: SessionState): string[] {
  const forms = new Set<string>([text]);
  if (text.includes("{{nickname}}")) {
    forms.add(substituteTemplate(text, s.spirit.memory, null));
    for (const v of s.vessels) forms.add(substituteTemplate(text, s.spirit.memory, v.vesselId));
  }
  return [...forms];
}

function checkState(state: SessionState, secrets: { join: string; host: string; reconnect: string[] }): void {
  const exp = state.experience;
  const host = projectForHost(state, secrets.join);
  const vesselViews = state.vessels.map((v) => ({ v, view: projectForVessel(state, v.vesselId) }));

  const all: { name: string; view: object; hostView: boolean }[] = [
    { name: "host", view: host, hostView: true },
    ...vesselViews.map(({ v, view }) => {
      expect(view, `view for ${v.vesselId}`).not.toBeNull();
      return { name: v.vesselId, view: view as object, hostView: false };
    }),
  ];

  const pub = publicTexts(exp);
  const spoken = spokenDialogueIds(state);
  const spokenVariantTexts = new Set(
    exp.dialogues.filter((d) => spoken.has(d.id)).flatMap((d) => d.variants.map((v) => v.text.toLowerCase())),
  );
  const found = new Set([...state.spirit.unlockedClueIds, ...state.spirit.memory.discoveredClueIds]);

  for (const { name, view, hostView } of all) {
    const json = JSON.stringify(view);
    const lower = json.toLowerCase();

    // (a) join token: host only.
    if (hostView) expect((view as { joinToken?: string }).joinToken).toBe(secrets.join);
    else expect(json, `join token leaked to ${name}`).not.toContain(secrets.join);

    // (b) credentials: never in any view, and no credential-like keys (other than HostView.joinToken).
    expect(json, `host credential in ${name}`).not.toContain(secrets.host);
    for (const rc of secrets.reconnect) expect(json, `reconnect credential in ${name}`).not.toContain(rc);
    for (const path of collectKeys(view)) {
      const key = path[path.length - 1] as string;
      if (hostView && path.length === 1 && key === "joinToken") continue;
      expect(KEY_FORBIDDEN.test(key), `credential-like key ${path.join(".")} in ${name}`).toBe(false);
      // (c, key part) no answer-like keys.
      expect(ANSWER_KEY.test(key), `answer-like key ${path.join(".")} in ${name}`).toBe(false);
    }

    // (c) puzzle answers (normalized form and raw form, alternatives included).
    for (const p of exp.puzzles) {
      for (const a of p.acceptedAnswers) {
        for (const form of new Set([a, normalizeAnswer(a)])) {
          const needle = form.toLowerCase();
          if (needle === "" || pub.some((t) => t.includes(needle))) continue; // carve-out
          expect(lower, `answer "${form}" of ${p.id} in ${name}`).not.toContain(esc(form).toLowerCase());
        }
      }
    }

    // (d) undiscovered clues: id, title, body absent.
    for (const c of exp.clues) {
      if (found.has(c.id)) continue;
      const nonClueLegit = [
        ...exp.puzzles.flatMap((p) => [p.prompt, p.hint ?? "", ...(p.choices ?? [])]),
        ...spokenVariantTexts,
      ].map((t) => t.toLowerCase());
      expect(lower, `undiscovered clue id ${c.id} in ${name}`).not.toContain(esc(c.id).toLowerCase());
      for (const [label, text] of [["title", c.title], ["body", c.body]] as const) {
        const t = text.toLowerCase();
        if (t === "" || nonClueLegit.some((x) => x.includes(t))) continue; // carve-out
        expect(lower, `undiscovered clue ${label} of ${c.id} in ${name}`).not.toContain(esc(text).toLowerCase());
      }
    }

    // (e) future (never spoken) dialogue.
    for (const d of exp.dialogues) {
      if (spoken.has(d.id)) continue;
      for (const variant of d.variants) {
        const t = variant.text.toLowerCase();
        const overlapsOther = pub.some((x) => x !== t && (x.includes(t) || t.includes(x)));
        const equalsSpoken = spokenVariantTexts.has(t);
        const sameTextElsewhere = exp.dialogues.some(
          (o) => o.id !== d.id && spoken.has(o.id) && o.variants.some((v) => v.text.toLowerCase() === t),
        );
        if (overlapsOther || equalsSpoken || sameTextElsewhere) continue; // carve-out
        for (const form of textForms(variant.text, state)) {
          expect(lower, `future dialogue ${d.id}/${variant.id} in ${name}`).not.toContain(esc(form).toLowerCase());
        }
      }
    }
  }

  // (f) a Friendly vessel never sees haunted-only dialogue text.
  const hauntedOnly = new Set<string>();
  for (const d of exp.dialogues) {
    const friendly = d.variants.filter((v) => v.intensity === "friendly");
    if (d.essential && friendly.length === 0) continue; // documented cross-intensity fallback
    const friendlyTexts = new Set(friendly.flatMap((v) => textForms(v.text, state)));
    for (const v of d.variants.filter((x) => x.intensity === "haunted")) {
      if (!friendlyTexts.has(v.text)) hauntedOnly.add(v.text);
    }
  }
  for (const { v, view } of vesselViews) {
    if (!view || view.effectiveIntensity !== "friendly") continue;
    const json = JSON.stringify(view);
    for (const t of hauntedOnly) {
      for (const form of textForms(t, state)) {
        // Skip text that is also public in a non-dialogue place (clue body, prompt...).
        const lt = form.toLowerCase();
        const elsewhere = [
          ...exp.puzzles.flatMap((p) => [p.prompt, p.hint ?? "", ...(p.choices ?? [])]),
          ...exp.clues.flatMap((c) => [c.title, c.body]),
        ].some((x) => x.toLowerCase().includes(lt));
        if (elsewhere) continue;
        expect(json, `haunted-only text "${form}" in friendly view of ${v.vesselId}`).not.toContain(esc(form));
      }
    }
  }
}

describe("Property 17: Projection privacy", () => {
  it("Property 17: no credential, answer, undiscovered clue or future/haunted-only text in any projection", () => {
    fc.assert(
      fc.property(inputArb, (i) => {
        const secrets = {
          join: `jt_${i.secrets.join}`,
          host: `hc_${i.secrets.host}`,
          reconnect: i.secrets.reconnect.map((r, n) => `rc${n}_${r}`),
        };
        const ctx = mkCtx();
        const vessels: Vessel[] = VESSEL_IDS.map((vesselId, seq) => ({
          vesselId,
          seq,
          role: i.roles[seq] ?? null,
          virtual: false,
          connected: i.connected[seq] ?? true,
          severed: false,
          preferences: i.prefs[seq] as PresentationPreferences,
        }));
        let state: SessionState = {
          ...createSessionState(i.experience, { sessionId: "s1", intensity: i.sessionIntensity }, ctx),
          vessels,
        };
        const states: SessionState[] = [state];
        for (const acted of i.seq) {
          const r = reduce(state, acted.command, acted.actor, ctx);
          if (r.ok) {
            state = r.state;
            states.push(state);
          }
        }
        for (const s of states) {
          // Embed the server-only credentials in test-only places on the state and on its parts,
          // so a projection that spread an internal object would leak them.
          const polluted = {
            ...s,
            hostCredential: secrets.host,
            vessels: s.vessels.map((v, n) => ({ ...v, reconnectCredential: secrets.reconnect[n] ?? secrets.host })),
            spirit: { ...s.spirit, hostCredential: secrets.host },
          } as unknown as SessionState;
          checkState(polluted, secrets);
        }
      }),
      { numRuns: 100 },
    );
  });
});
