import { useEffect, useState } from "react";

type State = "checking" | "waking" | "awake" | "silent";

/**
 * The free hosting tier sleeps when idle and can take up to a minute to wake.
 * Pages render immediately; this banner only appears if the server is slow, and keeps retrying.
 */
export function WakeBanner() {
  const [state, setState] = useState<State>("checking");

  useEffect(() => {
    let cancelled = false;
    let timer = 0;
    const started = Date.now();
    const slow = window.setTimeout(() => !cancelled && setState((s) => (s === "checking" ? "waking" : s)), 1500);
    const ping = async () => {
      try {
        const r = await fetch("/api/health", { cache: "no-store" });
        if (!r.ok) throw new Error(String(r.status));
        if (!cancelled) setState("awake");
      } catch {
        if (cancelled) return;
        if (Date.now() - started > 90_000) setState("silent");
        else timer = window.setTimeout(ping, 3000);
      }
    };
    void ping();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearTimeout(slow);
    };
  }, []);

  if (state === "awake" || state === "checking") return null;
  return (
    <div className="wake-banner" role="status">
      {state === "waking" ? (
        <>
          <span className="wake-banner__sigil ambient" aria-hidden="true" />
          The spirits are waking… the server was asleep and can take up to a minute.
        </>
      ) : (
        "The engine is silent right now. You can still try the vessels on this page."
      )}
    </div>
  );
}
