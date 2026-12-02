import { useEffect, useRef } from "react";
import { usePrefs } from "../prefs/PrefsContext.tsx";

interface StaticNoiseProps {
  /** 0 = invisible, 1 = full snow */
  level: number;
  className?: string;
  tint?: [number, number, number];
}

/** Low-resolution TV/radio snow drawn on a canvas. Freezes to a single frame with reduced motion. */
export function StaticNoise({ level, className = "", tint = [231, 224, 212] }: StaticNoiseProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { reducedMotion } = usePrefs();
  const levelRef = useRef(level);
  levelRef.current = level;

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const w = (canvas.width = 120);
    const h = (canvas.height = 80);
    const img = ctx.createImageData(w, h);
    let raf = 0;
    let last = 0;
    const draw = (t: number) => {
      if (t - last > 60) {
        last = t;
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) {
          const v = Math.random();
          const row = Math.floor(i / 4 / w);
          const band = Math.sin(row * 0.6 + t * 0.01) * 0.12;
          const shade = Math.min(1, Math.max(0, v + band));
          d[i] = tint[0] * shade;
          d[i + 1] = tint[1] * shade;
          d[i + 2] = tint[2] * shade;
          d[i + 3] = 255;
        }
        ctx.putImageData(img, 0, 0);
      }
      if (!reducedMotion) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [reducedMotion, tint]);

  return (
    <canvas
      ref={ref}
      className={className}
      aria-hidden="true"
      style={{ opacity: Math.max(0, Math.min(1, level)), imageRendering: "pixelated", transition: "opacity 0.25s" }}
    />
  );
}
