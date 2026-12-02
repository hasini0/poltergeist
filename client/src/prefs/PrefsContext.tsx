import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { setSoundEnabled } from "../audio/sound.ts";

/**
 * Per-device viewer preferences. These are local to the browser and are NOT engine state.
 * When the Soul Engine lands, `intensity` will also be sent to the server so the host can see it.
 */
export type Intensity = "friendly" | "haunted";
export type MotionPref = "system" | "reduced" | "full";

interface Prefs {
  sound: boolean;
  motion: MotionPref;
  intensity: Intensity;
}

interface PrefsValue extends Prefs {
  reducedMotion: boolean;
  update: (patch: Partial<Prefs>) => void;
}

const STORAGE_KEY = "poltergeist.prefs.v1";
const DEFAULTS: Prefs = { sound: false, motion: "system", intensity: "haunted" };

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
  }, [reducedMotion, prefs.intensity]);

  useEffect(() => {
    setSoundEnabled(prefs.sound);
  }, [prefs.sound]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ motion: prefs.motion, intensity: prefs.intensity }));
    } catch {
      /* storage may be unavailable; preferences still work for this visit */
    }
  }, [prefs.motion, prefs.intensity]);

  const update = useCallback((patch: Partial<Prefs>) => setPrefs((p) => ({ ...p, ...patch })), []);

  const value = useMemo(() => ({ ...prefs, reducedMotion, update }), [prefs, reducedMotion, update]);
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
