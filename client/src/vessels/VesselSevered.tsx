import { StaticNoise } from "../spirit/StaticNoise.tsx";
import "./severed.css";

interface VesselSeveredProps {
  active: boolean;
  /** Short heading, e.g. "This vessel has gone dark". */
  title?: string;
  detail?: string;
}

/**
 * Overlay shown on a vessel whose device has disconnected (or been severed by the host).
 * Purely visual; the engine decides when a vessel is lost and where the spirit goes.
 */
export function VesselSevered({ active, title = "This vessel has gone dark", detail = "Connection lost" }: VesselSeveredProps) {
  if (!active) return null;
  return (
    <div className="severed" role="status">
      <StaticNoise level={0.28} className="severed__noise" />
      <svg className="severed__crack" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path d="M58 0 L52 22 L61 30 L47 51 L55 60 L41 100" />
        <path d="M52 22 L34 28 L22 24" />
        <path d="M47 51 L72 58 L88 54 L100 62" />
        <path d="M55 60 L64 78" />
      </svg>
      <div className="severed__label">
        <strong>{title}</strong>
        <span>{detail}</span>
      </div>
    </div>
  );
}
