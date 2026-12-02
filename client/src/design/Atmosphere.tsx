import "./atmosphere.css";

const MOTES = Array.from({ length: 18 }, (_, i) => ({
  left: (i * 53) % 100,
  delay: -((i * 7.3) % 26),
  duration: 22 + ((i * 5) % 14),
  size: 1 + (i % 3),
}));

/** Fixed background layers: candle-lit gradient, drifting fog, dust motes, film grain and vignette. */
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
      <div className="atmo__grain" />
      <div className="atmo__vignette" />
    </div>
  );
}
