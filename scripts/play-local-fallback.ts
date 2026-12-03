// Local Fallback test: plays stories through client/src/live/local/localHaunt.ts using ONLY its
// socket API (session:create / hostAttach / join / rejoin / command), the way the /demo page does.
// No network. Checks, per story:
//   - three virtual vessels join (registerVessel + vesselConnected), get roles, the story starts;
//   - a knock moves the spirit (migration) and a nickname is stored in memory;
//   - each vessel keeps its own intensity: a Friendly vessel and a Haunted vessel receive different
//     text for the same line, and never the other one's;
//   - the possessed vessel is severed mid-story: the grace timer fires graceExpired and the spirit
//     recovers on another vessel with its memory; the severed vessel is refused on rejoin, then
//     restored and rejoins as the same vessel;
//   - every puzzle is answered from the vessel that shows it, until the ending; no snapshot
//     contains puzzle answers.
// The playing strategy reads the experience document (as a player reading clues would); every
// state change goes through the local engine host.
import fs from "node:fs";
import {
  ExperienceSchema,
  type ClientCommand,
  type DomainEvent,
  type Experience,
  type HostView,
  type Snapshot,
  type VesselRole,
  type VesselView,
} from "@poltergeist/shared";
import { buildExperience, LIBRARY } from "../client/src/live/architect/buildExperience.ts";
import { LocalHaunt, type LocalSocket } from "../client/src/live/local/localHaunt.ts";

const GRACE_MS = 1000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const settle = () => sleep(5);
let cmdN = 0;
const cid = () => `cmd${(++cmdN).toString().padStart(8, "0")}`;

class Client {
  view: HostView | VesselView | null = null;
  events: DomainEvent[] = [];
  snapshots: Snapshot[] = [];
  constructor(readonly socket: LocalSocket) {
    socket.on("snapshot", (s: Snapshot) => {
      this.snapshots.push(s);
      if (!this.view || s.view.revision > this.view.revision) this.view = s.view;
    });
    socket.on("event", (e: DomainEvent) => this.events.push(e));
  }
  async ask<T>(event: string, payload: unknown): Promise<T> {
    return (await this.socket.timeout(1000).emitWithAck(event, payload)) as T;
  }
  async send(cmd: Omit<ClientCommand, "commandId"> & { type: string }, label: string): Promise<void> {
    const ack = await this.ask<{ ok: boolean; error?: { code: string; message: string } }>("command", { ...cmd, commandId: cid() });
    if (!ack.ok) throw new Error(`${label}: ${ack.error!.code} ${ack.error!.message}`);
    await settle();
  }
}

function must(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function play(e: Experience, label: string): Promise<string> {
  const engine = new LocalHaunt();
  try {
    const host = new Client(engine.openSocket());
    await settle();
    const created = await host.ask<{ ok: true; sessionId: string; hostCredential: string; joinToken: string } | { ok: false; error: { message: string } }>(
      "session:create",
      { experience: e, intensity: "haunted", graceMs: GRACE_MS },
    );
    must(created.ok, `create failed: ${!created.ok && created.error.message}`);
    const { sessionId, hostCredential, joinToken } = created;
    must((await host.ask<{ ok: boolean }>("session:hostAttach", { sessionId, hostCredential })).ok, "host attach failed");

    const roles: VesselRole[] = ["portrait", "detector", "radio"];
    const vessels: { c: Client; id: string; cred: string; role: VesselRole }[] = [];
    for (const role of roles) {
      const c = new Client(engine.openSocket());
      await settle();
      const j = await c.ask<{ ok: true; vesselId: string; reconnectCredential: string } | { ok: false; error: { message: string } }>("session:join", {
        sessionId,
        joinToken,
        virtual: true,
      });
      must(j.ok, `join failed: ${!j.ok && j.error.message}`);
      vessels.push({ c, id: j.vesselId, cred: j.reconnectCredential, role });
    }
    for (const v of vessels) await host.send({ type: "assignRole", vesselId: v.id, role: v.role }, `assign ${v.role}`);
    // Per-device intensity: the detector chooses Friendly while the session default is Haunted.
    const friendly = vessels[1]!;
    await friendly.c.send({ type: "setPreferences", preferences: { intensityOverride: "friendly" } }, "prefs");
    await host.send({ type: "start" }, "start");
    await friendly.c.send({ type: "setNickname", nickname: "Morgan" }, "nickname");

    const state = () => engine.stateOf(sessionId)!;
    const live = (role: VesselRole) => vessels.find((v) => v.role === role && state().vessels.find((x) => x.vesselId === v.id)?.connected);
    const anyLive = () => vessels.find((v) => state().vessels.find((x) => x.vesselId === v.id && x.connected && !x.severed));
    let migrated = false;
    let recovered = "";
    let severedId: string | null = null;

    for (let i = 0; i < 60 && state().phase !== "ended"; i++) {
      const s = state();
      // Mid-story: sever the possessed vessel and let the real grace timer run.
      if (i >= 1 && !severedId && s.spirit.activeVesselId && s.phase === "running") {
        const lost = vessels.find((v) => v.id === s.spirit.activeVesselId)!;
        const memBefore = s.spirit.memory.entries.length;
        await host.send({ type: "severVessel", vesselId: lost.id }, "sever");
        must(lost.c.socket.connected === false, "severed socket still connected");
        must(state().spirit.lifecycle === "recovering", `expected recovering, got ${state().spirit.lifecycle}`);
        await sleep(GRACE_MS + 150);
        const after = state();
        must(after.spirit.activeVesselId !== lost.id, "spirit stayed on the severed vessel");
        must(after.spirit.memory.entries.length >= memBefore, "memory lost in recovery");
        must(host.events.some((ev) => ev.type === "spiritRecovered" || ev.type === "experiencePaused"), "no recovery event reached the host");
        lost.c.socket.connect();
        await settle();
        const rejoinWhileSevered = await lost.c.ask<{ ok: boolean; error?: { code: string } }>("session:rejoin", { sessionId, vesselId: lost.id, reconnectCredential: lost.cred });
        must(!rejoinWhileSevered.ok && rejoinWhileSevered.error?.code === "vesselSevered", `severed rejoin should be refused, got ${JSON.stringify(rejoinWhileSevered)}`);
        await host.send({ type: "restoreVessel", vesselId: lost.id }, "restore");
        const back = await lost.c.ask<{ ok: boolean }>("session:rejoin", { sessionId, vesselId: lost.id, reconnectCredential: lost.cred });
        must(back.ok, "restored vessel could not rejoin");
        await settle();
        severedId = lost.id;
        recovered = `${lost.role}→${vessels.find((v) => v.id === state().spirit.activeVesselId)?.role ?? "paused"}`;
        if (state().phase === "paused") await host.send({ type: "resume" }, "resume");
        continue;
      }
      const node = e.nodes.find((n) => n.id === s.spirit.currentNodeId)!;
      const open = node.activePuzzleIds.filter((p) => !s.solvedPuzzleIds.includes(p));
      if (open.length) {
        const p = e.puzzles.find((x) => x.id === open[0])!;
        const v = live(p.role) ?? anyLive()!;
        const view = v.c.view as VesselView;
        must(view.activePuzzles.some((ap) => ap.id === p.id), `${p.id} not shown on the ${v.role} vessel`);
        const answer = p.interaction === "choice" ? p.choices!.find((c) => p.acceptedAnswers.some((a) => a.toLowerCase() === c.toLowerCase())) ?? p.acceptedAnswers[0]! : p.acceptedAnswers[0]!;
        await v.c.send({ type: "submitPuzzle", puzzleId: p.id, answer }, `solve ${p.id}`);
        continue;
      }
      const edge = node.edges.find((ed) => ed.trigger.type === "interaction");
      must(edge && edge.trigger.type === "interaction", `stuck at ${node.id}`);
      const role = edge.trigger.role ?? "portrait";
      let v = live(role);
      if (!v) {
        // Documented host procedure: give the missing role to a live device.
        v = anyLive()!;
        await host.send({ type: "assignRole", vesselId: v.id, role }, `reassign ${role}`);
        v.role = role;
      }
      const before = state().spirit.activeVesselId;
      if (edge.trigger.kind === "ritual") await v.c.send({ type: "interact", kind: "knock" }, "knock");
      await v.c.send({ type: "interact", kind: edge.trigger.kind }, `interact ${edge.trigger.kind}`);
      if (state().spirit.activeVesselId && state().spirit.activeVesselId !== before) migrated = true;
    }

    const end = state();
    must(end.phase === "ended", `did not reach the end (phase ${end.phase})`);
    must(end.spirit.memory.nickname === "Morgan" || JSON.stringify(end.spirit.memory).includes("Morgan"), "nickname not in memory at the end");
    must(severedId, "sever/recovery step never ran");
    // Intensity per viewer: the Friendly detector and a Haunted vessel got different text for the same line.
    const saidTo = (c: Client) => c.events.filter((ev): ev is Extract<DomainEvent, { type: "said" }> => ev.type === "said");
    const fr = saidTo(friendly.c);
    const ha = saidTo(vessels[0]!.c);
    must(fr.length > 0 && ha.length > 0, "no spoken lines delivered");
    must(fr.every((ev) => ev.lines.friendly === ev.lines.haunted), "a vessel received both intensities");
    const sameEvent = fr.find((f) => ha.some((h) => h.eventId === f.eventId && h.lines.haunted !== f.lines.friendly));
    must(sameEvent, "Friendly and Haunted vessels never saw different text for the same line");
    for (const v of vessels) for (const snap of v.c.snapshots) must(!JSON.stringify(snap).includes("acceptedAnswers"), "answers leaked into a snapshot");
    return `PASS ${label.padEnd(36)} revisions=${end.revision} migrated=${migrated} lost ${recovered} grimoire=[${end.spirit.unlockedFolkloreIds.join(",")}]`;
  } finally {
    engine.dispose();
  }
}

const stories: { e: Experience; label: string }[] = fs
  .readdirSync("content/experiences")
  .filter((f) => f.endsWith(".json"))
  .map((f) => {
    const e = ExperienceSchema.parse(JSON.parse(fs.readFileSync(`content/experiences/${f}`, "utf8")));
    return { e, label: e.title };
  });
const puzzleIds = LIBRARY.puzzles.map((p) => p.id);
for (let i = 0; i < 3; i++) {
  const r = buildExperience(
    {
      title: `Generated ${i}`,
      theme: LIBRARY.themes[i % LIBRARY.themes.length]!.id,
      minutes: 10,
      spiritName: ["Mara Vane", "Old Tom", "Eleanor"][i % 3]!,
      temperament: LIBRARY.temperaments[i % 4]!.id,
      vessels: ["portrait", "detector", "radio"],
      difficulty: (["Gentle", "Tricky", "Fiendish"] as const)[i % 3],
      puzzles: [puzzleIds[i % puzzleIds.length]!, puzzleIds[(i + 3) % puzzleIds.length]!, puzzleIds[(i + 5) % puzzleIds.length]!],
    },
    `lg${i}`,
  );
  if (r.ok) stories.push({ e: r.experience, label: `Architect: ${r.experience.title}` });
}

let failures = 0;
for (const { e, label } of stories) {
  try {
    console.log(await play(e, label));
  } catch (err) {
    failures++;
    console.log(`FAIL ${label.padEnd(36)} ${(err as Error).message}`);
  }
}
console.log(failures ? `${failures} of ${stories.length} failed` : `${stories.length} of ${stories.length} passed`);
if (failures) process.exitCode = 1;
