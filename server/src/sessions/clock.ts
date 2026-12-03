/** Injectable time source. All server timers (grace, expiry, sweeper) use this so tests never sleep. */
declare const timerBrand: unique symbol;

/** Opaque handle returned by `Clock.setTimeout`. */
export interface TimerHandle {
  readonly [timerBrand]: true;
}

export interface Clock {
  /** Epoch milliseconds. */
  now(): number;
  setTimeout(fn: () => void, ms: number): TimerHandle;
  clearTimeout(handle: TimerHandle): void;
}

export const systemClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms) as unknown as TimerHandle,
  clearTimeout: (handle) => globalThis.clearTimeout(handle as unknown as NodeJS.Timeout),
};

interface PendingTimer {
  readonly id: number;
  readonly dueAt: number;
  readonly fn: () => void;
}

/** Deterministic clock for tests. Timers fire only when `advance` moves time past them. */
export class ManualClock implements Clock {
  private current: number;
  private nextId = 1;
  private pending = new Map<number, PendingTimer>();

  constructor(startMs = 0) {
    this.current = startMs;
  }

  now(): number {
    return this.current;
  }

  setTimeout(fn: () => void, ms: number): TimerHandle {
    const id = this.nextId++;
    this.pending.set(id, { id, dueAt: this.current + Math.max(0, ms), fn });
    return id as unknown as TimerHandle;
  }

  clearTimeout(handle: TimerHandle): void {
    this.pending.delete(handle as unknown as number);
  }

  /** Number of timers that have not fired or been cleared. */
  get pendingCount(): number {
    return this.pending.size;
  }

  /**
   * Move time forward by `ms`, firing due timers in due-time order (ties by creation order).
   * Timers scheduled by a callback that fall inside the window also fire.
   */
  advance(ms: number): void {
    if (ms < 0) throw new RangeError("advance requires a non-negative duration");
    const target = this.current + ms;
    for (;;) {
      let next: PendingTimer | undefined;
      for (const t of this.pending.values()) {
        if (t.dueAt <= target && (!next || t.dueAt < next.dueAt || (t.dueAt === next.dueAt && t.id < next.id))) {
          next = t;
        }
      }
      if (!next) break;
      this.pending.delete(next.id);
      this.current = Math.max(this.current, next.dueAt);
      next.fn();
    }
    this.current = target;
  }
}
