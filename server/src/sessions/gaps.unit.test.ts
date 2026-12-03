import { afterEach, describe, expect, it, vi } from "vitest";
import { linearFixture } from "../../../shared/src/__fixtures__/experiences.ts";
import { ManualClock } from "./clock.ts";
import { ExpirySweeper } from "./expirySweeper.ts";
import { SessionStore } from "./sessionStore.ts";
import {
  mintHostCredential,
  mintJoinToken,
  mintReconnectCredential,
  mintSessionId,
  mintVesselId,
} from "./tokens.ts";

const MIN = 60_000;

const make = (opts: ConstructorParameters<typeof SessionStore>[0] = {}) => {
  const clock = new ManualClock(1_000);
  return { clock, store: new SessionStore({ clock, ...opts }) };
};
const create = (store: SessionStore, rateKey = "k") => {
  const r = store.createSession({ experience: linearFixture, rateKey });
  if (!r.ok) throw new Error(`create failed: ${r.error.code}`);
  return r.value;
};

afterEach(() => vi.restoreAllMocks());

describe("token sizes", () => {
  it("ids are 128-bit (22 chars) and secrets are 256-bit (43 chars) base64url", () => {
    expect(mintSessionId()).toHaveLength(22);
    expect(mintVesselId()).toHaveLength(22);
    expect(mintJoinToken()).toHaveLength(43);
    expect(mintHostCredential()).toHaveLength(43);
    expect(mintReconnectCredential()).toHaveLength(43);
  });

  it("all credentials from one session and its vessels are distinct", () => {
    const { store } = make();
    const c = create(store);
    const v = store.addVessel(c.sessionId, c.joinToken);
    if (!v.ok) throw new Error("add failed");
    const all = [c.sessionId, c.joinToken, c.hostCredential, v.value.vesselId, v.value.reconnectCredential];
    expect(new Set(all).size).toBe(all.length);
  });
});

describe("limits not covered elsewhere", () => {
  it("maxSessions boundary: N-1 sessions accepts, N rejects with capacity, error carries a message", () => {
    const { store } = make({ maxSessions: 3, createRateMax: 100 });
    create(store);
    create(store);
    expect(store.createSession({ experience: linearFixture, rateKey: "k" }).ok).toBe(true);
    const r = store.createSession({ experience: linearFixture, rateKey: "k" });
    expect(!r.ok && r.error.code).toBe("capacity");
    expect(store.sessionCount).toBe(3);
  });

  it("vessel cap is per session: a full session does not block another", () => {
    const { store } = make();
    const a = create(store, "a");
    const b = create(store, "b");
    for (let i = 0; i < 16; i++) store.addVessel(a.sessionId, a.joinToken);
    expect(store.addVessel(a.sessionId, a.joinToken).ok).toBe(false);
    expect(store.addVessel(b.sessionId, b.joinToken).ok).toBe(true);
    // Rejected add leaves no stray credential and does not touch nextSeq.
    const rec = store.getRecord(a.sessionId)!;
    expect(rec.vesselCredentials.size).toBe(16);
    expect(rec.state.nextSeq).toBe(16);
  });

  it("configured maxVesselsPerSession is honoured", () => {
    const { store } = make({ maxVesselsPerSession: 2 });
    const c = create(store);
    expect(store.addVessel(c.sessionId, c.joinToken).ok).toBe(true);
    expect(store.addVessel(c.sessionId, c.joinToken).ok).toBe(true);
    const r = store.addVessel(c.sessionId, c.joinToken);
    expect(!r.ok && r.error.code).toBe("capacity");
  });

  it("rate-limit window slides: slots free up one at a time as old attempts age out", () => {
    const { store, clock } = make({ createRateMax: 3, createRateWindowMs: 10_000, maxSessions: 100 });
    const attempt = () => store.createSession({ experience: linearFixture, rateKey: "k" }).ok;
    expect(attempt()).toBe(true); // t=0
    clock.advance(4_000);
    expect(attempt()).toBe(true); // t=4s
    clock.advance(4_000);
    expect(attempt()).toBe(true); // t=8s
    expect(attempt()).toBe(false); // full
    clock.advance(2_000); // t=10s: first attempt aged out, others still counted
    expect(attempt()).toBe(true);
    expect(attempt()).toBe(false);
    clock.advance(4_000); // t=14s: t=4s attempt aged out
    expect(attempt()).toBe(true);
    expect(attempt()).toBe(false);
  });

  it("rate limit is per key and a window rollover restores the full allowance", () => {
    const { store, clock } = make({ createRateMax: 2, createRateWindowMs: 5_000, maxSessions: 100 });
    for (const key of ["a", "b"]) {
      expect(store.createSession({ experience: linearFixture, rateKey: key }).ok).toBe(true);
      expect(store.createSession({ experience: linearFixture, rateKey: key }).ok).toBe(true);
      expect(store.createSession({ experience: linearFixture, rateKey: key }).ok).toBe(false);
    }
    clock.advance(5_000);
    for (const key of ["a", "b"]) {
      expect(store.createSession({ experience: linearFixture, rateKey: key }).ok).toBe(true);
      expect(store.createSession({ experience: linearFixture, rateKey: key }).ok).toBe(true);
      expect(store.createSession({ experience: linearFixture, rateKey: key }).ok).toBe(false);
    }
  });

  it("rate limit is checked before capacity", () => {
    const { store } = make({ maxSessions: 1, createRateMax: 1 });
    create(store);
    const r = store.createSession({ experience: linearFixture, rateKey: "k" });
    expect(!r.ok && r.error.code).toBe("rateLimited");
  });

});

describe("credentials stay out of state and logs", () => {
  it("no credential appears anywhere in SessionState after creating and joining many vessels", () => {
    const { store } = make();
    const c = create(store);
    const secrets: string[] = [c.joinToken, c.hostCredential];
    for (let i = 0; i < 5; i++) {
      const v = store.addVessel(c.sessionId, c.joinToken, { virtual: i % 2 === 0 });
      if (!v.ok) throw new Error("add failed");
      secrets.push(v.value.reconnectCredential);
    }
    const json = JSON.stringify(store.getRecord(c.sessionId)!.state);
    for (const s of secrets) expect(json).not.toContain(s);
    expect(json).not.toContain("hostCredential");
    expect(json).not.toContain("reconnectCredential");
    expect(json).not.toContain("joinToken");
  });

  it("the store never writes credentials to console during create, join, auth, rejection and delete", () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
    const out = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const err = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const { store } = make();
    const c = create(store);
    const v = store.addVessel(c.sessionId, c.joinToken);
    if (!v.ok) throw new Error("add failed");
    store.authorizeHost(c.sessionId, c.hostCredential);
    store.authorizeHost(c.sessionId, "bad");
    store.authorizeJoin(c.sessionId, "bad");
    store.authenticateVessel(c.sessionId, v.value.vesselId, v.value.reconnectCredential);
    store.authenticateVessel(c.sessionId, v.value.vesselId, "bad");
    store.deleteSession(c.sessionId);

    const logged = [...spies.flatMap((s) => s.mock.calls), ...out.mock.calls, ...err.mock.calls].map((a) => JSON.stringify(a)).join("\n");
    for (const s of [c.joinToken, c.hostCredential, v.value.reconnectCredential]) expect(logged).not.toContain(s);
  });

  it("error results never echo the supplied or expected credentials", () => {
    const { store } = make();
    const c = create(store);
    const errs = [
      store.authorizeHost(c.sessionId, "supplied-secret-1"),
      store.authorizeJoin(c.sessionId, "supplied-secret-2"),
      store.authenticateVessel(c.sessionId, "vid", "supplied-secret-3"),
    ];
    for (const r of errs) {
      const text = JSON.stringify(r);
      expect(text).not.toContain("supplied-secret");
      expect(text).not.toContain(c.joinToken);
      expect(text).not.toContain(c.hostCredential);
    }
  });

  it("vessel credentials live in the record map, not on the Vessel objects", () => {
    const { store } = make();
    const c = create(store);
    const v = store.addVessel(c.sessionId, c.joinToken);
    if (!v.ok) throw new Error("add failed");
    const rec = store.getRecord(c.sessionId)!;
    expect(rec.vesselCredentials.get(v.value.vesselId)).toBe(v.value.reconnectCredential);
    for (const vessel of rec.state.vessels) {
      expect(Object.values(vessel)).not.toContain(v.value.reconnectCredential);
    }
  });
});

describe("deleteSession", () => {
  it("clears every grace timer, all vessel and host bindings, and leaves other sessions untouched", () => {
    const { store, clock } = make();
    const a = create(store, "a");
    const b = create(store, "b");
    const ra = store.getRecord(a.sessionId)!;
    const rb = store.getRecord(b.sessionId)!;
    const va = store.addVessel(a.sessionId, a.joinToken);
    const vb = store.addVessel(a.sessionId, a.joinToken);
    const vo = store.addVessel(b.sessionId, b.joinToken);
    if (!va.ok || !vb.ok || !vo.ok) throw new Error("add failed");
    store.bindHost(ra, "ha");
    store.bindVessel(ra, va.value.vesselId, "sa1");
    store.bindVessel(ra, vb.value.vesselId, "sa2");
    store.bindVessel(rb, vo.value.vesselId, "sb1");
    ra.graceTimers.set(va.value.vesselId, clock.setTimeout(() => undefined, 3000));
    ra.graceTimers.set(vb.value.vesselId, clock.setTimeout(() => undefined, 3000));
    rb.graceTimers.set(vo.value.vesselId, clock.setTimeout(() => undefined, 3000));
    expect(clock.pendingCount).toBe(3);

    store.deleteSession(a.sessionId);

    expect(clock.pendingCount).toBe(1);
    for (const sid of ["ha", "sa1", "sa2"]) expect(store.getBinding(sid)).toBeUndefined();
    expect(store.getBinding("sb1")).toBeDefined();
    expect(store.authorizeHost(a.sessionId, a.hostCredential).ok).toBe(false);
    expect(store.authorizeJoin(a.sessionId, a.joinToken).ok).toBe(false);
    expect(store.authenticateVessel(a.sessionId, va.value.vesselId, va.value.reconnectCredential).ok).toBe(false);
    expect(store.getRecord(b.sessionId)).toBe(rb);
  });

  it("a timer cleared by deleteSession never fires", () => {
    const { store, clock } = make();
    const c = create(store);
    const rec = store.getRecord(c.sessionId)!;
    const fired = vi.fn();
    rec.graceTimers.set("v", clock.setTimeout(fired, 3000));
    store.deleteSession(c.sessionId);
    clock.advance(10_000);
    expect(fired).not.toHaveBeenCalled();
  });
});

describe("ExpirySweeper boundaries and scale", () => {
  const setup = (opts: { idleExpiryMs?: number; maxLifetimeMs?: number } = {}) => {
    const clock = new ManualClock(0);
    const store = new SessionStore({ clock, maxSessions: 500, createRateMax: 10_000 });
    const calls: Array<[string, string]> = [];
    const sweeper = new ExpirySweeper({ store, clock, ...opts, onExpire: (r, reason) => calls.push([r.sessionId, reason]) });
    return { clock, store, sweeper, calls };
  };

  it("idle: one ms before the limit survives, exactly at the limit expires", () => {
    const { clock, sweeper, store } = setup({ idleExpiryMs: 1000, maxLifetimeMs: 100_000 });
    const id = create(store).sessionId;
    clock.advance(999);
    expect(sweeper.sweep()).toEqual([]);
    clock.advance(1);
    expect(sweeper.sweep()).toEqual([id]);
  });

  it("max lifetime: exactly at the limit expires as maxAge even with fresh activity", () => {
    const { clock, sweeper, store, calls } = setup({ idleExpiryMs: 1000, maxLifetimeMs: 5000 });
    const id = create(store).sessionId;
    for (let i = 0; i < 4; i++) {
      clock.advance(1000 - 1);
      store.touch(id);
      clock.advance(1);
      store.touch(id);
    }
    // t=4000: alive. Reach 4999, touch, still alive.
    clock.advance(999);
    store.touch(id);
    expect(sweeper.sweep()).toEqual([]);
    clock.advance(1);
    store.touch(id);
    expect(sweeper.sweep()).toEqual([id]);
    expect(calls).toEqual([[id, "maxAge"]]);
  });

  it("sweeps many sessions at once, removing only the expired ones", () => {
    const { clock, sweeper, store, calls } = setup();
    const old: string[] = [];
    for (let i = 0; i < 100; i++) old.push(create(store, `old-${i}`).sessionId);
    clock.advance(20 * MIN);
    const fresh: string[] = [];
    for (let i = 0; i < 100; i++) fresh.push(create(store, `fresh-${i}`).sessionId);
    // Keep a quarter of the old ones alive.
    const kept = old.slice(0, 25);
    clock.advance(9 * MIN);
    for (const id of kept) store.touch(id);
    clock.advance(1 * MIN); // old untouched: idle 30 min. kept: idle 1 min. fresh: idle 10 min.

    const removed = sweeper.sweep();
    expect(new Set(removed)).toEqual(new Set(old.slice(25)));
    expect(removed).toHaveLength(75);
    expect(calls).toHaveLength(75);
    expect(calls.every(([, reason]) => reason === "idle")).toBe(true);
    expect(store.sessionCount).toBe(125);
    for (const id of [...kept, ...fresh]) expect(store.getRecord(id)).toBeDefined();
  });

  it("expiry cancels grace timers and drops bindings of the expired session", () => {
    const { clock, sweeper, store } = setup();
    const c = create(store);
    const rec = store.getRecord(c.sessionId)!;
    store.bindHost(rec, "h");
    rec.graceTimers.set("v", clock.setTimeout(() => undefined, 5 * MIN * 100));
    clock.advance(30 * MIN);
    // The timer is still pending in the clock until the sweep deletes the session.
    expect(clock.pendingCount).toBe(1);
    expect(sweeper.sweep()).toEqual([c.sessionId]);
    expect(clock.pendingCount).toBe(0);
    expect(store.getBinding("h")).toBeUndefined();
  });

  it("a second sweep after expiry is a no-op, and an empty store sweeps cleanly", () => {
    const { clock, sweeper, store } = setup();
    expect(sweeper.sweep()).toEqual([]);
    create(store);
    clock.advance(30 * MIN);
    expect(sweeper.sweep()).toHaveLength(1);
    expect(sweeper.sweep()).toEqual([]);
  });

  it("a throwing onExpire for one session does not stop the others from expiring", () => {
    const clock = new ManualClock(0);
    const store = new SessionStore({ clock, createRateMax: 100 });
    const ids = [create(store, "a").sessionId, create(store, "b").sessionId, create(store, "c").sessionId];
    const sweeper = new ExpirySweeper({
      store,
      clock,
      onExpire: (r) => {
        if (r.sessionId === ids[0]) throw new Error("boom");
      },
    });
    clock.advance(30 * MIN);
    expect(sweeper.sweep()).toEqual(ids);
    expect(store.sessionCount).toBe(0);
  });
});
