import { afterEach, describe, expect, it } from "vitest";
import fc from "fast-check";
import { snapshotGuard } from "@poltergeist/shared";
import type { AttachAck, Experience, JoinAck, Snapshot } from "@poltergeist/shared";
import { branchingFixture, linearFixture } from "../../../shared/src/__fixtures__/experiences.ts";
import { DEFAULT_PING_INTERVAL_MS, DEFAULT_PING_TIMEOUT_MS, heartbeatConfig } from "./heartbeat.ts";
import type { Harness, TestClient } from "./testHarness.ts";
import { emitWithAck, startHarness } from "./testHarness.ts";

// Final verification (tasks 13.1, 13.2, 15.1 and gaps found in 11.5, 12.2, 12.3): real Socket.IO
// clients through the existing harness. Everything a client receives is captured raw (onAny plus acks).

const NOT_AUTH = { ok: false, error: { code: "notAuthorized", message: "Not authorized" } };

const harnesses: Harness[] = [];
afterEach(async () => {
  for (const h of harnesses.splice(0)) await h.closeAll();
});
const start = async (opts: Parameters<typeof startHarness>[0] = {}): Promise<Harness> => {
  const h = await startHarness(opts);
  harnesses.push(h);
  return h;
};

async function until(pred: () => boolean, what: string, timeoutMs = 3000): Promise<void> {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > timeoutMs) throw new Error(`Timed out waiting for: ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

// ---- capture ---------------------------------------------------------------------------------

interface Seen {
  readonly via: "push" | "ack";
  readonly name: string;
  readonly data: unknown;
}
const captured = new WeakMap<TestClient, Seen[]>();
const seenOf = (c: TestClient): Seen[] => captured.get(c)!;
const pushed = (c: TestClient): Seen[] => seenOf(c).filter((s) => s.via === "push");

async function tap(h: Harness): Promise<TestClient> {
  const c = await h.connectClient();
  const seen: Seen[] = [];
  captured.set(c, seen);
  c.socket.onAny((name: string, ...args: unknown[]) => seen.push({ via: "push", name, data: args[0] }));
  return c;
}
const ack = <T>(c: TestClient, name: string, value: T): T => {
  seenOf(c).push({ via: "ack", name, data: value });
  return value;
};

let n = 0;
const cid = () => `fin-${String(++n).padStart(6, "0")}`;

interface Host {
  client: TestClient;
  sessionId: string;
  joinToken: string;
  hostCredential: string;
}
interface Vessel {
  client: TestClient;
  vesselId: string;
  credential: string;
  virtual: boolean;
}

async function newHost(h: Harness, experience: Experience, graceMs = 3000): Promise<Host> {
  const client = await tap(h);
  const created = ack(client, "session:create", await emitWithAck(client, "session:create", { experience, graceMs }));
  if (!created.ok) throw new Error(`create refused: ${created.error.code}`);
  const attached = ack(
    client,
    "session:hostAttach",
    await emitWithAck(client, "session:hostAttach", { sessionId: created.sessionId, hostCredential: created.hostCredential }),
  );
  if (!attached.ok) throw new Error("hostAttach refused");
  return { client, sessionId: created.sessionId, joinToken: created.joinToken, hostCredential: created.hostCredential };
}

async function newVessel(h: Harness, host: Host, virtual: boolean): Promise<Vessel> {
  const client = await tap(h);
  const joined: JoinAck = ack(
    client,
    "session:join",
    await emitWithAck(client, "session:join", {
      sessionId: host.sessionId,
      joinToken: host.joinToken,
      ...(virtual ? { virtual: true } : {}),
    }),
  );
  if (!joined.ok) throw new Error(`join refused: ${joined.error.code}`);
  return { client, vesselId: joined.vesselId, credential: joined.reconnectCredential, virtual };
}

async function rejoin(h: Harness, host: Host, v: Vessel): Promise<{ client: TestClient; res: AttachAck }> {
  const client = await tap(h);
  const res = ack(
    client,
    "session:rejoin",
    await emitWithAck(client, "session:rejoin", { sessionId: host.sessionId, vesselId: v.vesselId, reconnectCredential: v.credential }),
  );
  return { client, res };
}

const cmd = async (c: TestClient, body: Record<string, unknown>) => ack(c, "command", await emitWithAck(c, "command", { commandId: cid(), ...body }));
const mustOk = async (c: TestClient, body: Record<string, unknown>) => {
  const r = await cmd(c, body);
  expect(r, JSON.stringify(body)).toMatchObject({ ok: true });
  return r;
};

const record = (h: Harness, host: Host) => h.realtime.store.getRecord(host.sessionId)!;
const vstate = (h: Harness, host: Host, v: Vessel) => record(h, host).state.vessels.find((x) => x.vesselId === v.vesselId)!;
const hostCaughtUp = (h: Harness, host: Host) =>
  until(() => host.client.snapshots[host.client.snapshots.length - 1]?.view.revision === record(h, host).state.revision, "host caught up");
const lastHost = (host: Host): Snapshot => host.client.snapshots[host.client.snapshots.length - 1]!;
const hostView = (host: Host) => {
  const s = lastHost(host);
  if (s.for !== "host") throw new Error("expected host snapshot");
  return s.view;
};
const json = (x: unknown) => JSON.stringify(x);

// ---- 13.1 / 13.2: virtual vessels share the real path -----------------------------------------

describe("virtual vessels on the shared path (13.1, 13.2)", () => {
  it("(a) host + real portrait + virtual detector + virtual radio play the linear fixture, with a virtual vessel lost, recovered, severed and restored", async () => {
    const h = await start();
    const host = await newHost(h, linearFixture);
    const portrait = await newVessel(h, host, false);
    const detector = await newVessel(h, host, true);
    const radio = await newVessel(h, host, true);
    await mustOk(host.client, { type: "assignRole", vesselId: portrait.vesselId, role: "portrait" });
    await mustOk(host.client, { type: "assignRole", vesselId: detector.vesselId, role: "detector" });
    await mustOk(host.client, { type: "assignRole", vesselId: radio.vesselId, role: "radio" });
    await mustOk(host.client, { type: "start" });
    await hostCaughtUp(h, host);

    // The virtual flag is the only difference, and it is projected like any other public field.
    const flags = hostView(host).vessels.map((p) => [p.vesselId, p.virtual, p.connected, p.role]);
    expect(flags).toEqual([
      [portrait.vesselId, false, true, "portrait"],
      [detector.vesselId, true, true, "detector"],
      [radio.vesselId, true, true, "radio"],
    ]);

    // Real portrait solves the attic; the cellar migrates the ghost to the virtual detector.
    await mustOk(portrait.client, { type: "interact", kind: "greet" });
    await mustOk(portrait.client, { type: "submitPuzzle", puzzleId: "puzzle-riddle", answer: "piano" });
    await hostCaughtUp(h, host);
    expect(record(h, host).state.spirit.currentNodeId).toBe("node-cellar");
    expect(record(h, host).state.spirit.activeVesselId).toBe(detector.vesselId);

    // The virtual detector drops (deliberate close); after grace the ghost recovers to the virtual radio.
    detector.client.socket.disconnect();
    await until(() => !vstate(h, host, detector).connected, "virtual detector lost");
    expect(record(h, host).state.spirit.lifecycle).toBe("recovering");
    h.clock.advance(3000);
    await until(() => record(h, host).state.spirit.activeVesselId === radio.vesselId, "recovery to virtual radio");

    // Rejoin by credential: same vesselId, still virtual, ghost stays where recovery put it.
    const back = await rejoin(h, host, detector);
    expect(back.res.ok).toBe(true);
    if (!back.res.ok || back.res.snapshot.for !== "vessel") throw new Error("rejoin failed");
    expect(back.res.snapshot.view.selfVesselId).toBe(detector.vesselId);
    expect(back.res.snapshot.view.vessels.find((p) => p.vesselId === detector.vesselId)?.virtual).toBe(true);
    expect(record(h, host).state.spirit.activeVesselId).toBe(radio.vesselId);

    // Sever then restore a virtual vessel exactly like a real one.
    const gone = back.client.waitForDisconnect();
    await mustOk(host.client, { type: "severVessel", vesselId: detector.vesselId });
    await gone;
    expect(back.client.severed).toEqual([{ sessionId: host.sessionId, vesselId: detector.vesselId }]);
    const refused = await rejoin(h, host, detector);
    expect(refused.res).toMatchObject({ ok: false, error: { code: "vesselSevered" } });
    await mustOk(host.client, { type: "restoreVessel", vesselId: detector.vesselId });
    const again = await rejoin(h, host, detector);
    expect(again.res.ok).toBe(true);
    expect(record(h, host).state.spirit.activeVesselId).toBe(radio.vesselId);

    // Finish through the recovered virtual radio.
    await mustOk(radio.client, { type: "interact", kind: "listen" });
    await hostCaughtUp(h, host);
    expect(record(h, host).state.phase).toBe("ended");
    expect(record(h, host).state.vessels.filter((v) => v.virtual).map((v) => v.vesselId).sort()).toEqual([detector.vesselId, radio.vesselId].sort());
  });

  it("(a2) a virtual-only session: role assignment, migration between virtual vessels, and disconnect/recovery between them", async () => {
    const h = await start();
    const host = await newHost(h, linearFixture);
    const v = [await newVessel(h, host, true), await newVessel(h, host, true), await newVessel(h, host, true)] as [Vessel, Vessel, Vessel];
    await mustOk(host.client, { type: "assignRole", vesselId: v[0].vesselId, role: "portrait" });
    await mustOk(host.client, { type: "assignRole", vesselId: v[1].vesselId, role: "detector" });
    await mustOk(host.client, { type: "assignRole", vesselId: v[2].vesselId, role: "detector" });
    await mustOk(host.client, { type: "start" });
    await hostCaughtUp(h, host);
    const ghost = () => record(h, host).state.spirit.activeVesselId;
    expect(ghost()).toBe(v[0].vesselId);
    await mustOk(host.client, { type: "migrate", targetVesselId: v[1].vesselId });
    expect(ghost()).toBe(v[1].vesselId);
    await mustOk(host.client, { type: "migrate", targetVesselId: v[2].vesselId });
    expect(ghost()).toBe(v[2].vesselId);
    v[2].client.socket.disconnect();
    await until(() => !vstate(h, host, v[2]).connected, "v2 lost");
    h.clock.advance(3000);
    await until(() => ghost() !== v[2].vesselId, "recovered off the lost vessel");
    expect([v[0].vesselId, v[1].vesselId]).toContain(ghost());
    expect((await rejoin(h, host, v[2])).res.ok).toBe(true);
    expect(record(h, host).state.vessels.every((x) => x.virtual && x.connected)).toBe(true);
  });
});

// ---- missing roles over sockets ------------------------------------------------------------------

/** Branching hall where the "knock" ritual only counts from a portrait vessel. */
const ritual: Experience = {
  ...branchingFixture,
  nodes: branchingFixture.nodes.map((nd) =>
    nd.id === "node-hall"
      ? {
          ...nd,
          edges: nd.edges.map((e) =>
            e.trigger.type === "interaction" && e.trigger.kind === "knock" ? { ...e, trigger: { ...e.trigger, role: "portrait" as const } } : e,
          ),
        }
      : nd,
  ),
};

describe("missing roles over sockets", () => {
  it("(b) losing the only portrait lists it for the host only; the ritual cannot proceed until the host reassigns a live vessel", async () => {
    const h = await start();
    const host = await newHost(h, ritual);
    const p = await newVessel(h, host, false);
    const r = await newVessel(h, host, false);
    const r2 = await newVessel(h, host, true);
    await mustOk(host.client, { type: "assignRole", vesselId: p.vesselId, role: "portrait" });
    await mustOk(host.client, { type: "assignRole", vesselId: r.vesselId, role: "radio" });
    await mustOk(host.client, { type: "assignRole", vesselId: r2.vesselId, role: "radio" });
    await mustOk(host.client, { type: "start" });
    await hostCaughtUp(h, host);
    expect(hostView(host).missingRoles).toEqual([]);

    p.client.socket.disconnect();
    await until(() => hostView(host).missingRoles.length > 0, "host sees missing portrait");
    expect(hostView(host).missingRoles).toEqual([{ role: "portrait", reason: "interaction" }]);

    // A radio knock is accepted by the reducer but does not satisfy the portrait-only edge.
    await cmd(r.client, { type: "interact", kind: "knock" });
    await hostCaughtUp(h, host);
    expect(record(h, host).state.spirit.currentNodeId).toBe("node-hall");
    expect(hostView(host).missingRoles).toEqual([{ role: "portrait", reason: "interaction" }]);

    await mustOk(host.client, { type: "assignRole", vesselId: r2.vesselId, role: "portrait" });
    await hostCaughtUp(h, host);
    expect(hostView(host).missingRoles).toEqual([]);
    await mustOk(r2.client, { type: "interact", kind: "knock" });
    await hostCaughtUp(h, host);
    expect(record(h, host).state.spirit.currentNodeId).toBe("node-study");

    // Vessels never receive the host-only list, in snapshots, acks or events.
    for (const v of [r, r2]) {
      expect(json(seenOf(v.client))).not.toContain("missingRoles");
      for (const s of v.client.snapshots) expect(s.for).toBe("vessel");
    }
    expect(host.client.snapshots.some((s) => s.for === "host" && "missingRoles" in s.view)).toBe(true);
  });
});

// ---- snapshot privacy over a full scripted play --------------------------------------------------

describe("snapshot privacy (c)", () => {
  it("no credential, token, accepted answer or undiscovered clue reaches the wrong client across a full play", async () => {
    const h = await start();
    const host = await newHost(h, linearFixture);
    const p = await newVessel(h, host, false);
    const d = await newVessel(h, host, true);
    const r = await newVessel(h, host, true);
    await mustOk(host.client, { type: "assignRole", vesselId: p.vesselId, role: "portrait" });
    await mustOk(host.client, { type: "assignRole", vesselId: d.vesselId, role: "detector" });
    await mustOk(host.client, { type: "assignRole", vesselId: r.vesselId, role: "radio" });
    await mustOk(p.client, { type: "setNickname", nickname: "Ash" });
    await mustOk(host.client, { type: "start" });
    await mustOk(p.client, { type: "interact", kind: "greet" });
    await cmd(p.client, { type: "submitPuzzle", puzzleId: "puzzle-riddle", answer: "organ" }); // wrong answer: no solve
    expect(record(h, host).state.solvedPuzzleIds).toEqual([]);
    await mustOk(p.client, { type: "submitPuzzle", puzzleId: "puzzle-riddle", answer: "piano" });
    await hostCaughtUp(h, host);
    d.client.socket.disconnect();
    await until(() => !vstate(h, host, d).connected, "detector lost");
    h.clock.advance(3000);
    await until(() => record(h, host).state.spirit.activeVesselId === r.vesselId, "recovered to radio");
    const back = await rejoin(h, host, d);
    expect(back.res.ok).toBe(true);
    const gone = back.client.waitForDisconnect();
    await mustOk(host.client, { type: "severVessel", vesselId: d.vesselId });
    await gone;
    await mustOk(host.client, { type: "restoreVessel", vesselId: d.vesselId });
    const back2 = await rejoin(h, host, d);
    expect(back2.res.ok).toBe(true);
    await mustOk(r.client, { type: "interact", kind: "listen" });
    await hostCaughtUp(h, host);
    expect(record(h, host).state.phase).toBe("ended");

    const vessels = [p, d, r];
    const vesselClients: Array<{ vessel: Vessel; client: TestClient }> = [
      { vessel: p, client: p.client },
      { vessel: d, client: d.client },
      { vessel: r, client: r.client },
      { vessel: d, client: back.client },
      { vessel: d, client: back2.client },
    ];
    const allCreds = vessels.map((v) => v.credential);

    // Vessels: nothing but their own credential, and that only inside an ack. Never host secrets.
    for (const { vessel, client } of vesselClients) {
      for (const s of seenOf(client)) {
        const text = json(s.data);
        expect(text, `${s.via}:${s.name}`).not.toContain(host.hostCredential);
        expect(text, `${s.via}:${s.name}`).not.toContain(host.joinToken);
        for (const other of vessels) {
          if (other === vessel) continue;
          expect(text, `${s.via}:${s.name}`).not.toContain(other.credential);
        }
        if (s.via === "push") expect(text, `push:${s.name}`).not.toContain(vessel.credential);
        if (s.via === "ack" && s.name !== "session:join") expect(text).not.toContain(vessel.credential);
      }
    }
    // The host: its own join token is expected, but no reconnect credential ever.
    for (const s of seenOf(host.client)) {
      for (const c of allCreds) expect(json(s.data), `host ${s.via}:${s.name}`).not.toContain(c);
      if (s.via === "push") expect(json(s.data)).not.toContain(host.hostCredential);
    }
    // Credentials are issued once, in each vessel's own join ack.
    for (const v of vessels) {
      const acks = seenOf(v.client).filter((s) => s.via === "ack" && json(s.data).includes(v.credential));
      expect(acks.map((s) => s.name)).toEqual(["session:join"]);
    }

    // No acceptedAnswers: not the key, not the unsubmitted alternative.
    const everyClient = [host.client, ...vesselClients.map((x) => x.client)];
    for (const c of everyClient) {
      const text = json(seenOf(c));
      expect(text).not.toContain("acceptedAnswers");
      expect(text).not.toContain("a piano");
      expect(text).not.toMatch(/"experience"\s*:/);
      expect(text).not.toContain("pendingRecovery");
    }

    // Undiscovered clue: nothing mentions it until the revision that unlocked it.
    const unlockRev = Math.min(...host.client.snapshots.filter((s) => s.view.clues.length > 0).map((s) => s.view.revision));
    expect(Number.isFinite(unlockRev)).toBe(true);
    const clueBody = "brass key";
    for (const c of everyClient) {
      for (const s of pushed(c)) {
        const d0 = s.data as { view?: { revision: number }; revision?: number } | undefined;
        const rev = s.name === "snapshot" ? d0?.view?.revision : s.name === "event" ? d0?.revision : undefined;
        if (rev === undefined) continue;
        const early = s.name === "snapshot" ? rev < unlockRev : rev < unlockRev;
        if (!early) continue;
        const text = json(s.data);
        expect(text, `${s.name}@${rev}`).not.toContain("clue-key");
        expect(text, `${s.name}@${rev}`).not.toContain(clueBody);
      }
      // join/rejoin acks carry snapshots too.
      for (const s of seenOf(c).filter((x) => x.via === "ack")) {
        const snap = (s.data as { snapshot?: Snapshot }).snapshot;
        if (snap && snap.view.revision < unlockRev) expect(json(snap)).not.toContain("clue-key");
      }
    }
    // After unlock the host and vessels do see the clue (the check above is not vacuous).
    expect(hostView(host).clues.map((x) => x.id)).toEqual(["clue-key"]);
    // Vessel snapshots never carry host-only fields.
    for (const { client } of vesselClients) {
      for (const s of client.snapshots) {
        expect(s.for).toBe("vessel");
        expect(Object.keys(s.view)).not.toContain("joinToken");
        expect(Object.keys(s.view)).not.toContain("missingRoles");
      }
    }
  });
});

// ---- session isolation under interleaved play ---------------------------------------------------

describe("session isolation (d, 15.1)", () => {
  it("two sessions on one server with interleaved scripted play never cross-deliver and keep independent revisions", async () => {
    const h = await start();
    const hostA = await newHost(h, linearFixture);
    const hostB = await newHost(h, branchingFixture);
    const a1 = await newVessel(h, hostA, false);
    const b1 = await newVessel(h, hostB, false);
    const a2 = await newVessel(h, hostA, true);
    const b2 = await newVessel(h, hostB, true);
    await Promise.all([
      mustOk(hostA.client, { type: "assignRole", vesselId: a1.vesselId, role: "portrait" }),
      mustOk(hostB.client, { type: "assignRole", vesselId: b1.vesselId, role: "portrait" }),
    ]);
    await Promise.all([
      mustOk(hostA.client, { type: "assignRole", vesselId: a2.vesselId, role: "detector" }),
      mustOk(hostB.client, { type: "assignRole", vesselId: b2.vesselId, role: "radio" }),
    ]);
    await Promise.all([mustOk(hostA.client, { type: "start" }), mustOk(hostB.client, { type: "start" })]);
    await Promise.all([mustOk(a1.client, { type: "interact", kind: "greet" }), mustOk(b1.client, { type: "interact", kind: "knock" })]);
    await Promise.all([
      mustOk(a1.client, { type: "submitPuzzle", puzzleId: "puzzle-riddle", answer: "piano" }),
      cmd(b2.client, { type: "interact", kind: "noise" }),
    ]);
    // B's vessel drops while A keeps playing.
    b2.client.socket.disconnect();
    await mustOk(a2.client, { type: "interact", kind: "listen" });
    await Promise.all([hostCaughtUp(h, hostA), hostCaughtUp(h, hostB)]);

    const ra = record(h, hostA).state.revision;
    const rb = record(h, hostB).state.revision;
    expect(hostA.client.snapshots.map((s) => s.view.revision).at(-1)).toBe(ra);
    expect(hostB.client.snapshots.map((s) => s.view.revision).at(-1)).toBe(rb);
    expect(ra).not.toBe(rb);
    expect(record(h, hostA).state.experience.id).toBe("fixture-linear");
    expect(record(h, hostB).state.experience.id).toBe("fixture-branching");
    // A finished, B did not: B's phase is untouched by A's end.
    expect(record(h, hostA).state.phase).toBe("ended");
    expect(record(h, hostB).state.phase).not.toBe("ended");

    const groups = [
      { host: hostA, clients: [hostA.client, a1.client, a2.client], other: hostB, otherVessels: [b1, b2] },
      { host: hostB, clients: [hostB.client, b1.client, b2.client], other: hostA, otherVessels: [a1, a2] },
    ];
    for (const g of groups) {
      for (const c of g.clients) {
        const text = json(seenOf(c));
        expect(text).not.toContain(g.other.sessionId);
        expect(text).not.toContain(g.other.joinToken);
        expect(text).not.toContain(g.other.hostCredential);
        for (const ov of g.otherVessels) {
          expect(text).not.toContain(ov.credential);
          expect(text).not.toContain(ov.vesselId);
        }
        for (const s of c.snapshots) expect(s.view.sessionId).toBe(g.host.sessionId);
        for (const e of c.events) expect(json(e)).not.toContain(g.other.sessionId);
      }
      const revs = g.host.client.snapshots.map((s) => s.view.revision);
      for (let i = 1; i < revs.length; i++) expect(revs[i]).toBe(revs[i - 1]! + 1);
    }
  });

  it("(15.1) idle expiry disconnects one session only; later joins, rejoins, host attaches and commands all give the same notAuthorized", async () => {
    const h = await start({ idleMs: 10_000, sweepIntervalMs: 1000 });
    const host = await newHost(h, linearFixture);
    const v = await newVessel(h, host, true);
    const live = await newHost(h, linearFixture);
    const liveV = await newVessel(h, live, false);
    h.clock.advance(8000);
    await mustOk(live.client, { type: "assignRole", vesselId: liveV.vesselId, role: "portrait" }); // touches only `live`
    const gone = Promise.all([host.client.waitForDisconnect(), v.client.waitForDisconnect()]);
    h.clock.advance(4000);
    await gone;
    expect(host.client.expired).toEqual([{ sessionId: host.sessionId }]);
    expect(live.client.expired).toEqual([]);
    expect(live.client.socket.connected && liveV.client.socket.connected).toBe(true);
    expect(h.realtime.store.getRecord(host.sessionId)).toBeUndefined();

    const c1 = await tap(h);
    const joinRes = await emitWithAck(c1, "session:join", { sessionId: host.sessionId, joinToken: host.joinToken });
    expect(joinRes).toEqual(NOT_AUTH);
    expect((await rejoin(h, host, v)).res).toEqual(NOT_AUTH);
    const c2 = await tap(h);
    expect(await emitWithAck(c2, "session:hostAttach", { sessionId: host.sessionId, hostCredential: host.hostCredential })).toEqual(NOT_AUTH);
    // A still-open socket of the dead session was disconnected, so its commands cannot arrive; a fresh unbound one is refused.
    expect(await emitWithAck(c2, "command", { commandId: cid(), type: "start" })).toMatchObject({ ok: false, error: { code: "notAuthorized" } });
    // The live session still works.
    await mustOk(live.client, { type: "start" });
  });
});

// ---- gaps found in tasks 11.5, 12.2, 12.3 --------------------------------------------------------

describe("heartbeat-detected network failure (11.5 gap)", () => {
  it("default heartbeat settings detect a silent peer inside the 15 s budget", () => {
    const cfg = heartbeatConfig();
    expect(cfg.pingInterval).toBe(DEFAULT_PING_INTERVAL_MS);
    expect(cfg.pingTimeout).toBe(DEFAULT_PING_TIMEOUT_MS);
    expect(cfg.pingInterval + cfg.pingTimeout).toBeLessThanOrEqual(15_000);
  });

  it("a peer that stops answering pings is declared lost by the server and enters the grace path as a network failure", async () => {
    const h = await start({ pingInterval: 100, pingTimeout: 150 });
    expect((h.realtime.io.engine as unknown as { opts: { pingInterval: number; pingTimeout: number } }).opts).toMatchObject({ pingInterval: 100, pingTimeout: 150 });
    const host = await newHost(h, linearFixture);
    const p = await newVessel(h, host, false);
    const d = await newVessel(h, host, true);
    await mustOk(host.client, { type: "assignRole", vesselId: p.vesselId, role: "portrait" });
    await mustOk(host.client, { type: "assignRole", vesselId: d.vesselId, role: "detector" });
    await mustOk(host.client, { type: "start" });
    await hostCaughtUp(h, host);
    // Make the portrait client go silent: it keeps the socket open but never answers a ping.
    const engine = p.client.socket.io.engine as unknown as { _sendPacket: (type: string, ...rest: unknown[]) => void };
    const original = engine._sendPacket.bind(engine);
    engine._sendPacket = (type, ...rest) => {
      if (type === "pong") return;
      original(type, ...rest);
    };
    const reason = h.realtime.io.sockets.sockets.get(p.client.socket.id!)!;
    const closed = new Promise<string>((res) => reason.once("disconnect", (r) => res(r)));
    expect(await closed).toBe("ping timeout");
    await until(() => !vstate(h, host, p).connected, "silent vessel marked lost");
    expect(record(h, host).state.spirit.lifecycle).toBe("recovering");
    h.clock.advance(3000);
    await until(() => record(h, host).state.spirit.activeVesselId === d.vesselId, "recovery to detector after grace");
  });
});

describe("rejoin gaps (12.2, 12.3)", () => {
  it("(12.3) a server restart (new attachRealtime) gives the same notAuthorized for rejoin and host attach", async () => {
    const h1 = await start();
    const host = await newHost(h1, linearFixture);
    const v = await newVessel(h1, host, false);
    await h1.closeAll();
    const h2 = await start();
    const c = await tap(h2);
    const res = await emitWithAck(c, "session:rejoin", { sessionId: host.sessionId, vesselId: v.vesselId, reconnectCredential: v.credential });
    expect(res).toEqual(NOT_AUTH);
    const c2 = await tap(h2);
    expect(await emitWithAck(c2, "session:hostAttach", { sessionId: host.sessionId, hostCredential: host.hostCredential })).toEqual(NOT_AUTH);
  });

  it("(12.2) snapshotGuard over real pushed snapshots: any delivery order ends at the highest revision and never accepts a stale one", async () => {
    const h = await start();
    const host = await newHost(h, linearFixture);
    const v = await newVessel(h, host, false);
    await mustOk(host.client, { type: "assignRole", vesselId: v.vesselId, role: "portrait" });
    await mustOk(host.client, { type: "start" });
    await mustOk(v.client, { type: "interact", kind: "greet" });
    await mustOk(v.client, { type: "submitPuzzle", puzzleId: "puzzle-riddle", answer: "piano" });
    await hostCaughtUp(h, host);
    const snaps = host.client.snapshots;
    expect(snaps.length).toBeGreaterThan(3);
    const revs = snaps.map((s) => s.view.revision);
    fc.assert(
      fc.property(fc.shuffledSubarray(revs, { minLength: 1 }), (order) => {
        let current: number | null = null; // session switch / fresh client resets to null
        const accepted: number[] = [];
        for (const r of order) {
          if (snapshotGuard(current, r)) {
            expect(current === null || r > current).toBe(true);
            current = r;
            accepted.push(r);
          }
        }
        expect(current).toBe(Math.max(...order));
        for (let i = 1; i < accepted.length; i++) expect(accepted[i]!).toBeGreaterThan(accepted[i - 1]!);
      }),
      { numRuns: 100 },
    );
    expect(snapshotGuard(null, 0)).toBe(true);
  });
});
