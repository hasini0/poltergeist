/**
 * Original horror artwork, drawn in SVG for POLTERGEIST. No external images or third-party assets.
 * Every piece takes its colours from CSS variables so Friendly/Haunted and moods can restyle it.
 */
import { useId } from "react";

/** Wet hair: strands fall from the crown, sway, and thin out. Generated once, deterministic. */
const HAIR = (() => {
  const out: { d: string; w: number; o: number }[] = [];
  for (let i = 0; i < 26; i++) {
    const side = i % 2 ? 1 : -1;
    const k = Math.floor(i / 2) / 13; // 0 (centre) … 1 (outside)
    const x0 = 150 + side * (6 + k * 62);
    const len = k < 0.2 ? 50 + ((i * 17) % 40) : 160 + ((i * 47) % 200) * (0.4 + k);
    const drift = side * (10 + k * 58);
    const wave = 2.5 + ((i * 13) % 5);
    let d = `M${x0} ${30 + k * 14}`;
    const steps = 6;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const x = x0 + drift * t * t + Math.sin(t * 2.6 + i) * wave;
      const y = 30 + k * 14 + len * t;
      const cx = x0 + drift * (t - 0.08) ** 2 + Math.sin((t - 0.08) * 2.6 + i + 0.8) * wave * 1.2;
      d += ` Q ${cx.toFixed(1)} ${(y - len / steps / 2).toFixed(1)} ${x.toFixed(1)} ${Math.min(400, y).toFixed(1)}`;
    }
    // Centre strands are short and fine (a parting); outside strands are long, thick curtains.
    out.push({ d, w: k < 0.2 ? 1.6 : 2.5 + k * 6 - (i % 3), o: 0.75 + (i % 4) * 0.06 });
  }
  return out;
})();

export type FaceVariant = "pale" | "rage" | "drowned";

/** A gaunt face with hollow sockets, a stretched mouth and hanging hair, fading into darkness at the edges. */
export function HorrorFace({ variant = "pale", className = "" }: { variant?: FaceVariant; className?: string }) {
  const id = useId().replace(/:/g, "");
  const rage = variant === "rage";
  const eye = rage ? "#ff2a3d" : variant === "drowned" ? "#bfe7ff" : "#f4f1ff";
  const skinA = rage ? "#f1d6d2" : variant === "drowned" ? "#c9d6dc" : "#ece6dc";
  const skinB = rage ? "#8f4a4f" : variant === "drowned" ? "#4f6470" : "#7d756c";
  return (
    <svg className={`hface ${className}`} viewBox="0 0 300 400" aria-hidden="true" data-variant={variant}>
      <defs>
        <radialGradient id={`skin${id}`} cx="0.5" cy="0.42" r="0.62">
          <stop offset="0" stopColor={skinA} />
          <stop offset="0.55" stopColor={skinB} />
          <stop offset="1" stopColor="#0a090c" />
        </radialGradient>
        <radialGradient id={`dark${id}`} cx="0.5" cy="0.45" r="0.5">
          <stop offset="0.55" stopColor="white" />
          <stop offset="1" stopColor="black" />
        </radialGradient>
        <mask id={`fade${id}`}>
          <rect width="300" height="400" fill={`url(#dark${id})`} />
        </mask>
        <radialGradient id={`socket${id}`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0.35" stopColor="#000" />
          <stop offset="0.8" stopColor="#1b1418" stopOpacity="0.85" />
          <stop offset="1" stopColor="#3a2a2e" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`glow${id}`}>
          <stop offset="0" stopColor={eye} />
          <stop offset="0.4" stopColor={eye} stopOpacity="0.5" />
          <stop offset="1" stopColor={eye} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`maw${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1a0d10" />
          <stop offset="1" stopColor="#000" />
        </linearGradient>
        <filter id={`soft${id}`} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
        <filter id={`tex${id}`} x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" result="n" />
          <feColorMatrix in="n" type="saturate" values="0" result="g" />
          <feComposite in="g" in2="SourceGraphic" operator="in" result="gm" />
          <feBlend in="SourceGraphic" in2="gm" mode="multiply" result="b" />
          <feTurbulence type="fractalNoise" baseFrequency="0.015 0.04" numOctaves="2" seed="11" result="w" />
          <feDisplacementMap in="b" in2="w" scale="14" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>

      <g mask={`url(#fade${id})`} filter={`url(#tex${id})`}>
        {/* skull-tight face, hollow cheeks, long jaw */}
        <path
          d="M150 34 C 92 34 66 86 68 150 C 70 196 78 226 92 262 C 104 296 118 338 150 352 C 182 338 196 296 208 262 C 222 226 230 196 232 150 C 234 86 208 34 150 34 Z"
          fill={`url(#skin${id})`}
        />
        {/* cheek hollows and bruised sockets, blurred into the skin */}
        <g filter={`url(#soft${id})`} fill="#000">
          <path d="M84 192 C 96 236 110 266 126 290 C 112 280 92 250 80 214 Z" opacity="0.6" />
          <path d="M216 192 C 204 236 190 266 174 290 C 188 280 208 250 220 214 Z" opacity="0.6" />
          <ellipse cx="118" cy="164" rx="34" ry="38" opacity="0.5" />
          <ellipse cx="182" cy="164" rx="34" ry="38" opacity="0.5" />
          <ellipse cx="150" cy="312" rx="40" ry="24" opacity="0.35" />
        </g>
        {/* brow ridge and veins */}
        <path d="M92 132 C 116 118 136 122 146 136 M154 136 C 164 122 184 118 208 132" stroke="#000" strokeOpacity={rage ? 0.8 : 0.5} strokeWidth="6" fill="none" />
        <path d="M128 66 L 134 88 L 126 104 M176 72 L 168 96 L 178 110 M150 46 L 148 70" stroke="#2a1a22" strokeOpacity="0.5" strokeWidth="1.4" fill="none" />
        {/* sockets */}
        <ellipse cx="118" cy="160" rx={rage ? 24 : 22} ry={rage ? 22 : 28} fill={`url(#socket${id})`} />
        <ellipse cx="182" cy="160" rx={rage ? 24 : 22} ry={rage ? 22 : 28} fill={`url(#socket${id})`} />
        {/* nose: a ridge and two slits */}
        <path d="M150 170 C 146 196 142 210 144 220" stroke="#000" strokeOpacity="0.35" strokeWidth="3" fill="none" />
        <path d="M139 226 l6 -6 M161 226 l-6 -6" stroke="#000" strokeOpacity="0.8" strokeWidth="4" strokeLinecap="round" />
        {/* mouth: stretched open, too long */}
        {rage ? (
          <path d="M108 268 C 124 254 176 254 192 268 C 186 300 170 318 150 320 C 130 318 114 300 108 268 Z" fill={`url(#maw${id})`} />
        ) : (
          <path d="M132 262 C 138 252 162 252 168 262 C 172 296 164 334 150 340 C 136 334 128 296 132 262 Z" fill={`url(#maw${id})`} />
        )}
        {rage && <path d="M114 270 l8 10 l8 -9 l8 10 l8 -10 l8 10 l8 -10 l8 10 l8 -9 l8 8" stroke="#d9cfc2" strokeOpacity="0.55" strokeWidth="2" fill="none" />}
      </g>

      {/* glowing pupils sit above the mask so they pierce the dark */}
      <g className="hface__eyes">
        <circle cx="118" cy="162" r="15" fill={`url(#glow${id})`} />
        <circle cx="182" cy="162" r="15" fill={`url(#glow${id})`} />
        <circle cx="118" cy="162" r="3.2" fill={eye} />
        <circle cx="182" cy="162" r="3.2" fill={eye} />
      </g>

      {/* long wet hair hanging over the face */}
      <g className="hface__hair" fill="none" strokeLinecap="round">
        {HAIR.map((h, i) => (
          <path key={i} d={h.d} stroke="#040305" strokeWidth={h.w} strokeOpacity={h.o} />
        ))}
      </g>
    </svg>
  );
}

/** Two eyes in the dark. Blinks via CSS (`.heyes__lid`). */
export function DarkEyes({ color = "#f4f1ff", className = "" }: { color?: string; className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg className={`heyes ${className}`} viewBox="0 0 200 60" aria-hidden="true">
      <defs>
        <radialGradient id={`e${id}`}>
          <stop offset="0" stopColor={color} />
          <stop offset="0.35" stopColor={color} stopOpacity="0.55" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </radialGradient>
      </defs>
      <g className="heyes__lid">
        <ellipse cx="62" cy="30" rx="26" ry="16" fill={`url(#e${id})`} />
        <ellipse cx="138" cy="30" rx="26" ry="16" fill={`url(#e${id})`} />
        <ellipse cx="62" cy="30" rx="7" ry="4" fill={color} />
        <ellipse cx="138" cy="30" rx="7" ry="4" fill={color} />
      </g>
    </svg>
  );
}

/** A long-fingered hand pressing against the inside of the glass. */
export function PressingHand({ className = "" }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg className={`hhand ${className}`} viewBox="0 0 200 320" aria-hidden="true">
      <defs>
        <radialGradient id={`h${id}`} cx="0.5" cy="0.6" r="0.7">
          <stop offset="0" stopColor="#d9d3ca" stopOpacity="0.9" />
          <stop offset="0.7" stopColor="#6f6a66" stopOpacity="0.6" />
          <stop offset="1" stopColor="#111" stopOpacity="0" />
        </radialGradient>
        <filter id={`hb${id}`}>
          <feGaussianBlur stdDeviation="1.6" />
        </filter>
      </defs>
      <g filter={`url(#hb${id})`} fill={`url(#h${id})`}>
        <path d="M58 320 C 52 270 48 236 54 206 C 60 184 74 176 100 176 C 128 176 146 186 150 208 C 156 240 150 280 146 320 Z" />
        {/* fingers: too long, one joint too many */}
        <path d="M62 196 C 52 150 40 110 30 70 C 26 56 38 52 42 64 C 54 104 66 146 78 186 Z" />
        <path d="M80 182 C 76 130 72 80 70 26 C 70 12 84 12 84 26 C 88 80 92 130 96 180 Z" />
        <path d="M100 180 C 102 128 106 76 112 18 C 114 4 128 6 126 20 C 120 78 116 130 114 182 Z" />
        <path d="M118 184 C 126 140 136 98 148 54 C 152 40 166 44 162 58 C 150 102 140 146 132 190 Z" />
        <path d="M144 214 C 160 196 176 180 192 166 C 202 158 210 168 200 176 C 186 192 170 210 152 232 Z" />
      </g>
    </svg>
  );
}

/** A tall, thin figure with its head tilted too far. Used as a shadow crossing behind the interface. */
export function Silhouette({ className = "" }: { className?: string }) {
  return (
    <svg className={`hsil ${className}`} viewBox="0 0 120 400" aria-hidden="true">
      <path
        d="M66 20 C 52 18 44 30 46 44 C 48 56 54 62 52 70 C 36 76 30 96 28 130 C 26 170 24 220 30 280 C 34 330 36 370 34 400 L 86 400 C 84 370 86 330 90 280 C 96 220 94 170 92 130 C 90 96 84 76 70 70 C 76 62 84 54 84 42 C 84 28 76 20 66 20 Z"
        fill="#020203"
      />
      <path d="M30 140 C 18 190 14 240 12 300 M90 140 C 102 190 108 240 110 300" stroke="#020203" strokeWidth="9" strokeLinecap="round" fill="none" />
    </svg>
  );
}
