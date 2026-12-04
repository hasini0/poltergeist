/**
 * Renders one scare inside its parent (position: relative) or across the screen (`screen`).
 * Purely visual: it never reads or changes game state. Calls `onDone` when finished.
 *
 * `soft` is the reduced-motion version: no movement, scaling or sudden changes, just a slow fade.
 */
import { useEffect } from "react";
import { DarkEyes, HorrorFace, PressingHand, Silhouette } from "./art.tsx";
import { SCARE_MS, type ScareKind } from "./scareBus.ts";
import "./horror.css";

export interface ApparitionProps {
  kind: ScareKind;
  /** Words for "whisper", "rage" and "resurrect". */
  message?: string;
  soft?: boolean;
  /** Fixed over the whole viewport instead of filling the parent. */
  screen?: boolean;
  onDone?: () => void;
}

const SMOKE = Array.from({ length: 14 }, (_, i) => ({
  x: (i * 37) % 100,
  y: 30 + ((i * 23) % 50),
  s: 0.6 + ((i * 13) % 10) / 10,
  d: (i % 5) * 0.06,
}));

export function Apparition({ kind, message, soft = false, screen = false, onDone }: ApparitionProps) {
  const ms = soft ? Math.max(1600, SCARE_MS[kind]) : SCARE_MS[kind];
  useEffect(() => {
    const t = window.setTimeout(() => onDone?.(), ms);
    return () => clearTimeout(t);
  }, [ms, onDone]);

  const smoke = kind === "depart" || kind === "resurrect" || kind === "emerge" || kind === "arrive";

  return (
    <div
      className={`appa appa--${kind} ${soft ? "appa--soft" : ""} ${screen ? "appa--screen" : ""}`}
      style={{ ["--appa-ms" as string]: `${ms}ms` }}
      aria-hidden={kind === "resurrect" || kind === "whisper" || kind === "rage" ? undefined : true}
      role={kind === "resurrect" ? "status" : undefined}
    >
      <div className="appa__dark" />
      {kind === "distort" && (
        <div className="appa__tears">
          <span />
          <span />
          <span />
        </div>
      )}
      {(kind === "staticFace" || kind === "arrive") && <div className="appa__static" />}
      {smoke && (
        <div className="appa__smoke">
          {SMOKE.map((p, i) => (
            <span key={i} style={{ left: `${p.x}%`, top: `${p.y}%`, ["--s" as string]: p.s, animationDelay: `${p.d}s` }} />
          ))}
        </div>
      )}
      {kind === "friendly" && (
        <div className="appa__sparks">
          {SMOKE.map((p, i) => (
            <span key={i} style={{ left: `${p.x}%`, top: `${p.y}%`, animationDelay: `${p.d * 2}s` }} />
          ))}
        </div>
      )}

      {(kind === "lunge" || kind === "face" || kind === "emerge" || kind === "staticFace" || kind === "depart" || kind === "arrive" || kind === "resurrect" || kind === "awaken") && (
        <div className="appa__face">
          <HorrorFace variant={kind === "staticFace" ? "drowned" : "pale"} />
        </div>
      )}
      {kind === "rage" && (
        <div className="appa__face">
          <HorrorFace variant="rage" />
        </div>
      )}
      {kind === "edge" && (
        <div className="appa__edge">
          <HorrorFace variant="pale" />
        </div>
      )}
      {(kind === "eyes" || kind === "awaken") && (
        <div className="appa__eyes">
          <DarkEyes />
        </div>
      )}
      {kind === "hand" && (
        <div className="appa__hand">
          <PressingHand />
        </div>
      )}
      {kind === "shadow" && (
        <div className="appa__shadow">
          <Silhouette />
        </div>
      )}
      {(kind === "whisper" || kind === "rage" || kind === "resurrect" || kind === "awaken") && message && <p className="appa__words">{message}</p>}
    </div>
  );
}
