import { useIntensity, type Intensity } from "../prefs/PrefsContext.tsx";
import "./suspense.css";

/**
 * Shown on the remaining vessels while the server's grace period runs after the possessed device
 * disconnects. Purely presentational: it appears and disappears with the engine's lifecycle.
 */
export function SuspenseVeil({ active, intensity }: { active: boolean; intensity?: Intensity }) {
  const look = useIntensity(intensity);
  if (!active) return null;
  return (
    <div className="suspense" role="status" data-intensity={look}>
      <div className="suspense__pulse" aria-hidden="true" />
      <p className="suspense__title">{look === "friendly" ? "Where did it go?" : "It has lost its vessel"}</p>
      <p className="suspense__text">{look === "friendly" ? "The spirit is looking for a new place to stay…" : "Something is searching the room for somewhere to go…"}</p>
      <div className="suspense__bar" aria-hidden="true">
        <span />
      </div>
    </div>
  );
}
