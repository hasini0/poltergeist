import { useEffect, useState } from "react";

const GLYPHS = "ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ✶✧☽☾⸸";

/** Garble `text` keeping `clarity` (0–1) of its letters readable. Spaces stay so word shapes show. */
export function garble(text: string, clarity: number, seed = 0): string {
  return Array.from(text)
    .map((ch, i) => {
      if (ch === " ") return ch;
      const r = Math.abs(Math.sin((i + 1) * 12.9898 + seed * 78.233)) % 1;
      return r < clarity ? ch : GLYPHS[(i * 7 + seed) % GLYPHS.length];
    })
    .join("");
}

/** Reveals `text` by resolving it from glyphs over `ms`. Returns final text at once when reduced motion is on. */
export function useScrambleReveal(text: string | undefined, ms: number, reducedMotion: boolean): string {
  const [out, setOut] = useState(text ?? "");
  useEffect(() => {
    if (!text) return setOut("");
    if (reducedMotion) return setOut(text);
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      setOut(garble(text, p, Math.floor(t / 70)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [text, ms, reducedMotion]);
  return out;
}
