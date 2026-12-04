import { useEffect, useRef } from "react";
import { useIntensity, usePrefs, type Intensity } from "../prefs/PrefsContext.tsx";
import { Ghost } from "../spirit/Ghost.tsx";
import { Silhouette } from "../horror/art.tsx";
import type { GhostMood, Presence } from "../spirit/view.ts";
import { useScrambleReveal } from "./useScramble.ts";
import { Whisper } from "./Whisper.tsx";
import "./detector.css";

export interface SpiritDetectorProps {
  /** 0 (nothing) … 1 (the spirit is right here). */
  signal: number;
  presence: Presence;
  mood?: GhostMood;
  /** A decoded hidden message, revealed letter by letter. */
  reading?: string;
  /** Spirit's spoken line while it possesses this device. */
  whisper?: string;
  spiritName?: string;
  /** Small-screen layout: drops the trace and footer so the spirit's line stays visible. */
  compact?: boolean;
  /** This viewer's Friendly/Haunted presentation. Defaults to the device setting. */
  intensity?: Intensity;
}

const TICKS = Array.from({ length: 21 }, (_, i) => i);

/**
 * VESSEL: Spirit Detector. A brass-and-glass field instrument for phones.
 * The needle, lamps and trace follow `signal`. Clearly labelled as fictional.
 */
export function SpiritDetector({ signal, presence, mood = "curious", reading, whisper, spiritName = "the spirit", compact = false, intensity }: SpiritDetectorProps) {
  const { reducedMotion } = usePrefs();
  const look = useIntensity(intensity);
  const s = Math.max(0, Math.min(1, presence === "present" ? Math.max(signal, 0.92) : signal));
  const angle = -78 + s * 156;
  const lamps = Math.round(s * 5);
  const decoded = useScrambleReveal(reading, 1800, reducedMotion);
  const level = s < 0.3 ? "Quiet" : s < 0.6 ? "Stirring" : s < 0.85 ? "Close" : "Here";

  return (
    <section className={`detector ${compact ? "detector--compact" : ""}`} data-presence={presence} data-intensity={look} aria-label="Spirit Detector">
      <header className="detector__head">
        <span className="detector__brand">Spirit Detector</span>
        <span className="detector__model">Mk. IV</span>
      </header>

      {compact && presence !== "absent" && (
        <div className="detector__possessed">
          <Ghost presence={presence} mood={mood} intensity={look} label={presence === "present" ? `${spiritName} has possessed this phone` : undefined} />
        </div>
      )}

      <div className="detector__dial">
        {!compact && presence !== "absent" && (
          <div className="detector__apparition">
            <Ghost presence={presence} mood={mood} intensity={look} label={presence === "present" ? `${spiritName} has possessed the detector` : undefined} />
          </div>
        )}
        {look === "haunted" && (
          <>
            <span className="detector__shade" aria-hidden="true">
              <Silhouette />
            </span>
            <span className="detector__interference" aria-hidden="true" />
          </>
        )}
        <svg viewBox="0 0 240 150" className="detector__gauge" aria-hidden="true">
          <defs>
            <linearGradient id="detector-arc" x1="0" x2="1">
              <stop offset="0" stopColor="#6f8a5a" />
              <stop offset="0.55" stopColor="#c7a76c" />
              <stop offset="1" stopColor="var(--dread)" />
            </linearGradient>
          </defs>
          <path d="M30 130 A 90 90 0 0 1 210 130" fill="none" stroke="url(#detector-arc)" strokeWidth="7" strokeLinecap="round" opacity="0.85" />
          {TICKS.map((i) => {
            const a = ((-78 + i * 7.8) * Math.PI) / 180;
            const long = i % 5 === 0;
            const r1 = long ? 70 : 76;
            return (
              <line key={i} x1={120 + Math.sin(a) * r1} y1={130 - Math.cos(a) * r1} x2={120 + Math.sin(a) * 82} y2={130 - Math.cos(a) * 82} stroke="#e7e0d4" strokeOpacity={long ? 0.8 : 0.4} strokeWidth={long ? 1.6 : 1} />
            );
          })}
          {[0, 1, 2, 3, 4, 5].map((n) => {
            const a = ((-78 + n * 31.2) * Math.PI) / 180;
            return (
              <text key={n} x={120 + Math.sin(a) * 58} y={134 - Math.cos(a) * 58} textAnchor="middle" fontSize="10" fill="#c7a76c" fontFamily="Cinzel, serif">
                {n}
              </text>
            );
          })}
          <g className="detector__needle ambient" style={{ transform: `rotate(${angle}deg)` }}>
            <line x1="120" y1="130" x2="120" y2="44" stroke="var(--dread)" strokeWidth="2.4" strokeLinecap="round" />
            <line x1="120" y1="130" x2="120" y2="146" stroke="#e7e0d4" strokeWidth="3" strokeLinecap="round" />
          </g>
          <circle cx="120" cy="130" r="7" fill="#c7a76c" stroke="#5b421d" strokeWidth="2" />
        </svg>
        <p className="detector__level">
          <span className="sr-only">Signal: </span>
          {level}
        </p>
      </div>

      <svg className="detector__spectral" viewBox="0 0 200 30" preserveAspectRatio="none" aria-hidden="true" style={{ ["--amp" as string]: 0.25 + s * 0.75 }}>
        <path d="M0 15 Q 5 3 10 15 T 20 15 T 30 15 T 40 15 T 50 15 T 60 15 T 70 15 T 80 15 T 90 15 T 100 15 T 110 15 T 120 15 T 130 15 T 140 15 T 150 15 T 160 15 T 170 15 T 180 15 T 190 15 T 200 15 T 210 15 T 220 15 T 230 15 T 240 15 T 250 15 T 260 15 T 270 15 T 280 15 T 290 15 T 300 15 T 310 15 T 320 15 T 330 15 T 340 15 T 350 15 T 360 15 T 370 15 T 380 15 T 390 15 T 400 15" />
      </svg>

      <div className="detector__lamps" role="meter" aria-label="Spirit proximity" aria-valuemin={0} aria-valuemax={5} aria-valuenow={lamps}>
        {[1, 2, 3, 4, 5].map((n) => (
          <span key={n} className={`detector__lamp ${n <= lamps ? "is-on" : ""}`} />
        ))}
      </div>

      {whisper && <Whisper text={whisper} speaker={spiritName} className="detector__whisper" />}

      {!compact && <Trace signal={s} reducedMotion={reducedMotion} />}

      {(!compact || reading || !whisper) && (
        <div className="detector__reading">
          <span className="detector__reading-label">Decoded</span>
          <p className="detector__reading-text" aria-live="polite">
            {reading ? decoded : <span className="muted">Searching for a voice…</span>}
          </p>
        </div>
      )}

      <footer className="detector__foot">Fictional instrument · made for play</footer>
    </section>
  );
}

function Trace({ signal, reducedMotion }: { signal: number; reducedMotion: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const sig = useRef(signal);
  sig.current = signal;

  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const resize = () => {
      c.width = c.clientWidth * dpr;
      c.height = c.clientHeight * dpr;
    };
    resize();
    let raf = 0;
    const draw = (t: number) => {
      const w = c.width;
      const h = c.height;
      ctx.clearRect(0, 0, w, h);
      ctx.lineWidth = 1.6 * dpr;
      const amp = (0.08 + sig.current * 0.4) * h;
      ctx.strokeStyle = "rgba(199,167,108,0.9)";
      ctx.shadowColor = "rgba(199,167,108,0.8)";
      ctx.shadowBlur = 8 * dpr;
      ctx.beginPath();
      for (let x = 0; x <= w; x += 3 * dpr) {
        const p = x / w;
        const jitter = sig.current > 0.6 ? Math.sin(p * 90 + t * 0.03) * amp * 0.35 : 0;
        const y = h / 2 + Math.sin(p * 14 + t * 0.004) * amp * Math.sin(p * Math.PI) + jitter;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      if (!reducedMotion) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    window.addEventListener("resize", resize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [reducedMotion]);

  return <canvas ref={ref} className="detector__trace" aria-hidden="true" />;
}
