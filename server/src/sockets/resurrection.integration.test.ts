import { afterEach, describe, expect, it } from "vitest";
import type { DomainEvent } from "@poltergeist/shared";
import { branchingFixture, linearFixture } from "../../../shared/src/__fixtures__/experiences.ts";
import type { Experience } from "@poltergeist/shared";
import type { Harness, HostSession, JoinedVessel, TestClient } from "./testHarness.ts";
import { emitWithAck, startHarness } from "./testHarness.ts";

let h: Harness | undefined;
let n = 0;
const cid = () => `res-${String(++n).padStart(6, "0")}`;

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
const vesselState = (host: HostSession, v: JoinedVessel) => record(host).state.vessels.find((x) => x.vesselId === v.vesselId)!;
const lastHostSnap = (host: HostSession) => host.client.snapshots[host.client.snapshots.length - 1]!;
const types = (c: TestClient): string[] => c.events.map((e) => e.type);

/** Wait for a quiet queue: the host has seen the server's current revision. */
const hostCaughtUp = (host: HostSession) => until(() => lastHostSnap(host)?.view.revision === record(host).state.revision, "host caught up");

interface Setup {
  host: HostSession;
  vessels: JoinedVessel[];
}

async function setup(
  roles: Array<"portrait" | "detector" | "radio" | null>,
  experience: Experience = linearFixture,
  start = true,
): Promise<Setup> {
  h = await startHarness();
  const host = await h.createHost(experience);
  const vessels: JoinedVessel[] = [];
  for (const role of roles) {
    const v = await h.joinVessel(host);
    vessels.push(v);
    if (role) expect(await cmd(host.client, { type: "assignRole", vesselId: v.vesselId, role })).toMatchObject({ ok: true });
  }
  if (start) expect(await cmd(host.client, { type: "start" })).toMatchObject({ ok: true });
  await hostCaughtUp(host);
  return { host, vessels };
}

/** Revisions of every snapshot the host received after attach must increase by exactly 1. */
function expectConsecutive(host: HostSession): void {
  const revs = host.client.snapshots.map((s) => s.view.revision);
  for (let i = 1; i < revs.length; i++) expect(revs[i]).toBe(revs[i - 1]! + 1);
}

const ghostOn = (host: HostSession) => record(host).state.spirit.activeVesselId;

describe("deliberate disconnect of the active vessel", () => {
  it("(a) recovers to the fallback vessel after the grace window, keeping identity, memory and clues", async () => {
    const { host, vessels } = await setup(["portrait", "detector"]);
    const [a, b] = vessels as [JoinedVessel, JoinedVessel];
    expect(ghostOn(host)).toBe(a.vesselId);
    expect(await cmd(a.client, { type: "setNickname", nickname: "Ada" })).toMatchObject({ ok: true });
    const before = record(host).state.spirit;
    await hostCaughtUp(host);
    const revBefore = record(host).state.revision;

    a.client.socket.disconnect();
    await until(() => !vesselState(host, a).connected, "A marked disconnected");
    await hostCaughtUp(host);
    expect(record(host).state.revision).toBe(revBefore + 1);
    expect(record(host).state.spirit.lifecycle).toBe("recovering");
    expect(ghostOn(host)).toBe(a.vesselId);
    await until(() => types(host.client).includes("vesselLost"), "vesselLost event");
    expect(types(b.client)).toContain("vesselLost");

    h!.clock.advance(2999);
    await new Promise((r) => setTimeout(r, 30));
    expect(record(host).state.spirit.lifecycle).toBe("recovering");
    expect(record(host).state.revision).toBe(revBefore + 1);

    h!.clock.advance(1);
    await until(() => ghostOn(host) === b.vesselId, "recovery to B");
    await hostCaughtUp(host);
    expect(record(host).state.revision).toBe(revBefore + 2);
    expect(types(b.client)).toContain("spiritRecovered");
    const recovered = b.client.events.find((e) => e.type === "spiritRecovered") as Extract<DomainEvent, { type: "spiritRecovered" }>;
    expect(recovered).toMatchObject({ fromVesselId: a.vesselId, toVesselId: b.vesselId });

    const after = record(host).state.spirit;
    expect(after.id).toBe(before.id);
    expect(after.memory.nicknames).toEqual(before.memory.nicknames);
    expect(after.memory.discoveredClueIds).toEqual(before.memory.discoveredClueIds);
    expect(after.memory.entries.slice(0, before.memory.entries.length)).toEqual(before.memory.entries);
    expect(after.memory.entries.some((e) => e.kind === "recovery")).toBe(true);
    expect(after.lifecycle).toBe("manifested");
    expect(lastHostSnap(host).view.spirit.activeVesselId).toBe(b.vesselId);
    expectConsecutive(host);
    expect(h!.clock.pendingCount).toBe(1); // only the sweeper remains
  });

  it("(b) a transport failure takes the same grace path", async () => {
    const { host, vessels } = await setup(["portrait", "detector"]);
    const [a, b] = vessels as [JoinedVessel, JoinedVessel];
    const sid = a.client.socket.id!;
    // Server side: drop the raw connection without a protocol-level goodbye.
    const serverSocket = h!.realtime.io.sockets.sockets.get(sid)!;
    serverSocket.conn.close();
    await until(() => !vesselState(host, a).connected, "A marked disconnected");
    expect(record(host).state.spirit.lifecycle).toBe("recovering");
    h!.clock.advance(3000);
    await until(() => ghostOn(host) === b.vesselId, "recovery to B");
    await hostCaughtUp(host);
    expectConsecutive(host);
  });

  it("(c) with no fallback vessel the session pauses, keeps progress, and auto-resumes when a compatible vessel joins", async () => {
    const { host, vessels } = await setup(["portrait"]);
    const [a] = vessels as [JoinedVessel];
    expect(await cmd(a.client, { type: "interact", kind: "greet" })).toMatchObject({ ok: true });
    await hostCaughtUp(host);
    const nodeBefore = record(host).state.spirit.currentNodeId;
    const memBefore = record(host).state.spirit.memory.entries.length;

    a.client.socket.disconnect();
    await until(() => !vesselState(host, a).connected, "A disconnected");
    h!.clock.advance(3000);
    await until(() => record(host).state.phase === "paused", "paused");
    expect(record(host).state.pauseReason).toBe("noCompatibleVessel");
    expect(record(host).state.spirit.currentNodeId).toBe(nodeBefore);
    expect(record(host).state.spirit.memory.entries.length).toBeGreaterThanOrEqual(memBefore); // only grows (vesselLost outcome)
    await hostCaughtUp(host);
    // The puzzle stays visible in snapshots while paused.
    expect(lastHostSnap(host).view.activePuzzles.map((p) => p.id)).toContain("puzzle-riddle");

    // A new vessel without a role does not resume; assigning a compatible role does.
    const c = await h!.joinVessel(host);
    await hostCaughtUp(host);
    expect(record(host).state.phase).toBe("paused");
    expect(await cmd(host.client, { type: "assignRole", vesselId: c.vesselId, role: "detector" })).toMatchObject({ ok: true });
    await until(() => record(host).state.phase === "running", "auto-resume");
    expect(ghostOn(host)).toBe(c.vesselId);
    expect(record(host).state.spirit.currentNodeId).toBe(nodeBefore);
    await hostCaughtUp(host);
    expectConsecutive(host);
  });

  it("(c2) a compatible vessel joining while paused for noCompatibleVessel resumes via its role assignment before joining", async () => {
    const { host, vessels } = await setup(["portrait", null]);
    const [a, b] = vessels as [JoinedVessel, JoinedVessel];
    expect(await cmd(host.client, { type: "assignRole", vesselId: b.vesselId, role: "radio" })).toMatchObject({ ok: true }); // incompatible in scene-attic
    a.client.socket.disconnect();
    await until(() => !vesselState(host, a).connected, "A disconnected");
    h!.clock.advance(3000);
    await until(() => record(host).state.phase === "paused", "paused");
    // Role change makes the already-connected B compatible: auto-resume.
    expect(await cmd(host.client, { type: "assignRole", vesselId: b.vesselId, role: "detector" })).toMatchObject({ ok: true });
    await until(() => record(host).state.phase === "running", "auto-resume");
    expect(ghostOn(host)).toBe(b.vesselId);
  });

  it("(d) a rejoin within the grace window cancels recovery and the ghost stays", async () => {
    const { host, vessels } = await setup(["portrait", "detector"]);
    const [a] = vessels as [JoinedVessel, JoinedVessel];
    a.client.socket.disconnect();
    await until(() => !vesselState(host, a).connected, "A disconnected");
    h!.clock.advance(1000);
    const a2 = await h!.connectClient();
    const res = await emitWithAck(a2, "session:rejoin", { sessionId: host.sessionId, vesselId: a.vesselId, reconnectCredential: a.reconnectCredential });
    expect(res.ok).toBe(true);
    expect(ghostOn(host)).toBe(a.vesselId);
    expect(record(host).state.pendingRecovery).toBeNull();
    expect(record(host).state.spirit.lifecycle).toBe("manifested");
    const rev = record(host).state.revision;
    h!.clock.advance(10_000);
    await new Promise((r) => setTimeout(r, 30));
    expect(record(host).state.revision).toBe(rev);
    expect(ghostOn(host)).toBe(a.vesselId);
    await hostCaughtUp(host);
    expectConsecutive(host);
  });

  it("an evicted old socket never marks a reconnected vessel lost", async () => {
    const { host, vessels } = await setup(["portrait", "detector"]);
    const [a] = vessels as [JoinedVessel, JoinedVessel];
    const a2 = await h!.connectClient();
    // New socket takes over while the old one is still connected.
    const res = await emitWithAck(a2, "session:rejoin", { sessionId: host.sessionId, vesselId: a.vesselId, reconnectCredential: a.reconnectCredential });
    expect(res.ok).toBe(true);
    await a.client.waitForDisconnect();
    await new Promise((r) => setTimeout(r, 30));
    expect(vesselState(host, a).connected).toBe(true);
    expect(record(host).state.spirit.lifecycle).toBe("manifested");
    expect(record(host).state.pendingRecovery).toBeNull();
  });
});

describe("sever and restore", () => {
  it("(e) sever disconnects the client, blocks rejoin, recovers after grace, and restore allows rejoin without moving the ghost", async () => {
    const { host, vessels } = await setup(["portrait", "detector"]);
    const [a, b] = vessels as [JoinedVessel, JoinedVessel];
    const gone = a.client.waitForDisconnect();
    expect(await cmd(host.client, { type: "severVessel", vesselId: a.vesselId })).toMatchObject({ ok: true });
    await gone;
    expect(a.client.severed).toEqual([{ sessionId: host.sessionId, vesselId: a.vesselId }]);
    await hostCaughtUp(host);
    // The swallowed disconnect must not add another revision.
    await new Promise((r) => setTimeout(r, 50));
    const revAfterSever = record(host).state.revision;
    expect(lastHostSnap(host).view.revision).toBe(revAfterSever);
    expect(vesselState(host, a)).toMatchObject({ severed: true, connected: false });
    expect(record(host).state.spirit.lifecycle).toBe("recovering");

    const blocked = await h!.connectClient();
    expect(await emitWithAck(blocked, "session:rejoin", { sessionId: host.sessionId, vesselId: a.vesselId, reconnectCredential: a.reconnectCredential })).toMatchObject({
      ok: false,
      error: { code: "vesselSevered" },
    });
    expect(record(host).state.revision).toBe(revAfterSever);

    h!.clock.advance(3000);
    await until(() => ghostOn(host) === b.vesselId, "recovery to B");

    expect(await cmd(host.client, { type: "restoreVessel", vesselId: a.vesselId })).toMatchObject({ ok: true });
    expect(vesselState(host, a).severed).toBe(false);
    const back = await h!.connectClient();
    expect(await emitWithAck(back, "session:rejoin", { sessionId: host.sessionId, vesselId: a.vesselId, reconnectCredential: a.reconnectCredential })).toMatchObject({ ok: true });
    expect(vesselState(host, a).connected).toBe(true);
    expect(ghostOn(host)).toBe(b.vesselId);
    await hostCaughtUp(host);
    expectConsecutive(host);
  });
});

describe("migration and memory", () => {
  it("(f) host migrate moves the ghost atomically; memory survives migration and recovery", async () => {
    const { host, vessels } = await setup(["portrait", "detector", "detector"]);
    const [a, b, c] = vessels as [JoinedVessel, JoinedVessel, JoinedVessel];
    expect(await cmd(a.client, { type: "setNickname", nickname: "Ada" })).toMatchObject({ ok: true });
    await hostCaughtUp(host);
    const before = lastHostSnap(host).view.revision;

    expect(await cmd(host.client, { type: "migrate", targetVesselId: b.vesselId })).toMatchObject({ ok: true });
    await hostCaughtUp(host);
    const snap = lastHostSnap(host);
    expect(snap.view.revision).toBe(before + 1);
    expect(snap.view.spirit.activeVesselId).toBe(b.vesselId);
    const ev = host.client.events.filter((e) => e.type === "spiritMigrated").pop() as Extract<DomainEvent, { type: "spiritMigrated" }>;
    expect(ev.revision).toBe(snap.view.revision);
    expect(ev).toMatchObject({ fromVesselId: a.vesselId, toVesselId: b.vesselId });
    expect(snap.view.spirit.memory.nicknames[a.vesselId]).toBe("Ada");

    // Now lose B: the ghost recovers (A is portrait: compatible and first by role preference).
    b.client.socket.disconnect();
    await until(() => !vesselState(host, b).connected, "B disconnected");
    h!.clock.advance(3000);
    await until(() => ghostOn(host) !== b.vesselId && record(host).state.spirit.lifecycle === "manifested", "recovered");
    expect([a.vesselId, c.vesselId]).toContain(ghostOn(host));
    await hostCaughtUp(host);
    expect(lastHostSnap(host).view.spirit.memory.nicknames[a.vesselId]).toBe("Ada");
    expectConsecutive(host);
  });
});

describe("stale and duplicate presence", () => {
  it("(g) a stale graceExpired or repeated disconnect never bumps the revision", async () => {
    const { host, vessels } = await setup(["portrait", "detector"]);
    const [a, b] = vessels as [JoinedVessel, JoinedVessel];
    a.client.socket.disconnect();
    await until(() => !vesselState(host, a).connected, "A disconnected");
    h!.clock.advance(3000);
    await until(() => ghostOn(host) === b.vesselId, "recovery");
    await hostCaughtUp(host);
    const rev = record(host).state.revision;
    const rec = record(host);

    // Duplicate disconnect for A and a stale graceExpired (system commands only enter via the server).
    const dup = await h!.realtime.gateway.presence.onVesselDisconnected(rec, a.vesselId, "network");
    expect(dup.ok).toBe(false);
    const stale = await h!.realtime.gateway.queue.submit(rec, {
      command: { type: "graceExpired", commandId: cid(), vesselId: a.vesselId },
      actor: { kind: "system" },
    });
    expect(stale.ok).toBe(false);
    expect(record(host).state.revision).toBe(rev);

    // A client cannot send system commands.
    expect(await cmd(b.client, { type: "graceExpired", vesselId: b.vesselId })).toMatchObject({ ok: false });
    expect(await cmd(host.client, { type: "vesselDisconnected", vesselId: b.vesselId, cause: "network" })).toMatchObject({ ok: false });
    expect(record(host).state.revision).toBe(rev);
    h!.clock.advance(60_000);
    await new Promise((r) => setTimeout(r, 30));
    expect(record(host).state.revision).toBe(rev);
  });
});

describe("host disconnect and teardown", () => {
  it("a host disconnect clears the host seat but disconnects no vessel; the host can reattach", async () => {
    const { host, vessels } = await setup(["portrait", "detector"]);
    const [a] = vessels as [JoinedVessel, JoinedVessel];
    const rev = record(host).state.revision;
    host.client.socket.disconnect();
    await until(() => record(host).hostSocketId === null, "host seat cleared");
    await new Promise((r) => setTimeout(r, 30));
    expect(vesselState(host, a).connected).toBe(true);
    expect(record(host).state.revision).toBe(rev);
    const again = await h!.connectClient();
    expect(await emitWithAck(again, "session:hostAttach", { sessionId: host.sessionId, hostCredential: host.hostCredential })).toMatchObject({ ok: true });
  });

  it("close() cancels grace timers and session expiry disposes presence", async () => {
    const { host, vessels } = await setup(["portrait", "detector"]);
    const [a] = vessels as [JoinedVessel, JoinedVessel];
    a.client.socket.disconnect();
    await until(() => !vesselState(host, a).connected, "A disconnected");
    expect(record(host).graceTimers.size).toBe(1);
    const rec = record(host);
    h!.realtime.presence.dispose(rec);
    expect(rec.graceTimers.size).toBe(0);
    await h!.closeAll();
    expect(h!.clock.pendingCount).toBe(0);
    h = undefined;
  });
});

describe("essential puzzle completion after recovery", () => {
  it("a compatible fallback vessel may answer a puzzle whose role vessel is lost; a non-compatible one may not", async () => {
    const { host, vessels } = await setup(["portrait", "detector"]);
    const [a, b] = vessels as [JoinedVessel, JoinedVessel];
    expect(await cmd(a.client, { type: "interact", kind: "greet" })).toMatchObject({ ok: true });
    await hostCaughtUp(host);
    // While the portrait vessel is present, the detector may not answer the portrait puzzle.
    expect(await cmd(b.client, { type: "submitPuzzle", puzzleId: "puzzle-riddle", answer: "piano" })).toMatchObject({ ok: false, error: { code: "forbidden" } });

    a.client.socket.disconnect();
    await until(() => !vesselState(host, a).connected, "A disconnected");
    h!.clock.advance(3000);
    await until(() => ghostOn(host) === b.vesselId, "recovery to B");
    await hostCaughtUp(host);
    expect(lastHostSnap(host).view.activePuzzles.length).toBe(1);
    expect(await cmd(b.client, { type: "submitPuzzle", puzzleId: "puzzle-riddle", answer: "piano" })).toMatchObject({ ok: true });
    await hostCaughtUp(host);
    expect(record(host).state.solvedPuzzleIds).toContain("puzzle-riddle");
    expect(record(host).state.spirit.currentNodeId).toBe("node-cellar");
    expectConsecutive(host);
  });

  it("losing the only radio vessel pauses the vault; puzzle stays active; a new radio vessel resumes and solves it", async () => {
    // Ghost on the radio vessel R (only radio compatible in scene-vault). P is a portrait vessel.
    h = await startHarness();
    const host = await h.createHost(branchingFixture);
    const r = await h.joinVessel(host);
    const p = await h.joinVessel(host);
    expect(await cmd(host.client, { type: "assignRole", vesselId: r.vesselId, role: "radio" })).toMatchObject({ ok: true });
    expect(await cmd(host.client, { type: "start" })).toMatchObject({ ok: true });
    expect(await cmd(host.client, { type: "assignRole", vesselId: p.vesselId, role: "portrait" })).toMatchObject({ ok: true });
    expect(ghostOn(host)).toBe(r.vesselId);
    expect(await cmd(r.client, { type: "interact", kind: "call" })).toMatchObject({ ok: true });
    await hostCaughtUp(host);
    expect(record(host).state.spirit.currentSceneId).toBe("scene-vault");
    expect(lastHostSnap(host).view.activePuzzles.map((x) => x.id)).toContain("puzzle-chant");

    r.client.socket.disconnect();
    await until(() => !vesselState(host, r).connected, "R disconnected");
    h.clock.advance(3000);
    await until(() => record(host).state.phase === "paused", "paused");
    // Actual behavior: the portrait vessel is not compatible with scene-vault, so the session pauses.
    expect(record(host).state.pauseReason).toBe("noCompatibleVessel");
    expect(ghostOn(host)).toBeNull();
    await hostCaughtUp(host);
    expect(lastHostSnap(host).view.activePuzzles.map((x) => x.id)).toContain("puzzle-chant");
    expect(await cmd(p.client, { type: "submitPuzzle", puzzleId: "puzzle-chant", answer: "Marrow" })).toMatchObject({ ok: false });

    // Restoring a radio vessel (a new device joins and is assigned radio) resumes the session.
    const r2 = await h.joinVessel(host);
    expect(await cmd(host.client, { type: "assignRole", vesselId: r2.vesselId, role: "radio" })).toMatchObject({ ok: true });
    await until(() => record(host).state.phase === "running", "auto-resume");
    expect(ghostOn(host)).toBe(r2.vesselId);
    expect(await cmd(r2.client, { type: "submitPuzzle", puzzleId: "puzzle-chant", answer: "Marrow" })).toMatchObject({ ok: true });
    await hostCaughtUp(host);
    expect(record(host).state.solvedPuzzleIds).toContain("puzzle-chant");
    expectConsecutive(host);
  });
});
