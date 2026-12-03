// End-to-end story test against Kiro's REAL engine (reduce + projections), no network.
// For each built-in story and a set of Architect-generated stories it:
//   1. creates a session, adds three test vessels (portrait, detector, radio), assigns roles, starts;
//   2. plays every step the way the UI does (answers from the vessel whose role owns the puzzle,
//      knock / ritual / tuned interactions), until the experience ends;
//   3. checks projections never contain puzzle answers;
//   4. replays with a mid-story disconnect of the possessed vessel (grace, recovery) and checks the
//      story can still be finished, using the client's fallback rule for puzzles whose vessel is gone.
// Vessels are added directly (parsed with the shared VesselSchema) to keep this test independent of the server
// session store; the server and the Local fallback register vessels with registerVessel.
import fs from "node:fs";
import {
  createSessionState,
  ExperienceSchema,
  projectForVessel,
  reduce,
  VesselSchema,
  type Actor,
  type Command,
  type Experience,
  type SessionState,
  type VesselRole,
} from "@poltergeist/shared";
import { buildExperience, LIBRARY } from "../client/src/live/architect/buildExperience.ts";

let now = 1_000_000;
let ids = 0;
const ctx = () => ({ now, newId: () => `id${++ids}` });
const host: Actor = { kind: "host" };
const system: Actor = { kind: "system" };
const vesselActor = (vesselId: string): Actor => ({ kind: "vessel", vesselId });

function apply(s: SessionState, cmd: Omit<Command, "commandId">, actor: Actor, label: string): SessionState {
  const r = reduce(s, { ...cmd, commandId: `cmd-${++ids}-xxxx` } as Command, actor, ctx());
  if (!r.ok) throw new Error(`${label}: ${r.error.code} ${r.error.message}`);
  return r.state;
}

function setup(e: Experience): SessionState {
  let s = createSessionState(e, { intensity: "haunted", graceMs: 3000 }, ctx());
  const roles: VesselRole[] = ["portrait", "detector", "radio"];
  s = {
    ...s,
    vessels: roles.map((_, i) =>
      VesselSchema.parse({ vesselId: `v-${i}`, seq: i, role: null, virtual: true, connected: true, severed: false, preferences: { intensityOverride: "default", reducedMotion: false, captions: true, sound: false } }),
    ),
    nextSeq: roles.length,
  };
  roles.forEach((role, i) => (s = apply(s, { type: "assignRole", vesselId: `v-${i}`, role }, host, `assign ${role}`)));
  return apply(s, { type: "start" }, host, "start");
}

const vesselFor = (s: SessionState, role: VesselRole) => s.vessels.find((v) => v.role === role && v.connected && !v.severed);

/** The client's placement rule: a puzzle shows on its role's vessel, or on any live vessel if that role is gone. */
function answeringVessel(s: SessionState, role: VesselRole) {
  return vesselFor(s, role) ?? s.vessels.find((v) => v.connected && !v.severed);
}

function step(s: SessionState, e: Experience): SessionState {
  const node = e.nodes.find((n) => n.id === s.spirit.currentNodeId)!;
  const open = node.activePuzzleIds.filter((p) => !s.solvedPuzzleIds.includes(p));
  if (open.length) {
    const p = e.puzzles.find((x) => x.id === open[0])!;
    const v = answeringVessel(s, p.role)!;
    const view = projectForVessel(s, v.vesselId);
    if (!view?.activePuzzles.some((ap) => ap.id === p.id && ap.status === "available")) throw new Error(`${p.id} not visible to ${v.role} vessel`);
    const answer = p.interaction === "choice" ? p.choices!.find((c) => p.acceptedAnswers.some((a) => a.toLowerCase() === c.toLowerCase())) ?? p.acceptedAnswers[0]! : p.acceptedAnswers[0]!;
    return apply(s, { type: "submitPuzzle", puzzleId: p.id, answer }, vesselActor(v.vesselId), `solve ${p.id} from ${v.role}`);
  }
  const edge = node.edges.find((ed) => ed.trigger.type === "interaction");
  if (edge && edge.trigger.type === "interaction") {
    const role = edge.trigger.role ?? "portrait";
    let v = vesselFor(s, role);
    if (!v) {
      // Documented host procedure (Control room warning): give the missing role to a live device.
      const spare = s.vessels.find((x) => x.connected && !x.severed)!;
      s = apply(s, { type: "assignRole", vesselId: spare.vesselId, role }, host, `reassign ${role}`);
      reassigned.push(`${spare.vesselId}→${role}`);
      v = vesselFor(s, role)!;
    }
    if (edge.trigger.kind === "ritual") s = apply(s, { type: "interact", kind: "knock" }, vesselActor(v.vesselId), "knock");
    return apply(s, { type: "interact", kind: edge.trigger.kind }, vesselActor(v.vesselId), `interact ${edge.trigger.kind}`);
  }
  throw new Error(`stuck at ${node.id}`);
}

function play(e: Experience, disruptAt: number | null): { steps: number; recovered: string | null; folklore: string[] } {
  let s = setup(e);
  let recovered: string | null = null;
  for (let i = 0; i < 40 && s.phase !== "ended"; i++) {
    if (i === disruptAt && s.spirit.activeVesselId) {
      const lost = s.spirit.activeVesselId;
      const memBefore = s.spirit.memory.entries.length;
      s = apply(s, { type: "vesselDisconnected", vesselId: lost, cause: "network" }, system, "disconnect");
      if (s.spirit.lifecycle !== "recovering") throw new Error(`expected recovering, got ${s.spirit.lifecycle}`);
      now += 3000;
      s = apply(s, { type: "graceExpired", vesselId: lost }, system, "grace");
      if (s.spirit.activeVesselId === lost) throw new Error("spirit stayed on the lost vessel");
      if (s.spirit.memory.entries.length < memBefore) throw new Error("memory lost in recovery");
      recovered = `${s.vessels.find((v) => v.vesselId === lost)!.role}→${s.vessels.find((v) => v.vesselId === s.spirit.activeVesselId)?.role ?? "paused"}`;
    }
    s = step(s, e);
    now += 1000;
    for (const v of s.vessels) {
      const json = JSON.stringify(projectForVessel(s, v.vesselId));
      if (json.includes("acceptedAnswers")) throw new Error("answers leaked into a vessel view");
    }
  }
  if (s.phase !== "ended") throw new Error(`did not reach the end (phase ${s.phase})`);
  if (!s.lastSaid) throw new Error("no final line");
  return { steps: s.revision, recovered, folklore: s.spirit.unlockedFolkloreIds };
}

const stories: Experience[] = fs
  .readdirSync("content/experiences")
  .filter((f) => f.endsWith(".json"))
  .map((f) => ExperienceSchema.parse(JSON.parse(fs.readFileSync(`content/experiences/${f}`, "utf8"))));
const puzzleIds = LIBRARY.puzzles.map((p) => p.id);
for (let i = 0; i < 8; i++) {
  const r = buildExperience(
    { title: `Generated ${i}`, theme: LIBRARY.themes[i % LIBRARY.themes.length]!.id, minutes: 10, spiritName: ["Mara Vane", "Old Tom", "Eleanor"][i % 3]!, temperament: LIBRARY.temperaments[i % 4]!.id, vessels: ["portrait", "detector", "radio"], difficulty: (["Gentle", "Tricky", "Fiendish"] as const)[i % 3], puzzles: [puzzleIds[i % puzzleIds.length]!, puzzleIds[(i + 3) % puzzleIds.length]!, puzzleIds[(i + 5) % puzzleIds.length]!] },
    `g${i}`,
  );
  if (r.ok) stories.push(r.experience);
}

const reassigned: string[] = [];
let failures = 0;
for (const e of stories) {
  for (const disruptAt of [null, 2]) {
    try {
      const r = play(e, disruptAt);
      const re = reassigned.splice(0).join(",");
      console.log(`PASS ${e.title.padEnd(34)}${re ? ` (host reassigned ${re})` : ""} ${disruptAt === null ? "clean   " : "recovery"} revisions=${r.steps}${r.recovered ? ` lost ${r.recovered}` : ""} grimoire=[${r.folklore.join(",")}]`);
    } catch (err) {
      failures++;
      console.log(`FAIL ${e.title.padEnd(34)} ${disruptAt === null ? "clean   " : "recovery"} ${(err as Error).message}`);
    }
  }
}
if (failures) process.exitCode = 1;
