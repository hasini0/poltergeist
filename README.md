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
