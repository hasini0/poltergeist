/**
 * Turns authoritative snapshots into per-vessel animation states.
 *
 * - WHERE the spirit is: always `view.spirit.activeVesselId` from the latest snapshot.
 * - HOW it got there: the last `spiritMigrated` / `spiritRecovered` event picks the animation.
 *   If no event arrives (e.g. a reconnect), the vessel simply shows "present"/"absent".
 * - Suspense: while lifecycle is "recovering", every other vessel shows the waiting state until the
 *   server's real recovery snapshot arrives. Nothing here decides or fakes recovery.
 */
import { useEffect, useRef, useState } from "react";
import type { DomainEvent, SpiritLifecycle } from "@poltergeist/shared";
import { usePrefs } from "../prefs/PrefsContext.tsx";
import { SPIRIT_TIMING, type GhostMood, type Presence } from "../spirit/view.ts";

interface SpiritLike {
  activeVesselId: string | null;
  lifecycle: SpiritLifecycle;
  mood: string;
}

export interface VesselPresence {
  presence: Presence;
  /** True on vessels that are waiting while the spirit looks for a new home. */
  suspense: boolean;
  /** Visual mood: lifecycle "dormant" maps to the dormant look (agreed with Kiro). */
  mood: GhostMood;
}

export function ghostMoodOf(spirit: SpiritLike): GhostMood {
  if (spirit.lifecycle === "dormant") return "dormant";
  return spirit.mood as GhostMood; // engine moods are a subset of the visual moods
}

/**
 * @param vesselId  the vessel being rendered (self on a phone; each vessel in virtual mode)
 * @param spirit    spirit from the latest accepted snapshot, or null before the first one
 * @param onEvent   subscribe function from useLink
 */
export function useSpiritPresence(
  vesselId: string | null,
  spirit: SpiritLike | null,
  onEvent: (cb: (e: DomainEvent) => void) => () => void,
): VesselPresence {
  const { reducedMotion } = usePrefs();
  const active = spirit?.activeVesselId ?? null;
  const isHere = vesselId !== null && active === vesselId;
  const [presence, setPresence] = useState<Presence>(isHere ? "present" : "absent");
  const prevActive = useRef<string | null | undefined>(undefined);
  const lastKind = useRef<"migrated" | "recovered" | null>(null);
  const timers = useRef<number[]>([]);

  useEffect(
    () =>
      onEvent((e) => {
        if (e.type === "spiritMigrated" && (e.toVesselId === vesselId || e.fromVesselId === vesselId)) lastKind.current = "migrated";
        if (e.type === "spiritRecovered" && (e.toVesselId === vesselId || e.fromVesselId === vesselId)) lastKind.current = "recovered";
      }),
    [onEvent, vesselId],
  );

  useEffect(() => {
    const clear = () => {
      timers.current.forEach(clearTimeout);
      timers.current = [];
    };
    const later = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, reducedMotion ? Math.min(ms, 300) : ms));

    const prev = prevActive.current;
    prevActive.current = active;
    if (prev === undefined) {
      // First snapshot (or reconnect): show the truth with no theatrics.
      setPresence(isHere ? "present" : "absent");
      return;
    }
    if (prev === active) return;
    clear();

    if (prev === vesselId && !isHere) {
      lastKind.current = null;
      setPresence("leaving");
      later(SPIRIT_TIMING.leave, () => setPresence("absent"));
    } else if (isHere) {
      // Events for this revision arrive just after the snapshot; wait a beat so the kind is known,
      // and let the departure play on the other screen before arriving here.
      later(80, () => {
        const recovering = lastKind.current === "recovered";
        lastKind.current = null;
        later(recovering ? 0 : SPIRIT_TIMING.leave * 0.6, () => {
          setPresence(recovering ? "recovering" : "arriving");
          later(recovering ? SPIRIT_TIMING.recover : SPIRIT_TIMING.arrive, () => setPresence("present"));
        });
      });
    } else {
      lastKind.current = null;
      setPresence("absent");
    }
    return clear;
  }, [active, isHere, vesselId, reducedMotion]);

  const suspense = spirit?.lifecycle === "recovering" && !isHere;
  return { presence, suspense, mood: spirit ? ghostMoodOf(spirit) : "dormant" };
}
