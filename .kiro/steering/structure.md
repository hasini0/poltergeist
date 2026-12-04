---
inclusion: always
---

# Repository structure and ownership

Two agents work concurrently: Kiro and Claude Code. Never edit a file the other side owns. If a change is needed there, tell the user and let them route it. Exception: with the user's approval, either side may fix a small factual mistake (a wrong path, count or stale sentence) in the other's files, without changing the design.

## Kiro owns
- `.kiro/**` (steering, specs, hooks)
- `shared/**`: `schema/`, `protocol/`, `engine/` (the story validator, the "Haunt Compiler", is `engine/validateExperience.ts`)
- `server/src/sessions/**`, `server/src/sockets/**`
- Property-based tests
- Append-only to `docs/development-log.md` (nothing else in `docs/`)

## Claude Code owns
- `client/**`, `content/**` (experiences, folklore)
- `server/src/index.ts` (Express shell, health route, static files)
- Root config (`package.json`, `tsconfig.base.json`, `render.yaml`, `.env.example`, `.gitignore`), deploy files, and `docs/**`

## Integration seam
The realtime layer plugs into `server/src/index.ts` through one call: `attachRealtime(httpServer)`, exported from `server/src/sockets/`. Kiro edits only the one marked hook-in line in `index.ts`, and only when the user approves.

## Layout
```
shared/src/   schema/ protocol/ engine/            pure, no I/O, exported via src/index.ts
server/src/   sessions/ sockets/                    thin authority; index.ts is Claude's
client/src/   UI only; consumes @poltergeist/shared types
content/      experiences/*.json, folklore/*.json   data validated by validateExperience
```

## Rules
- `shared/` has no I/O, no Node or DOM APIs, and no imports from `server/` or `client/`.
- Contracts (schemas, command and event names, state types) are defined in `shared/` only. Claude builds against them and does not invent its own.
- Handoff order: tests pass, then the status doc is updated, then commit. Do not commit unless the user asks.
- Kiro-authored records must be real. Never write fake Kiro history.
