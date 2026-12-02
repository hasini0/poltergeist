import { SPIRIT_TIMING } from "./view.ts";

/**
 * Draws a glowing wisp that flies from one element to another across the page.
 * Used when several vessels share one screen (landing stage, virtual-vessel mode).
 * On separate physical devices each screen plays its own leave/arrive animation instead.
 */
export function launchSpiritTrail(from: Element, to: Element, opts: { reducedMotion: boolean; tone?: string }): Promise<void> {
  if (opts.reducedMotion) return Promise.resolve();
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  const start = { x: a.left + a.width / 2, y: a.top + a.height * 0.4 };
  const end = { x: b.left + b.width / 2, y: b.top + b.height * 0.4 };
  const lift = Math.min(260, Math.hypot(end.x - start.x, end.y - start.y) * 0.45);
  const mid = { x: (start.x + end.x) / 2, y: Math.min(start.y, end.y) - lift };

  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  Object.assign(layer.style, { position: "fixed", inset: "0", pointerEvents: "none", zIndex: "60" });
  document.body.appendChild(layer);

  const tone = opts.tone ?? "185 163 240";
  const pieces = [0, 70, 140, 210].map((delay, i) => {
    const el = document.createElement("div");
    const size = i === 0 ? 46 : 26 - i * 5;
    Object.assign(el.style, {
      position: "absolute",
      left: `${-size / 2}px`,
      top: `${-size / 2}px`,
      width: `${size}px`,
      height: `${size}px`,
      borderRadius: "50%",
      background: `radial-gradient(circle, rgb(255 255 255 / ${i === 0 ? 0.95 : 0.7}), rgb(${tone} / 0.7) 40%, transparent 70%)`,
      filter: `blur(${i === 0 ? 2 : 3}px)`,
      boxShadow: `0 0 ${40 - i * 8}px ${8 - i}px rgb(${tone} / 0.55)`,
      mixBlendMode: "screen",
    });
    layer.appendChild(el);
    return { el, delay };
  });

  const point = (t: number) => {
    // quadratic Bézier through the lifted midpoint
    const x = (1 - t) ** 2 * start.x + 2 * (1 - t) * t * mid.x + t ** 2 * end.x;
    const y = (1 - t) ** 2 * start.y + 2 * (1 - t) * t * mid.y + t ** 2 * end.y;
    return `translate(${x}px, ${y}px)`;
  };
  const frames = Array.from({ length: 13 }, (_, i) => {
    const t = i / 12;
    const scale = 0.6 + Math.sin(t * Math.PI) * 0.7;
    return { transform: `${point(t)} scale(${scale})`, opacity: t < 0.08 ? t / 0.08 : t > 0.9 ? (1 - t) / 0.1 : 1 };
  });

  const animations = pieces.map(({ el, delay }) =>
    el.animate(frames, { duration: SPIRIT_TIMING.travel, delay, easing: "cubic-bezier(0.45, 0, 0.25, 1)", fill: "both" }),
  );
  return Promise.all(animations.map((an) => an.finished.catch(() => undefined))).then(() => layer.remove());
}
