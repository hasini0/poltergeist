/**
 * Page-level horror: the consent dialog for sudden scares, and full-screen apparitions
 * (the awakening sequence and the clearly labelled preview). Per-vessel scares live in VesselHaunt.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { Skull } from "lucide-react";
import { breath, riser, shimmer, sting, whisper } from "../audio/sound.ts";
import { usePrefs } from "../prefs/PrefsContext.tsx";
import { Apparition } from "./Apparition.tsx";
import { markBusy, type ScareKind } from "./scareBus.ts";

interface HorrorValue {
  /** Opens the warning. Resolves true if the visitor accepted sudden scares. */
  askConsent: () => Promise<boolean>;
  /** Full-screen scare on this device. Respects consent, Friendly and reduced motion. Returns false if not played. */
  playScreen: (kind: ScareKind, message?: string) => boolean;
}

const HorrorContext = createContext<HorrorValue | null>(null);

/** Sound that goes with each scare. Silent unless the visitor turned sound on. */
export function scareSound(kind: ScareKind, soft: boolean) {
  if (kind === "friendly") return shimmer();
  if (soft) return kind === "whisper" ? whisper(1.6) : undefined;
  switch (kind) {
    case "lunge":
    case "face":
    case "emerge":
    case "arrive":
    case "rage":
      return sting();
    case "resurrect":
    case "awaken":
      riser(kind === "awaken" ? 2.6 : 1.2);
      window.setTimeout(sting, kind === "awaken" ? 2700 : 1500);
      return;
    case "whisper":
    case "edge":
      return whisper(2);
    case "eyes":
    case "hand":
    case "shadow":
      return breath();
    default:
      return;
  }
}

export function HorrorProvider({ children }: { children: ReactNode }) {
  const { scaresOn, reducedMotion, update } = usePrefs();
  const [asking, setAsking] = useState(false);
  const resolver = useRef<((v: boolean) => void) | null>(null);
  const [screen, setScreen] = useState<{ kind: ScareKind; message?: string; key: number; soft: boolean } | null>(null);
  const { pathname } = useLocation();

  // Leaving a page clears any screen effect.
  useEffect(() => setScreen(null), [pathname]);
  useEffect(() => {
    if (!scaresOn) setScreen((s) => (s && s.kind !== "friendly" ? null : s));
  }, [scaresOn]);

  const askConsent = useCallback(() => {
    setAsking(true);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const scaresRef = useRef(scaresOn);
  scaresRef.current = scaresOn;
  const motionRef = useRef(reducedMotion);
  motionRef.current = reducedMotion;

  const play = useCallback((kind: ScareKind, message?: string, force = false) => {
    if (!force && !scaresRef.current && kind !== "friendly") return false;
    const soft = motionRef.current;
    markBusy(kind);
    scareSound(kind, soft);
    setScreen({ kind, message, key: Date.now(), soft });
    return true;
  }, []);

  const close = (accepted: boolean) => {
    setAsking(false);
    if (accepted) {
      update({ intensity: "haunted", scares: true });
      // The awakening plays straight after consent, on purpose and expected.
      window.setTimeout(() => play("awaken", "IT IS AWAKE.", true), 250);
    }
    resolver.current?.(accepted);
    resolver.current = null;
  };

  useEffect(() => {
    if (!asking) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const value = useMemo<HorrorValue>(() => ({ askConsent, playScreen: (k, m) => play(k, m) }), [askConsent, play]);

  return (
    <HorrorContext.Provider value={value}>
      {children}
      {screen && <Apparition key={screen.key} kind={screen.kind} message={screen.message} soft={screen.soft} screen onDone={() => setScreen(null)} />}
      {asking && <ConsentDialog onAnswer={close} />}
    </HorrorContext.Provider>
  );
}

function ConsentDialog({ onAnswer }: { onAnswer: (accepted: boolean) => void }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <div className="consent" role="dialog" aria-modal="true" aria-labelledby="consent-title" aria-describedby="consent-text">
      <div className="consent__box">
        <p className="eyebrow">
          <Skull size={14} aria-hidden="true" /> Warning
        </p>
        <h2 id="consent-title" className="consent__title">
          Haunted mode contains sudden scares
        </h2>
        <p id="consent-text">If you continue, this device may show:</p>
        <ul className="consent__list">
          <li>faces that rush at the screen without warning</li>
          <li>shadows, hands and eyes appearing during play</li>
          <li>sharp sounds, if sound is on (it starts off)</li>
        </ul>
        <p>
          There are no flashing strobes. You can turn scares off any time with the skull button in the header, or switch to Friendly. With reduced motion on,
          scares become slow fades.
        </p>
        <div className="consent__row">
          <button ref={first} type="button" className="btn" onClick={() => onAnswer(false)}>
            Not now
          </button>
          <button type="button" className="btn btn--primary btn--dread" onClick={() => onAnswer(true)}>
            I understand. Let it in.
          </button>
        </div>
      </div>
    </div>
  );
}

export function useHorror(): HorrorValue {
  const ctx = useContext(HorrorContext);
  if (!ctx) throw new Error("useHorror must be used inside HorrorProvider");
  return ctx;
}
