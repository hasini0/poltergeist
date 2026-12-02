/** Gilded divider: two hairlines with a small occult diamond between them. */
export function Ornament({ className = "" }: { className?: string }) {
  return (
    <svg className={`ornament ${className}`} viewBox="0 0 240 16" width="240" height="16" aria-hidden="true" style={{ marginInline: "auto" }}>
      <line x1="0" y1="8" x2="100" y2="8" stroke="var(--gold)" strokeOpacity="0.5" />
      <line x1="140" y1="8" x2="240" y2="8" stroke="var(--gold)" strokeOpacity="0.5" />
      <path d="M120 1 L127 8 L120 15 L113 8 Z" fill="none" stroke="var(--gold)" />
      <circle cx="120" cy="8" r="2" fill="var(--gold)" />
      <circle cx="106" cy="8" r="1.4" fill="var(--gold)" opacity="0.7" />
      <circle cx="134" cy="8" r="1.4" fill="var(--gold)" opacity="0.7" />
    </svg>
  );
}

/** Small corner flourish used on gilt frames and panels. */
export function Flourish({ className = "" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 40 40" aria-hidden="true">
      <path d="M2 38 L2 14 Q2 2 14 2 L38 2" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 38 L8 18 Q8 8 18 8 L38 8" fill="none" stroke="currentColor" strokeWidth="0.8" opacity="0.6" />
      <circle cx="14" cy="14" r="3" fill="none" stroke="currentColor" />
      <circle cx="14" cy="14" r="1" fill="currentColor" />
    </svg>
  );
}
