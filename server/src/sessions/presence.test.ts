import { describe, expect, it } from "vitest";
import type { Actor, Command, VesselRole } from "@poltergeist/shared";
import { linearFixture } from "../../../shared/src/__fixtures__/experiences.ts";
import { ManualClock } from "./clock.ts";
import { CommandQueue } from "./commandQueue.ts";
import { createPresence } from "./presence.ts";
import type { Presence } from "./presence.ts";
import { SessionStore } from "./sessionStore.ts";
import type { SessionRecord } from "./sessionStore.ts";

const HOST: Actor = { kind: "host" };
let n = 0;
const cmd = (type: string, extra: Record<string, unknown> = {}): Command =>
  ({ type, commandId: `cmd-${String(++n).padStart(8, "0")}`, ...extra }) as Command;
const settle = () => new Promise<void>((r) => setImmediate(r));

// linearFixture's first scene accepts portrait and detector.
interface World {
  clock: ManualClock;
  store: SessionStore;
  queue: CommandQueue;
  presence: Presence;
  record: SessionRecord;
  ids: string[];
  host(command: Command): ReturnType<CommandQueue["submit"]>;
}

async function world(roles: (VesselRole | null)[], graceMs?: number, connect: boolean[] = roles.map(() => true)): Promise<World> {
  const clock = new ManualClock(1_000);
  const store = new SessionStore({ clock });
  const created = store.createSession({ experience: linearFixture, rateKey: "k", ...(graceMs ? { graceMs } : {}) });
  if (!created.ok) throw new Error("create failed");
  const record = store.getRecord(created.value.sessionId)!;
  let presence!: Presence;
  let ids = 0;
  const queue = new CommandQueue({ clock, newId: () => `id${++ids}`, onAccepted: (i) => presence.sync(i.record) });
  presence = createPresence({ queue, store, clock });
  const vesselIds: string[] = [];
  for (const _ of roles) {
    const v = store.addVessel(record.sessionId, created.value.joinToken);
    if (!v.ok) throw new Error("addVessel failed");
    vesselIds.push(v.value.vesselId);
  }
  const host = (command: Command) => queue.submit(record, { command, actor: HOST });
  for (let i = 0; i < roles.length; i++) {
    if (connect[i]) await presence.onVesselConnected(record, vesselIds[i]!);
    const role = roles[i];
    if (role) await host(cmd("assignRole", { vesselId: vesselIds[i], role }));
  }
  const started = await host(cmd("start"));
  if (!started.ok) throw new Error(`start failed: ${started.error.code}`);
  return { clock, store, queue, presence, record, ids: vesselIds, host };
}

describe("presence tracker", () => {
  it("disconnect -> grace -> recovers to the fallback vessel through the queue", async () => {
    const w = await world(["portrait", "detector"]);
    const [a, b] = w.ids as [string, string];
    expect(w.record.state.spirit.activeVesselId).toBe(a);
    const out = await w.presence.onVesselDisconnected(w.record, a, "network");
    expect(out.ok).toBe(true);
    expect(w.record.state.pendingRecovery).toEqual({ vesselId: a, graceDeadline: 1_000 + 3000 });
    expect(w.clock.pendingCount).toBe(1);
    expect(w.record.graceTimers.size).toBe(1);

    const rev = w.record.state.revision;
    w.clock.advance(2999);
    await settle();
    expect(w.record.state.revision).toBe(rev);
    w.clock.advance(1);
    await settle();
    expect(w.record.state.spirit.activeVesselId).toBe(b);
    expect(w.record.state.pendingRecovery).toBeNull();
    expect(w.record.state.revision).toBeGreaterThan(rev);
    expect(w.clock.pendingCount).toBe(0);
    expect(w.record.graceTimers.size).toBe(0);
  });

  it("reconnect within grace cancels the timer and keeps the vessel", async () => {
    const w = await world(["portrait", "detector"]);
    const a = w.ids[0]!;
    await w.presence.onVesselDisconnected(w.record, a, "deliberate");
    w.clock.advance(1500);
    const out = await w.presence.onVesselConnected(w.record, a);
    expect(out.ok).toBe(true);
    expect(w.clock.pendingCount).toBe(0);
    const rev = w.record.state.revision;
    w.clock.advance(10_000);
    await settle();
    expect(w.record.state.revision).toBe(rev);
    expect(w.record.state.spirit.activeVesselId).toBe(a);
  });

  it("with no compatible fallback it pauses, and a compatible vessel connecting auto-resumes", async () => {
    // radio is not compatible with the first scene; the detector exists but is not connected yet.
    const w = await world(["portrait", "radio", "detector"], undefined, [true, true, false]);
    const [a, , c] = w.ids as [string, string, string];
    await w.presence.onVesselDisconnected(w.record, a, "network");
    w.clock.advance(3000);
    await settle();
    expect(w.record.state.phase).toBe("paused");
    expect(w.record.state.pauseReason).toBe("noCompatibleVessel");
    expect(w.clock.pendingCount).toBe(0);

    const out = await w.presence.onVesselConnected(w.record, c);
    expect(out.ok).toBe(true);
    expect(w.record.state.phase).toBe("running");
    expect(w.record.state.spirit.activeVesselId).toBe(c);
  });

  it("severVessel uses the same grace window and recovery path", async () => {
    const w = await world(["portrait", "detector"], 5000);
    const [a, b] = w.ids as [string, string];
    const sever = await w.host(cmd("severVessel", { vesselId: a }));
    expect(sever.ok).toBe(true);
    expect(w.record.state.pendingRecovery?.graceDeadline).toBe(1_000 + 5000);
    expect(w.clock.pendingCount).toBe(1);
    // The server then disconnects the severed socket; reducer rejects it (already disconnected).
    const dc = await w.presence.onVesselDisconnected(w.record, a, "deliberate");
    expect(dc.ok).toBe(false);
    expect(w.clock.pendingCount).toBe(1);
    w.clock.advance(4999);
    await settle();
    expect(w.record.state.spirit.activeVesselId).toBe(a);
    w.clock.advance(1);
    await settle();
    expect(w.record.state.spirit.activeVesselId).toBe(b);
    expect(w.clock.pendingCount).toBe(0);
  });

  it("a duplicate disconnect is swallowed and does not add a second timer", async () => {
    const w = await world(["portrait", "detector"]);
    const a = w.ids[0]!;
    await w.presence.onVesselDisconnected(w.record, a, "network");
    const again = await w.presence.onVesselDisconnected(w.record, a, "network");
    expect(again).toMatchObject({ ok: false, error: { code: "invalidTarget" } });
    expect(w.clock.pendingCount).toBe(1);
  });

  it("disconnecting a non-active vessel starts no timer", async () => {
    const w = await world(["portrait", "detector"]);
    await w.presence.onVesselDisconnected(w.record, w.ids[1]!, "network");
    expect(w.clock.pendingCount).toBe(0);
    expect(w.record.state.pendingRecovery).toBeNull();
  });

  it("an early or repeated graceExpired is a harmless rejection", async () => {
    const w = await world(["portrait", "detector"]);
    const a = w.ids[0]!;
    await w.presence.onVesselDisconnected(w.record, a, "network");
    const rev = w.record.state.revision;
    const early = await w.queue.submit(w.record, { command: cmd("graceExpired", { vesselId: a }), actor: { kind: "system" } });
    expect(early).toMatchObject({ ok: false, error: { code: "invalidPhase" } });
    expect(w.record.state.revision).toBe(rev);
    expect(w.clock.pendingCount).toBe(1); // real timer still armed
    w.clock.advance(3000);
    await settle();
    const after = w.record.state.revision;
    const repeat = await w.queue.submit(w.record, { command: cmd("graceExpired", { vesselId: a }), actor: { kind: "system" } });
    expect(repeat.ok).toBe(false);
    expect(w.record.state.revision).toBe(after);
  });

  it("host pause during grace cancels the timer", async () => {
    const w = await world(["portrait", "detector"]);
    await w.presence.onVesselDisconnected(w.record, w.ids[0]!, "network");
    expect(w.clock.pendingCount).toBe(1);
    const paused = await w.host(cmd("pause"));
    expect(paused.ok).toBe(true);
    expect(w.record.state.pendingRecovery).toBeNull();
    expect(w.clock.pendingCount).toBe(0);
    expect(w.record.graceTimers.size).toBe(0);
    const rev = w.record.state.revision;
    w.clock.advance(10_000);
    await settle();
    expect(w.record.state.revision).toBe(rev);
    expect(w.record.state.phase).toBe("paused");
  });

  it("deleting the session clears timers and a late sync does not re-arm", async () => {
    const w = await world(["portrait", "detector"]);
    await w.presence.onVesselDisconnected(w.record, w.ids[0]!, "network");
    expect(w.clock.pendingCount).toBe(1);
    w.store.deleteSession(w.record.sessionId);
    expect(w.clock.pendingCount).toBe(0);
    w.presence.sync(w.record);
    expect(w.clock.pendingCount).toBe(0);
  });

  it("dispose() with no argument cancels every armed timer and is idempotent", async () => {
    const w = await world(["portrait", "detector"]);
    await w.presence.onVesselDisconnected(w.record, w.ids[0]!, "network");
    w.presence.dispose();
    w.presence.dispose(w.record);
    expect(w.clock.pendingCount).toBe(0);
    expect(w.record.graceTimers.size).toBe(0);
  });

  it("uses state.graceMs for the window", async () => {
    const w = await world(["portrait", "detector"], 10_000);
    await w.presence.onVesselDisconnected(w.record, w.ids[0]!, "network");
    expect(w.record.state.graceMs).toBe(10_000);
    w.clock.advance(9_999);
    await settle();
    expect(w.record.state.pendingRecovery).not.toBeNull();
    w.clock.advance(1);
    await settle();
    expect(w.record.state.pendingRecovery).toBeNull();
  });
});
