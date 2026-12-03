import type { DomainEvent } from "../protocol/events.ts";

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** A domain event before the envelope (`eventId`, `revision`, `index`) is attached. */
export type UnstampedEvent = DistributiveOmit<DomainEvent, "eventId" | "revision" | "index">;

/** Bound of the Session_State event log. */
export const EVENT_LOG_MAX = 50;

/**
 * The ONE place event envelopes are built (reducer, server queue and Local Fallback all use it).
 * Every event gets the NEW revision and `eventId = ${sessionId}:${revision}:${index}`, where
 * `index` is the event's 0-based position in emission order. Pure; returns new objects.
 */
export function stampEvents(
  sessionId: string,
  revision: number,
  events: readonly UnstampedEvent[],
): DomainEvent[] {
  return events.map(
    (event, index) =>
      ({ ...event, eventId: `${sessionId}:${revision}:${index}`, revision, index }) as DomainEvent,
  );
}
