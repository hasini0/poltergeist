import "./ectoplasm.css";

const PARTICLES = Array.from({ length: 22 }, (_, i) => ({
  angle: (i * 137.5) % 360,
  distance: 70 + ((i * 29) % 90),
  delay: (i % 7) * 0.06,
  size: 3 + (i % 4) * 2,
}));

/** Spectral particles that gather into (direction="in") or burst out of (direction="out") the ghost. */
export function Ectoplasm({ direction }: { direction: "in" | "out" }) {
  return (
    <div className={`ecto ecto--${direction}`} aria-hidden="true">
      {PARTICLES.map((p, i) => (
        <span
          key={i}
          className="ecto__p"
          style={{
            ["--a" as string]: `${p.angle}deg`,
            ["--d" as string]: `${p.distance}%`,
            animationDelay: `${p.delay}s`,
            width: p.size,
            height: p.size,
          }}
        />
      ))}
    </div>
  );
}
