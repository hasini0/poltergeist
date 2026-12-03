import { useId, useState, type FormEvent } from "react";
import "./puzzle.css";

interface PuzzleCardProps {
  prompt: string;
  /** text: type an answer · choice: pick one · dial: type a frequency (when not on the radio itself). */
  interaction: "text" | "choice" | "dial";
  choices?: string[];
  hint?: string;
  /** Set when this puzzle belongs to another vessel role but is shown here because that vessel is gone. */
  elsewhere?: string;
  /** Resolves with the engine's verdict. */
  onSubmit: (answer: string) => Promise<"solved" | "wrong" | "error">;
  disabled?: boolean;
}

/** Answer area for a puzzle. The verdict always comes from the engine; this only collects input. */
export function PuzzleCard({ prompt, interaction, choices, hint, elsewhere, onSubmit, disabled }: PuzzleCardProps) {
  const [answer, setAnswer] = useState("");
  const inputId = useId();
  const [state, setState] = useState<"idle" | "sending" | "wrong" | "error">("idle");
  const [showHint, setShowHint] = useState(false);

  const send = async (value: string) => {
    if (!value.trim()) return;
    setState("sending");
    const r = await onSubmit(value.trim());
    setState(r === "solved" ? "idle" : r);
    if (r === "solved") setAnswer("");
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void send(answer);
  };

  return (
    <form className="puzzle-card" onSubmit={submit} data-state={state}>
      {elsewhere && <p className="puzzle-card__elsewhere">No {elsewhere} is connected, so this puzzle appears here.</p>}
      <p className="puzzle-card__prompt">{prompt}</p>

      {interaction === "choice" && choices?.length ? (
        <div className="puzzle-card__choices" role="group" aria-label="Choose an answer">
          {choices.map((c) => (
            <button key={c} type="button" className="btn" disabled={disabled || state === "sending"} onClick={() => void send(c)}>
              {c}
            </button>
          ))}
        </div>
      ) : (
        <>
          <label className="field" htmlFor={inputId}>
            <span className="field__label">{interaction === "dial" ? "Frequency (MHz)" : "Your answer"}</span>
            <input
              id={inputId}
              className="input"
              value={answer}
              inputMode={interaction === "dial" ? "decimal" : "text"}
              onChange={(e) => setAnswer(e.target.value)}
              autoComplete="off"
              autoCapitalize="off"
              disabled={disabled || state === "sending"}
            />
          </label>
          <button type="submit" className="btn btn--primary" disabled={disabled || state === "sending" || !answer.trim()}>
            {state === "sending" ? "The spirit listens…" : "Speak"}
          </button>
        </>
      )}

      {hint && (
        <button type="button" className="btn btn--small btn--quiet puzzle-card__hint-btn" onClick={() => setShowHint((s) => !s)} aria-expanded={showHint}>
          {showHint ? "Hide hint" : "Need a hint?"}
        </button>
      )}
      {hint && showHint && <p className="puzzle-card__hint">{hint}</p>}

      <p className="puzzle-card__feedback" aria-live="polite">
        {state === "wrong" && "That is not it. The spirit grows restless."}
        {state === "error" && "The answer did not reach the spirit. Try again."}
      </p>
    </form>
  );
}
