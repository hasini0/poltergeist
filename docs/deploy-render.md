# Publishing to GitHub and deploying to Render (free tier)

One Render web service serves the built client, the API and Socket.IO from a single Node process.
`render.yaml` at the repo root describes it, so Render can create it as a Blueprint. Every step that needs an account
(GitHub, Render) is yours; nothing here is automated.

## 1. Before you publish (on the Mac)
Run these from the repo root. All must pass.
```bash
npm run typecheck
npm test
npm run validate:content
npm run check:architect
npm run test:stories
npm run test:fallback
npm run build
```
Then try the production build locally: `npm start`, open http://localhost:3001, play one story in `/demo`, and
check `/demo?mode=local` shows the "Local fallback · no network" label.

## 2. Commit and push to a public GitHub repository
1. Check what will be committed: `git status`. It must include `.kiro/` (specs and steering, currently untracked),
   `shared/`, `server/src/sessions/`, `server/src/sockets/`, `LICENSE`, `README.md` and `docs/`.
   It must **not** include `node_modules/`, `dist/` or `.env*` (already in `.gitignore`).
2. Stage files by name or folder (not a blanket `git add -A` while Kiro is still editing), commit, and confirm
   `git status` is clean.
3. On github.com: **New repository**, name `poltergeist`, **Public**, with no README, license or .gitignore (the repo
   already has them).
4. Connect and push (replace `<you>`):
   ```bash
   git remote add origin https://github.com/<you>/poltergeist.git
   git push -u origin main
   ```
5. On the repository page check: the MIT license shows in the sidebar, `.kiro/specs/soul-engine/` is visible, and the
   README renders.

## 3. Create the Render service
1. Sign in at render.com with GitHub. The free plan needed no card at the time of writing; check before agreeing to
   anything, and stop if it asks for payment.
2. **New → Blueprint**, pick the `poltergeist` repository. Render reads `render.yaml`:
   - build: `npm ci --include=dev && npm run build`
   - start: `npm start` (runs `server/src/index.ts` with tsx and serves `client/dist`)
   - health check: `/api/health`
   - `NODE_VERSION=22`
3. No environment variables or secrets are required. Render sets `PORT`, and sets `RENDER`, which makes the rate
   limiter trust exactly one proxy hop (Kiro's `server/src/sockets/clientKey.ts`). Only set `TRUST_PROXY_HOPS` if
   Render's documentation says your service sits behind more than one proxy.
4. Wait for the first deploy (the log ends with `POLTERGEIST listening on …`), then open the `…onrender.com` URL.

## 4. After the first deploy (tick each one yourself)
- [ ] `https://<app>.onrender.com/api/health` returns `{"ok":true,…}`.
- [ ] `https://<app>.onrender.com/socket.io/?EIO=4&transport=polling` returns text starting `0{"sid"` (not 404 or HTML).
- [ ] Cache headers: `curl -sI https://<app>.onrender.com/` shows `cache-control: no-cache`; a file under `/assets/`
      shows `max-age=31536000, immutable`. (Render's proxy may add its own headers; these two must still be there.)
- [ ] The landing page shows the live **Possess my phone** stage (not the "Preview" note).
- [ ] Laptop: **Possess my phone** → QR. A phone on **mobile data** (not Wi-Fi) scans it and joins. Knock: the ghost
      moves to the phone.
- [ ] Lock the phone for 10 s: after about 3 s the ghost returns to the laptop portrait. Unlock: the phone rejoins as
      the same device.
- [ ] `/demo` plays a story to the end on one laptop.
- [ ] `/architect` → Inspect → Summon → Control room: invite a phone, assign a role, play one puzzle.
- [ ] Put the URL in the README (`Live app:`) and on Devpost.

## Free-tier behaviour to expect
- The service sleeps after ~15 minutes without traffic. The first visit can take up to a minute; the site shows
  "The spirits are waking…" and retries on its own. Live sessions are lost when it sleeps or redeploys.
- If the server can't be reached at all, `/demo` offers the Local fallback, so a judge can still play a story.
- Judging runs Dec 16 – Jan 29. Free services can be suspended for inactivity or policy changes; open the URL every
  few days during judging, and keep the YouTube video as the primary evidence.
- WebSockets are supported. Socket.IO falls back to HTTP long-polling if a network blocks them.

## Testing on your own Wi-Fi before deploying
```bash
npm run dev
```
Open `http://localhost:5173` on the Mac. QR codes automatically use the Mac's network address
(e.g. `http://192.168.1.20:5173/join/...`). The phone must be on the same Wi-Fi. If the phone can't load it:
- macOS may ask to allow incoming connections for `node`: allow it.
- Some networks (offices, universities, hotels) block device-to-device traffic. Use a phone hotspot instead.
- If the wrong network card is picked, start with `LAN_HOST=192.168.x.y npm run dev`.
