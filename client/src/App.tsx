import { useEffect, useState } from "react";

type Health = "waking" | "awake" | "silent";

// Temporary shell. The real landing page, vessels and host room come in Phase 3.
export function App() {
  const [health, setHealth] = useState<Health>("waking");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/health")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(() => !cancelled && setHealth("awake"))
      .catch(() => !cancelled && setHealth("silent"));
    return () => { cancelled = true; };
  }, []);

  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: "2rem 1rem", textAlign: "center" }}>
      <div>
        <h1 style={{ fontFamily: "var(--font-display)", letterSpacing: "0.12em", fontSize: "clamp(2.2rem, 8vw, 4.5rem)", margin: 0 }}>
          POLTERGEIST
        </h1>
        <p style={{ fontFamily: "var(--font-serif)", fontStyle: "italic", fontSize: "1.4rem", color: "var(--gold)", margin: "0.5rem 0 2rem" }}>
          Don't build a haunted house. Possess one.
        </p>
        <p role="status" style={{ fontSize: "0.9rem", opacity: 0.75 }}>
          {health === "waking" && "The spirits are waking…"}
          {health === "awake" && "The engine is listening."}
          {health === "silent" && "The engine is silent. Is the server running?"}
        </p>
      </div>
    </main>
  );
}
