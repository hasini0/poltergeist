import "./puzzle.css";

export interface ClueItem {
  id: string;
  title: string;
  /** null while undiscovered (the engine withholds it). */
  body: string | null;
  essential: boolean;
}

/** Clues as text. Essential clues are always readable here, whatever the sound or caption settings. */
export function ClueList({ clues, showLocked = false }: { clues: ClueItem[]; showLocked?: boolean }) {
  const shown = clues.filter((c) => c.body !== null || showLocked);
  if (shown.length === 0) return <p className="muted">No clues yet.</p>;
  return (
    <ul className="clue-list">
      {shown.map((c) => (
        <li key={c.id} className={c.body === null ? "is-locked" : ""}>
          <strong>{c.title}</strong>
          <p>{c.body ?? "Not yet discovered"}</p>
        </li>
      ))}
    </ul>
  );
}
