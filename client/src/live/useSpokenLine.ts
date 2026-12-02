/**
 * The spirit's current line as text for one viewer, straight from the server.
 * `lastSaid.lines` carries both intensities already resolved and nickname-substituted, so each viewer
 * picks its own; `latestDialogue.text` is the fallback. Built-in and custom stories behave identically.
 */
import type { HostView, Intensity, VesselView } from "@poltergeist/shared";

export function spokenLine(view: HostView | VesselView | null, intensity: Intensity): string | undefined {
  if (!view) return undefined;
  return view.lastSaid?.lines[intensity] ?? view.latestDialogue?.text ?? undefined;
}
