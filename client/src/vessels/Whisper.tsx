import "./whisper.css";

/**
 * The spirit's spoken line, always shown as text (this is also the caption for any audio).
 * Re-keyed on text change so each new line fades in.
 */
export function Whisper({ text, speaker, className = "" }: { text?: string; speaker?: string; className?: string }) {
  return (
    <div className={`whisper-line ${className}`} aria-live="polite">
      {text && (
        <p key={text} className="whisper-line__text">
          {speaker && <span className="sr-only">{speaker} says: </span>}“{text}”
        </p>
      )}
    </div>
  );
}
