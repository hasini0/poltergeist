import { useId } from "react";
import "./candle.css";

interface CandleProps {
  height?: number;
  /** Seconds; vary it so a row of candles never flickers in sync. */
  flicker?: number;
  lit?: boolean;
  className?: string;
}

/** Original SVG candle with a CSS-animated flame and a soft light halo. */
export function Candle({ height = 90, flicker = 2.6, lit = true, className = "" }: CandleProps) {
  const id = useId().replace(/:/g, "");
  return (
    <div className={`candle ${lit ? "is-lit" : ""} ${className}`} style={{ height, ["--flicker" as string]: `${flicker}s` }} aria-hidden="true">
      <div className="candle__halo ambient" />
      <svg viewBox="0 0 40 110" className="candle__svg" preserveAspectRatio="xMidYMax meet">
        <defs>
          <linearGradient id={`wax${id}`} x1="0" x2="1">
            <stop offset="0" stopColor="#8f8676" />
            <stop offset="0.35" stopColor="#efe6d3" />
            <stop offset="1" stopColor="#7d7466" />
          </linearGradient>
          <radialGradient id={`flame${id}`} cx="0.5" cy="0.75" r="0.6">
            <stop offset="0" stopColor="#fff6dc" />
            <stop offset="0.35" stopColor="#ffd27a" />
            <stop offset="0.75" stopColor="#e8822a" />
            <stop offset="1" stopColor="#b8401c" stopOpacity="0" />
          </radialGradient>
        </defs>
        <g className="candle__flame ambient">
          <path d="M20 8 C 26 20 28 28 24 36 C 22 40 18 40 16 36 C 12 28 14 20 20 8 Z" fill={`url(#flame${id})`} />
          <ellipse cx="20" cy="33" rx="2.2" ry="4" fill="#3d63c9" opacity="0.55" />
        </g>
        <rect x="19.2" y="34" width="1.6" height="8" fill="#1b1410" />
        <path
          d="M10 44 Q 10 40 14 41 L 26 41 Q 30 40 30 44 L 30 110 L 10 110 Z M 26 41 Q 27 50 25.5 56 Q 24.5 60 26 62 L 27 41 Z"
          fill={`url(#wax${id})`}
        />
        <path d="M13 42 Q 12 52 13.5 58 Q 14.5 61 13 64" stroke="#f6efe0" strokeOpacity="0.5" strokeWidth="2" fill="none" strokeLinecap="round" />
      </svg>
    </div>
  );
}
