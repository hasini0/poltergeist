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
  res.json({ ok: true, uptimeSeconds: Math.round((Date.now() - startedAt) / 1000) });
});

// In production, serve the built client from the same process.
const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/dist");
if (existsSync(clientDist)) {
  app.use(express.static(clientDist, { index: false, maxAge: "1h" }));
  app.get(/^(?!\/api|\/socket\.io).*/, (_req, res) => res.sendFile(path.join(clientDist, "index.html")));
}

const httpServer = createServer(app);

// KIRO HOOK-IN POINT: the realtime layer (Socket.IO, sessions, Soul Engine) attaches here, e.g.
//   import { attachRealtime } from "./sockets/index.ts";
//   attachRealtime(httpServer);
// server/src/sockets/** and server/src/sessions/** are owned by Kiro.

httpServer.listen(PORT, () => {
  console.log(`POLTERGEIST listening on http://localhost:${PORT}`);
});
