import { useEffect, useRef, useState } from "react";
import { DarkEyes, Silhouette } from "../horror/art.tsx";
import { knock } from "../audio/sound.ts";
import { Candle } from "../design/Candle.tsx";
import { Flourish } from "../design/Ornament.tsx";
import { useIntensity, usePrefs, type Intensity } from "../prefs/PrefsContext.tsx";
import { Ghost } from "../spirit/Ghost.tsx";
import type { GhostMood, Presence } from "../spirit/view.ts";
import { Whisper } from "./Whisper.tsx";
import "./portrait.css";

export interface HauntedPortraitProps {
  presence: Presence;
  mood?: GhostMood;
  /** Spirit's current line, shown as a caption under the painting. */
  whisper?: string;
  /** Name on the brass plaque. */
  spiritName?: string;
  plaqueDetail?: string;
  /** Called when a visitor knocks (click, tap, Enter or Space). */
  onKnock?: () => void;
  /** Smaller layout for phones and thumbnails: one candle, smaller plaque. */
  compact?: boolean;
  followPointer?: boolean;
  /** This viewer's Friendly/Haunted presentation. Defaults to the device setting. */
  intensity?: Intensity;
  /** Ritual progress, e.g. 2 of 3 knocks. Shown as candle marks under the plaque. */
  knockProgress?: { count: number; needed: number };
}

/**
 * VESSEL: Haunted Portrait. An antique gilt-framed oil painting of an empty room by moonlight.
 * The spirit manifests inside the canvas. Visitors knock on the frame to get its attention.
 */
export function HauntedPortrait({
  presence,
  mood = "curious",
  whisper,
  spiritName = "Unknown Sitter",
  plaqueDetail = "Oil on canvas, artist unknown",
  onKnock,
  compact = false,
  followPointer = true,
  intensity,
  knockProgress,
}: HauntedPortraitProps) {
  const { reducedMotion } = usePrefs();
  const look = useIntensity(intensity);
  const [knocks, setKnocks] = useState(0);
  const figRef = useRef<HTMLElement>(null);

  // The eyes in the painting's darkness follow the visitor (Haunted, full motion only).
  useEffect(() => {
    const fig = figRef.current;
    if (!fig || reducedMotion || look !== "haunted") return;
    let frame = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = fig.getBoundingClientRect();
        fig.style.setProperty("--lx", Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (window.innerWidth / 2))).toFixed(3));
        fig.style.setProperty("--ly", Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 3)) / (window.innerHeight / 2))).toFixed(3));
      });
    };
    window.addEventListener("pointermove", onMove);
    return () => {
      window.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(frame);
    };
  }, [reducedMotion, look]);

  const handleKnock = () => {
    knock();
    setKnocks((k) => k + 1);
    onKnock?.();
  };

  return (
    <figure ref={figRef} className={`portrait ${compact ? "portrait--compact" : ""}`} data-presence={presence} data-intensity={look}>
      <div className="portrait__stage">
        {!compact && <Candle className="portrait__candle portrait__candle--l" height={96} flicker={2.3} />}
        <div className="portrait__frame" key={reducedMotion ? 0 : knocks} data-knocked={knocks > 0 || undefined}>
          {(["tl", "tr", "bl", "br"] as const).map((c) => (
            <Flourish key={c} className={`portrait__flourish portrait__flourish--${c}`} />
          ))}
          <button
            type="button"
            className="portrait__canvas"
            onClick={handleKnock}
            aria-label={`Knock on the portrait of ${spiritName}`}
          >
            <span className="portrait__painting" aria-hidden="true">
              <span className="portrait__window" />
              <span className="portrait__moon" />
              <span className="portrait__chair" />
              <span className="portrait__floor" />
              {look === "haunted" && (
                <>
                  <span className="portrait__shade">
                    <Silhouette />
                  </span>
                  <span className="portrait__lurker">
                    <DarkEyes color="#e9e3ff" />
                  </span>
                </>
              )}
            </span>
            <span className="portrait__ghost">
              <Ghost
                presence={presence}
                mood={mood}
                intensity={look}
                followPointer={followPointer}
                label={presence === "present" ? `${spiritName} is in the portrait` : undefined}
              />
            </span>
            <span className="portrait__varnish" aria-hidden="true" />
            <span className="portrait__craquelure" aria-hidden="true" />
          </button>
        </div>
        <Candle className="portrait__candle portrait__candle--r" height={compact ? 64 : 110} flicker={2.9} />
      </div>
      <figcaption className="portrait__plaque">
        <span className="portrait__name">{spiritName}</span>
        {!compact && <span className="portrait__detail">{plaqueDetail}</span>}
      </figcaption>
      {knockProgress && (
        <p className="portrait__knocks" aria-live="polite">
          <span className="sr-only">
            {knockProgress.count} of {knockProgress.needed} knocks
          </span>
          {Array.from({ length: knockProgress.needed }, (_, i) => (
            <span key={i} className={`portrait__knock ${i < knockProgress.count ? "is-on" : ""}`} aria-hidden="true" />
          ))}
        </p>
      )}
      <Whisper text={whisper} speaker={spiritName} className="portrait__whisper" />
    </figure>
  );
}
