# Kiro prompts 01 — steering + Soul Engine spec (Kiro IDE)

Date: Dec 3, 2026 · Tool: Kiro IDE (Pro) · Fill in after running: credits used ____, notes ____

Kiro owns: `.kiro/**`, `shared/**`, `server/src/sessions/**`, `server/src/sockets/**`, property tests.
Kiro must not edit: `client/**`, `content/**`, `server/src/index.ts` (except the one marked hook-in line),
root config, `docs/**` (other than appending to `docs/development-log.md`).

---

## 01a — Steering (Vibe chat, new session)

```
Read CLAUDE.md and docs/MASTER_PLAN.md. Create steering files in .kiro/steering/ only. No code.

1. product.md — what POLTERGEIST is (a reusable platform to create connected Halloween hauntings on
   everyday devices), audience (party hosts, students, schools, small escape rooms), the signature moment
   ("Possess My Phone": the ghost jumps from the laptop onto a real phone and survives that phone dying),
   and the MUST/SHOULD/CUT scope from the master plan.
2. tech.md — TypeScript strict, npm workspaces shared/ server/ client/, Express 4 + Socket.IO 4,
   React 18 + Vite 6, Zod 3, Vitest 3 + fast-check 4, tsx runtime, Render free tier.
   No Redis, DB, microservices or auth provider.
3. structure.md — folder ownership. Kiro: .kiro/, shared/, server/src/sessions/, server/src/sockets/,
   property tests. Claude Code: client/, content/, server/src/index.ts, root config, deploy, docs.
   The realtime layer plugs in via attachRealtime(httpServer) at the marked line in server/src/index.ts.
4. engine-invariants.md — the server is the only authority; a spirit has at most one active vessel;
   revision strictly increases on every accepted command and rejected commands change nothing;
   sessions never share mutable state; only host tokens send admin commands; experiences are data and
   only allow-listed actions run, never eval; the reducer contains no story-specific logic.
5. testing.md — every engine rule has a named fast-check property; tests must be run, not just written;
   report actual pass/fail output.
6. accessibility-security.md (inclusion: fileMatch, pattern "client/**") — text for every audio clue,
   prefers-reduced-motion, no rapid flashing, no camera/mic for core play, unguessable tokens,
   Zod-validate every socket message, never render generated text as HTML.

Use the front-matter format Kiro expects for inclusion modes. Then list the files you created.
```

## 01b — Soul Engine spec (Spec mode, new session)

Spec name: `soul-engine`

```
Build the Soul Engine for POLTERGEIST. Follow .kiro/steering. This spec covers the pure engine in
shared/ and the session + Socket.IO layer in server/src/sessions and server/src/sockets.
Resurrection (disconnect recovery) and the Haunt Compiler get their own specs later — leave clear
extension points for both but do not implement them here.

What it must do:
- Host creates a session → session id, host token, participant join token, join URL. Participants join
  with the join token. Tokens are random and unguessable.
- Each connected browser registers as a vessel; the host assigns a role: portrait | detector | radio
  (portal and grimoire are reserved for later). Virtual vessels (several sockets from one browser) are
  normal vessels with a "virtual" flag.
- An experience is DATA loaded at session start (scenes, story nodes, edges, triggers, puzzles, clues,
  dialogue variants per mood and intensity, folklore unlock ids). The reducer must not contain any
  story-specific logic; two different experiences must run unchanged.
- Spirit state: id, name, lifecycle (dormant, manifested, migrating, recovering, released), mood
  (curious, friendly, suspicious, angry, frightened, released), energy, trust, memory (ordered
  interactions incl. visitor nicknames), unlocked clue ids, unlocked folklore ids, current scene/node,
  active vessel id. Memory must survive migration.
- Per-vessel presentation preference: friendly | haunted. Both must expose every essential clue.
- Commands: setNickname, start, pause, resume, reset, interact, submitPuzzle, migrate (host or
  story-triggered), assignRole, setIntensity. Each has a commandId; duplicates apply at most once.
- reduce(state, command, ctx) -> { state, events } | { error } is pure and deterministic
  (ctx supplies time and ids; no Math.random or Date.now inside).
- Every accepted command bumps revision by 1 and the server broadcasts a full snapshot to that session
  only. Clients ignore snapshots with revision <= their current one. A reconnecting client gets the latest
  snapshot. Simultaneous commands are serialised per session.
- Sessions live in memory with expiry and cleanup (Render free tier: memory is ephemeral).
- Mood changes come from a small deterministic table (e.g. wrong answers raise anger, found clues
  raise trust).

In design.md include: module layout in shared/ (schema/, protocol/, engine/), Zod schemas for every
command and the snapshot, a command → allowed-role table, socket event names and payloads, error
shape, the server wrapper (Map of sessions, per-session queue, expiry), the attachRealtime(httpServer)
entry point, and a Correctness Properties section naming each property test.

In tasks.md make the FIRST task "shared schemas + protocol types" so the UI can be built against them,
and mark which tasks get property-based tests. Properties must include at least: at most one active
vessel; revision never decreases; rejected commands leave state unchanged; duplicate commandId is
idempotent; sessions are isolated; spirit memory is preserved across migrate; the reducer accepts two
different experience fixtures without code changes.

Do not touch client/, content/, root config, or docs/ (except appending to docs/development-log.md).
```

Review requirements.md and design.md before letting Kiro write tasks.md. Then bring the design to Claude
so the UI uses the same contracts.

## 01c — Hook (after the first engine task lands)

In the Kiro panel → Agent Hooks → create a hook:
- Name: `engine-tests-on-save`
- Trigger: file saved, pattern `shared/**/*.ts` and `server/src/{sessions,sockets}/**/*.ts`
- Instructions: "Run `npm test` and `npm run typecheck` from the repo root. If anything fails, summarise
  the failing test names and the likely cause in 3 lines. Do not edit files."

Then save an engine file and screenshot the hook firing (for the write-up and video).
