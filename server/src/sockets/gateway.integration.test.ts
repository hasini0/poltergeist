import { afterEach, describe, expect, it } from "vitest";
import type { Experience } from "@poltergeist/shared";
import { linearFixture } from "../../../shared/src/__fixtures__/experiences.ts";
import type { Harness } from "./testHarness.ts";
import { emitWithAck, startHarness } from "./testHarness.ts";

let h: Harness | undefined;
let n = 0;
const cid = () => `gw-${String(++n).padStart(6, "0")}`;

async function start(opts: Parameters<typeof startHarness>[0] = {}): Promise<Harness> {
  h = await startHarness(opts);
  return h;
}

afterEach(async () => {
  await h?.closeAll();
  h = undefined;
});

describe("auth errors are indistinguishable", () => {
  it("unknown session, wrong joinToken, wrong hostCredential and wrong reconnectCredential give identical bodies", async () => {
    const hh = await start();
    const host = await hh.createHost();
    const v = await hh.joinVessel(host);
    const c = await hh.connectClient();
    const sid = host.sessionId;
    const bodies = [
      await emitWithAck(c, "session:join", { sessionId: "no-such-session", joinToken: host.joinToken }),
      await emitWithAck(c, "session:join", { sessionId: sid, joinToken: "wrong-join-token-value" }),
      await emitWithAck(c, "session:hostAttach", { sessionId: sid, hostCredential: "wrong-host-credential" }),
      await emitWithAck(c, "session:hostAttach", { sessionId: "no-such-session", hostCredential: host.hostCredential }),
      await emitWithAck(c, "session:rejoin", { sessionId: sid, vesselId: v.vesselId, reconnectCredential: "wrong-reconnect-cred" }),
      await emitWithAck(c, "session:rejoin", { sessionId: "no-such-session", vesselId: v.vesselId, reconnectCredential: v.reconnectCredential }),
    ];
    for (const b of bodies) expect(b).toMatchObject({ ok: false, error: { code: "notAuthorized" } });
    const first = JSON.stringify(bodies[0]);
    for (const b of bodies) expect(JSON.stringify(b)).toBe(first);
  });
});

describe("session:create limits and validation", () => {
  it("a small maxSessions yields a capacity error on the third create", async () => {
    const hh = await start({ maxSessions: 2 });
    const c = await hh.connectClient();
    expect((await emitWithAck(c, "session:create", { experience: linearFixture })).ok).toBe(true);
    expect((await emitWithAck(c, "session:create", { experience: linearFixture })).ok).toBe(true);
    const third = await emitWithAck(c, "session:create", { experience: linearFixture });
    expect(third).toMatchObject({ ok: false, error: { code: "capacity" } });
  });

  it("graceMs outside 1000-60000 is rejected; inside is accepted", async () => {
    const hh = await start();
    const c = await hh.connectClient();
    for (const graceMs of [999, 60_001, 1500.5]) {
      const res = await emitWithAck(c, "session:create", { experience: linearFixture, graceMs });
      expect(res).toMatchObject({ ok: false, error: { code: "invalidCommand" } });
    }
    for (const graceMs of [1000, 60_000]) {
      expect((await emitWithAck(c, "session:create", { experience: linearFixture, graceMs })).ok).toBe(true);
    }
  });

  it("a dangling reference gives invalidExperience with issues", async () => {
    const hh = await start();
    const c = await hh.connectClient();
    const bad: Experience = {
      ...linearFixture,
      nodes: linearFixture.nodes.map((nd) =>
        nd.id === "node-intro" ? { ...nd, edges: [{ trigger: { type: "interaction", kind: "greet" }, targetNodeId: "node-missing" }] } : nd,
      ),
    };
    const res = await emitWithAck(c, "session:create", { experience: bad });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.code).toBe("invalidExperience");
    expect(res.error.issues?.length ?? 0).toBeGreaterThan(0);
    expect(res.error.issues?.join("\n")).toContain("node-missing");
  });

  it("an oversized experience gives payloadTooLarge", async () => {
    const hh = await start();
    const c = await hh.connectClient();
    const big: Experience = { ...linearFixture, synopsis: "x".repeat(270_000) };
    const res = await emitWithAck(c, "session:create", { experience: big }, 5000);
    expect(res).toMatchObject({ ok: false, error: { code: "payloadTooLarge" } });
  });
});

describe("socket identity", () => {
  it("a bound socket cannot bind a second identity", async () => {
    const hh = await start();
    const host = await hh.createHost();
    const other = await hh.createHost();
    const v = await hh.joinVessel(host);
    const vesselAgain = await emitWithAck(v.client, "session:join", { sessionId: host.sessionId, joinToken: host.joinToken });
    expect(vesselAgain).toMatchObject({ ok: false, error: { code: "forbidden" } });
    const vesselElsewhere = await emitWithAck(v.client, "session:join", { sessionId: other.sessionId, joinToken: other.joinToken });
    expect(vesselElsewhere).toMatchObject({ ok: false, error: { code: "forbidden" } });
    // Only one vessel exists: the refused join registered nothing.
    expect(hh.realtime.store.getRecord(host.sessionId)!.state.vessels).toHaveLength(1);
    // Host socket is also bound once: joining as a vessel is refused.
    const hostJoin = await emitWithAck(host.client, "session:join", { sessionId: host.sessionId, joinToken: host.joinToken });
    expect(hostJoin).toMatchObject({ ok: false, error: { code: "forbidden" } });
  });

  it("host and vessel sockets in one process are independent identities", async () => {
    const hh = await start();
    const host = await hh.createHost();
    const v = await hh.joinVessel(host);
    expect(v.client.socket.id).not.toBe(host.client.socket.id);
    const rec = hh.realtime.store.getRecord(host.sessionId)!;
    expect(rec.hostSocketId).toBe(host.client.socket.id);
    expect(rec.vesselSocketIds.get(v.vesselId)).toBe(v.client.socket.id);
    // The vessel cannot act as host; the host can.
    expect(await emitWithAck(v.client, "command", { type: "start", commandId: cid() })).toMatchObject({ ok: false, error: { code: "forbidden" } });
    expect(await emitWithAck(host.client, "command", { type: "assignRole", commandId: cid(), vesselId: v.vesselId, role: "portrait" })).toMatchObject({ ok: true });
    // Dropping the vessel leaves the host attached.
    v.client.socket.close();
    await v.client.waitForDisconnect();
    expect(host.client.socket.connected).toBe(true);
    expect(hh.realtime.store.getRecord(host.sessionId)!.hostSocketId).toBe(host.client.socket.id);
  });
});

describe("what vessels may see", () => {
  it("vessel snapshots never contain tokens, credentials or puzzle answers", async () => {
    const hh = await start();
    const host = await hh.createHost();
    const a = await hh.joinVessel(host);
    const b = await hh.joinVessel(host);
    await emitWithAck(host.client, "command", { type: "assignRole", commandId: cid(), vesselId: a.vesselId, role: "portrait" });
    await emitWithAck(host.client, "command", { type: "start", commandId: cid() });
    // Advance to the riddle node so the puzzle is active.
    await emitWithAck(a.client, "command", { type: "interact", commandId: cid(), kind: "greet" });
    await a.client.waitForSnapshot(5);
    await b.client.waitForSnapshot(5);
    const everything = JSON.stringify([a.snapshot, b.snapshot, ...a.client.snapshots, ...b.client.snapshots, ...a.client.events, ...b.client.events]);
    expect(everything).toContain("What has keys but opens no doors?"); // puzzle was really active
    for (const secret of [host.joinToken, host.hostCredential, a.reconnectCredential, b.reconnectCredential, "acceptedAnswers", "piano"]) {
      expect(everything).not.toContain(secret);
    }
    // And each vessel's own credential is absent from the snapshot even for its owner.
    expect(JSON.stringify(a.client.snapshots)).not.toContain(b.reconnectCredential);
  });

  it("a Friendly vessel never gets the haunted-only line; a Haunted vessel does, in one session", async () => {
    const hh = await start();
    const host = await hh.createHost(linearFixture, { intensity: "friendly" });
    const friendly = await hh.joinVessel(host);
    const haunted = await hh.joinVessel(host);
    const pref = await emitWithAck(haunted.client, "command", { type: "setPreferences", commandId: cid(), preferences: { intensityOverride: "haunted" } });
    expect(pref.ok).toBe(true);
    await emitWithAck(host.client, "command", { type: "assignRole", commandId: cid(), vesselId: friendly.vesselId, role: "portrait" });
    const started = await emitWithAck(host.client, "command", { type: "start", commandId: cid() });
    expect(started.ok).toBe(true);
    await friendly.client.waitForSnapshot(5);
    await haunted.client.waitForSnapshot(5);
    const said = (c: typeof friendly.client) => c.events.filter((e) => e.type === "said");
    expect(said(friendly.client).length).toBeGreaterThan(0);
    expect(said(haunted.client).length).toBeGreaterThan(0);
    const fText = JSON.stringify(said(friendly.client));
    const hText = JSON.stringify(said(haunted.client));
    expect(hText).toContain("Who disturbs the dust?");
    expect(fText).not.toContain("Who disturbs the dust?");
    expect(fText).toContain("Hello");
    expect(hText).not.toContain("Hello,");
  });
});

describe("expiry and shutdown", () => {
  it("session:expired is delivered over the wire, then sockets are disconnected", async () => {
    const hh = await start({ idleMs: 10_000, sweepIntervalMs: 1000 });
    const host = await hh.createHost();
    const v = await hh.joinVessel(host);
    const gone = Promise.all([host.client.waitForDisconnect(), v.client.waitForDisconnect()]);
    hh.clock.advance(11_000);
    await gone;
    expect(host.client.expired).toEqual([{ sessionId: host.sessionId }]);
    expect(v.client.expired).toEqual([{ sessionId: host.sessionId }]);
    expect(hh.realtime.store.getRecord(host.sessionId)).toBeUndefined();
  });

  it("realtime.close() is idempotent", async () => {
    const hh = await start();
    const host = await hh.createHost();
    const first = hh.realtime.close();
    const second = hh.realtime.close();
    expect(second).toBe(first);
    await first;
    await hh.realtime.close();
    await host.client.waitForDisconnect();
  });
});
