import { afterEach, describe, expect, it } from "vitest";
import type { DomainEvent, Experience, Mood, Outcome, Snapshot } from "@poltergeist/shared";
import { MEMORY_MAX_ENTRIES, applyMoodTable } from "@poltergeist/shared";
import { linearFixture } from "../../../shared/src/__fixtures__/experiences.ts";
import type { Harness, HostSession, JoinedVessel, TestClient } from "./testHarness.ts";
import { emitWithAck, startHarness } from "./testHarness.ts";

/**
 * Real Socket.IO clients: nicknames, interactions, a puzzle and a clue, then host migration
 * A -> B -> C and a recovery cycle. Everything is asserted through snapshots and events.
 */

// Linear fixture, extended so a spoken line can use `{{nickname}}` after progress, a folklore item
// unlocks, and a node can be re-entered by an interaction (to speak again).
const experience: Experience = {
  ...linearFixture,
  id: "fixture-memory",
  nodes: [
    linearFixture.nodes[0]!,
    { ...linearFixture.nodes[1]!, onEnter: [{ type: "unlockFolklore", folkloreId: "folk-x" }] },
    {
      ...linearFixture.nodes[2]!,
      onEnter: [{ type: "say", dialogueId: "dlg-key" }],
      edges: [{ trigger: { type: "interaction", kind: "listen" }, targetNodeId: "node-echo" }],
    },
    {
      id: "node-echo",
      sceneId: "scene-cellar",
      onEnter: [{ type: "say", dialogueId: "dlg-echo" }],
      activePuzzleIds: [],
      edges: [
        { trigger: { type: "interaction", kind: "again" }, targetNodeId: "node-echo" },
        { trigger: { type: "interaction", kind: "finish" }, targetNodeId: "node-end" },
      ],
    },
    linearFixture.nodes[3]!,
  ],
  dialogues: [
    ...linearFixture.dialogues,
    {
      id: "dlg-echo",
      essential: false,
      variants: [
        { id: "echo-f", mood: "curious", intensity: "friendly", text: "Echo, {{nickname}}." },
        { id: "echo-h", mood: "curious", intensity: "haunted", text: "Echo, {{nickname}}." },
      ],
    },
  ],
  folklore: [{ id: "folk-x", title: "The echoing stair", source: "Test source" }],
};

const NICK_A = "Ada";
const NICK_B = "<b>x</b>";
const NICK_C = "{{nickname}}$&"; // looks like a template and a replace-pattern

let h: Harness | undefined;
let n = 0;
const cid = () => `mem-${String(++n).padStart(6, "0")}`;

afterEach(async () => {
  await h?.closeAll();
  h = undefined;
});

async function until(pred: () => boolean, what: string, timeoutMs = 2000): Promise<void> {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > timeoutMs) throw new Error(`Timed out waiting for: ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

const cmd = (c: TestClient, body: Record<string, unknown>) => emitWithAck(c, "command", { commandId: cid(), ...body });
const record = (host: HostSession) => h!.realtime.store.getRecord(host.sessionId)!;
const lastHostSnap = (host: HostSession): Snapshot => host.client.snapshots[host.client.snapshots.length - 1]!;
const hostCaughtUp = (host: HostSession) => until(() => lastHostSnap(host)?.view.revision === record(host).state.revision, "host caught up");
const spiritOf = (host: HostSession) => lastHostSnap(host).view.spirit;
const saidBy = (c: TestClient) => c.events.filter((e): e is Extract<DomainEvent, { type: "said" }> => e.type === "said");

/** Mirrors the server's mood table so every mood change is checked against the data table. */
class MoodFold {
  mood: Mood;
  energy: number;
  readonly transitions: Mood[] = [];
  constructor(mood: Mood, energy: number, private trust: number) {
    this.mood = mood;
    this.energy = energy;
  }
  apply(o: Outcome): void {
    const step = applyMoodTable({ mood: this.mood, energy: this.energy, trust: this.trust }, o);
    if (step.mood !== this.mood) this.transitions.push(step.mood);
    this.mood = step.mood;
    this.energy = step.energy;
    this.trust = step.trust;
  }
}

function expectSurvives(prev: Snapshot, next: Snapshot): void {
  const p = prev.view.spirit;
  const q = next.view.spirit;
  expect(q.id).toBe(p.id);
  expect(q.name).toBe(p.name);
  expect(q.memory.nicknames).toEqual(p.memory.nicknames);
  expect(q.memory.discoveredClueIds.slice(0, p.memory.discoveredClueIds.length)).toEqual(p.memory.discoveredClueIds);
  expect(q.unlockedFolkloreIds.slice(0, p.unlockedFolkloreIds.length)).toEqual(p.unlockedFolkloreIds);
  expect(q.memory.entries.slice(0, p.memory.entries.length)).toEqual(p.memory.entries);
}

function expectConsecutive(host: HostSession): void {
  const revs = host.client.snapshots.map((s) => s.view.revision);
  for (let i = 1; i < revs.length; i++) expect(revs[i]).toBe(revs[i - 1]! + 1);
}

async function setup(): Promise<{ host: HostSession; a: JoinedVessel; b: JoinedVessel; c: JoinedVessel }> {
  h = await startHarness();
  const host = await h.createHost(experience, { intensity: "friendly" });
  const a = await h.joinVessel(host);
  const b = await h.joinVessel(host);
  const c = await h.joinVessel(host);
  expect(await cmd(host.client, { type: "assignRole", vesselId: a.vesselId, role: "portrait" })).toMatchObject({ ok: true });
  expect(await cmd(host.client, { type: "assignRole", vesselId: b.vesselId, role: "detector" })).toMatchObject({ ok: true });
  expect(await cmd(host.client, { type: "assignRole", vesselId: c.vesselId, role: "detector" })).toMatchObject({ ok: true });
  expect(await cmd(host.client, { type: "start" })).toMatchObject({ ok: true });
  await hostCaughtUp(host);
  return { host, a, b, c };
}

describe("memory survives migration and recovery; nicknames are spoken as plain text", () => {
  it("keeps identity, memory, clues, folklore and progress across migrate A->B->C and a recovery cycle", async () => {
    const { host, a, b, c } = await setup();
    const start = spiritOf(host);
    expect(start.activeVesselId).toBe(a.vesselId);
    expect(start.mood).toBe("curious");
    const fold = new MoodFold(start.mood, start.energy, start.trust);

    // The opening line is spoken before any nickname exists: server-side default.
    await until(() => saidBy(a.client).length >= 1, "opening line");
    expect(saidBy(a.client)[0]!.lines).toEqual({ friendly: "Hello, visitor. Is someone there?", haunted: "Hello, visitor. Is someone there?" });

    // Nicknames set by three vessels.
    expect(await cmd(a.client, { type: "setNickname", nickname: NICK_A })).toMatchObject({ ok: true });
    fold.apply("nicknameSet");
    expect(await cmd(b.client, { type: "setNickname", nickname: `  ${NICK_B}  ` })).toMatchObject({ ok: true }); // trimmed
    fold.apply("nicknameSet");
    expect(await cmd(c.client, { type: "setNickname", nickname: NICK_C })).toMatchObject({ ok: true });
    fold.apply("nicknameSet");
    expect(await cmd(a.client, { type: "interact", kind: "wander" })).toMatchObject({ ok: true });
    fold.apply("interaction");
    await hostCaughtUp(host);
    expect(spiritOf(host).memory.nicknames).toEqual({ [a.vesselId]: NICK_A, [b.vesselId]: NICK_B, [c.vesselId]: NICK_C });
    const afterNicks = lastHostSnap(host);

    // Host migrate A -> B -> C (all compatible with the attic).
    for (const [from, to] of [[a, b], [b, c]] as const) {
      expect(spiritOf(host).activeVesselId).toBe(from.vesselId);
      expect(await cmd(host.client, { type: "migrate", targetVesselId: to.vesselId })).toMatchObject({ ok: true });
      await hostCaughtUp(host);
      expect(spiritOf(host).activeVesselId).toBe(to.vesselId);
    }
    const migrated = lastHostSnap(host);
    expectSurvives(afterNicks, migrated);
    expect(migrated.view.spirit.memory.entries.filter((e) => e.kind === "migration")).toHaveLength(2);
    expect(spiritOf(host).currentNodeId).toBe("node-intro");
    expect(spiritOf(host).currentSceneId).toBe("scene-attic");

    // Story progress: greet -> riddle (folklore), one wrong answer, then the right one (clue, next scene).
    expect(await cmd(b.client, { type: "interact", kind: "greet" })).toMatchObject({ ok: true });
    fold.apply("interaction");
    await hostCaughtUp(host);
    expect(spiritOf(host).currentNodeId).toBe("node-riddle");
    expect(spiritOf(host).unlockedFolkloreIds).toEqual(["folk-x"]);
    expect(await cmd(a.client, { type: "submitPuzzle", puzzleId: "puzzle-riddle", answer: "forte" })).toMatchObject({ ok: true });
    fold.apply("puzzleFailed");
    await hostCaughtUp(host);
    expect(spiritOf(host).mood).toBe("suspicious");
    expect(await cmd(a.client, { type: "submitPuzzle", puzzleId: "puzzle-riddle", answer: "Piano" })).toMatchObject({ ok: true });
    fold.apply("puzzleSolved");
    fold.apply("clueFound");
    await hostCaughtUp(host);
    const solved = lastHostSnap(host);
    expectSurvives(migrated, solved);
    expect(solved.view.spirit.memory.discoveredClueIds).toEqual(["clue-key"]);
    expect(solved.view.clues.map((x) => x.id)).toContain("clue-key");
    expect(solved.view.solvedPuzzleIds).toEqual(["puzzle-riddle"]);
    expect(solved.view.spirit.currentNodeId).toBe("node-cellar");
    expect(solved.view.spirit.currentSceneId).toBe("scene-cellar");
    expect(solved.view.spirit.activeVesselId).toBe(c.vesselId); // C is a detector: no forced move

    // The next spoken line uses the SPEAKING vessel's (C) nickname, verbatim and unexpanded.
    expect(await cmd(a.client, { type: "interact", kind: "listen" })).toMatchObject({ ok: true });
    fold.apply("interaction");
    await hostCaughtUp(host);
    const echoC = `Echo, ${NICK_C}.`;
    for (const rec of [a, b, c]) {
      await until(() => saidBy(rec.client).some((e) => e.dialogueId === "dlg-echo"), "echo said");
      const e = saidBy(rec.client).filter((x) => x.dialogueId === "dlg-echo").pop()!;
      expect(e.lines).toEqual({ friendly: echoC, haunted: echoC });
    }
    expect(spiritOf(host).currentNodeId).toBe("node-echo");
    const beforeLoss = lastHostSnap(host);

    // Recovery cycle: C drops, grace expires, the only compatible vessel (B) takes over.
    c.client.socket.disconnect();
    await until(() => record(host).state.vessels.find((v) => v.vesselId === c.vesselId)?.connected === false, "C disconnected");
    fold.apply("vesselLost");
    h!.clock.advance(3000);
    await until(() => record(host).state.spirit.activeVesselId === b.vesselId && record(host).state.spirit.lifecycle === "manifested", "recovery to B");
    fold.apply("recovered");
    await hostCaughtUp(host);
    const recovered = lastHostSnap(host);
    expectSurvives(beforeLoss, recovered);
    expect(recovered.view.spirit.memory.entries.some((e) => e.kind === "recovery")).toBe(true);
    expect(recovered.view.spirit.currentNodeId).toBe("node-echo");
    expect(recovered.view.spirit.currentSceneId).toBe("scene-cellar");
    expect(recovered.view.spirit.activeVesselId).toBe(b.vesselId);
    expect(recovered.view.solvedPuzzleIds).toEqual(["puzzle-riddle"]);

    // B now speaks: its nickname is rendered as literal text, never as HTML or template.
    expect(await cmd(b.client, { type: "interact", kind: "again" })).toMatchObject({ ok: true });
    fold.apply("interaction");
    await hostCaughtUp(host);
    const echoB = `Echo, ${NICK_B}.`;
    for (const rec of [a, b]) {
      await until(() => saidBy(rec.client).filter((x) => x.dialogueId === "dlg-echo").length >= 2, "second echo");
      const e = saidBy(rec.client).filter((x) => x.dialogueId === "dlg-echo").pop()!;
      expect(e.lines).toEqual({ friendly: echoB, haunted: echoB });
      expect(e.lines.friendly).toContain("<b>x</b>");
    }
    // The host's snapshot carries the same literal text and nothing was altered in memory.
    expect(lastHostSnap(host).view.lastSaid?.lines.friendly).toBe(echoB);
    expect(spiritOf(host).memory.nicknames[b.vesselId]).toBe(NICK_B);

    // Mood changes follow the table exactly, in order.
    const moodEvents = host.client.events.filter((e): e is Extract<DomainEvent, { type: "moodChanged" }> => e.type === "moodChanged");
    expect(moodEvents.map((e) => e.mood)).toEqual(fold.transitions);
    expect(fold.transitions).toEqual(["friendly", "suspicious", "curious", "friendly", "frightened", "curious"]);
    expect(spiritOf(host).mood).toBe(fold.mood);
    expect(spiritOf(host).energy).toBe(fold.energy);
    expect(spiritOf(host).memory.entries.filter((e) => e.kind === "moodChanged").map((e) => e.data["to"])).toEqual(fold.transitions);

    expectConsecutive(host);
  });

  it("never lets memory exceed 200 entries over a long socket burst, and never evicts nicknames, clues or folklore", async () => {
    const { host, a, b, c } = await setup();
    expect(await cmd(a.client, { type: "setNickname", nickname: NICK_A })).toMatchObject({ ok: true });
    expect(await cmd(b.client, { type: "setNickname", nickname: NICK_B })).toMatchObject({ ok: true });
    expect(await cmd(c.client, { type: "setNickname", nickname: NICK_C })).toMatchObject({ ok: true });
    expect(await cmd(a.client, { type: "interact", kind: "greet" })).toMatchObject({ ok: true });
    expect(await cmd(a.client, { type: "submitPuzzle", puzzleId: "puzzle-riddle", answer: "piano" })).toMatchObject({ ok: true });
    await hostCaughtUp(host);
    const before = spiritOf(host);
    expect(before.unlockedFolkloreIds).toEqual(["folk-x"]);
    expect(before.memory.discoveredClueIds).toEqual(["clue-key"]);

    const burst = MEMORY_MAX_ENTRIES + 60;
    for (let i = 0; i < burst; i++) {
      const sender = [a, b, c][i % 3]!;
      const ack = await cmd(sender.client, { type: "interact", kind: `noise-${i}` });
      expect(ack.ok).toBe(true);
    }
    await hostCaughtUp(host);

    // Every snapshot the host ever saw respected the bound.
    for (const s of host.client.snapshots) expect(s.view.spirit.memory.entries.length).toBeLessThanOrEqual(MEMORY_MAX_ENTRIES);
    expect(record(host).state.spirit.memory.entries.length).toBe(MEMORY_MAX_ENTRIES);
    const after = spiritOf(host);
    expect(after.memory.entries).toHaveLength(MEMORY_MAX_ENTRIES);
    // Oldest evicted, newest kept.
    expect(after.memory.entries[after.memory.entries.length - 1]).toMatchObject({ kind: "interaction", data: { interaction: `noise-${burst - 1}` } });
    expect(after.memory.entries.some((e) => e.kind === "nickname")).toBe(false);
    // Never evicted.
    expect(after.id).toBe(before.id);
    expect(after.memory.nicknames).toEqual(before.memory.nicknames);
    expect(after.memory.discoveredClueIds).toEqual(["clue-key"]);
    expect(after.unlockedFolkloreIds).toEqual(["folk-x"]);
    expect(after.currentNodeId).toBe("node-cellar");
    expectConsecutive(host);
  });
});
