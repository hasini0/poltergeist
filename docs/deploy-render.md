# Deploying to Render (free tier)

One web service serves the built client, the API and Socket.IO from a single Node process.
`render.yaml` at the repo root describes it, so Render can create it as a Blueprint.

## Before you deploy
- [ ] Kiro's realtime layer is attached (`attachRealtime(httpServer)` in `server/src/index.ts`).
- [ ] Locally: `npm run typecheck`, `npm test`, `npm run validate:content`, `npm run check:architect`, `npm run test:stories` all pass.
- [ ] Locally: `npm run build && npm start`, then open http://localhost:3001 and play one story with the Mac + a phone.
- [ ] Everything you want deployed is committed and pushed to the public GitHub repo (including `.kiro/` and `LICENSE`).

## Create the service (you do this; it needs your Render account)
1. Sign in at render.com with GitHub. The free plan needs no card at the time of writing; check before agreeing.
2. **New → Blueprint**, pick the `poltergeist` repository. Render reads `render.yaml`:
   - build: `npm ci --include=dev && npm run build`
   - start: `npm start` (runs `server/src/index.ts` with tsx, serves `client/dist`)
   - health check: `/api/health`
   - `NODE_VERSION=22`
3. No environment variables or secrets are required. Render sets `PORT` itself.
4. Wait for the first deploy, then open the `…onrender.com` URL.

## After the first deploy
- [ ] `https://<app>.onrender.com/api/health` returns `{"ok":true,…}`.
- [ ] `https://<app>.onrender.com/socket.io/?EIO=4&transport=polling` returns 200 (not 404). If 404, the realtime layer isn't attached.
- [ ] Landing page shows the **Live engine** stage (not the "Preview" note).
- [ ] Laptop: Possess my phone → QR. Phone on **mobile data** (not Wi-Fi) scans it and joins. Ghost migrates.
- [ ] Lock the phone for 10 s → ghost returns to the laptop portrait after ~3 s.
- [ ] `/demo` plays a story to the end on one laptop.

## Free-tier behaviour to expect
- The service sleeps after ~15 minutes without traffic. The first visit can take up to a minute; the site shows
  "The spirits are waking…" and retries on its own. Live sessions are lost when it sleeps or redeploys.
- Judging runs Dec 16 – Jan 29. Free services can be suspended for inactivity or policy changes; open the URL
  every few days during judging, and keep the YouTube video as the primary evidence.
- WebSockets are supported. Socket.IO falls back to HTTP long-polling if a network blocks them.

## Testing on your own Wi-Fi before deploying
```bash
npm run dev
```
Open `http://localhost:5173` on the Mac. QR codes automatically use the Mac's network address
(e.g. `http://10.1.48.64:5173/join/...`). The phone must be on the same Wi-Fi. If the phone can't load it:
- macOS may ask to allow incoming connections for `node`: allow it.
- Some networks (offices, universities, hotels) block device-to-device traffic. Use a phone hotspot instead.
- Wrong network card picked? Start with `LAN_HOST=192.168.x.y npm run dev`.
