# POLTERGEIST — instructions for Claude Code

Read `docs/MASTER_PLAN.md` and `docs/implementation-status.md` before any work.

## Hard deadline
Submit by Dec 5 01:30 IST (official cutoff 03:30 IST). Prefer finishing a MUST item over starting a SHOULD item.

## Ownership
- Kiro owns: `.kiro/**`, `shared/**` (schema, protocol, engine, compiler), `server/src/sessions/**`,
  `server/src/sockets/**`, and property tests. Claude does not edit these without asking the user first.
  Claude may read them and must follow their types and contracts.
- Claude owns: scaffold/config, `client/**`, `content/**`, deploy files, `docs/**` (except Kiro write-ups of Kiro's own work, which must reflect real records).
- Never create or edit anything in `.kiro/`. Never write fake Kiro history.
- Until Kiro's Soul Engine design is agreed, Claude writes **no** schemas, command/event names, or
  state types — not even temporary ones in `client/`. UI work before then uses local presentational props only.
- `server/src/index.ts` (Express shell, health, static files) is Claude's. Kiro attaches Socket.IO from
  `server/src/sockets/` and sessions from `server/src/sessions/` through one `attachRealtime(httpServer)` call.

## Product rules (agreed Dec 3)
- POLTERGEIST is a creation platform. The Haunt Architect (template-based at first) is MUST.
- No story-specific logic in the engine or UI code; stories live in `content/experiences/*.json`.
- Two experiences must run on the same engine. Label template output vs. real AI output honestly.
- Folklore lives inside puzzles and unlocks Grimoire pages; every entry has a real source.
- Friendly and Haunted both expose every essential clue.
- Render free tier: handle cold start (themed waking screen), reconnect + rejoin, ephemeral memory.
- No paid services, sign-ups or purchases without the user's explicit OK.

## Engineering rules
- TypeScript strict. Shared types come from `shared/`; never redefine them in client or server.
- Server is the only authority. Clients send commands, render snapshots, drop snapshots with an older `revision`.
- AI output is data checked by the compiler. Never eval or render AI text as HTML.
- No secrets in git. Keys only in env vars; `.env.example` lists names only.
- Accessibility: every audio clue has text; honour `prefers-reduced-motion`; no fast flashing; keyboard reachable; visible exit.

## Design rules
Palette tokens: obsidian #09090D, charcoal #141219, burgundy #421722, blood #9E2638, gold #C7A76C,
spectral #8966D9, ivory #E7E0D4, pumpkin #D77824 (accent only). Headings Cinzel/Cormorant, body Inter.
Must feel like an artifact, not a SaaS dashboard. Readability beats decoration.

## Workflow
Before handing to Kiro: tests pass → update `docs/implementation-status.md` → commit with a clear message.
Report what was actually tested; never call a feature done if it wasn't run.
