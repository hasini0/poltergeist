import type { Clock, TimerHandle } from "./clock.ts";
import type { SessionRecord, SessionStore } from "./sessionStore.ts";

export const DEFAULT_IDLE_EXPIRY_MS = 30 * 60_000;
export const DEFAULT_MAX_LIFETIME_MS = 6 * 60 * 60_000;
export const DEFAULT_SWEEP_INTERVAL_MS = 60_000;

export type ExpiryReason = "idle" | "maxAge";

export interface ExpirySweeperOptions {
  readonly store: SessionStore;
  readonly clock: Clock;
  /** Called before the session is deleted, so the gateway can emit `session:expired` and disconnect sockets. */
  readonly onExpire?: (record: SessionRecord, reason: ExpiryReason) => void;
  /** Idle time since `lastActivityAt` at which a session expires. Default 30 min. */
  readonly idleExpiryMs?: number;
  /** Age since `createdAt` at which a session expires regardless of activity. Default 6 h. */
  readonly maxLifetimeMs?: number;
  /** Time between sweeps. Default 60 s. */
  readonly sweepIntervalMs?: number;
}

/** Periodically deletes sessions that are idle or too old. All timing uses the injected Clock. */
export class ExpirySweeper {
  private readonly store: SessionStore;
  private readonly clock: Clock;
  private readonly onExpire: ((record: SessionRecord, reason: ExpiryReason) => void) | undefined;
  private readonly idleExpiryMs: number;
  private readonly maxLifetimeMs: number;
  private readonly sweepIntervalMs: number;
  private timer: TimerHandle | null = null;

  constructor(opts: ExpirySweeperOptions) {
    this.store = opts.store;
    this.clock = opts.clock;
    this.onExpire = opts.onExpire;
    this.idleExpiryMs = opts.idleExpiryMs ?? DEFAULT_IDLE_EXPIRY_MS;
    this.maxLifetimeMs = opts.maxLifetimeMs ?? DEFAULT_MAX_LIFETIME_MS;
    this.sweepIntervalMs = opts.sweepIntervalMs ?? DEFAULT_SWEEP_INTERVAL_MS;
  }

  get running(): boolean {
    return this.timer !== null;
  }

  /** Begin sweeping on the interval. Calling it while running does nothing. */
  start(): void {
    if (this.timer !== null) return;
    this.arm();
  }

  /** Cancel the pending sweep. Safe to call repeatedly. */
  stop(): void {
    if (this.timer === null) return;
    this.clock.clearTimeout(this.timer);
    this.timer = null;
  }

  /**
   * Expire every session past its limits. Max lifetime wins when both apply.
   * For each one: `onExpire(record, reason)` runs first, then the store deletes it (clearing grace timers).
   * A throwing callback does not stop the session from being deleted or the sweep from continuing.
   * Returns the ids removed.
   */
  sweep(): string[] {
    const now = this.clock.now();
    const removed: string[] = [];
    for (const record of this.store.listSessions()) {
      let reason: ExpiryReason | null = null;
      if (now - record.createdAt >= this.maxLifetimeMs) reason = "maxAge";
      else if (now - record.lastActivityAt >= this.idleExpiryMs) reason = "idle";
      if (reason === null) continue;
      try {
        this.onExpire?.(record, reason);
      } catch {
        // The gateway callback must not keep an expired session alive.
      }
      this.store.deleteSession(record.sessionId);
      removed.push(record.sessionId);
    }
    return removed;
  }

  private arm(): void {
    const handle = this.clock.setTimeout(() => {
      if (this.timer !== handle) return;
      this.timer = null;
      try {
        this.sweep();
      } finally {
        this.arm();
      }
    }, this.sweepIntervalMs);
    this.timer = handle;
    // Real timers must not keep the process alive.
    (handle as unknown as { unref?: () => void }).unref?.();
  }
}
