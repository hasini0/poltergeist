import type { Actor, Command, DomainEvent, EngineError, SessionState } from "@poltergeist/shared";
import { reduce } from "@poltergeist/shared";
import { systemClock } from "./clock.ts";
import type { Clock } from "./clock.ts";
import { COMMAND_ID_CACHE_MAX } from "./sessionStore.ts";
import type { SessionRecord } from "./sessionStore.ts";
import { mintSessionId } from "./tokens.ts";

/** What the caller hands the queue. `actor` is the authenticated identity, never read from the command. */
export interface SubmitInput {
  readonly command: Command;
  readonly actor: Actor;
  /** Optional time override (epoch ms). Defaults to the queue's injected clock. */
  readonly now?: number;
}

export type CommandOutcome =
  /** Applied. `state` is the new state (also stored on the record); `events` are already stamped by `reduce`. */
  | { readonly ok: true; readonly duplicate?: false; readonly state: SessionState; readonly events: DomainEvent[]; readonly revision: number }
  /** commandId seen before: nothing applied, revision not bumped. `revision` is what the original produced. */
  | { readonly ok: true; readonly duplicate: true; readonly revision: number }
  /** Rejected. State, revision and the commandId cache are unchanged. */
  | { readonly ok: false; readonly error: EngineError };

export interface AcceptedInfo {
  readonly record: SessionRecord;
  readonly command: Command;
  readonly actor: Actor;
  readonly state: SessionState;
  readonly events: DomainEvent[];
  readonly revision: number;
}

export interface CommandQueueOptions {
  readonly clock?: Clock;
  /** Id source for `ctx.newId`. Defaults to a cryptographically secure mint. */
  readonly newId?: () => string;
  /**
   * Called synchronously after state is committed, before the next queued command runs, so the
   * gateway can broadcast snapshot(R) then events(R) in revision order. Exceptions are swallowed.
   */
  readonly onAccepted?: (info: AcceptedInfo) => void;
}

const internal = (): CommandOutcome => ({
  ok: false,
  error: { code: "internal", message: "Internal error" },
});

/**
 * Per-session serial command queue. Commands for one session run one at a time in arrival order
 * (a promise chain per session); different sessions never block each other. `reduce` itself is
 * synchronous, so each command runs to completion before the next starts. System commands
 * (vesselConnected / vesselDisconnected / graceExpired) go through the same queue.
 *
 * Duplicate handling: only ACCEPTED commands are cached (commandId -> revision, last
 * COMMAND_ID_CACHE_MAX in `record.commandIds`). A rejected command is not cached, so a corrected
 * retry with a new id works, and a retry with the same id is simply re-evaluated.
 *
 * `submit` never rejects or throws. Any exception becomes an `internal` error and leaves state
 * unchanged.
 */
export class CommandQueue {
  private readonly clock: Clock;
  private readonly newId: () => string;
  private readonly onAccepted: ((info: AcceptedInfo) => void) | undefined;
  private readonly tails = new Map<string, Promise<unknown>>();

  constructor(opts: CommandQueueOptions = {}) {
    this.clock = opts.clock ?? systemClock;
    this.newId = opts.newId ?? mintSessionId;
    this.onAccepted = opts.onAccepted;
  }

  /** Number of sessions with work in flight (for tests and leak checks). */
  get activeSessions(): number {
    return this.tails.size;
  }

  submit(record: SessionRecord, input: SubmitInput): Promise<CommandOutcome> {
    const key = record.sessionId;
    const prev = this.tails.get(key) ?? Promise.resolve();
    const run = prev.then(() => this.apply(record, input));
    this.tails.set(key, run);
    void run.then(() => {
      if (this.tails.get(key) === run) this.tails.delete(key);
    });
    return run;
  }

  private apply(record: SessionRecord, input: SubmitInput): CommandOutcome {
    try {
      const { command, actor } = input;
      const commandId = command.commandId;

      const seen = record.commandIds.get(commandId);
      if (seen !== undefined) return { ok: true, duplicate: true, revision: seen };

      const now = input.now ?? this.clock.now();
      const result = reduce(record.state, command, actor, { now, newId: this.newId });
      if (!result.ok) return { ok: false, error: result.error };

      const revision = result.state.revision;
      record.state = result.state;
      remember(record, commandId, revision);
      record.lastActivityAt = now;

      const outcome: CommandOutcome = { ok: true, state: result.state, events: result.events, revision };
      try {
        this.onAccepted?.({ record, command, actor, state: result.state, events: result.events, revision });
      } catch {
        // A broadcast failure must not undo an accepted command or break the queue.
      }
      return outcome;
    } catch {
      return internal();
    }
  }
}

function remember(record: SessionRecord, commandId: string, revision: number): void {
  record.commandIds.delete(commandId);
  record.commandIds.set(commandId, revision);
  while (record.commandIds.size > COMMAND_ID_CACHE_MAX) {
    const oldest = record.commandIds.keys().next();
    if (oldest.done) break;
    record.commandIds.delete(oldest.value);
  }
}
