// Builds many Architect combinations and checks each against the REAL shared ExperienceSchema
// (via Kiro's validateExperience inside buildExperience) plus graph checks: references exist, every node reachable, an ending
// reachable, and every step completable with something the client supports.
import fs from "node:fs";
import { ExperienceSchema, normalizeAnswer, type Experience, type VesselRole } from "@poltergeist/shared";
import { buildExperience, LIBRARY, type ArchitectDraft } from "../client/src/live/architect/buildExperience.ts";

const CLIENT_TRIGGERS = new Set(["knock", "ritual", "tuned"]); // interactions the vessel UI always sends

function check(e: Experience): string[] {
  const errs: string[] = [];
  const ids = (a: { id: string }[]) => new Set(a.map((x) => x.id));
  const N = ids(e.nodes), P = ids(e.puzzles), C = ids(e.clues), D = ids(e.dialogues), F = ids(e.folklore), S = ids(e.scenes);
  const acts = (a: Experience["nodes"][number]["onEnter"], w: string) =>
    a.forEach((x) => {
      if (x.type === "say" && !D.has(x.dialogueId)) errs.push(`${w}: dialogue`);
      if (x.type === "unlockClue" && !C.has(x.clueId)) errs.push(`${w}: clue`);
      if (x.type === "unlockFolklore" && !F.has(x.folkloreId)) errs.push(`${w}: folklore`);
    });
  for (const n of e.nodes) {
    if (!S.has(n.sceneId)) errs.push(`${n.id}: scene`);
    acts(n.onEnter, n.id);
    n.activePuzzleIds.forEach((p) => P.has(p) || errs.push(`${n.id}: puzzle ${p}`));
    for (const ed of n.edges) {
      if (!N.has(ed.targetNodeId)) errs.push(`${n.id}: edge target`);
      if (ed.trigger.type === "interaction" && !CLIENT_TRIGGERS.has(ed.trigger.kind)) errs.push(`${n.id}: trigger "${ed.trigger.kind}" has no UI`);
      if (ed.trigger.type === "puzzleSolved" && !n.activePuzzleIds.includes(ed.trigger.puzzleId)) errs.push(`${n.id}: waits on a puzzle that isn't active`);
    }
  }
  for (const p of e.puzzles) {
    acts(p.onSolve, p.id);
    if (p.interaction === "choice" && !(p.choices ?? []).some((c) => p.acceptedAnswers.map(normalizeAnswer).includes(normalizeAnswer(c)))) errs.push(`${p.id}: no correct choice`);
    if (p.interaction === "dial" && !p.acceptedAnswers.every((a) => /^\d{2,3}\.\d$/.test(a))) errs.push(`${p.id}: dial answer not a frequency`);
  }
  const byId = new Map(e.nodes.map((n) => [n.id, n]));
  const seen = new Set([e.startNodeId]);
  const q = [e.startNodeId];
  let ends = false;
  while (q.length) {
    const n = byId.get(q.shift()!)!;
    if (n.onEnter.some((a) => a.type === "endExperience")) ends = true;
    for (const ed of n.edges) if (!seen.has(ed.targetNodeId)) (seen.add(ed.targetNodeId), q.push(ed.targetNodeId));
  }
  if (!ends) errs.push("no reachable ending");
  if (seen.size !== e.nodes.length) errs.push(`${e.nodes.length - seen.size} unreachable nodes`);
  return errs;
}

for (const f of fs.readdirSync("content/experiences").filter((x) => x.endsWith(".json"))) {
  const e = ExperienceSchema.parse(JSON.parse(fs.readFileSync(`content/experiences/${f}`, "utf8")));
  const errs = check(e);
  console.log(errs.length ? "BUILT-IN FAIL" : "built-in ok  ", f, errs.join("; "));
  if (errs.length) process.exitCode = 1;
}

const roleSets: VesselRole[][] = [["portrait", "detector", "radio"], ["portrait", "detector"], ["detector", "radio"], ["detector"], ["portrait"], ["radio"]];
const puzzleIds = LIBRARY.puzzles.map((p) => p.id);
let built = 0, rejected = 0, failed = 0;
const shapes = new Set<string>();
LIBRARY.themes.forEach((theme, ti) =>
  roleSets.forEach((vessels, ri) =>
    (["Gentle", "Tricky", "Fiendish"] as const).forEach((difficulty, di) => {
      const k = (ti + ri + di) % puzzleIds.length;
      const draft: ArchitectDraft = {
        title: ti % 2 ? "" : `Test ${theme.name}`,
        theme: theme.id,
        minutes: 10,
        spiritName: ["Mara Vane", "Old Tom", "", "Eleanor"][ti % 4]!,
        temperament: LIBRARY.temperaments[ti % 4]!.id,
        vessels,
        difficulty,
        puzzles: [puzzleIds[k]!, puzzleIds[(k + 2) % puzzleIds.length]!, puzzleIds[(k + 4) % puzzleIds.length]!],
      };
      const r = buildExperience(draft, `t${ti}${ri}${di}`);
      if (!r.ok) return void (failed++, console.log("SCHEMA FAIL", theme.id, vessels.join("+"), r.issues.slice(0, 3)));
      // No puzzle fits these vessels: valid but empty; the Architect blocks Summon for it.
      if (r.experience.nodes.length < 2) return void rejected++;
      const errs = check(r.experience);
      if (errs.length) return void (failed++, console.log("GRAPH FAIL", theme.id, vessels.join("+"), errs));
      built++;
      shapes.add(r.experience.nodes.map((n) => n.activePuzzleIds.length ? r.experience.puzzles.find((p) => p.id === n.activePuzzleIds[0])!.interaction + "@" + r.experience.puzzles.find((p) => p.id === n.activePuzzleIds[0])!.role : n.edges[0]?.trigger.type === "interaction" ? n.edges[0].trigger.kind : "end").join(">"));
    }),
  ),
);
console.log(`built+valid: ${built}  empty (no usable puzzles for those vessels): ${rejected}  failed: ${failed}  distinct story shapes: ${shapes.size}`);
console.log("examples:", [...shapes].slice(0, 5));
if (failed) process.exit(1);
