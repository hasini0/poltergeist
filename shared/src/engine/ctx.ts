import type { EngineError } from "../protocol/errors.ts";
import type { DomainEvent } from "../protocol/events.ts";
import type { SessionState } from "../schema/sessionState.ts";

/** The only sources of time and ids inside the engine. */
export interface Ctx {
  /** Milliseconds. The only time source inside the engine. */
  readonly now: number;
  /** The only id source. Deterministic in tests. */
  readonly newId: () => string;
}

export type ReduceResult =
  | { readonly ok: true; readonly state: SessionState; readonly events: DomainEvent[] }
  | { readonly ok: false; readonly error: EngineError };
