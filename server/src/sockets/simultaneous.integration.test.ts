import { afterEach, describe, expect, it } from "vitest";
import type { Snapshot } from "@poltergeist/shared";
import { SnapshotSchema } from "@poltergeist/shared";
import type { Harness, HostSession, JoinedVessel, TestClient } from "./testHarness.ts";
import { emitWithAck, startHarness } from "./testHarness.ts";

// Concurrency on the real wire: many sockets fire commands at once; the per-session queue must
// serialise them into one linear history that every client observes consistently.

let h: Harness | undefined;
let n = 0;
const cid = () => `sim-${String(++n).padStart(6, "0")}`;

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

const send = (c: TestClient, body: Record<string, unknown>) => emitWithAck(c, "command", { commandId: cid(), ...body });
const revOf = (hh: Harness, sessionId: string) => hh.realtime.store.getRecord(sessionId)!.state.revision;
const lastRev = (c: TestClient) => c.snapshots.at(-1)?.view.revision ?? -1;
const revisions = (c: TestClient) => c.snapshots.map((s) => s.view.revision);

function expectStrictlyIncreasing(c: TestClient): void {
  const revs = revisions(c);
  revs.slice(1).forEach((r, i) => expect(r).toBeGreaterThan(revs[i]!));
}

/** Snapshot-level invariants: schema-valid, ghost is held by at most one known vessel, and a manifested ghost sits on a live one. */
function expectValidSnapshot(s: Snapshot): void {
  expect(SnapshotSchema.safeParse(s).success).toBe(true);
  const { spirit, vessels } = s.view;
  if (spirit.activeVesselId !== null) {
    const holder = vessels.filter((v) => v.vesselId === spirit.activeVesselId);
    expect(holder).toHaveLength(1);
    if (spirit.lifecycle === "manifested") {
      expect(holder[0]!.connected).toBe(true);
      expect(holder[0]!.severed).toBe(false);
    }
  }
}

interface Rig {
  host: HostSession;
  a: JoinedVessel;
  b: JoinedVessel;
}

/** Host + vessel A (portrait) + vessel B (detector), started: the ghost is on A. */
async function rig(hh: Harness): Promise<Rig> {
  const host = await hh.createHost();
  const a = await hh.joinVessel(host);
  const b = await hh.joinVessel(host);
  expect(await send(host.client, { type: "assignRole", vesselId: a.vesselId, role: "portrait" })).toMatchObject({ ok: true });
  expect(await send(host.client, { type: "assignRole", vesselId: b.vesselId, role: "detector" })).toMatchObject({ ok: true });
  expect(await send(host.client, { type: "start" })).toMatchObject({ ok: true });
  const base = revOf(hh, host.sessionId);
  for (const c of [host.client, a.client, b.client]) await until(() => lastRev(c) === base, "initial snapshots delivered");
  return { host, a, b };
}

describe("simultaneous commands", () => {
  it("(1) host and two vessels firing at once: distinct consecutive revisions, ordered snapshots, agreeing final state", async () => {
    h = await startHarness();
    const { host, a, b } = await rig(h);
    const base = revOf(h, host.sessionId);

    const fire: Array<Promise<{ ok: boolean; revision?: number }>> = [];
    for (let i = 0; i < 12; i++) {
      fire.push(send(host.client, { type: "setIntensity", intensity: i % 2 ? "friendly" : "haunted" }));
      fire.push(send(a.client, { type: "setNickname", nickname: `Ada${i}` }));
      fire.push(send(b.client, { type: "setPreferences", preferences: { reducedMotion: i % 2 === 0 } }));
    }
    const acks = await Promise.all(fire);
    expect(acks.every((x) => x.ok)).toBe(true);

    const revs = acks.map((x) => x.revision!).sort((x, y) => x - y);
    expect(new Set(revs).size).toBe(acks.length); // distinct
    expect(revs).toEqual(Array.from({ length: acks.length }, (_, i) => base + 1 + i)); // consecutive
    const final = base + acks.length;
    expect(revOf(h, host.sessionId)).toBe(final);

    for (const c of [host.client, a.client, b.client]) {
      await until(() => lastRev(c) === final, "final snapshot delivered");
      expectStrictlyIncreasing(c);
      c.snapshots.forEach(expectValidSnapshot);
    }
    // The host sees every revision exactly once, with no gaps.
    const hostRevs = revisions(host.client);
    hostRevs.slice(1).forEach((r, i) => expect(r).toBe(hostRevs[i]! + 1));

    const where = (c: TestClient) => {
      const s = c.snapshots.at(-1)!.view.spirit;
      return { scene: s.currentSceneId, node: s.currentNodeId, active: s.activeVesselId, lifecycle: s.lifecycle };
    };
    expect(where(a.client)).toEqual(where(host.client));
    expect(where(b.client)).toEqual(where(host.client));
    expect(where(host.client).active).toBe(a.vesselId);
  });

  it("(2) the same commandId sent concurrently applies at most once", async () => {
    h = await startHarness();
    const { host, a, b } = await rig(h);
    const base = revOf(h, host.sessionId);

    // Same client, same id, five times at once.
    const id1 = cid();
    const same = await Promise.all(
      Array.from({ length: 5 }, () => emitWithAck(host.client, "command", { type: "setIntensity", commandId: id1, intensity: "haunted" })),
    );
    expect(same.every((x) => x.ok && x.revision === base + 1)).toBe(true);
    expect(revOf(h, host.sessionId)).toBe(base + 1);

    // Two different clients race with one id: one application, the other gets a duplicate ack.
    const id2 = cid();
    const [ra, rb] = await Promise.all([
      emitWithAck(a.client, "command", { type: "setNickname", commandId: id2, nickname: "FromA" }),
      emitWithAck(b.client, "command", { type: "setNickname", commandId: id2, nickname: "FromB" }),
    ]);
    expect(ra).toMatchObject({ ok: true, revision: base + 2 });
    expect(rb).toMatchObject({ ok: true, revision: base + 2 });
    expect(revOf(h, host.sessionId)).toBe(base + 2);
    const names = Object.values(h.realtime.store.getRecord(host.sessionId)!.state.spirit.memory.nicknames);
    expect(names).toHaveLength(1);
    expect(["FromA", "FromB"]).toContain(names[0]);

    await until(() => lastRev(host.client) === base + 2, "host snapshot");
    expect(revisions(host.client).filter((r) => r > base)).toEqual([base + 1, base + 2]);
  });

  describe("(3) migrate vs disconnect vs submit", () => {
    type Op = "migrate" | "disconnect" | "submit";
    const label = (r: Rig, id: string | null) => (id === r.a.vesselId ? "A" : id === r.b.vesselId ? "B" : id);

    /** Rig advanced to the riddle node so A's puzzle is live. */
    async function riddleRig(hh: Harness): Promise<Rig> {
      const r = await rig(hh);
      expect(await send(r.a.client, { type: "interact", kind: "greet" })).toMatchObject({ ok: true });
      const base = revOf(hh, r.host.sessionId);
      for (const c of [r.host.client, r.a.client, r.b.client]) await until(() => lastRev(c) === base, "riddle snapshots");
      expect(hh.realtime.store.getRecord(r.host.sessionId)!.state.spirit.currentNodeId).toBe("node-riddle");
      return r;
    }

    const fingerprint = (hh: Harness, r: Rig) => {
      const s = hh.realtime.store.getRecord(r.host.sessionId)!.state;
      return JSON.stringify({
        phase: s.phase,
        lifecycle: s.spirit.lifecycle,
        active: label(r, s.spirit.activeVesselId),
        node: s.spirit.currentNodeId,
        solved: s.solvedPuzzleIds,
        connected: s.vessels.map((v) => [label(r, v.vesselId), v.connected]),
      });
    };

    const migrateCmd = (r: Rig) => send(r.host.client, { type: "migrate", targetVesselId: r.b.vesselId });
    const submitCmd = (r: Rig) =>
      emitWithAck(r.a.client, "command", { type: "submitPuzzle", commandId: cid(), puzzleId: "puzzle-riddle", answer: "piano" }).catch(() => undefined);

    /** Run the three operations strictly one after another in `order`. */
    async function serial(hh: Harness, order: Op[]): Promise<string> {
      const r = await riddleRig(hh);
      let gone = false;
      for (const op of order) {
        if (op === "migrate") await migrateCmd(r);
        else if (op === "submit") {
          if (!gone) await submitCmd(r); // a vessel that already left cannot submit
        } else {
          r.a.client.socket.close();
          gone = true;
          await until(() => !hh.realtime.store.getRecord(r.host.sessionId)!.state.vessels.find((v) => v.vesselId === r.a.vesselId)!.connected, "A lost");
        }
      }
      return fingerprint(hh, r);
    }

    it("invariants hold and the outcome equals some serial order", async () => {
      h = await startHarness();
      const r = await riddleRig(h);
      const base = revOf(h, r.host.sessionId);

      await Promise.all([
        migrateCmd(r),
        submitCmd(r),
        (async () => {
          r.a.client.socket.close();
        })(),
      ]);
      await until(() => !h!.realtime.store.getRecord(r.host.sessionId)!.state.vessels.find((v) => v.vesselId === r.a.vesselId)!.connected, "A lost");
      // Let the queue drain: revision stops moving and the surviving clients have caught up.
      await new Promise((res) => setTimeout(res, 50));
      const final = revOf(h, r.host.sessionId);
      expect(final).toBeGreaterThan(base);
      for (const c of [r.host.client, r.b.client]) {
        await until(() => lastRev(c) === final, "survivor snapshots");
        expectStrictlyIncreasing(c);
        c.snapshots.forEach(expectValidSnapshot);
      }
      const hostRevs = revisions(r.host.client);
      hostRevs.slice(1).forEach((x, i) => expect(x).toBe(hostRevs[i]! + 1));
      const seen = fingerprint(h, r);
      await h.closeAll();

      // Every serial order, each on a fresh session of its own server.
      const orders: Op[][] = [
        ["migrate", "submit", "disconnect"],
        ["migrate", "disconnect", "submit"],
        ["submit", "migrate", "disconnect"],
        ["submit", "disconnect", "migrate"],
        ["disconnect", "migrate", "submit"],
        ["disconnect", "submit", "migrate"],
      ];
      const allowed = new Set<string>();
      for (const order of orders) {
        h = await startHarness();
        allowed.add(await serial(h, order));
        await h.closeAll();
      }
      expect(allowed.has(seen), `outcome ${seen} not among serial outcomes:\n${[...allowed].join("\n")}`).toBe(true);
    });
  });

  it("(4) two sessions under concurrent traffic never cross-deliver", async () => {
    h = await startHarness();
    const one = await rig(h);
    const two = await rig(h);
    const base1 = revOf(h, one.host.sessionId);
    const base2 = revOf(h, two.host.sessionId);

    const fire: Array<Promise<unknown>> = [];
    for (let i = 0; i < 10; i++) {
      for (const [tag, r] of [["one", one], ["two", two]] as const) {
        fire.push(send(r.host.client, { type: "setIntensity", intensity: i % 2 ? "friendly" : "haunted" }));
        fire.push(send(r.a.client, { type: "setNickname", nickname: `${tag}-${i}` }));
      }
    }
    await Promise.all(fire);
    expect(revOf(h, one.host.sessionId)).toBe(base1 + 20);
    expect(revOf(h, two.host.sessionId)).toBe(base2 + 20);

    for (const [r, id] of [[one, one.host.sessionId], [two, two.host.sessionId]] as const) {
      for (const c of [r.host.client, r.a.client, r.b.client]) {
        await until(() => lastRev(c) === revOf(h!, id), "caught up");
        for (const s of c.snapshots) expect(s.view.sessionId).toBe(id);
        expectStrictlyIncreasing(c);
      }
    }
    // Nicknames set in one session are never visible in the other.
    const names = (id: string) => Object.values(h!.realtime.store.getRecord(id)!.state.spirit.memory.nicknames).join(",");
    expect(names(one.host.sessionId)).not.toContain("two-");
    expect(names(two.host.sessionId)).not.toContain("one-");
    expect(JSON.stringify(one.host.client.snapshots)).not.toContain(two.host.sessionId);
    expect(JSON.stringify(two.host.client.snapshots)).not.toContain(one.host.sessionId);
  });

  it("(5) rejected commands interleaved with accepted ones change nothing", async () => {
    h = await startHarness();
    const { host, a, b } = await rig(h);
    const base = revOf(h, host.sessionId);
    const before = JSON.stringify(h.realtime.store.getRecord(host.sessionId)!.state.spirit);
    const hostSnaps = host.client.snapshots.length;

    const accepted: Array<Promise<{ ok: boolean; revision?: number }>> = [];
    const rejected: Array<Promise<{ ok: boolean }>> = [];
    for (let i = 0; i < 10; i++) {
      accepted.push(send(host.client, { type: "setIntensity", intensity: i % 2 ? "friendly" : "haunted" }));
      accepted.push(send(a.client, { type: "setNickname", nickname: `Ada${i}` }));
      rejected.push(send(a.client, { type: "start" })); // vessel may not run admin commands
      rejected.push(send(b.client, { type: "migrate", targetVesselId: b.vesselId })); // forbidden for a vessel
      rejected.push(send(host.client, { type: "migrate", targetVesselId: "no-such-vessel" })); // invalid target
      rejected.push(send(host.client, { type: "start" })); // already running
      rejected.push(emitWithAck(b.client, "command", { type: "setNickname", commandId: cid(), nickname: "" })); // malformed
      rejected.push(emitWithAck(host.client, "command", { type: "nonsense" })); // malformed
    }
    const [okAcks, badAcks] = await Promise.all([Promise.all(accepted), Promise.all(rejected)]);
    expect(okAcks.every((x) => x.ok)).toBe(true);
    expect(badAcks.every((x) => !x.ok)).toBe(true);

    const final = base + okAcks.length;
    expect(okAcks.map((x) => x.revision!).sort((x, y) => x - y)).toEqual(Array.from({ length: okAcks.length }, (_, i) => base + 1 + i));
    expect(revOf(h, host.sessionId)).toBe(final);
    await until(() => lastRev(host.client) === final, "host caught up");
    expect(host.client.snapshots.length - hostSnaps).toBe(okAcks.length); // one push per accepted command, none for rejects

    // Rejects never touched the ghost, and B (whose only attempts were rejected) has no nickname.
    const state = h.realtime.store.getRecord(host.sessionId)!.state;
    expect(JSON.stringify(state.spirit.activeVesselId)).toBe(JSON.stringify(a.vesselId));
    expect(state.phase).toBe("running");
    expect(state.spirit.currentNodeId).toBe(JSON.parse(before).currentNodeId);
    expect(state.spirit.memory.nicknames[b.vesselId]).toBeUndefined();
  });
});
