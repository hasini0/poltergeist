import { DarkEyes, Silhouette } from "../horror/art.tsx";
import "./atmosphere.css";

const MOTES = Array.from({ length: 18 }, (_, i) => ({
  left: (i * 53) % 100,
  delay: -((i * 7.3) % 26),
  duration: 22 + ((i * 5) % 14),
  size: 1 + (i % 3),
}));

/**
 * Fixed background layers: candle-lit gradient, drifting fog, dust motes, film grain and vignette.
 * In Haunted, tall figures drift through the fog and eyes slowly open in the dark corners. These are
 * slow fades, never sudden, so they are safe before anyone has accepted sudden scares.
 */
export function Atmosphere() {
  return (
    <div className="atmo" aria-hidden="true">
      <div className="atmo__base" />
      <div className="atmo__fog atmo__fog--a ambient" />
      <div className="atmo__fog atmo__fog--b ambient" />
      <div className="atmo__motes">
        {MOTES.map((m, i) => (
          <span
            key={i}
            className="atmo__mote ambient"
            style={{ left: `${m.left}%`, animationDelay: `${m.delay}s`, animationDuration: `${m.duration}s`, width: m.size, height: m.size }}
          />
        ))}
      </div>
      <div className="atmo__haunt">
        <div className="atmo__sil atmo__sil--a ambient">
          <Silhouette />
        </div>
        <div className="atmo__sil atmo__sil--b ambient">
          <Silhouette />
        </div>
        <div className="atmo__eyes atmo__eyes--a ambient">
          <DarkEyes />
        </div>
        <div className="atmo__eyes atmo__eyes--b ambient">
          <DarkEyes color="#ff6b7a" />
        </div>
        <div className="atmo__eyes atmo__eyes--c ambient">
          <DarkEyes />
        </div>
      </div>
      <div className="atmo__grain" />
      <div className="atmo__vignette" />
    </div>
  );
}
