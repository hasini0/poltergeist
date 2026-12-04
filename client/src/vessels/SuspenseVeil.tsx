import { useIntensity, type Intensity } from "../prefs/PrefsContext.tsx";
import { DarkEyes } from "../horror/art.tsx";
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
      {look === "haunted" ? (
        <div className="suspense__eyes" aria-hidden="true">
          <DarkEyes color="#ff5a6e" />
        </div>
      ) : (
        <div className="suspense__pulse" aria-hidden="true" />
      )}
      <p className="suspense__title">{look === "friendly" ? "Where did it go?" : "It has lost its vessel"}</p>
      <p className="suspense__text">{look === "friendly" ? "The spirit is looking for a new place to stay…" : "It is searching the room for another way in…"}</p>
      <div className="suspense__bar" aria-hidden="true">
        <span />
      </div>
    </div>
  );
}
