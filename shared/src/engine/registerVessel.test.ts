import { describe, expect, it } from "vitest";
import { linearFixture } from "../__fixtures__/experiences.ts";
import type { Command } from "../protocol/commands.ts";
import { createSessionState } from "./createSessionState.ts";
import type { Ctx } from "./ctx.ts";
import { MAX_VESSELS_PER_SESSION, registerVessel } from "./registerVessel.ts";
import { reduce } from "./reduce.ts";

const ctx: Ctx = { now: 1000, newId: () => "unused" };
const fresh = () => createSessionState(linearFixture, {}, { now: 1000, newId: () => "sess-1" });

describe("registerVessel", () => {
  it("adds a vessel with seq from nextSeq and Requirement 4.6 defaults, without bumping revision", () => {
    const s0 = fresh();
    const r = registerVessel(s0, { vesselId: "v1" }, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.vessels).toHaveLength(s0.vessels.length + 1);
    expect(r.state.vessels.at(-1)).toEqual({
      vesselId: "v1",
      seq: s0.nextSeq,
      role: null,
      virtual: false,
      connected: false,
      severed: false,
      preferences: { intensityOverride: "default", reducedMotion: false, captions: true, sound: false },
    });
    expect(r.state.nextSeq).toBe(s0.nextSeq + 1);
    expect(r.state.revision).toBe(s0.revision);
  });

  it("honours virtual and does not mutate the input", () => {
    const s0 = Object.freeze({ ...fresh(), vessels: Object.freeze([]) as never });
    const r = registerVessel(s0, { vesselId: "v1", virtual: true }, ctx);
    expect(r.ok && r.state.vessels[0]!.virtual).toBe(true);
    expect(s0.vessels).toHaveLength(0);
  });

  it("rejects a duplicate vesselId with invalidTarget", () => {
    const a = registerVessel(fresh(), { vesselId: "v1" }, ctx);
    if (!a.ok) throw new Error("setup");
    const b = registerVessel(a.state, { vesselId: "v1" }, ctx);
    expect(!b.ok && b.error.code).toBe("invalidTarget");
  });

  it("rejects the 17th vessel with capacity, and honours a lower maxVessels", () => {
    let s = fresh();
    for (let i = 0; i < MAX_VESSELS_PER_SESSION; i++) {
      const r = registerVessel(s, { vesselId: `v${i}` }, ctx);
      if (!r.ok) throw new Error("setup");
      s = r.state;
    }
    const over = registerVessel(s, { vesselId: "extra" }, ctx);
    expect(!over.ok && over.error.code).toBe("capacity");

    const low = registerVessel(fresh(), { vesselId: "a" }, ctx, { maxVessels: 0 });
    expect(!low.ok && low.error.code).toBe("capacity");
    // A larger option cannot exceed the hard limit.
    const high = registerVessel(s, { vesselId: "extra" }, ctx, { maxVessels: 99 });
    expect(!high.ok && high.error.code).toBe("capacity");
  });

  it("leaves the registered vessel usable: vesselConnected is accepted", () => {
    const r = registerVessel(fresh(), { vesselId: "v1" }, ctx);
    if (!r.ok) throw new Error("setup");
    const cmd = { type: "vesselConnected", commandId: "cmd-00000001", vesselId: "v1" } as Command;
    const out = reduce(r.state, cmd, { kind: "system" }, ctx);
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.state.revision).toBeGreaterThan(r.state.revision);
  });
});
