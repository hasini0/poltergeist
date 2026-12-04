/**
 * THE LAST CANDLE: the game layer on top of a story.
 *
 * You have one candle. Free the spirit before it burns out. Wrong answers feed the dark and burn time.
 * If the candle dies first, the spirit keeps you (you lose). If the story ends first, you survive (you win).
 *
 * Presentation-side rules only: the candle never changes engine state. It reads real events
 * (puzzleFailed) and the real phase (running / paused / ended) from the host view.
 */
import { useEffect, useRef, useState } from "react";
import type { DomainEvent, HostView } from "@poltergeist/shared";
import { startHeartbeat, stopHeartbeat, sting, whisper } from "../audio/sound.ts";
import { Apparition } from "../horror/Apparition.tsx";
import { usePrefs } from "../prefs/PrefsContext.tsx";
import "./candle-game.css";

export const CANDLE_MS = 4 * 60_000;
export const WRONG_PENALTY_MS = 20_000;

export type GameResult = { kind: "won"; leftMs: number; mistakes: number } | { kind: "lost"; mistakes: number } | null;

/** Rank by time left and mistakes. */
export function rankOf(leftMs: number, mistakes: number): string {
  const score = leftMs / 1000 - mistakes * 10;
  if (score >= 150) return "Exorcist";
  if (score >= 90) return "Medium";
  if (score >= 40) return "Survivor";
  return "Barely Breathing";
}

export const fmt = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * Candle clock. Burns while the story is running (and while the spirit searches for a vessel);
 * stops while the host has paused. `round` changes on every new attempt.
 */
export function useCandle(hv: HostView | null, onEvent: (cb: (e: DomainEvent) => void) => () => void) {
  const [leftMs, setLeft] = useState(CANDLE_MS);
  const [mistakes, setMistakes] = useState(0);
  const [result, setResult] = useState<GameResult>(null);
  const [burn, setBurn] = useState(0); // key for the "-20 s" flash
  const last = useRef<number | null>(null);
  const phase = hv?.phase ?? null;

  // A fresh attempt: the story is back in the lobby (new session or reset).
  useEffect(() => {
    if (phase === "lobby" || phase === null) {
      setLeft(CANDLE_MS);
      setMistakes(0);
      setResult(null);
      last.current = null;
    }
  }, [phase]);

  // Burn.
  useEffect(() => {
    if (phase !== "running" || result) {
      last.current = null;
      return;
    }
    const t = window.setInterval(() => {
      const now = performance.now();
      const dt = last.current === null ? 0 : now - last.current;
      last.current = now;
      setLeft((l) => Math.max(0, l - dt));
    }, 200);
    return () => clearInterval(t);
  }, [phase, result]);

  // Wrong answers feed the dark.
  const resultRef = useRef(result);
  resultRef.current = result;
  useEffect(
    () =>
      onEvent((e) => {
        if (e.type !== "puzzleFailed" || resultRef.current) return;
        setMistakes((m) => m + 1);
        setLeft((l) => Math.max(0, l - WRONG_PENALTY_MS));
        setBurn((b) => b + 1);
      }),
    [onEvent],
  );

  // Win or lose.
  useEffect(() => {
    if (result) return;
    if (phase === "ended") setResult({ kind: "won", leftMs, mistakes });
    else if (phase === "running" && leftMs <= 0) setResult({ kind: "lost", mistakes });
  }, [phase, leftMs, mistakes, result]);

  return { leftMs, mistakes, result, burn };
}

export function CandleHud({ leftMs, mistakes, burn }: { leftMs: number; mistakes: number; burn: number }) {
  const { sound } = usePrefs();
  const frac = leftMs / CANDLE_MS;
  const low = frac < 0.25;
  // Heartbeat when the end is near (sound on only).
  useEffect(() => {
    if (!low || !sound || leftMs <= 0) return;
    startHeartbeat();
    return () => stopHeartbeat();
  }, [low, sound, leftMs <= 0]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={`cgame ${low ? "cgame--low" : ""}`} role="timer" aria-label={`Candle: ${fmt(leftMs)} left`}>
      <div className="cgame__candle" aria-hidden="true">
        <span className="cgame__flame" style={{ opacity: 0.35 + frac * 0.65, transform: `scale(${0.6 + frac * 0.4})` }} />
        <span className="cgame__wax" style={{ height: `${6 + frac * 94}%` }} />
      </div>
      <div className="cgame__text">
        <span className="cgame__label">Your last candle</span>
        <span className="cgame__time">{fmt(leftMs)}</span>
        <span className="cgame__rule">Free her before it dies. Wrong answers burn 20 s.{mistakes > 0 && ` Mistakes: ${mistakes}`}</span>
      </div>
      {burn > 0 && (
        <span key={burn} className="cgame__burn" aria-hidden="true">
          −20 s
        </span>
      )}
      {low && <div className="cgame__dark" aria-hidden="true" />}
    </div>
  );
}

export function CandleResult({ result, spiritName, onAgain }: { result: NonNullable<GameResult>; spiritName: string; onAgain: () => void }) {
  const { scaresOn, reducedMotion } = usePrefs();
  const [scare, setScare] = useState(result.kind === "lost" && scaresOn);
  useEffect(() => {
    if (result.kind === "lost") scaresOn ? sting() : whisper(1.6);
  }, [result.kind, scaresOn]);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!scare) btn.current?.focus();
  }, [scare]);

  if (scare) return <Apparition kind="lunge" soft={reducedMotion} screen onDone={() => setScare(false)} />;

  return (
    <div className={`cresult cresult--${result.kind}`} role="dialog" aria-modal="true" aria-labelledby="cresult-title">
      <div className="cresult__box">
        {result.kind === "lost" ? (
          <>
            <p className="cresult__eyebrow">The last candle went out</p>
            <h2 id="cresult-title" className="cresult__title">
              {spiritName} keeps you now.
            </h2>
            <p className="cresult__text">The dark was faster this time. {result.mistakes > 0 ? `${result.mistakes} wrong answer${result.mistakes > 1 ? "s" : ""} fed it.` : ""}</p>
          </>
        ) : (
          <>
            <p className="cresult__eyebrow">You survived the night</p>
            <h2 id="cresult-title" className="cresult__title">
              {spiritName} is free.
            </h2>
            <p className="cresult__stats">
              <span>
                <strong>{fmt(result.leftMs)}</strong> candle left
              </span>
              <span>
                <strong>{result.mistakes}</strong> mistake{result.mistakes === 1 ? "" : "s"}
              </span>
              <span>
                Rank <strong>{rankOf(result.leftMs, result.mistakes)}</strong>
              </span>
            </p>
          </>
        )}
        <button ref={btn} type="button" className="btn btn--primary" onClick={onAgain}>
          {result.kind === "lost" ? "Light another candle" : "Play again"}
        </button>
      </div>
    </div>
  );
}
