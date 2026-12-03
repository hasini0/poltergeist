import { afterEach, describe, expect, it } from "vitest";
import type { DomainEvent, Snapshot } from "@poltergeist/shared";
import { SnapshotSchema, eventGuard, snapshotGuard } from "@poltergeist/shared";
import type { Harness, JoinedVessel, TestClient } from "./testHarness.ts";
import { emitWithAck, startHarness } from "./testHarness.ts";

let h: Harness | undefined;
let n = 0;
const cid = () => `rec-${String(++n).padStart(6, "0")}`;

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
const rejoin = (c: TestClient, sessionId: string, v: JoinedVessel, credential = v.reconnectCredential) =>
  emitWithAck(c, "session:rejoin", { sessionId, vesselId: v.vesselId, reconnectCredential: credential });

const NOT_AUTH = { ok: false, error: { code: "notAuthorized", message: "Not authorized" } };

describe("vessel rejoin", () => {
  it("(1) returns the latest snapshot; the guard accepts the first and drops older ones", async () => {
    h = await startHarness();
    const host = await h.createHost();
    const v = await h.joinVessel(host);

    // Fresh session, no commands yet: rejoin gets a valid snapshot that a null-tracking client accepts.
    const fresh = await h.connectClient();
    const first = await rejoin(fresh, host.sessionId, v);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(SnapshotSchema.safeParse(first.snapshot).success).toBe(true);
    expect(first.snapshot.for).toBe("vessel");
    expect(snapshotGuard(null, first.snapshot.view)).toBe(true);
    expect(snapshotGuard(null, 0)).toBe(true);
    expect(snapshotGuard(first.snapshot.view.revision, 0)).toBe(false);
    await v.client.waitForDisconnect();

    // Advance state, then refresh again from a brand new socket.
    expect(await cmd(host.client, { type: "assignRole", vesselId: v.vesselId, role: "portrait" })).toMatchObject({ ok: true });
    expect(await cmd(host.client, { type: "start" })).toMatchObject({ ok: true });
    const latest = h.realtime.store.getRecord(host.sessionId)!.state.revision;
    await until(() => fresh.snapshots.some((s) => s.view.revision === latest), "fresh vessel got latest push");

    const refreshed = await h.connectClient();
    const second = await rejoin(refreshed, host.sessionId, v);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.snapshot.view.revision).toBe(latest);
    expect(second.snapshot.view.revision).toBeGreaterThan(first.snapshot.view.revision);
    expect(h.realtime.store.getRecord(host.sessionId)!.state.revision).toBe(latest); // rejoin never rolls state back
    await fresh.waitForDisconnect();

    // Client-side emulation: older snapshots are dropped, newer accepted.
    let current: number | null = null;
    const accept = (s: Snapshot) => {
      if (!snapshotGuard(current, s.view)) return false;
      current = s.view.revision;
      return true;
    };
    expect(accept(second.snapshot)).toBe(true);
    expect(accept(first.snapshot)).toBe(false);
    expect(current).toBe(latest);
    expect(await cmd(host.client, { type: "assignRole", vesselId: v.vesselId, role: "detector" })).toMatchObject({ ok: true });
    const next = await refreshed.waitForSnapshot(latest + 1);
    expect(accept(next)).toBe(true);
    expect(current).toBe(next.view.revision);
  });

  it("(2) evicts the previous socket; a vessel never has two live sockets", async () => {
    h = await startHarness();
    const host = await h.createHost();
    const v = await h.joinVessel(host);
    const oldId = v.client.socket.id!;
    const fresh = await h.connectClient();
    expect((await rejoin(fresh, host.sessionId, v)).ok).toBe(true);
    await v.client.waitForDisconnect();

    const store = h.realtime.store;
    const record = store.getRecord(host.sessionId)!;
    expect(record.vesselSocketIds.get(v.vesselId)).toBe(fresh.socket.id);
    expect(store.getBinding(oldId)).toBeUndefined();
    const bound = [...h.realtime.io.sockets.sockets.keys()].filter((id) => {
      const b = store.getBinding(id);
      return b?.kind === "vessel" && b.vesselId === v.vesselId;
    });
    expect(bound).toEqual([fresh.socket.id]);
    expect(record.state.vessels.find((x) => x.vesselId === v.vesselId)!.connected).toBe(true);
    // The evicted socket cannot act any more; the new one can.
    expect(await cmd(fresh, { type: "setNickname", nickname: "Ada" })).toMatchObject({ ok: true });
  });

  it("(3) a wrong credential, or another vessel's/session's credential, gives an identical notAuthorized", async () => {
    h = await startHarness();
    const host = await h.createHost();
    const other = await h.createHost();
    const a = await h.joinVessel(host);
    const b = await h.joinVessel(host);
    const c = await h.joinVessel(other);
    const ask = async (sessionId: string, vesselId: string, reconnectCredential: string) =>
      emitWithAck(await h!.connectClient(), "session:rejoin", { sessionId, vesselId, reconnectCredential });

    const results = [
      await ask(host.sessionId, a.vesselId, "wrong-credential"),
      await ask(host.sessionId, a.vesselId, b.reconnectCredential), // another vessel's credential
      await ask(host.sessionId, a.vesselId, c.reconnectCredential), // another session's credential
      await ask(other.sessionId, a.vesselId, a.reconnectCredential), // vessel of a different session
      await ask("no-such-session", a.vesselId, a.reconnectCredential), // unknown session
      await ask(host.sessionId, "no-such-vessel", a.reconnectCredential), // unknown vessel
    ];
    for (const r of results) expect(r).toEqual(NOT_AUTH);
    // Failed attempts must not disturb the real vessel.
    expect(a.client.socket.connected).toBe(true);
    expect(h.realtime.store.getRecord(host.sessionId)!.vesselSocketIds.get(a.vesselId)).toBe(a.client.socket.id);
  });

  it("(5) rejoin after session expiry gives the same notAuthorized as an unknown session", async () => {
    h = await startHarness({ idleMs: 10_000, sweepIntervalMs: 1000 });
    const host = await h.createHost();
    const v = await h.joinVessel(host);
    const gone = v.client.waitForDisconnect();
    h.clock.advance(11_000);
    await gone;
    expect(h.realtime.store.getRecord(host.sessionId)).toBeUndefined();
    const late = await h.connectClient();
    expect(await rejoin(late, host.sessionId, v)).toEqual(NOT_AUTH);
    const hostLate = await h.connectClient();
    expect(await emitWithAck(hostLate, "session:hostAttach", { sessionId: host.sessionId, hostCredential: host.hostCredential })).toEqual(NOT_AUTH);
  });

  it("(6) rejoin while recovering or paused returns the correct view", async () => {
    h = await startHarness();
    const host = await h.createHost();
    const a = await h.joinVessel(host);
    const b = await h.joinVessel(host);
    expect(await cmd(host.client, { type: "assignRole", vesselId: a.vesselId, role: "portrait" })).toMatchObject({ ok: true });
    expect(await cmd(host.client, { type: "assignRole", vesselId: b.vesselId, role: "detector" })).toMatchObject({ ok: true });
    expect(await cmd(host.client, { type: "start" })).toMatchObject({ ok: true });
    const record = () => h!.realtime.store.getRecord(host.sessionId)!;
    expect(record().state.spirit.activeVesselId).toBe(a.vesselId);

    // Recovering: the active vessel A drops, B refreshes during the grace window.
    a.client.socket.disconnect();
    await until(() => record().state.spirit.lifecycle === "recovering", "recovering");
    const b2 = await h.connectClient();
    const recovering = await rejoin(b2, host.sessionId, b);
    expect(recovering.ok).toBe(true);
    if (!recovering.ok || recovering.snapshot.for !== "vessel") throw new Error("expected vessel snapshot");
    expect(recovering.snapshot.view.spirit.lifecycle).toBe("recovering");
    expect(recovering.snapshot.view.spirit.activeVesselId).toBe(a.vesselId);
    expect(recovering.snapshot.view.selfVesselId).toBe(b.vesselId);
    expect(recovering.snapshot.view.revision).toBe(record().state.revision);

    // Grace expires: the ghost recovers onto B, and a later rejoin sees that.
    h.clock.advance(3000);
    await until(() => record().state.spirit.activeVesselId === b.vesselId, "recovered to B");
    const b3 = await h.connectClient();
    const recovered = await rejoin(b3, host.sessionId, b);
    expect(recovered.ok && recovered.snapshot.view.spirit.activeVesselId).toBe(b.vesselId);

    // Paused: B (the only compatible vessel) drops and the grace expires.
    b3.socket.disconnect();
    await until(() => !record().state.vessels.find((x) => x.vesselId === b.vesselId)!.connected, "B lost");
    h.clock.advance(3000);
    await until(() => record().state.phase === "paused", "paused");
    // A refreshes while paused (A is portrait, incompatible with nothing in attic, but not the ghost).
    const a2 = await h.connectClient();
    const paused = await rejoin(a2, host.sessionId, a);
    expect(paused.ok).toBe(true);
    if (!paused.ok) return;
    const view = paused.snapshot.view;
    expect(view.revision).toBe(record().state.revision);
    expect(view.spirit.activeVesselId).toBe(record().state.spirit.activeVesselId);
    expect(["paused", "running"]).toContain(view.phase);
    expect(paused.snapshot.for === "vessel" && paused.snapshot.view.selfVesselId).toBe(a.vesselId);
  });

  it("(7) events at the snapshot's revision are delivered and applied by eventGuard; duplicates drop", async () => {
    h = await startHarness();
    const host = await h.createHost();
    const v = await h.joinVessel(host);
    expect(await cmd(host.client, { type: "assignRole", vesselId: v.vesselId, role: "portrait" })).toMatchObject({ ok: true });

    // Refresh, then log arrival order of snapshots and events on the new socket.
    const fresh = await h.connectClient();
    const log: Array<{ kind: "snapshot"; revision: number } | { kind: "event"; event: DomainEvent }> = [];
    fresh.socket.on("snapshot", (s) => log.push({ kind: "snapshot", revision: s.view.revision }));
    fresh.socket.on("event", (event) => log.push({ kind: "event", event }));
    const res = await rejoin(fresh, host.sessionId, v);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    let latest: number | null = null;
    const seen = new Set<string>();
    const decisions: string[] = [];
    if (snapshotGuard(latest, res.snapshot.view)) latest = res.snapshot.view.revision;

    expect(await cmd(host.client, { type: "start" })).toMatchObject({ ok: true });
    await until(() => log.some((l) => l.kind === "event"), "events delivered");
    for (const entry of log) {
      if (entry.kind === "snapshot") {
        if (snapshotGuard(latest, entry.revision)) latest = entry.revision;
      } else {
        const d = eventGuard(latest, entry.event, seen);
        decisions.push(d);
        expect(entry.event.eventId).toBe(`${host.sessionId}:${entry.event.revision}:${entry.event.index}`);
        if (d === "apply") seen.add(entry.event.eventId);
      }
    }
    expect(decisions.length).toBeGreaterThan(0);
    expect(decisions.every((d) => d === "apply")).toBe(true);
    const ev = (log.find((l) => l.kind === "event") as { kind: "event"; event: DomainEvent }).event;
    expect(eventGuard(latest, ev, seen)).toBe("drop"); // duplicate eventId
    expect(eventGuard(ev.revision, { eventId: "x:1:0", revision: ev.revision }, new Set())).toBe("apply");
    expect(eventGuard(ev.revision + 1, { eventId: "x:1:1", revision: ev.revision }, new Set())).toBe("drop");
  });
});

describe("host re-attach", () => {
  it("(4) hostAttach with the credential re-attaches, disconnects the old host socket and returns the joinToken", async () => {
    h = await startHarness();
    const host = await h.createHost();
    const v = await h.joinVessel(host);
    const again = await h.connectClient();
    const res = await emitWithAck(again, "session:hostAttach", { sessionId: host.sessionId, hostCredential: host.hostCredential });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.snapshot.for).toBe("host");
    if (res.snapshot.for !== "host") return;
    expect(res.snapshot.view.joinToken).toBe(host.joinToken);
    expect(res.snapshot.view.vessels.map((x) => x.vesselId)).toContain(v.vesselId);
    await host.client.waitForDisconnect();

    const record = h.realtime.store.getRecord(host.sessionId)!;
    expect(record.hostSocketId).toBe(again.socket.id);
    // The new host drives the session, the old one cannot, and vessels stay connected.
    expect(await cmd(again, { type: "assignRole", vesselId: v.vesselId, role: "portrait" })).toMatchObject({ ok: true });
    expect(host.client.socket.connected).toBe(false);
    expect(h.realtime.store.getBinding(host.client.socket.id ?? "")).toBeUndefined();
    expect(v.client.socket.connected).toBe(true);
    // Wrong credential gets the same notAuthorized as an unknown session.
    const bad = await h.connectClient();
    expect(await emitWithAck(bad, "session:hostAttach", { sessionId: host.sessionId, hostCredential: "nope" })).toEqual(NOT_AUTH);
    expect(record.hostSocketId).toBe(again.socket.id);
  });
});

describe("virtual vessels", () => {
  it("(8) three virtual sockets from one process join as independent, individually recoverable vessels", async () => {
    h = await startHarness();
    const host = await h.createHost();
    const vs = [await h.joinVessel(host, { virtual: true }), await h.joinVessel(host, { virtual: true }), await h.joinVessel(host, { virtual: true })];
    expect(new Set(vs.map((x) => x.vesselId)).size).toBe(3);
    expect(new Set(vs.map((x) => x.reconnectCredential)).size).toBe(3);

    const record = () => h!.realtime.store.getRecord(host.sessionId)!;
    const hostView = (await h.connectClient().then((c) => emitWithAck(c, "session:hostAttach", { sessionId: host.sessionId, hostCredential: host.hostCredential })));
    expect(hostView.ok).toBe(true);
    if (!hostView.ok || hostView.snapshot.for !== "host") return;
    const publics = hostView.snapshot.view.vessels;
    expect(publics).toHaveLength(3);
    expect(publics.every((p) => p.virtual && p.connected)).toBe(true);

    // Drop the middle one, recover it by itself; the others are untouched.
    const [a, b, c] = vs as [JoinedVessel, JoinedVessel, JoinedVessel];
    b.client.socket.disconnect();
    await until(() => !record().state.vessels.find((x) => x.vesselId === b.vesselId)!.connected, "B lost");
    expect(record().state.vessels.find((x) => x.vesselId === a.vesselId)!.connected).toBe(true);
    expect(record().state.vessels.find((x) => x.vesselId === c.vesselId)!.connected).toBe(true);
    const b2 = await h.connectClient();
    const res = await rejoin(b2, host.sessionId, b);
    expect(res.ok).toBe(true);
    if (!res.ok || res.snapshot.for !== "vessel") return;
    expect(res.snapshot.view.selfVesselId).toBe(b.vesselId);
    expect(res.snapshot.view.vessels.find((p) => p.vesselId === b.vesselId)!.virtual).toBe(true);
    // One vessel's credential never recovers another.
    expect(await rejoin(await h.connectClient(), host.sessionId, a, b.reconnectCredential)).toEqual(NOT_AUTH);
    expect(record().state.vessels.every((x) => x.connected && x.virtual)).toBe(true);
    expect(a.client.socket.connected && c.client.socket.connected).toBe(true);
  });
});
