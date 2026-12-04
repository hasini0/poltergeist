/**
 * The horror layer for one vessel. Two sources, kept strictly apart:
 *
 * 1. STORY scares follow real engine events that this vessel received (deduplicated by eventId):
 *    spiritMigrated (depart / arrive; emerge for the first placement), spiritRecovered (resurrect),
 *    puzzleFailed / puzzleSolved for an answer THIS device sent (rage / face in the static).
 *    Where the ghost is always comes from the snapshot (useSpiritPresence); these only decorate.
 *
 * 2. AMBIENT scares are decoration on a bounded random timer. They never move the ghost, solve
 *    anything, or look like a migration. Only one at a time on the whole page (scareBus).
 *
 * Sudden scares need: this device's consent (scares on) + Haunted for this vessel. Friendly gets warm
 * sparks on arrival instead. Reduced motion turns every scare into a slow fade.
 */
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import type { DomainEvent, VesselView } from "@poltergeist/shared";
import { distantKnock, interference, startHeartbeat, stopHeartbeat } from "../audio/sound.ts";
import { usePrefs } from "../prefs/PrefsContext.tsx";
import { Apparition } from "./Apparition.tsx";
import { scareSound } from "./HorrorProvider.tsx";
import { claimAmbient, markBusy, onAmbient, type ScareKind } from "./scareBus.ts";

export const RESURRECT_LINE = "YOU CANNOT KILL WHAT IS ALREADY DEAD.";
const RAGE_LINES = ["WRONG.", "DO NOT LIE TO ME.", "THAT IS NOT THE ANSWER.", "TRY AGAIN. I AM WAITING."];
const WHISPERS = ["behind you", "it is colder now", "don't let this screen go dark", "I can hear you breathing", "who else is in the room?", "closer…"];

export const AMBIENT_BY_ROLE: Record<string, ScareKind[]> = {
  portrait: ["eyes", "edge", "whisper", "distort", "hand"],
  detector: ["shadow", "eyes", "distort", "whisper", "hand"],
  radio: ["staticFace", "whisper", "distort", "shadow"],
  none: ["eyes", "whisper"],
};

export function pickAmbient(role: string | null, last?: ScareKind): ScareKind {
  const pool = (AMBIENT_BY_ROLE[role ?? "none"] ?? AMBIENT_BY_ROLE.none!).filter((k) => k !== last);
  return pool[Math.floor(Math.random() * pool.length)]!;
}

export function whisperLine() {
  return WHISPERS[Math.floor(Math.random() * WHISPERS.length)]!;
}

/** Bounded random timer. Calls `fire` every 22–50 s (first after 14–26 s) while `active` and the tab is visible. */
export function useAmbientTimer(active: boolean, fire: () => boolean) {
  const fireRef = useRef(fire);
  fireRef.current = fire;
  useEffect(() => {
    if (!active) return;
    let t = 0;
    const schedule = (min: number, max: number) => {
      t = window.setTimeout(tick, min + Math.random() * (max - min));
    };
    const tick = () => {
      if (document.visibilityState !== "visible") return schedule(5000, 8000);
      // If another scare is on screen, try again soon rather than stacking.
      if (!fireRef.current()) return schedule(4000, 7000);
      schedule(22_000, 50_000);
    };
    schedule(14_000, 26_000);
    return () => clearTimeout(t);
  }, [active]);
}

interface Props {
  view: VesselView;
  onEvent: (cb: (e: DomainEvent) => void) => () => void;
  live: boolean;
  /** Inside a device frame: the effect fills the frame instead of the screen. */
  embedded: boolean;
  /** Puzzle ids this device has just answered (filled by LiveVessel). */
  mine: MutableRefObject<Set<string>>;
  /** Run its own ambient timer (a real phone). Embedded frames get ambient scares from the demo page. */
  ownAmbient: boolean;
}

export function VesselHaunt({ view, onEvent, live, embedded, mine, ownAmbient }: Props) {
  const { scares, intensity: localLook, reducedMotion, sound } = usePrefs();
  const look = view.effectiveIntensity;
  const full = scares && localLook === "haunted" && look === "haunted";
  const [scare, setScare] = useState<{ kind: ScareKind; message?: string; key: number } | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const seen = useRef(new Set<string>());
  // Revision of the last migration/recovery this vessel heard about: a puzzle reward gives way to it.
  const moveRev = useRef(-1);
  const self = view.selfVesselId;

  const fullRef = useRef(full);
  fullRef.current = full;
  const motionRef = useRef(reducedMotion);
  motionRef.current = reducedMotion;

  const play = useCallback((kind: ScareKind, message?: string) => {
    markBusy(kind);
    scareSound(kind, motionRef.current);
    setScare({ kind, message, key: performance.now() });
  }, []);

  // Story scares from real events.
  useEffect(
    () =>
      onEvent((e) => {
        if (seen.current.has(e.eventId)) return;
        seen.current.add(e.eventId);
        const scary = fullRef.current;
        const friendly = viewRef.current.effectiveIntensity === "friendly";
        if (e.type === "spiritMigrated" || e.type === "spiritRecovered") moveRev.current = e.revision;
        switch (e.type) {
          case "spiritMigrated":
            // No source = the spirit's first placement when the story starts: it emerges, it doesn't travel.
            if (e.toVesselId === self) scary ? play(e.fromVesselId ? "arrive" : "emerge") : friendly && play("friendly");
            else if (e.fromVesselId === self && scary) play("depart");
            break;
          case "spiritRecovered":
            if (e.toVesselId === self) scary ? play("resurrect", RESURRECT_LINE) : play("friendly");
            break;
          case "puzzleFailed":
            if (mine.current.has(e.puzzleId) && scary) play("rage", RAGE_LINES[Math.floor(Math.random() * RAGE_LINES.length)]);
            break;
          case "puzzleSolved":
            if (mine.current.has(e.puzzleId) && viewRef.current.role === "radio" && scary) {
              // Events of one revision arrive together; if the spirit also moves, let the move be the moment.
              window.setTimeout(() => {
                if (moveRev.current === e.revision || !fullRef.current) return;
                interference(0.6);
                play("staticFace");
              }, 60);
            }
            break;
        }
      }),
    [onEvent, self, play, mine],
  );

  // Turning scares off (or Friendly) clears anything on screen.
  useEffect(() => {
    if (!full) setScare((s) => (s && s.kind !== "friendly" ? null : s));
  }, [full]);

  // Ambient scares: a real phone runs its own timer; frames listen for the demo page's.
  const lastAmbient = useRef<ScareKind | undefined>(undefined);
  const ambientOk = full && live && view.phase === "running";
  const fireAmbient = useCallback(
    (forced?: ScareKind) => {
      const kind = forced ?? pickAmbient(viewRef.current.role, lastAmbient.current);
      if (!forced && !claimAmbient(kind)) return false;
      lastAmbient.current = kind;
      if (kind === "whisper") play(kind, whisperLine());
      else {
        if (kind === "edge" || kind === "hand") distantKnock(2);
        play(kind);
      }
      return true;
    },
    [play],
  );
  useAmbientTimer(ownAmbient && ambientOk, () => fireAmbient());
  useEffect(() => (!ownAmbient && ambientOk ? onAmbient(self, (k) => fireAmbient(k)) : undefined), [ownAmbient, ambientOk, self, fireAmbient]);

  // Heartbeat while the spirit searches for a new vessel (sound on + Haunted; not a sudden effect).
  const searching = view.spirit.lifecycle === "recovering" && view.spirit.activeVesselId !== self;
  useEffect(() => {
    if (!searching || look !== "haunted" || !sound) return;
    startHeartbeat();
    return () => stopHeartbeat();
  }, [searching, look, sound]);

  // Leaving the page or the story ending clears effects.
  useEffect(() => {
    if (view.phase === "ended") setScare(null);
  }, [view.phase]);

  if (!scare) return null;
  return (
    <Apparition
      key={scare.key}
      kind={scare.kind}
      message={scare.message}
      soft={reducedMotion}
      screen={!embedded}
      onDone={() => setScare(null)}
    />
  );
}
