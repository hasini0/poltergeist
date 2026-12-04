/**
 * One scare at a time, page-wide.
 *
 * - Story scares (migration, recovery, wrong answer) always play: they follow real engine events.
 * - Ambient scares are decoration. They only play when nothing else is on screen and the page has been
 *   quiet for a while, so several vessels on one laptop never pile up effects.
 * - Ambient requests are addressed to a target (a vessel id, or "screen") and delivered to whoever listens.
 *
 * Nothing here touches engine state. Scares are presentation only.
 */
export type ScareKind =
  | "lunge" // a face rushes at the viewer
  | "face" // a pale face rises out of the dark, then snaps closer
  | "eyes" // two eyes open, blink, and are gone
  | "emerge" // the ghost pushes out of the portrait
  | "staticFace" // a face inside radio static
  | "hand" // a hand presses against the inside of the glass
  | "shadow" // a tall figure crosses behind the interface
  | "edge" // a face peeks in from the edge, then withdraws
  | "distort" // the screen tears for a moment
  | "whisper" // words in the dark
  | "rage" // the spirit is angry (wrong answer)
  | "depart" // source side of a migration
  | "arrive" // destination side of a migration
  | "resurrect" // the spirit returns after its vessel died
  | "awaken" // the opening sequence when Haunted mode is accepted
  | "friendly"; // warm, magical manifestation (Friendly mode stand-in)

export const SCARE_MS: Record<ScareKind, number> = {
  lunge: 1300,
  face: 2700,
  eyes: 2600,
  emerge: 2200,
  staticFace: 1800,
  hand: 3000,
  shadow: 3200,
  edge: 2600,
  distort: 900,
  whisper: 3400,
  rage: 1400,
  depart: 1500,
  arrive: 1900,
  resurrect: 4200,
  awaken: 5200,
  friendly: 1800,
};

/** Gap after any scare before an ambient one may start. */
const AMBIENT_QUIET_MS = 12_000;

let busyUntil = 0;

export function markBusy(kind: ScareKind) {
  busyUntil = Math.max(busyUntil, performance.now() + SCARE_MS[kind]);
}

/** True if an ambient scare may start now (and reserves the slot). */
export function claimAmbient(kind: ScareKind): boolean {
  const now = performance.now();
  if (now < busyUntil + AMBIENT_QUIET_MS) return false;
  busyUntil = now + SCARE_MS[kind];
  return true;
}

type Listener = (kind: ScareKind, message?: string) => void;
const listeners = new Map<string, Set<Listener>>();

export function onAmbient(target: string, cb: Listener): () => void {
  let set = listeners.get(target);
  if (!set) listeners.set(target, (set = new Set()));
  set.add(cb);
  return () => void set!.delete(cb);
}

export function hasAmbientListener(target: string) {
  return (listeners.get(target)?.size ?? 0) > 0;
}

export function sendAmbient(target: string, kind: ScareKind, message?: string) {
  listeners.get(target)?.forEach((cb) => cb(kind, message));
}

/** Test hook. */
export function resetScareBus() {
  busyUntil = 0;
  listeners.clear();
}
