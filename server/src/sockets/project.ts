import type { DomainEvent, Intensity, SessionState, Snapshot } from "@poltergeist/shared";
import { effectiveIntensity, projectForHost, projectForVessel } from "@poltergeist/shared";
import type { SessionRecord } from "../sessions/sessionStore.ts";

/** Who receives a projection. */
export type Recipient = { readonly kind: "host" } | { readonly kind: "vessel"; readonly vesselId: string };

/**
 * Snapshot projected for one recipient. Returns null when a vessel recipient is not a vessel of
 * this session. Credentials and answers never enter a projection; the join token is host only.
 */
export function snapshotFor(record: SessionRecord, state: SessionState, who: Recipient): Snapshot | null {
  if (who.kind === "host") return { for: "host", view: projectForHost(state, record.joinToken) };
  const view = projectForVessel(state, who.vesselId);
  return view ? { for: "vessel", view } : null;
}

/** The intensity that governs what text this recipient may see. Null if the vessel is unknown. */
export function recipientIntensity(state: SessionState, who: Recipient): Intensity | null {
  if (who.kind === "host") return state.sessionDefaultIntensity;
  const v = state.vessels.find((x) => x.vesselId === who.vesselId);
  return v ? effectiveIntensity(state.sessionDefaultIntensity, v.preferences.intensityOverride) : null;
}

/**
 * Live `said` events carry both intensities. Collapse both fields to the recipient's own line so
 * the other intensity's text never leaves the server. Other events pass through unchanged.
 */
export function collapseEvent(event: DomainEvent, intensity: Intensity): DomainEvent {
  if (event.type !== "said") return event;
  const line = event.lines[intensity];
  return { ...event, lines: { friendly: line, haunted: line } };
}
