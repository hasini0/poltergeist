import type { Actor, Command } from "@poltergeist/shared";
import type { Clock, TimerHandle } from "./clock.ts";
import type { CommandOutcome, CommandQueue } from "./commandQueue.ts";
import type { SessionRecord, SessionStore } from "./sessionStore.ts";
import { mintSessionId } from "./tokens.ts";

/**
 * Why a vessel's socket went away. Maps onto the protocol's `vesselDisconnected.cause`:
 * "deliberate" = client close, page unload, or a server-side disconnect after sever;
 * "network"    = heartbeat timeout / transport failure.
 */
export type DisconnectCause = "deliberate" | "network";

export interface PresenceOptions {
  readonly queue: CommandQueue;
  readonly store: SessionStore;
  readonly clock: Clock;
  /** Command id source (defaults to a secure mint). */
  readonly newCommandId?: () => string;
}

export interface Presence {
  /** Submit system `vesselDisconnected`. Rejections (unknown / already disconnected) are a normal no-op. */
  onVesselDisconnected(record: SessionRecord, vesselId: string, cause: DisconnectCause): Promise<CommandOutcome>;
  /** Submit system `vesselConnected`. Cancels a pending grace timer when the reducer accepts it. */
  onVesselConnected(record: SessionRecord, vesselId: string): Promise<CommandOutcome>;
  /**
   * Make the grace timer match `record.state.pendingRecovery`. Call after EVERY accepted command
   * (the gateway's `onAccepted`), so timers follow severVessel, pause, migrate, reset, resume.
   */
  sync(record: SessionRecord): void;
  /** Cancel timers for one record, or for every record presence has armed when omitted. Idempotent. */
  dispose(record?: SessionRecord): void;
}

const SYSTEM: Actor = { kind: "system" };

interface Armed {
  readonly vesselId: string;
  readonly deadline: number;
}

export function createPresence(opts: PresenceOptions): Presence {
  const { queue, store, clock } = opts;
  const newCommandId = opts.newCommandId ?? mintSessionId;
  /** What each record's single timer was armed for. Also lists every record with a live timer. */
  const armed = new Map<SessionRecord, Armed>();

  function clear(record: SessionRecord): void {
    for (const handle of record.graceTimers.values()) clock.clearTimeout(handle);
    record.graceTimers.clear();
    armed.delete(record);
  }

  function arm(record: SessionRecord, vesselId: string, deadline: number): void {
    const handle: TimerHandle = clock.setTimeout(() => fire(record, vesselId, deadline), Math.max(0, deadline - clock.now()));
    record.graceTimers.set(vesselId, handle);
    armed.set(record, { vesselId, deadline });
  }

  function fire(record: SessionRecord, vesselId: string, deadline: number): void {
    const current = armed.get(record);
    // Superseded or cleared timers are cancelled, but guard anyway.
    if (!current || current.vesselId !== vesselId || current.deadline !== deadline) return;
    record.graceTimers.delete(vesselId);
    armed.delete(record);
    const remaining = deadline - clock.now();
    if (remaining > 0) {
      // A real timer fired marginally early; the reducer would reject. Wait out the remainder.
      arm(record, vesselId, deadline);
      return;
    }
    const command: Command = { type: "graceExpired", commandId: newCommandId(), vesselId };
    // A stale or repeated graceExpired is rejected by the reducer (invalidPhase): a normal no-op.
    void queue.submit(record, { command, actor: SYSTEM }).then(
      () => sync(record),
      () => undefined,
    );
  }

  function sync(record: SessionRecord): void {
    // A deleted session never keeps timers.
    if (store.getRecord(record.sessionId) !== record) {
      clear(record);
      return;
    }
    const pending = record.state.pendingRecovery;
    const current = armed.get(record);
    if (!pending) {
      if (current || record.graceTimers.size > 0) clear(record);
      return;
    }
    if (current && current.vesselId === pending.vesselId && current.deadline === pending.graceDeadline && record.graceTimers.has(pending.vesselId)) {
      return;
    }
    clear(record);
    arm(record, pending.vesselId, pending.graceDeadline);
  }

  async function submitSystem(record: SessionRecord, command: Command): Promise<CommandOutcome> {
    const outcome = await queue.submit(record, { command, actor: SYSTEM });
    sync(record);
    return outcome;
  }

  return {
    onVesselDisconnected: (record, vesselId, cause) =>
      submitSystem(record, { type: "vesselDisconnected", commandId: newCommandId(), vesselId, cause }),
    onVesselConnected: (record, vesselId) =>
      submitSystem(record, { type: "vesselConnected", commandId: newCommandId(), vesselId }),
    sync,
    dispose(record) {
      if (record) {
        clear(record);
        return;
      }
      for (const r of [...armed.keys()]) clear(r);
    },
  };
}
