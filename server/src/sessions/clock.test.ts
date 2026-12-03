import { describe, expect, it } from "vitest";
import { ManualClock, systemClock } from "./clock.js";

describe("ManualClock", () => {
  it("starts at the given time and advances", () => {
    const c = new ManualClock(1000);
    expect(c.now()).toBe(1000);
    c.advance(250);
    expect(c.now()).toBe(1250);
  });

  it("fires a timer only once its delay has elapsed", () => {
    const c = new ManualClock();
    let fired = 0;
    c.setTimeout(() => fired++, 100);
    c.advance(99);
    expect(fired).toBe(0);
    c.advance(1);
    expect(fired).toBe(1);
    c.advance(500);
    expect(fired).toBe(1);
  });

  it("does not fire a cleared timer", () => {
    const c = new ManualClock();
    let fired = 0;
    const h = c.setTimeout(() => fired++, 100);
    c.clearTimeout(h);
    c.advance(1000);
    expect(fired).toBe(0);
    expect(c.pendingCount).toBe(0);
  });

  it("fires in due-time order and reports now() at fire time", () => {
    const c = new ManualClock();
    const log: Array<[string, number]> = [];
    c.setTimeout(() => log.push(["b", c.now()]), 200);
    c.setTimeout(() => log.push(["a", c.now()]), 50);
    c.advance(300);
    expect(log).toEqual([["a", 50], ["b", 200]]);
    expect(c.now()).toBe(300);
  });

  it("fires timers scheduled by callbacks inside the window", () => {
    const c = new ManualClock();
    let inner = 0;
    c.setTimeout(() => {
      c.setTimeout(() => inner++, 10);
    }, 10);
    c.advance(20);
    expect(inner).toBe(1);
  });

  it("rejects negative advance", () => {
    expect(() => new ManualClock().advance(-1)).toThrow(RangeError);
  });
});

describe("systemClock", () => {
  it("returns wall time and can schedule and cancel", () => {
    expect(Math.abs(systemClock.now() - Date.now())).toBeLessThan(1000);
    let fired = false;
    const h = systemClock.setTimeout(() => (fired = true), 5);
    systemClock.clearTimeout(h);
    expect(fired).toBe(false);
  });
});
