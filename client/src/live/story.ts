/**
 * Built-in experiences and Grimoire pages bundled with the client.
 *
 * Built-ins are parsed with the REAL shared ExperienceSchema at load time (no casts). They are sent inline
 * with `session:create`, exactly like Architect-made stories, so built-in and custom play identically.
 *
 * PRIVACY LIMITATION (documented in README/docs): because these full documents are bundled, their puzzle
 * answers are visible to anyone who inspects the JavaScript. The server's projections still never send
 * answers over the network, but for built-ins (and stories built in this browser) answers are not secret.
 */
import { ExperienceSchema, type Experience } from "@poltergeist/shared";
import hollowLantern from "../../../content/experiences/hollow-lantern.json";
import masquerade from "../../../content/experiences/masquerade-guest.json";
import folklore from "../../../content/folklore/entries.json";

function load(raw: unknown, name: string): Experience | null {
  const r = ExperienceSchema.safeParse(raw);
  if (!r.success) {
    console.error(`Built-in experience "${name}" failed schema validation`, r.error.issues);
    return null;
  }
  return r.data;
}

export const BUILT_INS: Record<string, Experience> = Object.fromEntries(
  [load(hollowLantern, "hollow-lantern"), load(masquerade, "masquerade-guest")].filter((e): e is Experience => e !== null).map((e) => [e.id, e]),
);

export interface FolkloreEntry {
  id: string;
  title: string;
  history: string;
  legend: string | null;
  sources: { label: string; url: string }[];
  unlockedBy: string | null;
}
export const FOLKLORE: FolkloreEntry[] = folklore.entries;
