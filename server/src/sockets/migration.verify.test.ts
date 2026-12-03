import { afterEach, describe, expect, it } from "vitest";
import type { DomainEvent } from "@poltergeist/shared";
import type { Harness, HostSession, JoinedVessel, TestClient } from "./testHarness.ts";
import { emitWithAck, startHarness } from "./testHarness.ts";

// Gateway verification for Requirement 13 (13.1, 13.2, 13.3, 13.4, 13.5, 13.7) over real sockets.

let h: Harness | undefined;
let n = 0;
const cid = () => `mig-${String(++n).padStart(6, "0")}`;

afterEach(async () => {
  await h?.closeAll();
  h = undefined;
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(pred: () => boolean, what: string, timeoutMs = 2000): Promise<void> {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > timeoutMs) throw new Error(`Timed out waiting for: ${what}`);
    await sleep(5);
  }
}

const cmd = (c: TestClient, body: Record<string, unknown>) => emitWithAck(c, "command", { commandId: cid(), ...body });
const rec = (host: HostSession) => h!.realtime.store.getRecord(host.sessionId)!;
const last = (c: TestClient) => c.snapshots[c.snapshots.length - 1]!;
const migrated = (c: TestClient) => c.events.filter((e): e is Extract<DomainEvent, { type: "spiritMigrated" }> => e.type === "spiritMigrated");

type Role = "portrait" | "detector" | "radio" | null;

async function setup(roles: Role[], start = true) {
  h = await startHarness();
  const host = await h.createHost();
  const vessels: JoinedVessel[] = [];
  for (const role of roles) {
    const v = await h.joinVessel(host);
    vessels.push(v);
    if (role) expect(await cmd(host.client, { type: "assignRole", vesselId: v.vesselId, role })).toMatchObject({ ok: true });
  }
  if (start) expect(await cmd(host.client, { type: "start" })).toMatchObject({ ok: true });
  const everyone = [host.client, ...vessels.map((v) => v.client)];
  await settle(host, everyone);
  return { host, vessels, everyone };
}

/** Wait until every client has received the server's current revision. */
async function settle(host: HostSession, clients: TestClient[]) {
  await until(() => clients.every((c) => c.socket.disconnected || (c.snapshots.length > 0 && last(c).view.revision === rec(host).state.revision)), "clients caught up");
}

const counts = (clients: TestClient[]) => clients.map((c) => [c.snapshots.length, c.events.length]);

describe("host migrate (13.1, 13.7)", () => {
  it("is atomic: one revision bump, one snapshot per recipient, event revision equals snapshot revision", async () => {
    const { host, vessels, everyone } = await setup(["portrait", "detector", "detector"]);
    const [a, b] = vessels as [JoinedVessel, JoinedVessel, JoinedVessel];
    const revBefore = rec(host).state.revision;
    const snapsBefore = everyone.map((c) => c.snapshots.length);
    const eventsBefore = everyone.map((c) => migrated(c).length);
    expect(rec(host).state.spirit.activeVesselId).toBe(a.vesselId);

    const ack = await cmd(host.client, { type: "migrate", targetVesselId: b.vesselId });
    expect(ack).toMatchObject({ ok: true, revision: revBefore + 1 });
    await settle(host, everyone);

    everyone.forEach((c, i) => {
      // exactly one new snapshot, at revBefore + 1, already pointing at B
      expect(c.snapshots.length).toBe(snapsBefore[i]! + 1);
      const snap = last(c);
      expect(snap.view.revision).toBe(revBefore + 1);
      expect(snap.view.spirit.activeVesselId).toBe(b.vesselId);
      // exactly one spiritMigrated, stamped with the snapshot revision
      const ev = migrated(c);
      expect(ev.length).toBe(eventsBefore[i]! + 1);
      expect(ev[ev.length - 1]).toMatchObject({ fromVesselId: a.vesselId, toVesselId: b.vesselId, revision: snap.view.revision });
    });
    expect(rec(host).state.revision).toBe(revBefore + 1);
  });

  it("delivers the snapshot before the event for each recipient, within 200 ms", async () => {
    const { host, vessels, everyone } = await setup(["portrait", "detector"]);
    const b = vessels[1]!;
    const order: string[] = [];
    const watched = vessels[0]!.client;
    watched.socket.on("snapshot", (s) => order.push(`snapshot:${s.view.revision}`));
    watched.socket.on("event", (e) => order.push(`${e.type}:${e.revision}`));
    const t0 = performance.now();
    await cmd(host.client, { type: "migrate", targetVesselId: b.vesselId });
    await until(() => everyone.every((c) => last(c).view.spirit.activeVesselId === b.vesselId), "all see B");
    expect(performance.now() - t0).toBeLessThan(200);
    const rev = rec(host).state.revision;
    expect(order.indexOf(`snapshot:${rev}`)).toBeGreaterThanOrEqual(0);
    expect(order.indexOf(`snapshot:${rev}`)).toBeLessThan(order.indexOf(`spiritMigrated:${rev}`));
  });
});

describe("migrate rejections broadcast nothing (13.2, 13.3)", () => {
  async function expectRejected(host: HostSession, everyone: TestClient[], body: Record<string, unknown>, code: string) {
    await settle(host, everyone);
    const rev = rec(host).state.revision;
    const before = counts(everyone);
    const ack = await cmd(host.client, body);
    expect(ack).toMatchObject({ ok: false, error: { code } });
    await sleep(60);
    expect(rec(host).state.revision).toBe(rev);
    expect(counts(everyone)).toEqual(before);
  }

  it("rejects unknown, self, incompatible, disconnected and severed targets with invalidTarget", async () => {
    // attic is compatible with portrait + detector; radio and role-less vessels are not compatible.
    const { host, vessels, everyone } = await setup(["portrait", "detector", "radio", null, "detector", "detector"]);
    const [a, , radio, noRole, gone, severed] = vessels as JoinedVessel[] as [JoinedVessel, JoinedVessel, JoinedVessel, JoinedVessel, JoinedVessel, JoinedVessel];

    await expectRejected(host, everyone, { type: "migrate", targetVesselId: "no-such-vessel" }, "invalidTarget");
    await expectRejected(host, everyone, { type: "migrate", targetVesselId: a.vesselId }, "invalidTarget");
    await expectRejected(host, everyone, { type: "migrate", targetVesselId: radio.vesselId }, "invalidTarget");
    await expectRejected(host, everyone, { type: "migrate", targetVesselId: noRole.vesselId }, "invalidTarget");

    gone.client.socket.disconnect();
    await until(() => !rec(host).state.vessels.find((v) => v.vesselId === gone.vesselId)!.connected, "vessel disconnected");
    const live = everyone.filter((c) => c !== gone.client);
    await settle(host, live);
    await expectRejected(host, live, { type: "migrate", targetVesselId: gone.vesselId }, "invalidTarget");

    expect(await cmd(host.client, { type: "severVessel", vesselId: severed.vesselId })).toMatchObject({ ok: true });
    await severed.client.waitForDisconnect();
    const live2 = live.filter((c) => c !== severed.client);
    await settle(host, live2);
    await expectRejected(host, live2, { type: "migrate", targetVesselId: severed.vesselId }, "invalidTarget");
  });

  it("rejects migrate with invalidPhase in the lobby and while paused", async () => {
    const { host, vessels, everyone } = await setup(["portrait", "detector"], false);
    const b = vessels[1]!;
    await expectRejected(host, everyone, { type: "migrate", targetVesselId: b.vesselId }, "invalidPhase");
    expect(await cmd(host.client, { type: "start" })).toMatchObject({ ok: true });
    expect(await cmd(host.client, { type: "pause" })).toMatchObject({ ok: true });
    await expectRejected(host, everyone, { type: "migrate", targetVesselId: b.vesselId }, "invalidPhase");
  });

  it("forbids a participant from sending migrate and broadcasts nothing", async () => {
    const { host, vessels, everyone } = await setup(["portrait", "detector"]);
    const [a, b] = vessels as [JoinedVessel, JoinedVessel];
    const rev = rec(host).state.revision;
    const before = counts(everyone);
    for (const sender of [a, b]) {
      expect(await cmd(sender.client, { type: "migrate", targetVesselId: b.vesselId })).toMatchObject({ ok: false, error: { code: "forbidden" } });
    }
    await sleep(60);
    expect(rec(host).state.revision).toBe(rev);
    expect(counts(everyone)).toEqual(before);
  });
});

describe("story-triggered migrateToRole (13.4, 13.5)", () => {
  /** Drive linearFixture: greet -> riddle solved by the portrait vessel -> cellar (migrateToRole detector). */
  async function playToCellar(host: HostSession, portrait: JoinedVessel) {
    expect(await cmd(portrait.client, { type: "interact", kind: "greet" })).toMatchObject({ ok: true });
    const riddle = rec(host).state.spirit.currentNodeId;
    expect(riddle).toBe("node-riddle");
    return cmd(portrait.client, { type: "submitPuzzle", puzzleId: "puzzle-riddle", answer: "piano" });
  }

  it("moves the ghost to the detector in one revision, with the event stamped like the snapshot", async () => {
    const { host, vessels, everyone } = await setup(["portrait", "detector"]);
    const [a, b] = vessels as [JoinedVessel, JoinedVessel];
    const ack = await playToCellar(host, a);
    expect(ack).toMatchObject({ ok: true });
    await settle(host, everyone);
    expect(rec(host).state.spirit.currentNodeId).toBe("node-cellar");
    for (const c of everyone) {
      expect(last(c).view.spirit.activeVesselId).toBe(b.vesselId);
      const ev = migrated(c).pop()!;
      expect(ev).toMatchObject({ fromVesselId: a.vesselId, toVesselId: b.vesselId });
      // the migration came from the same accepted command as the last snapshot
      expect(ev.revision).toBe(last(c).view.revision);
      expect(ack.ok && ack.revision).toBe(ev.revision);
    }
  });

  it("emits migrationSkipped when no vessel has the role (scene change itself moves the ghost to the only compatible vessel)", async () => {
    const { host, vessels, everyone } = await setup(["portrait", "radio"]);
    const [a, radio] = vessels as [JoinedVessel, JoinedVessel];
    const ack = await playToCellar(host, a);
    expect(ack).toMatchObject({ ok: true });
    await settle(host, everyone);
    for (const c of everyone) {
      // The portrait vessel is not compatible with the cellar, so the engine's scene move lands on the radio
      // vessel; migrateToRole(detector) then has no target and the ghost stays there.
      expect(last(c).view.spirit.activeVesselId).toBe(radio.vesselId);
      expect(migrated(c).filter((e) => e.fromVesselId !== null)).toHaveLength(1);
      const skipped = c.events.filter((e) => e.type === "migrationSkipped");
      expect(skipped).toHaveLength(1);
      expect(skipped[0]!.revision).toBe(last(c).view.revision);
    }
  });
});

describe("recipients and projections", () => {
  it("delivers spiritMigrated to every client of the session and none of another session", async () => {
    const { host, vessels, everyone } = await setup(["portrait", "detector", null]);
    const otherHost = await h!.createHost();
    const otherVessel = await h!.joinVessel(otherHost);
    const outsiders = [otherHost.client, otherVessel.client];
    await sleep(30);
    const outsideBefore = counts(outsiders);

    await cmd(host.client, { type: "migrate", targetVesselId: vessels[1]!.vesselId });
    await settle(host, everyone);
    await sleep(60);

    for (const c of everyone) expect(migrated(c).filter((e) => e.fromVesselId !== null)).toHaveLength(1);
    expect(counts(outsiders)).toEqual(outsideBefore);
    for (const c of outsiders) expect(migrated(c)).toHaveLength(0);
  });

  it("projects each snapshot for its own recipient and never leaks the join token to vessels", async () => {
    const { host, vessels, everyone } = await setup(["portrait", "detector"]);
    await cmd(host.client, { type: "migrate", targetVesselId: vessels[1]!.vesselId });
    await settle(host, everyone);

    for (const s of host.client.snapshots) {
      expect(s.for).toBe("host");
    }
    expect(last(host.client).view).toHaveProperty("joinToken", host.joinToken);

    for (const v of vessels) {
      for (const s of [...v.client.snapshots, v.snapshot]) {
        expect(s.for).toBe("vessel");
        expect(JSON.stringify(s)).not.toContain(host.joinToken);
        expect(JSON.stringify(s)).not.toContain(host.hostCredential);
        expect(s.view).not.toHaveProperty("joinToken");
      }
      expect(JSON.stringify(v.client.events)).not.toContain(host.joinToken);
      // each vessel's view identifies itself
      expect(last(v.client).view).toMatchObject({ selfVesselId: v.vesselId });
    }
  });
});
