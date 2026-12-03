import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Harness } from "./testHarness.ts";
import { emitWithAck, startHarness } from "./testHarness.ts";

let h: Harness;
let n = 0;
const cid = () => `cmd-${String(++n).padStart(6, "0")}`;

beforeEach(async () => {
  h = await startHarness();
});
afterEach(async () => {
  await h.closeAll();
});

describe("realtime gateway basics (real sockets)", () => {
  it("two vessels join one session; host sees joinToken, vessels never do", async () => {
    const host = await h.createHost();
    const a = await h.joinVessel(host);
    const b = await h.joinVessel(host);
    expect(a.vesselId).not.toBe(b.vesselId);

    const hostSnap = await host.client.waitForSnapshot(2);
    const aSnap = await a.client.waitForSnapshot(2);
    const bSnap = await b.client.waitForSnapshot(2);

    expect(hostSnap.for).toBe("host");
    expect(hostSnap.view).toHaveProperty("joinToken", host.joinToken);
    for (const s of [aSnap, bSnap, a.snapshot, b.snapshot]) {
      expect(s.for).toBe("vessel");
      expect(JSON.stringify(s)).not.toContain(host.joinToken);
      expect(JSON.stringify(s)).not.toContain(host.hostCredential);
      expect(s.view).not.toHaveProperty("joinToken");
    }
  });

  it("invalid payloads give typed errors", async () => {
    const host = await h.createHost();
    const c = await h.connectClient();
    const bad = await emitWithAck(c, "session:join", { nope: true } as never);
    expect(bad).toMatchObject({ ok: false, error: { code: "invalidCommand" } });

    const noId = await emitWithAck(host.client, "command", { type: "start" });
    expect(noId).toMatchObject({ ok: false, error: { code: "invalidCommand" } });

    const huge = await emitWithAck(host.client, "command", { type: "interact", commandId: cid(), kind: "x".repeat(20_000) });
    expect(huge).toMatchObject({ ok: false, error: { code: "payloadTooLarge" } });
  });

  it("unauthenticated command gets notAuthorized", async () => {
    const c = await h.connectClient();
    const res = await emitWithAck(c, "command", { type: "start", commandId: cid() });
    expect(res).toMatchObject({ ok: false, error: { code: "notAuthorized" } });
  });

  it("participant admin command is forbidden and state is unchanged", async () => {
    const host = await h.createHost();
    const a = await h.joinVessel(host);
    await host.client.waitForSnapshot(1);
    const before = host.client.snapshots.length;
    const revisionBefore = h.realtime.store.getRecord(host.sessionId)!.state.revision;

    const id = cid();
    const res = await emitWithAck(a.client, "command", { type: "start", commandId: id });
    expect(res).toMatchObject({ ok: false, error: { code: "forbidden" }, commandId: id });

    expect(h.realtime.store.getRecord(host.sessionId)!.state.revision).toBe(revisionBefore);
    expect(host.client.snapshots.length).toBe(before);
  });

  it("a system command sent from a socket is invalidCommand", async () => {
    const host = await h.createHost();
    const a = await h.joinVessel(host);
    const res = await emitWithAck(a.client, "command", { type: "vesselConnected", commandId: cid(), vesselId: a.vesselId });
    expect(res).toMatchObject({ ok: false, error: { code: "invalidCommand" } });
    const res2 = await emitWithAck(host.client, "command", { type: "graceExpired", commandId: cid(), vesselId: a.vesselId });
    expect(res2).toMatchObject({ ok: false, error: { code: "invalidCommand" } });
  });

  it("sessions are isolated: A's activity never reaches B's clients", async () => {
    const hostA = await h.createHost();
    const hostB = await h.createHost();
    const a = await h.joinVessel(hostA);
    const b = await h.joinVessel(hostB);
    await b.client.waitForSnapshot(1);
    const bCount = b.client.snapshots.length;
    const hostBCount = hostB.client.snapshots.length;
    const bEvents = b.client.events.length;

    await emitWithAck(hostA.client, "command", { type: "assignRole", commandId: cid(), vesselId: a.vesselId, role: "portrait" });
    await emitWithAck(hostA.client, "command", { type: "start", commandId: cid() });
    await a.client.waitForSnapshot(3);

    expect(b.client.snapshots.length).toBe(bCount);
    expect(hostB.client.snapshots.length).toBe(hostBCount);
    expect(b.client.events.length).toBe(bEvents);
    expect(hostB.client.events.length).toBe(0);
    for (const s of [...b.client.snapshots, ...hostB.client.snapshots]) expect(s.view.sessionId).toBe(hostB.sessionId);
  });

  it("a duplicate commandId applies once", async () => {
    const host = await h.createHost();
    const a = await h.joinVessel(host);
    await host.client.waitForSnapshot(1);
    const id = cid();
    const cmd = { type: "assignRole", commandId: id, vesselId: a.vesselId, role: "portrait" };
    const first = await emitWithAck(host.client, "command", cmd);
    const second = await emitWithAck(host.client, "command", cmd);
    expect(first).toEqual({ ok: true, revision: 2 });
    expect(second).toEqual({ ok: true, revision: 2 });
    expect(h.realtime.store.getRecord(host.sessionId)!.state.revision).toBe(2);
  });

  it("host start works and every pushed snapshot advances revision by exactly 1", async () => {
    const host = await h.createHost();
    const a = await h.joinVessel(host);
    const b = await h.joinVessel(host);
    const assign = await emitWithAck(host.client, "command", { type: "assignRole", commandId: cid(), vesselId: a.vesselId, role: "portrait" });
    expect(assign.ok).toBe(true);
    const start = await emitWithAck(host.client, "command", { type: "start", commandId: cid() });
    expect(start).toMatchObject({ ok: true, revision: 4 });

    for (const c of [host.client, a.client, b.client]) await c.waitForSnapshot(4);
    expect(host.client.snapshots.at(-1)?.view).toMatchObject({ phase: "running", revision: 4 });

    for (const c of [host.client, a.client]) {
      const revs = c.snapshots.map((s) => s.view.revision);
      revs.slice(1).forEach((r, i) => expect(r).toBe(revs[i]! + 1));
    }
  });
});
