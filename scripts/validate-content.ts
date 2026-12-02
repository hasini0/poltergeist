// Validates built-in experiences with Kiro's real validateExperience (Kiro's), plus content lint.
// Uses Kiro's validateExperience (schema + references + graph rules).
import { normalizeAnswer, validateExperience } from "@poltergeist/shared";
import fs from "node:fs";
const files = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync("content/experiences").filter((f) => f.endsWith(".json") && !f.endsWith(".meta.json")).map((f) => `content/experiences/${f}`);
let failed = 0;
for (const f of files) {
  const raw = JSON.parse(fs.readFileSync(f, "utf8"));
  const r = validateExperience(raw);
  if (!r.ok) { console.log("FAIL", f, r.errors.map((i) => `${i.path}: ${i.message}`).join(" | ")); failed++; continue; }
  const e = r.experience; const errs: string[] = r.warnings.map((w) => `warning ${w.path}: ${w.message}`);
  for (const p of e.puzzles) {
    if (p.interaction === "choice" && !(p.choices ?? []).some((c) => p.acceptedAnswers.map(normalizeAnswer).includes(normalizeAnswer(c)))) errs.push(`${p.id}: no choice is accepted`);
    const norm = p.acceptedAnswers.map(normalizeAnswer); if (new Set(norm).size !== norm.length) errs.push(`${p.id}: duplicate answers after normalizeAnswer (${norm.join("/")})`);
  }
  console.log(errs.length ? "WARN" : "OK  ", f.split("/").pop(), `title="${e.title}" puzzles=${e.puzzles.map((p) => `${p.id}:${p.role}/${p.interaction}`).join(",")}`, errs.join("; "));
}

if (failed) process.exit(1);
