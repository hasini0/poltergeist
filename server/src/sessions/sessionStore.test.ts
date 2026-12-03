import { describe, expect, it } from "vitest";
import { branchingFixture, linearFixture } from "../../../shared/src/__fixtures__/experiences.ts";
import { ManualClock } from "./clock.ts";
import { COMMAND_ID_CACHE_MAX, SessionStore } from "./sessionStore.ts";
import type { CreatedSession } from "./sessionStore.ts";

const make = (opts: ConstructorParameters<typeof SessionStore>[0] = {}) => {
  const clock = new ManualClock(1_000);
  return { clock, store: new SessionStore({ clock, ...opts }) };
};
const create = (store: SessionStore, extra: Record<string, unknown> = {}, rateKey = "1.1.1.1"): CreatedSession => {
  const r = store.createSession({ experience: linearFixture, rateKey, ...extra });
  if (!r.ok) throw new Error(`create failed: ${r.error.code}`);
  return r.value;
};

describe("createSession", () => {
  it("builds a lobby/dormant/revision 0 state with defaults and a join path of id + token only", () => {
    const { store, clock } = make();
    const c = create(store);
    const rec = store.getRecord(c.sessionId)!;
    expect(rec.state.phase).toBe("lobby");
    expect(rec.state.spirit.lifecycle).toBe("dormant");
    expect(rec.state.revision).toBe(0);
    expect(rec.state.graceMs).toBe(3000);
    expect(rec.state.sessionDefaultIntensity).toBe("friendly");
    expect(rec.createdAt).toBe(clock.now());
    expect(c.joinPath).toBe(`/join/${c.sessionId}?t=${c.joinToken}`);
    expect(c.joinPath).not.toContain(c.hostCredential);
    expect(JSON.stringify(rec.state)).not.toContain(c.hostCredential);
    expect(JSON.stringify(rec.state)).not.toContain(c.joinToken);
  });

  it("honours intensity and graceMs", () => {
    const { store } = make();
    const c = create(store, { intensity: "haunted", graceMs: 5000 });
    const s = store.getRecord(c.sessionId)!.state;
    expect(s.sessionDefaultIntensity).toBe("haunted");
    expect(s.graceMs).toBe(5000);
  });

  it.each([999, 60001, 1500.5, "3000", null, Number.NaN])("rejects graceMs %s", (graceMs) => {
    const { store } = make();
    const r = store.createSession({ experience: linearFixture, graceMs, rateKey: "a" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("invalidCommand");
    expect(store.sessionCount).toBe(0);
  });

  it("accepts the graceMs boundaries 1000 and 60000", () => {
    const { store } = make();
    expect(store.createSession({ experience: linearFixture, graceMs: 1000, rateKey: "a" }).ok).toBe(true);
    expect(store.createSession({ experience: linearFixture, graceMs: 60000, rateKey: "a" }).ok).toBe(true);
  });

  it("rejects a bad intensity", () => {
    const { store } = make();
    const r = store.createSession({ experience: linearFixture, intensity: "loud", rateKey: "a" });
    expect(!r.ok && r.error.code).toBe("invalidCommand");
  });

  it("rejects an invalid experience with issue strings and creates nothing", () => {
    const { store } = make();
    const bad = { ...linearFixture, startNodeId: "nope" };
    const r = store.createSession({ experience: bad, rateKey: "a" });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe("invalidExperience");
      expect(r.error.issues?.length).toBeGreaterThan(0);
      expect(r.error.issues?.every((i) => typeof i === "string")).toBe(true);
    }
    expect(store.sessionCount).toBe(0);
  });

  it.each([null, "x", 42, []])("rejects non-object experience %j", (experience) => {
    const { store } = make();
    const r = store.createSession({ experience, rateKey: "a" });
    expect(!r.ok && r.error.code).toBe("invalidExperience");
  });

  it("rejects an experience over 256 KB with payloadTooLarge", () => {
    const { store } = make();
    const big = { ...linearFixture, synopsis: "x".repeat(300 * 1024) };
    const r = store.createSession({ experience: big, rateKey: "a" });
    expect(!r.ok && r.error.code).toBe("payloadTooLarge");
    expect(store.sessionCount).toBe(0);
  });
});

describe("limits", () => {
  it("enforces maxSessions with capacity and frees a slot on delete", () => {
    const { store } = make({ maxSessions: 2, createRateMax: 100 });
    const a = create(store);
    create(store);
    const r = store.createSession({ experience: linearFixture, rateKey: "x" });
    expect(!r.ok && r.error.code).toBe("capacity");
    store.deleteSession(a.sessionId);
    expect(store.createSession({ experience: linearFixture, rateKey: "x" }).ok).toBe(true);
  });

  it("defaults maxSessions to 50", () => {
    const { store } = make({ createRateMax: 1000 });
    for (let i = 0; i < 50; i++) create(store);
    const r = store.createSession({ experience: linearFixture, rateKey: "z" });
    expect(!r.ok && r.error.code).toBe("capacity");
  });

  it("rate limits creates per key: 10 per 60 s, then rateLimited, then recovers (ManualClock)", () => {
    const { store, clock } = make({ maxSessions: 100 });
    for (let i = 0; i < 10; i++) create(store, {}, "addr-1");
    const r = store.createSession({ experience: linearFixture, rateKey: "addr-1" });
    expect(!r.ok && r.error.code).toBe("rateLimited");
    // A different address is unaffected.
    expect(store.createSession({ experience: linearFixture, rateKey: "addr-2" }).ok).toBe(true);
    clock.advance(59_999);
    expect(store.createSession({ experience: linearFixture, rateKey: "addr-1" }).ok).toBe(false);
    clock.advance(1);
    expect(store.createSession({ experience: linearFixture, rateKey: "addr-1" }).ok).toBe(true);
  });

  it("counts rejected attempts toward the rate limit", () => {
    const { store } = make({ createRateMax: 2 });
    store.createSession({ experience: null, rateKey: "k" });
    store.createSession({ experience: null, rateKey: "k" });
    const r = store.createSession({ experience: linearFixture, rateKey: "k" });
    expect(!r.ok && r.error.code).toBe("rateLimited");
  });

  it("caps vessels per session at 16 with capacity", () => {
    const { store } = make();
    const c = create(store);
    for (let i = 0; i < 16; i++) expect(store.addVessel(c.sessionId, c.joinToken).ok).toBe(true);
    const r = store.addVessel(c.sessionId, c.joinToken);
    expect(!r.ok && r.error.code).toBe("capacity");
    expect(store.getRecord(c.sessionId)!.state.vessels).toHaveLength(16);
  });

  it("keeps only the last 500 command ids", () => {
    const { store } = make();
    const rec = store.getRecord(create(store).sessionId)!;
    for (let i = 0; i < COMMAND_ID_CACHE_MAX + 10; i++) store.rememberCommandId(rec, `cmd-${i}`, i);
    expect(rec.commandIds.size).toBe(COMMAND_ID_CACHE_MAX);
    expect(store.lookupCommandId(rec, "cmd-0")).toBeUndefined();
    expect(store.lookupCommandId(rec, "cmd-509")).toBe(509);
  });
});

describe("credentials", () => {
  it("unknown session and wrong credential are indistinguishable (host and join)", () => {
    const { store } = make();
    const c = create(store);
    const errs = [
      store.authorizeHost("missing", c.hostCredential),
      store.authorizeHost(c.sessionId, "wrong"),
      store.authorizeHost(c.sessionId, c.joinToken),
      store.authorizeHost(c.sessionId, undefined),
      store.authorizeJoin("missing", c.joinToken),
      store.authorizeJoin(c.sessionId, "wrong"),
      store.authorizeJoin(c.sessionId, c.hostCredential),
      store.addVessel("missing", c.joinToken),
      store.addVessel(c.sessionId, "wrong"),
    ].map((r) => (r.ok ? null : JSON.stringify(r.error)));
    expect(new Set(errs).size).toBe(1);
    expect(JSON.parse(errs[0]!)).toMatchObject({ code: "notAuthorized" });
  });

  it("accepts the right host credential and join token", () => {
    const { store } = make();
    const c = create(store);
    expect(store.authorizeHost(c.sessionId, c.hostCredential).ok).toBe(true);
    expect(store.authorizeJoin(c.sessionId, c.joinToken).ok).toBe(true);
  });

  it("a participant join token is not a host credential", () => {
    const { store } = make();
    const c = create(store);
    expect(store.authorizeHost(c.sessionId, c.joinToken).ok).toBe(false);
  });
});

describe("vessels", () => {
  it("registers vessels with increasing seq, virtual flag, defaults, and keeps credentials out of state", () => {
    const { store } = make();
    const c = create(store);
    const a = store.addVessel(c.sessionId, c.joinToken);
    const b = store.addVessel(c.sessionId, c.joinToken, { virtual: true });
    if (!a.ok || !b.ok) throw new Error("add failed");
    expect([a.value.seq, b.value.seq]).toEqual([0, 1]);
    expect(a.value.vesselId).not.toBe(b.value.vesselId);
    const rec = store.getRecord(c.sessionId)!;
    expect(rec.state.nextSeq).toBe(2);
    expect(rec.state.revision).toBe(0);
    const [va, vb] = rec.state.vessels;
    expect(va).toMatchObject({ virtual: false, connected: false, severed: false, role: null });
    expect(vb).toMatchObject({ virtual: true, seq: 1 });
    expect(va!.preferences).toEqual({ intensityOverride: "default", reducedMotion: false, captions: true, sound: false });
    const json = JSON.stringify(rec.state);
    expect(json).not.toContain(a.value.reconnectCredential);
    expect(json).not.toContain(b.value.reconnectCredential);
  });

  it("authenticates by reconnect credential; wrong/unknown cases are indistinguishable", () => {
    const { store } = make();
    const c = create(store);
    const other = create(store);
    const a = store.addVessel(c.sessionId, c.joinToken);
    if (!a.ok) throw new Error("add failed");
    expect(store.authenticateVessel(c.sessionId, a.value.vesselId, a.value.reconnectCredential).ok).toBe(true);
    const errs = [
      store.authenticateVessel(c.sessionId, a.value.vesselId, "wrong"),
      store.authenticateVessel(c.sessionId, "no-such-vessel", a.value.reconnectCredential),
      store.authenticateVessel("missing", a.value.vesselId, a.value.reconnectCredential),
      store.authenticateVessel(other.sessionId, a.value.vesselId, a.value.reconnectCredential),
    ].map((r) => (r.ok ? null : JSON.stringify(r.error)));
    expect(new Set(errs).size).toBe(1);
    expect(JSON.parse(errs[0]!).code).toBe("notAuthorized");
  });

  it("refuses rejoin of a severed vessel with vesselSevered, but only for the credential holder", () => {
    const { store } = make();
    const c = create(store);
    const a = store.addVessel(c.sessionId, c.joinToken);
    if (!a.ok) throw new Error("add failed");
    const rec = store.getRecord(c.sessionId)!;
    rec.state = { ...rec.state, vessels: rec.state.vessels.map((v) => ({ ...v, severed: true })) };
    const good = store.authenticateVessel(c.sessionId, a.value.vesselId, a.value.reconnectCredential);
    expect(!good.ok && good.error.code).toBe("vesselSevered");
    const bad = store.authenticateVessel(c.sessionId, a.value.vesselId, "wrong");
    expect(!bad.ok && bad.error.code).toBe("notAuthorized");
  });
});

describe("socket bindings (one socket, one vessel)", () => {
  it("refuses to bind one socket to two identities and evicts the previous socket on takeover", () => {
    const { store } = make();
    const c = create(store);
    const a = store.addVessel(c.sessionId, c.joinToken);
    const b = store.addVessel(c.sessionId, c.joinToken);
    if (!a.ok || !b.ok) throw new Error("add failed");
    const rec = store.getRecord(c.sessionId)!;
    expect(store.bindVessel(rec, a.value.vesselId, "s1")).toEqual({ ok: true, value: { previousSocketId: null } });
    const second = store.bindVessel(rec, b.value.vesselId, "s1");
    expect(!second.ok && second.error.code).toBe("forbidden");
    const host = store.bindHost(rec, "s1");
    expect(!host.ok && host.error.code).toBe("forbidden");
    expect(store.bindVessel(rec, a.value.vesselId, "s2")).toEqual({ ok: true, value: { previousSocketId: "s1" } });
    expect(store.getBinding("s1")).toBeUndefined();
    // A stale disconnect from the evicted socket does not clear the new binding.
    store.unbindSocket("s1");
    expect(rec.vesselSocketIds.get(a.value.vesselId)).toBe("s2");
    store.unbindSocket("s2");
    expect(rec.vesselSocketIds.size).toBe(0);
  });

  it("binds the host seat and evicts the earlier host socket", () => {
    const { store } = make();
    const rec = store.getRecord(create(store).sessionId)!;
    store.bindHost(rec, "h1");
    expect(store.bindHost(rec, "h2")).toEqual({ ok: true, value: { previousSocketId: "h1" } });
    expect(rec.hostSocketId).toBe("h2");
  });
});

describe("isolation and lifecycle", () => {
  it("sessions hold separate state, tokens and vessels", () => {
    const { store } = make();
    const a = create(store);
    const b = store.createSession({ experience: branchingFixture, rateKey: "b" });
    if (!b.ok) throw new Error("create failed");
    const ra = store.getRecord(a.sessionId)!;
    const rb = store.getRecord(b.value.sessionId)!;
    expect(ra.state).not.toBe(rb.state);
    expect(ra.state.experience).not.toBe(linearFixture);
    expect(ra.state.experience.id).not.toBe(rb.state.experience.id);
    expect(new Set([a.joinToken, b.value.joinToken, a.hostCredential, b.value.hostCredential, a.sessionId, b.value.sessionId]).size).toBe(6);
    store.addVessel(a.sessionId, a.joinToken);
    expect(ra.state.vessels).toHaveLength(1);
    expect(rb.state.vessels).toHaveLength(0);
    // Tokens do not cross sessions.
    expect(store.authorizeJoin(b.value.sessionId, a.joinToken).ok).toBe(false);
    expect(store.authorizeHost(b.value.sessionId, a.hostCredential).ok).toBe(false);
    expect(store.addVessel(b.value.sessionId, a.joinToken).ok).toBe(false);
    expect(rb.state.vessels).toHaveLength(0);
    expect(ra.commandIds).not.toBe(rb.commandIds);
    store.rememberCommandId(ra, "same-command-id", 1);
    expect(store.lookupCommandId(rb, "same-command-id")).toBeUndefined();
  });

  it("does not alias the caller's experience object", () => {
    const { store } = make();
    const input = structuredClone(linearFixture);
    const c = create(store, { experience: input });
    input.title = "mutated";
    expect(store.getRecord(c.sessionId)!.state.experience.title).not.toBe("mutated");
  });

  it("touch updates lastActivityAt from the clock", () => {
    const { store, clock } = make();
    const c = create(store);
    clock.advance(5000);
    store.touch(c.sessionId);
    expect(store.getRecord(c.sessionId)!.lastActivityAt).toBe(6000);
    expect(store.getRecord(c.sessionId)!.createdAt).toBe(1000);
  });

  it("deleteSession removes the record, clears grace timers and drops bindings", () => {
    const { store, clock } = make();
    const c = create(store);
    const rec = store.getRecord(c.sessionId)!;
    store.bindHost(rec, "h");
    rec.graceTimers.set("v", clock.setTimeout(() => undefined, 3000));
    expect(clock.pendingCount).toBe(1);
    expect(store.deleteSession(c.sessionId)).toBe(rec);
    expect(store.getRecord(c.sessionId)).toBeUndefined();
    expect(store.sessionCount).toBe(0);
    expect(clock.pendingCount).toBe(0);
    expect(store.getBinding("h")).toBeUndefined();
    expect(store.deleteSession(c.sessionId)).toBeUndefined();
  });
});
