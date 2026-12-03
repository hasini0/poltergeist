import { describe, expect, it } from "vitest";
import { linearFixture } from "../../../shared/src/__fixtures__/experiences.ts";
import { ManualClock } from "./clock.ts";
import { ExpirySweeper } from "./expirySweeper.ts";
import type { ExpiryReason } from "./expirySweeper.ts";
import { SessionStore } from "./sessionStore.ts";

const MIN = 60_000;
const setup = (opts: { idleExpiryMs?: number; maxLifetimeMs?: number; sweepIntervalMs?: number } = {}) => {
  const clock = new ManualClock(1_000);
  const store = new SessionStore({ clock });
  const events: string[] = [];
  const sweeper = new ExpirySweeper({
    store,
    clock,
    ...opts,
    onExpire: (record, reason: ExpiryReason) => {
      // The record must still be in the store when the callback runs.
      events.push(`${record.sessionId}:${reason}:${store.getRecord(record.sessionId) ? "present" : "gone"}`);
    },
  });
  const create = (n = 0): string => {
    const r = store.createSession({ experience: linearFixture, rateKey: `10.0.0.${n}` });
    if (!r.ok) throw new Error(r.error.code);
    return r.value.sessionId;
  };
  return { clock, store, sweeper, events, create };
};

describe("ExpirySweeper", () => {
  it("expires a session idle for 30 minutes and calls onExpire before deleting", () => {
    const { clock, store, sweeper, events, create } = setup();
    const id = create();
    clock.advance(29 * MIN);
    expect(sweeper.sweep()).toEqual([]);
    clock.advance(1 * MIN);
    expect(sweeper.sweep()).toEqual([id]);
    expect(events).toEqual([`${id}:idle:present`]);
    expect(store.getRecord(id)).toBeUndefined();
  });

  it("activity postpones idle expiry", () => {
    const { clock, store, sweeper, create } = setup();
    const id = create();
    clock.advance(25 * MIN);
    store.touch(id);
    clock.advance(25 * MIN);
    expect(sweeper.sweep()).toEqual([]);
    clock.advance(5 * MIN);
    expect(sweeper.sweep()).toEqual([id]);
  });

  it("max lifetime beats activity and reports maxAge", () => {
    const { clock, store, sweeper, events, create } = setup();
    const id = create();
    for (let i = 0; i < 12; i++) {
      clock.advance(29 * MIN);
      store.touch(id);
    }
    // 348 min elapsed, still alive due to activity.
    expect(sweeper.sweep()).toEqual([]);
    clock.advance(12 * MIN);
    store.touch(id);
    expect(sweeper.sweep()).toEqual([id]);
    expect(events).toEqual([`${id}:maxAge:present`]);
  });

  it("removes only expired sessions and leaves others untouched", () => {
    const { clock, store, sweeper, create } = setup();
    const a = create(1);
    clock.advance(20 * MIN);
    const b = create(2);
    const bBefore = JSON.stringify(store.getRecord(b)!.state);
    clock.advance(10 * MIN);
    expect(sweeper.sweep()).toEqual([a]);
    expect(store.getRecord(a)).toBeUndefined();
    expect(JSON.stringify(store.getRecord(b)!.state)).toBe(bBefore);
    expect(store.getRecord(b)!.lastActivityAt).toBe(1_000 + 20 * MIN);
  });

  it("honours configured limits", () => {
    const { clock, sweeper, create } = setup({ idleExpiryMs: 5 * MIN, maxLifetimeMs: 10 * MIN });
    const id = create();
    clock.advance(5 * MIN);
    expect(sweeper.sweep()).toEqual([id]);
  });

  it("start() sweeps on the interval by re-arming, and is idempotent", () => {
    const { clock, store, sweeper, create } = setup({ sweepIntervalMs: 10_000 });
    const id = create();
    sweeper.start();
    sweeper.start();
    expect(clock.pendingCount).toBe(1);
    clock.advance(30 * MIN);
    expect(store.getRecord(id)).toBeUndefined();
    expect(clock.pendingCount).toBe(1);
    const id2 = create(2);
    clock.advance(30 * MIN);
    expect(store.getRecord(id2)).toBeUndefined();
  });

  it("stop() clears timers, is idempotent, and prevents further sweeps", () => {
    const { clock, store, sweeper, create } = setup();
    const id = create();
    sweeper.start();
    sweeper.stop();
    sweeper.stop();
    expect(sweeper.running).toBe(false);
    clock.advance(2 * 60 * MIN);
    expect(store.getRecord(id)).toBeDefined();
  });

  it("stop() leaves no timers, including the session's grace timers after expiry", () => {
    const { clock, sweeper, create } = setup();
    create();
    sweeper.start();
    clock.advance(31 * MIN);
    sweeper.stop();
    expect(clock.pendingCount).toBe(0);
  });

  it("deletes the session even if onExpire throws", () => {
    const clock = new ManualClock(0);
    const store = new SessionStore({ clock });
    const r = store.createSession({ experience: linearFixture, rateKey: "k" });
    if (!r.ok) throw new Error("create");
    const sweeper = new ExpirySweeper({
      store,
      clock,
      onExpire: () => {
        throw new Error("boom");
      },
    });
    clock.advance(31 * MIN);
    expect(sweeper.sweep()).toEqual([r.value.sessionId]);
    expect(store.getRecord(r.value.sessionId)).toBeUndefined();
  });
});
