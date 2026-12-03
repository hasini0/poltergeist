/**
 * Is the realtime engine actually mounted on the server? Probes the Socket.IO handshake endpoint.
 * - true: a live session can be created (use real pairing).
 * - false: the HTTP server answers but Socket.IO is not attached yet (or the server is down):
 *   keep the clearly labelled preview instead of pretending.
 * - null: still checking (a sleeping free-tier server can take a while to answer).
 */
import { useEffect, useState } from "react";

let cached: boolean | null = null;

export function useEngineAvailable(): boolean | null {
  const [ok, setOk] = useState<boolean | null>(cached);
  useEffect(() => {
    if (cached !== null) return;
    let cancelled = false;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 20_000);
    fetch(`/socket.io/?EIO=4&transport=polling&t=${Date.now()}`, { signal: ctrl.signal, cache: "no-store" })
      // A real Engine.IO handshake starts with the "open" packet `0{"sid":…`. A static host or SPA
      // fallback that answers 200 with index.html is not an engine.
      .then(async (r) => r.ok && (await r.text()).startsWith('0{"sid"'))
      .catch(() => false)
      .then((v) => {
        cached = v;
        if (!cancelled) setOk(v);
      })
      .finally(() => clearTimeout(timer));
    return () => {
      cancelled = true;
    };
  }, []);
  return ok;
}
