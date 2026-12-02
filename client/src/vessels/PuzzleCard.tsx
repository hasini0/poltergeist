import { useState, type FormEvent } from "react";
import "./puzzle.css";

interface PuzzleCardProps {
  prompt: string;
  inputLabel: string;
  /** Resolves to true if the engine accepted the answer as correct. */
  onSubmit: (answer: string) => Promise<"solved" | "wrong" | "error">;
  disabled?: boolean;
}

/** Answer box for a riddle. The verdict always comes from the engine; this only collects text. */
export function PuzzleCard({ prompt, inputLabel, onSubmit, disabled }: PuzzleCardProps) {
  const [answer, setAnswer] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "wrong" | "error">("idle");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!answer.trim()) return;
    setState("sending");
    const r = await onSubmit(answer.trim());
    setState(r === "solved" ? "idle" : r);
    if (r === "solved") setAnswer("");
  };

  return (
    <form className="puzzle-card" onSubmit={submit} data-state={state}>
      <p className="puzzle-card__prompt">{prompt}</p>
      <label className="field">
        <span className="field__label">{inputLabel}</span>
        <input className="input" value={answer} onChange={(e) => setAnswer(e.target.value)} autoComplete="off" autoCapitalize="off" disabled={disabled || state === "sending"} />
      </label>
      <button type="submit" className="btn btn--primary" disabled={disabled || state === "sending" || !answer.trim()}>
        {state === "sending" ? "The spirit listens…" : "Speak"}
      </button>
      <p className="puzzle-card__feedback" aria-live="polite">
        {state === "wrong" && "That is not it. The spirit grows restless."}
        {state === "error" && "The answer did not reach the spirit. Try again."}
      </p>
    </form>
  );
}
