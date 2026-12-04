import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from "react";
import { chime, setRadioStatic, stopRadioStatic, whisper } from "../audio/sound.ts";
import { HorrorFace } from "../horror/art.tsx";
import { useIntensity, usePrefs, type Intensity } from "../prefs/PrefsContext.tsx";
import { Ghost } from "../spirit/Ghost.tsx";
import { StaticNoise } from "../spirit/StaticNoise.tsx";
import type { GhostMood, Presence } from "../spirit/view.ts";
import { garble } from "./useScramble.ts";
import "./radio.css";

export interface RadioBand {
  /** MHz on the dial */
  frequency: number;
  message: string;
}

export interface SpiritRadioProps {
  frequency: number;
  onTune: (frequency: number) => void;
  /** Hidden transmissions. Supplied by the experience, never hardcoded here. */
  bands: RadioBand[];
  presence: Presence;
  mood?: GhostMood;
  min?: number;
  max?: number;
  spiritName?: string;
  /** Called once when a band becomes fully clear. */
  onLock?: (band: RadioBand) => void;
  /** This viewer's Friendly/Haunted presentation. Defaults to the device setting. */
  intensity?: Intensity;
}

const LOCK_WIDTH = 0.9;

/**
 * VESSEL: Spirit Radio. A walnut valve radio. Turn the dial; near a hidden band the static thins and
 * a voice comes through. Every transmission is always shown as text (no audio-only clues).
 */
export function SpiritRadio({ frequency, onTune, bands, presence, mood = "curious", min = 87.5, max = 108, spiritName = "the spirit", onLock, intensity: intensityProp }: SpiritRadioProps) {
  const { sound } = usePrefs();
  const intensity = useIntensity(intensityProp);
  const nearest = bands.reduce<{ band?: RadioBand; dist: number }>(
    (acc, b) => {
      const d = Math.abs(b.frequency - frequency);
      return d < acc.dist ? { band: b, dist: d } : acc;
    },
    { dist: Infinity },
  );
  const clarity = nearest.band ? Math.max(0, 1 - nearest.dist / LOCK_WIDTH) : 0;
  const locked = clarity > 0.85;
  const pct = ((frequency - min) / (max - min)) * 100;

  // Sound follows clarity; text always shows the same information.
  useEffect(() => {
    if (sound) setRadioStatic(1 - clarity);
  }, [sound, clarity]);
  useEffect(() => () => stopRadioStatic(), []);

  // In Haunted, a voice-like whisper rises out of the static as you get close to a station.
  const near = intensity === "haunted" && clarity > 0.45 && clarity < 0.85;
  useEffect(() => {
    if (near && sound) whisper(1.4);
  }, [near, sound]);

  const lockedRef = useRef<RadioBand | null>(null);
  useEffect(() => {
    if (locked && nearest.band && lockedRef.current !== nearest.band) {
      lockedRef.current = nearest.band;
      chime(intensity === "friendly");
      onLock?.(nearest.band);
    }
    if (!locked) lockedRef.current = null;
  }, [locked, nearest.band, onLock, intensity]);

  const clamp = (f: number) => Math.round(Math.max(min, Math.min(max, f)) * 10) / 10;

  // Drag the knob: horizontal or vertical movement both tune.
  const drag = useRef<{ x: number; y: number; f: number } | null>(null);
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, f: frequency };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const delta = (e.clientX - drag.current.x - (e.clientY - drag.current.y)) / 18;
    onTune(clamp(drag.current.f + delta));
  };
  const onPointerUp = () => {
    drag.current = null;
  };
  const onKnobKey = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 1 : 0.1;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") onTune(clamp(frequency + step));
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") onTune(clamp(frequency - step));
    else return;
    e.preventDefault();
  };

  const transmission = nearest.band && clarity > 0.25 ? garble(nearest.band.message, clarity * clarity * 1.15, Math.round(frequency * 10)) : undefined;
  const scale = Array.from({ length: Math.floor(max - min) + 1 }, (_, i) => Math.ceil(min) + i).filter((n) => n <= max);

  return (
    <section className="radio" data-presence={presence} data-intensity={intensity} data-locked={locked || undefined} aria-label="Spirit Radio">
      <div className="radio__cabinet">
        <div className="radio__top">
          <span className="radio__brand">Spirit Radio</span>
          <span className={`radio__valve ${locked ? "is-on" : ""}`} aria-hidden="true" />
        </div>

        <div className="radio__glass">
          <StaticNoise level={(1 - clarity) * 0.22} className="radio__glass-noise" tint={[199, 167, 108]} />
          {intensity === "haunted" && (
            <span className="radio__face" aria-hidden="true" style={{ opacity: 0.08 + clarity * 0.5 }}>
              <HorrorFace variant="drowned" />
            </span>
          )}
          {presence !== "absent" && (
            <div className="radio__apparition">
              <Ghost presence={presence} mood={mood} intensity={intensity} label={presence === "present" ? `${spiritName} is inside the radio` : undefined} />
            </div>
          )}
          <div className="radio__scale" aria-hidden="true">
            {scale.map((n) => (
              <span key={n} className="radio__mark" style={{ left: `${((n - min) / (max - min)) * 100}%` }}>
                {n % 2 === 0 && <em>{n}</em>}
              </span>
            ))}
            <span className="radio__needle" style={{ left: `${pct}%` }} />
          </div>
          <div className="radio__freq">
            {frequency.toFixed(1)} <small>MHz</small>
          </div>
        </div>

        <div className="radio__controls">
          <div className="radio__grille" aria-hidden="true">
            <span className="radio__signal" style={{ opacity: 0.15 + clarity * 0.85 }} />
          </div>
          <div className="radio__tuner">
            <div
              className="radio__knob"
              role="slider"
              tabIndex={0}
              aria-label="Tuning dial"
              aria-valuemin={min}
              aria-valuemax={max}
              aria-valuenow={frequency}
              aria-valuetext={`${frequency.toFixed(1)} megahertz${locked ? ", a voice is coming through" : ""}`}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onKeyDown={onKnobKey}
              style={{ transform: `rotate(${pct * 3.2}deg)` }}
            >
              <span className="radio__knob-mark" />
            </div>
            <div className="radio__buttons">
              <button type="button" className="btn btn--small" onClick={() => onTune(clamp(frequency - 0.1))} aria-label="Tune down">
                −
              </button>
              <button type="button" className="btn btn--small" onClick={() => onTune(clamp(frequency + 0.1))} aria-label="Tune up">
                +
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="radio__caption" aria-live="polite">
        <span className="radio__caption-label">{locked ? "Transmission" : clarity > 0.25 ? "Something is there…" : "Static"}</span>
        <p className="radio__caption-text">{transmission ?? "[ only static ]"}</p>
      </div>
    </section>
  );
}
