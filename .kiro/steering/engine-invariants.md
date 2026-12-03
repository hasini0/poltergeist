---
inclusion: fileMatch
fileMatchPattern: ["shared/**", "server/src/sessions/**", "server/src/sockets/**", "**/*.property.test.ts"]
---

# Engine and realtime invariants

These must hold after any sequence of commands. Each has a named property test (see `testing.md`).

## Authority and state
- The server is the only authority. Clients send commands and render snapshots. They never compute authoritative state.
- `reduce(state, command, ctx) -> { state, events } | { error }` is pure and deterministic. `ctx` supplies time and ids. No `Math.random`, `Date.now`, I/O, or input mutation inside `shared/engine`.
- The reducer holds no story-specific logic. Experiences are data. Only allow-listed actions run. Never `eval`, `Function`, or dynamic code.
- A spirit has at most one active vessel.
- Spirit memory (interactions, nicknames, clues, folklore, mood) is preserved across `migrate` and recovery.

## Revision and commands
- `revision` increases by exactly 1 on every accepted command and never decreases.
- A rejected command changes nothing: same state, same revision, no broadcast.
- Every command has a `commandId`. A duplicate `commandId` applies at most once and is idempotent.
- Commands for one session are serialised through a per-session queue.

## Sessions and sockets
- Sessions never share mutable state. Broadcast goes to that session's room only.
- After each accepted command the server broadcasts a full snapshot with its `revision`. Clients ignore snapshots with `revision <=` their current one.
- A joining or reconnecting client receives the latest snapshot.
- Only a host token may send admin commands (`start`, `pause`, `resume`, `reset`, `assignRole`, `setIntensity`, host `migrate`). Check the command-to-role table in the engine, not in the socket handler.
- Tokens are random and unguessable (`crypto.randomBytes` or `randomUUID`). Never log them.
- Zod-validate every incoming socket payload before it reaches the engine. Reply with a typed error, never throw to the socket.
- Sessions live in memory with expiry and cleanup. A server restart ends live sessions. Say so honestly.
- Leave extension points for Resurrection (presence, grace timers) and the Haunt Compiler. Do not implement them inside the Soul Engine spec.
