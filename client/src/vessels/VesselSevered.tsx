import { useIntensity, type Intensity } from "../prefs/PrefsContext.tsx";
import { StaticNoise } from "../spirit/StaticNoise.tsx";
import "./severed.css";

interface VesselSeveredProps {
  active: boolean;
  /** Short heading. Defaults depend on this viewer's intensity. */
  title?: string;
  detail?: string;
  /** This viewer's Friendly/Haunted presentation. Defaults to the device setting. */
  intensity?: Intensity;
}

/**
 * Overlay shown on a vessel whose device has disconnected (or been severed by the host).
 * Purely visual; the engine decides when a vessel is lost and where the spirit goes.
 */
export function VesselSevered({ active, title, detail = "Connection lost", intensity }: VesselSeveredProps) {
  const look = useIntensity(intensity);
  if (!active) return null;
  const heading = title ?? (look === "friendly" ? "This lantern went out" : "This vessel has gone dark");
  return (
    <div className="severed" role="status" data-intensity={look}>
      {look === "haunted" && <span className="severed__crt" aria-hidden="true" />}
      <StaticNoise level={look === "friendly" ? 0.15 : 0.28} className="severed__noise" />
      <svg className="severed__crack" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path d="M58 0 L52 22 L61 30 L47 51 L55 60 L41 100" />
        <path d="M52 22 L34 28 L22 24" />
        <path d="M47 51 L72 58 L88 54 L100 62" />
        <path d="M55 60 L64 78" />
      </svg>
      <div className="severed__label">
        <strong>{heading}</strong>
        <span>{detail}</span>
      </div>
    </div>
  );
}
