import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { claimAmbient, hasAmbientListener, markBusy, onAmbient, resetScareBus, sendAmbient, SCARE_MS } from "./scareBus.ts";

describe("scareBus: one scare at a time", () => {
  let now = 100_000;
  beforeEach(() => {
    resetScareBus();
    now = 100_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
  });
  afterEach(() => vi.restoreAllMocks());

  it("lets one ambient scare through, then blocks the next until the page has been quiet", () => {
    expect(claimAmbient("eyes")).toBe(true);
    expect(claimAmbient("shadow")).toBe(false); // still on screen
    now += SCARE_MS.eyes + 5_000;
    expect(claimAmbient("shadow")).toBe(false); // finished, but the quiet gap has not passed
    now += 8_000;
    expect(claimAmbient("shadow")).toBe(true);
  });

  it("story scares (migration, recovery) hold off ambient ones", () => {
    markBusy("resurrect");
    now += SCARE_MS.resurrect - 10;
    expect(claimAmbient("whisper")).toBe(false);
    now += 12_100;
    expect(claimAmbient("whisper")).toBe(true);
  });

  it("delivers ambient requests only to the addressed vessel, and unsubscribes cleanly", () => {
    const a = vi.fn();
    const b = vi.fn();
    const offA = onAmbient("v-a", a);
    onAmbient("v-b", b);
    sendAmbient("v-a", "hand");
    expect(a).toHaveBeenCalledWith("hand", undefined);
    expect(b).not.toHaveBeenCalled();
    offA();
    expect(hasAmbientListener("v-a")).toBe(false);
    sendAmbient("v-a", "hand");
    expect(a).toHaveBeenCalledTimes(1);
  });
});
