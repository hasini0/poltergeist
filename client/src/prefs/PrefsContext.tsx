import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { setSoundEnabled, setVolume } from "../audio/sound.ts";

/**
 * Per-device viewer preferences. These are local to the browser and are NOT engine state.
 * `intensity` is also sent to the server by each vessel so the host can see it.
 * `scares` is a separate, explicit opt-in: sudden apparitions and stings only play when it is on AND
 * intensity is Haunted. Nobody gets a jump scare they did not knowingly accept.
 */
export type Intensity = "friendly" | "haunted";
export type MotionPref = "system" | "reduced" | "full";

interface Prefs {
  sound: boolean;
  motion: MotionPref;
  intensity: Intensity;
  /** Consent to sudden scares (jump scares, stings). Only takes effect in Haunted. */
  scares: boolean;
  /** Master volume 0…1. */
  volume: number;
}

interface PrefsValue extends Prefs {
  reducedMotion: boolean;
  /** Sudden scares may play on this device's own screen: Haunted + consent. */
  scaresOn: boolean;
  update: (patch: Partial<Prefs>) => void;
}

const STORAGE_KEY = "poltergeist.prefs.v1";
const DEFAULTS: Prefs = { sound: false, motion: "system", intensity: "haunted", scares: false, volume: 0.6 };

function load(): Prefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const parsed = JSON.parse(raw) as Partial<Prefs>;
    return {
      // Sound always starts off: browsers need a click before audio, and surprise audio is unkind.
      sound: false,
      motion: parsed.motion === "reduced" || parsed.motion === "full" ? parsed.motion : "system",
      intensity: parsed.intensity === "friendly" ? "friendly" : "haunted",
      scares: parsed.scares === true,
      volume: typeof parsed.volume === "number" && parsed.volume >= 0 && parsed.volume <= 1 ? parsed.volume : DEFAULTS.volume,
    };
  } catch {
    return DEFAULTS;
  }
}

const PrefsContext = createContext<PrefsValue | null>(null);

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>(load);
  const [systemReduced, setSystemReduced] = useState(
    () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches,
  );

  useEffect(() => {
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setSystemReduced(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const reducedMotion = prefs.motion === "reduced" || (prefs.motion === "system" && systemReduced);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.motion = reducedMotion ? "reduced" : "full";
    root.dataset.intensity = prefs.intensity;
    root.dataset.scares = prefs.scares && prefs.intensity === "haunted" ? "on" : "off";
  }, [reducedMotion, prefs.intensity, prefs.scares]);

  useEffect(() => {
    setVolume(prefs.volume);
  }, [prefs.volume]);

  useEffect(() => {
    setSoundEnabled(prefs.sound);
  }, [prefs.sound]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ motion: prefs.motion, intensity: prefs.intensity, scares: prefs.scares, volume: prefs.volume }));
    } catch {
      /* storage may be unavailable; preferences still work for this visit */
    }
  }, [prefs.motion, prefs.intensity, prefs.scares, prefs.volume]);

  const update = useCallback((patch: Partial<Prefs>) => setPrefs((p) => ({ ...p, ...patch })), []);

  const scaresOn = prefs.scares && prefs.intensity === "haunted";
  const value = useMemo(() => ({ ...prefs, reducedMotion, scaresOn, update }), [prefs, reducedMotion, scaresOn, update]);
  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>;
}

/**
 * Presentation intensity for one component. A vessel may be given its own value (e.g. a virtual phone
 * whose participant chose Friendly); otherwise it follows this device's setting.
 * Presentation only: it never changes gameplay, clues or story progress.
 */
export function useIntensity(override?: Intensity): Intensity {
  const { intensity } = usePrefs();
  return override ?? intensity;
}

export function usePrefs(): PrefsValue {
  const ctx = useContext(PrefsContext);
  if (!ctx) throw new Error("usePrefs must be used inside PrefsProvider");
  return ctx;
}
