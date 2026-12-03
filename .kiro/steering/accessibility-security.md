---
inclusion: fileMatch
fileMatchPattern: ["client/**", "content/**", "server/src/sockets/**"]
---

# Accessibility and safe supernatural interactions

## Accessibility
- Every audio clue has a text equivalent (caption or visible text). Sound is off by default and has a toggle.
- Honour `prefers-reduced-motion`. Reduced motion replaces animation with fades or static states, and the story still works.
- No flashing faster than 3 times per second. Avoid large high-contrast strobes and sudden loud audio.
- Everything is reachable and operable by keyboard with a visible focus state. Provide a visible exit or pause control on every screen.
- Friendly and Haunted presentation both expose every essential clue. Haunted adds atmosphere only, never hides information.
- Text contrast is at least WCAG AA. Readability beats decoration.
- No camera or microphone is needed for core play.

## Safe supernatural interactions
- The tone is spooky, not harmful. No gore, real-world tragedy, real people, or targeting of a visitor.
- Visitor nicknames are user input. Cap length, strip control characters, and moderate or reject abusive text before the ghost repeats it.
- Show an "intensity" choice (Friendly or Haunted) before the first scare. The host can pause or reset at any time.
- Folklore entries cite a real source. Do not invent sources.

## Security
- Zod-validate every socket message and every experience JSON, on the server.
- Never render generated, AI, or user text as HTML. No `dangerouslySetInnerHTML`. Use text nodes.
- AI output is data that must pass the compiler. It may only use the allow-listed engine actions.
- Tokens are unguessable and never logged or shown in UI beyond the join link or QR.
- No secrets in git. Keys live in env vars. `.env.example` lists names only.
- Rate-limit session creation and any AI endpoint. Cap payload sizes and sessions per host.
