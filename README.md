# POLTERGEIST — The Haunt Engine

> Don't build a haunted house. Possess one.

Turn the phones, laptops and tablets you already own into connected props for a Halloween haunting.
Built for Kiroween 2026 (Frankenstein category). Work in progress.

## Run locally
```bash
npm install
npm run dev        # server on :3001, client on :5173
```
Open http://localhost:5173. Phones on the same Wi-Fi can use the Network URL Vite prints.

## Scripts
`npm run dev` · `npm run build` · `npm start` · `npm test` · `npm run typecheck`

## Layout
`shared/` engine, schemas, compiler (built with Kiro) · `server/` Express + realtime · `client/` React UI ·
`content/` experiences and folklore · `.kiro/` Kiro specs, steering, hooks · `docs/` plans and write-ups

License: MIT

## Known limitations (honest list)
- **Puzzle answers are not secret in the browser.** The server's snapshots never send answers, but the two
  built-in stories and any story made in the Haunt Architect are full documents bundled into (or built in)
  the client, so their answers can be read by inspecting the page. Fine for a party game; not a security boundary.
- Sessions live in server memory. A server restart (or the free host going to sleep) ends live hauntings.
- The in-browser "Local fallback" (no network) is not available yet.

## Content checks
```bash
npm run validate:content   # built-in stories against the shared ExperienceSchema
npm run check:architect    # ~100 generated stories: schema + every step completable + reachable ending
```
