import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Ghost } from "../spirit/Ghost.tsx";
import type { GhostMood } from "../spirit/view.ts";
import "./state-screen.css";

export type StateKind = "waking" | "waiting" | "lost" | "ended" | "denied";

const LOOK: Record<StateKind, { mood: GhostMood; tone: string }> = {
  waking: { mood: "dormant", tone: "spectral" },
  waiting: { mood: "curious", tone: "spectral" },
  lost: { mood: "frightened", tone: "dread" },
  ended: { mood: "released", tone: "gold" },
  denied: { mood: "suspicious", tone: "dread" },
};

/**
 * One look for every in-between moment: waking server, waiting for host, lost connection,
 * invalid invitation, haunting over. Text is always present; the ghost is decoration.
 */
export function StateScreen({ kind, title, text, action, home = true }: { kind: StateKind; title: string; text?: string; action?: ReactNode; home?: boolean }) {
  const look = LOOK[kind];
  return (
    <div className="state-screen" data-tone={look.tone} role={kind === "lost" || kind === "denied" ? "alert" : "status"}>
      <div className="state-screen__halo" aria-hidden="true" />
      <div className="state-screen__ghost">
        <Ghost presence="present" mood={look.mood} />
      </div>
      <h1 className="display state-screen__title">{title}</h1>
      {text && <p className="state-screen__text">{text}</p>}
      {(action || home) && (
        <div className="state-screen__actions">
          {action}
          {home && (
            <Link to="/" className="btn btn--quiet">
              Return to the entrance
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
