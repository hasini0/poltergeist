import { useEffect, useId, useRef } from "react";
import { useIntensity, usePrefs, type Intensity } from "../prefs/PrefsContext.tsx";
import { Ectoplasm } from "./Ectoplasm.tsx";
import type { GhostMood, Presence } from "./view.ts";
import "./ghost.css";

interface GhostProps {
  presence: Presence;
  mood?: GhostMood;
  /** Eyes track the pointer across the whole window. */
  followPointer?: boolean;
  /** Accessible description, e.g. "The spirit Eleanor is here". Omit for decorative copies. */
  label?: string;
  className?: string;
  /** This viewer's presentation. Defaults to the device setting. Mood stays the same; only its look softens. */
  intensity?: Intensity;
}

const BROWS: Partial<Record<GhostMood, string>> = {
  angry: "M66 70 L92 80 M134 70 L108 80",
  suspicious: "M66 76 L92 76 M108 74 L134 78",
  frightened: "M68 68 Q80 60 92 66 M108 66 Q120 60 132 68",
};

/**
 * The spirit. An original SVG figure: a veiled shape with hollow eyes and a glowing gaze.
 * Its colour, eyes and motion follow `mood`; its entrance and exit follow `presence`.
 */
export function Ghost({ presence, mood = "curious", followPointer = false, label, className = "", intensity }: GhostProps) {
  const { reducedMotion } = usePrefs();
  const look = useIntensity(intensity);
  const svgRef = useRef<SVGSVGElement>(null);
  const id = useId().replace(/:/g, "");

  useEffect(() => {
    if (!followPointer || reducedMotion) return;
    const svg = svgRef.current;
    if (!svg) return;
    let frame = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = svg.getBoundingClientRect();
        const dx = (e.clientX - (r.left + r.width / 2)) / (window.innerWidth / 2);
        const dy = (e.clientY - (r.top + r.height * 0.35)) / (window.innerHeight / 2);
        svg.style.setProperty("--px", Math.max(-1, Math.min(1, dx)).toFixed(3));
        svg.style.setProperty("--py", Math.max(-1, Math.min(1, dy)).toFixed(3));
      });
    };
    window.addEventListener("pointermove", onMove);
    return () => {
      window.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(frame);
    };
  }, [followPointer, reducedMotion]);

  // Friendly keeps the same mood but drops the frown lines for angry/suspicious.
  const brow = look === "friendly" && (mood === "angry" || mood === "suspicious") ? undefined : BROWS[mood];

  return (
    <div
      className={`ghost ${className}`}
      data-presence={presence}
      data-mood={mood}
      data-intensity={look}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {!reducedMotion && (presence === "arriving" || presence === "recovering") && <Ectoplasm direction="in" key={`in-${presence}`} />}
      {!reducedMotion && presence === "leaving" && <Ectoplasm direction="out" key="out" />}
      <div className="ghost__aura" />
      <svg ref={svgRef} className="ghost__svg" viewBox="0 0 200 260">
        <defs>
          <radialGradient id={`body${id}`} cx="0.5" cy="0.3" r="0.75">
            <stop offset="0" stopColor="var(--ghost-core)" stopOpacity="0.95" />
            <stop offset="0.45" stopColor="var(--ghost-mid)" stopOpacity="0.6" />
            <stop offset="1" stopColor="var(--ghost-edge)" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`fade${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0.55" stopColor="white" />
            <stop offset="1" stopColor="white" stopOpacity="0" />
          </linearGradient>
          <mask id={`mask${id}`}>
            <rect width="200" height="260" fill={`url(#fade${id})`} />
          </mask>
          <filter id={`waver${id}`} x="-20%" y="-20%" width="140%" height="140%">
            <feTurbulence type="fractalNoise" baseFrequency="0.012 0.03" numOctaves="2" seed="7" result="noise">
              {!reducedMotion && <animate attributeName="baseFrequency" values="0.012 0.03;0.018 0.04;0.012 0.03" dur="9s" repeatCount="indefinite" />}
            </feTurbulence>
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="9" xChannelSelector="R" yChannelSelector="G" />
            <feGaussianBlur stdDeviation="0.6" />
          </filter>
          <radialGradient id={`eye${id}`}>
            <stop offset="0" stopColor="var(--ghost-eye)" />
            <stop offset="1" stopColor="var(--ghost-eye)" stopOpacity="0" />
          </radialGradient>
        </defs>

        <g className="ghost__body" mask={`url(#mask${id})`} filter={`url(#waver${id})`}>
          <path
            d="M100 16 C 60 16 42 50 42 88 C 42 122 48 146 38 176 C 28 206 20 232 28 256 C 42 244 52 258 64 248 C 76 258 88 244 100 254 C 112 244 124 258 136 248 C 148 258 158 244 172 256 C 180 232 172 206 162 176 C 152 146 158 122 158 88 C 158 50 140 16 100 16 Z"
            fill={`url(#body${id})`}
          />
          {/* veil folds */}
          <path d="M70 60 C 62 110 60 170 52 236" stroke="var(--ghost-core)" strokeOpacity="0.18" strokeWidth="3" fill="none" />
          <path d="M130 60 C 138 110 140 170 148 236" stroke="var(--ghost-core)" strokeOpacity="0.18" strokeWidth="3" fill="none" />
          <path d="M100 140 C 98 180 102 210 100 248" stroke="var(--ghost-core)" strokeOpacity="0.12" strokeWidth="2" fill="none" />
        </g>

        <g className="ghost__face">
          <ellipse cx="80" cy="90" rx="12" ry="15" fill="#07060a" opacity="0.92" />
          <ellipse cx="120" cy="90" rx="12" ry="15" fill="#07060a" opacity="0.92" />
          <g className="ghost__gaze">
            <circle cx="80" cy="92" r="9" fill={`url(#eye${id})`} opacity="0.7" />
            <circle cx="120" cy="92" r="9" fill={`url(#eye${id})`} opacity="0.7" />
            <circle cx="80" cy="92" r="2.6" fill="var(--ghost-eye)" />
            <circle cx="120" cy="92" r="2.6" fill="var(--ghost-eye)" />
          </g>
          {brow && <path d={brow} stroke="#07060a" strokeWidth="5" strokeLinecap="round" fill="none" />}
          <ellipse className="ghost__mouth" cx="100" cy="128" rx="6" ry="9" fill="#07060a" opacity="0.85" />
        </g>
      </svg>
    </div>
  );
}
