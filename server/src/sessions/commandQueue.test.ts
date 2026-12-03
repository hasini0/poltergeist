import { describe, expect, it } from "vitest";
import type { Actor, Command, SessionState } from "@poltergeist/shared";
import { linearFixture } from "../../../shared/src/__fixtures__/experiences.ts";
import { ManualClock } from "./clock.ts";
import { CommandQueue } from "./commandQueue.ts";
import type { AcceptedInfo } from "./commandQueue.ts";
import { COMMAND_ID_CACHE_MAX, SessionStore } from "./sessionStore.ts";
import type { SessionRecord } from "./sessionStore.ts";

const HOST: Actor = { kind: "host" };
const SYSTEM: Actor = { kind: "system" };
const as = (vesselId: string): Actor => ({ kind: "vessel", vesselId });
let n = 0;
const cmd = (type: string, extra: Record<string, unknown> = {}): Command =>
  ({ type, commandId: `cmd-${String(++n).padStart(8, "0")}`, ...extra }) as Command;

function setup(onAccepted?: (i: AcceptedInfo) => void) {
  const clock = new ManualClock(1_000);
  const store = new SessionStore({ clock });
  const created = store.createSession({ experience: linearFixture, rateKey: "k" });
  if (!created.ok) throw new Error("create failed");
  const record = store.getRecord(created.value.sessionId)!;
  const v = store.addVessel(record.sessionId, created.value.joinToken);
  if (!v.ok) throw new Error("addVessel failed");
  let ids = 0;
  const queue = new CommandQueue({ clock, newId: () => `id${++ids}`, ...(onAccepted ? { onAccepted } : {}) });
  return { clock, store, record, queue, vesselId: v.value.vesselId };
}

describe("CommandQueue", () => {
  it("applies concurrent submits serially in arrival order with consecutive revisions", async () => {
    const { record, queue, vesselId } = setup();
    const order: number[] = [];
    const queueWithLog = new CommandQueue({
      newId: () => "x",
      onAccepted: (i) => order.push(i.revision),
    });
    void queue;
    const cmds = [
      cmd("vesselConnected", { vesselId }),
      cmd("setNickname", { nickname: "Ada" }),
      cmd("setPreferences", { preferences: { captions: true } }),
    ];
    const actors = [SYSTEM, as(vesselId), as(vesselId)];
    const results = await Promise.all(cmds.map((c, i) => queueWithLog.submit(record, { command: c, actor: actors[i]! })));
    expect(results.map((r) => (r.ok ? r.revision : -1))).toEqual([1, 2, 3]);
    expect(order).toEqual([1, 2, 3]);
    expect(record.state.revision).toBe(3);
    expect(queueWithLog.activeSessions).toBe(0);
  });

  it("applies a duplicate commandId once and re-acks the original revision", async () => {
    const { record, queue, vesselId } = setup();
    const c = cmd("vesselConnected", { vesselId });
    const first = await queue.submit(record, { command: c, actor: SYSTEM });
    const stateAfter = record.state;
    const second = await queue.submit(record, { command: c, actor: SYSTEM });
    expect(first).toMatchObject({ ok: true, revision: 1 });
    expect(second).toEqual({ ok: true, duplicate: true, revision: 1 });
    expect(record.state).toBe(stateAfter);
    expect(record.state.revision).toBe(1);
  });

  it("does not broadcast duplicates", async () => {
    const seen: number[] = [];
    const { record, queue, vesselId } = setup((i) => seen.push(i.revision));
    const c = cmd("vesselConnected", { vesselId });
    await queue.submit(record, { command: c, actor: SYSTEM });
    await queue.submit(record, { command: c, actor: SYSTEM });
    expect(seen).toEqual([1]);
  });

  it("a rejected command leaves state, revision and the commandId cache unchanged", async () => {
    const seen: number[] = [];
    const { record, queue, vesselId } = setup((i) => seen.push(i.revision));
    const before = record.state;
    const bad = cmd("setIntensity", { intensity: "haunted" }); // a vessel may not set intensity
    const r = await queue.submit(record, { command: bad, actor: as(vesselId) });
    expect(r).toMatchObject({ ok: false, error: { code: "forbidden" } });
    expect(record.state).toBe(before);
    expect(record.commandIds.size).toBe(0);
    expect(seen).toEqual([]);
    // Same id retried by a permitted actor is evaluated afresh (rejections are not cached).
    const retry = await queue.submit(record, { command: bad, actor: HOST });
    expect(retry).toMatchObject({ ok: true, revision: 1 });
  });

  it("turns exceptions into internal errors and leaves everything unchanged", async () => {
    const { record, queue, vesselId } = setup();
    const poisoned = new Proxy({} as SessionState, {
      get() {
        throw new Error("boom");
      },
    });
    const broken = { ...record, state: poisoned, commandIds: new Map() } as SessionRecord;
    const r = await queue.submit(broken, { command: cmd("vesselConnected", { vesselId }), actor: SYSTEM });
    expect(r).toMatchObject({ ok: false, error: { code: "internal" } });
    expect(broken.state).toBe(poisoned);
    expect(broken.commandIds.size).toBe(0);
    // The queue keeps working afterwards.
    const ok = await queue.submit(record, { command: cmd("vesselConnected", { vesselId }), actor: SYSTEM });
    expect(ok.ok).toBe(true);
  });

  it("keeps the accepted command when onAccepted throws", async () => {
    const { record, queue: _q, vesselId, clock } = setup();
    const q = new CommandQueue({
      clock,
      onAccepted: () => {
        throw new Error("broadcast failed");
      },
    });
    const r = await q.submit(record, { command: cmd("vesselConnected", { vesselId }), actor: SYSTEM });
    expect(r).toMatchObject({ ok: true, revision: 1 });
    expect(record.state.revision).toBe(1);
  });

  it("interleaves system and client commands deterministically", async () => {
    const run = async () => {
      const { record, queue, vesselId } = setup();
      const results = await Promise.all([
        queue.submit(record, { command: cmd("vesselConnected", { vesselId }), actor: SYSTEM }),
        queue.submit(record, { command: cmd("setNickname", { nickname: "Ada" }), actor: as(vesselId) }),
        queue.submit(record, { command: cmd("vesselDisconnected", { vesselId, cause: "network" }), actor: SYSTEM }),
        queue.submit(record, { command: cmd("pause"), actor: HOST }),
      ]);
      return { revs: results.map((r) => (r.ok ? r.revision : r.error.code)), connected: record.state.vessels[0]!.connected };
    };
    const a = await run();
    const b = await run();
    expect(a).toEqual(b);
    expect(a.revs.slice(0, 3)).toEqual([1, 2, 3]);
  });

  it("stamps event ids with state.sessionId and the new revision, and touches lastActivityAt", async () => {
    const { record, queue, vesselId, clock } = setup();
    clock.advance(500);
    const r = await queue.submit(record, { command: cmd("vesselConnected", { vesselId }), actor: SYSTEM });
    if (!r.ok || r.duplicate) throw new Error("expected applied");
    for (const e of r.events) {
      expect(e.eventId).toBe(`${record.state.sessionId}:${r.revision}:${e.index}`);
      expect(e.revision).toBe(r.revision);
    }
    expect(record.lastActivityAt).toBe(1_500);
  });

  it("caps the commandId cache at COMMAND_ID_CACHE_MAX", async () => {
    const { record, queue, vesselId } = setup();
    for (let i = 0; i < COMMAND_ID_CACHE_MAX + 5; i++) {
      await queue.submit(record, { command: cmd("setPreferences", { preferences: { captions: i % 2 === 0 } }), actor: as(vesselId) });
    }
    expect(record.commandIds.size).toBe(COMMAND_ID_CACHE_MAX);
  });
});
