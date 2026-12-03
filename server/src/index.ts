import express from "express";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const PORT = Number(process.env.PORT ?? 3001);
const startedAt = Date.now();

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "100kb" }));

// Used by the client's "spirits are waking" screen to ride out Render cold starts.
app.get("/api/health", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({ ok: true, uptimeSeconds: Math.round((Date.now() - startedAt) / 1000) });
});

// In production, serve the built client from the same process.
// Cache policy (integration request #18):
//   /assets/*  Vite's content-hashed files: cached for a year and immutable (a new build gets new names).
//   other static files (favicon, og image): 1 hour.
//   HTML (the SPA shell): always revalidated, so a redeploy is picked up immediately.
//   /api/*: no-store (set on each route). /socket.io is handled by Socket.IO before Express and is not cached.
const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/dist");
if (existsSync(clientDist)) {
  app.use("/assets", express.static(path.join(clientDist, "assets"), { immutable: true, maxAge: "1y", fallthrough: false }));
  app.use(express.static(clientDist, { index: false, maxAge: "1h" }));
  app.get(/^(?!\/api|\/socket\.io).*/, (_req, res) => {
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(path.join(clientDist, "index.html"));
  });
}

const httpServer = createServer(app);

// KIRO HOOK-IN POINT: the realtime layer (Socket.IO, sessions, Soul Engine) attaches here, e.g.
//   import { attachRealtime } from "./sockets/index.ts";
//   attachRealtime(httpServer);
// server/src/sockets/** and server/src/sessions/** are owned by Kiro.
const { attachRealtime } = await import("./sockets/index.ts");
const realtime = attachRealtime(httpServer);
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => void realtime.close().finally(() => process.exit(0)));
}

httpServer.listen(PORT, () => {
  console.log(`POLTERGEIST listening on http://localhost:${PORT}`);
});
