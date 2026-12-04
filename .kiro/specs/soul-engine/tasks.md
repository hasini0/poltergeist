# Implementation Plan: Soul Engine

## Overview

Implementation language is TypeScript (the design specifies it), using Zod, Vitest, fast-check and Socket.IO. Tasks follow the dependency order: contracts first so Claude Code can build against them, then the pure reducer, the validation gate, projections, the server session layer, the Socket.IO gateway, and finally migration, resurrection, reconnection and virtual vessels over real sockets.

Ordering note: the requested "participant-specific projections" step is placed before the Socket.IO gateway (task 5), because the gateway can only send `projectForHost` / `projectForVessel` output and never raw state (Requirements 28.2).

Ownership reminders (see `structure.md`): this plan only touches `shared/**`, `server/src/sessions/**`, `server/src/sockets/**`, and one marked line in `server/src/index.ts` (task 8.3, only after user approval). Intra-package imports use explicit `.ts` extensions. Test files are co-located: `*.test.ts` for examples, `*.property.test.ts` for properties. Every property test sets an explicit `numRuns` and is tagged `Feature: soul-engine, Property N: <text>`.

Where the finished work lives (file names below are as planned; some changed during implementation): the property tests are in `shared/src/engine/properties/` (for example `determinism.property.test.ts`, `singleActiveVessel.property.test.ts`, `projectionPrivacy.property.test.ts`); socket tests use the `*.integration.test.ts` suffix in `server/src/sockets/` (for example `resurrection.integration.test.ts`, `reconnection.integration.test.ts`) plus `migration.verify.test.ts`; socket handlers are in `server/src/sockets/gateway.ts`; the expiry sweeper is `server/src/sessions/expirySweeper.ts`. The hook from task 17 is `.kiro/hooks/engine-tests-on-agent-stop.json` (it replaced `engine-tests-on-save`).

## Tasks

- [x] 1. Shared schemas, data types and Socket.IO contracts
  - [x] 1.1 Create primitive, preference, vessel and spirit schemas
    - Create `shared/src/schema/ids.ts`, `preferences.ts`, `vessel.ts`, `spirit.ts` exactly as in the design's Data Models section
    - Include `IdSchema`, `CommandIdSchema` (opaque string, 8 to 64 chars, `/^[A-Za-z0-9_-]+$/`, not UUID-only), `IntensitySchema`, `IntensityOverrideSchema`, `PresentationPreferencesSchema`, `VesselRoleSchema` (portrait, detector, radio only), `VesselSchema`, `SpiritLifecycleSchema`, `MoodSchema` (no `dormant`), `OutcomeSchema`, `MemoryEntrySchema`, `SpiritMemorySchema`, `SpiritStateSchema`
    - Export types with `z.infer` only; no `any`
    - _Requirements: 1.1, 1.2, 1.4, 4.6, 6.2, 7.1, 9.1, 9.7_

  - [x] 1.2 Create the Experience schema
    - Create `shared/src/schema/experience.ts` with Trigger, Action (allow-listed), Edge, StoryNode, Scene, Puzzle, Clue, DialogueVariant, Dialogue, Folklore and the `.strict()` `ExperienceSchema`
    - `PuzzleSchema` adds `prompt`, `role`, optional `hint`, `interaction` (`text`/`choice`/`dial`) and optional `choices`; `ClueSchema` adds optional `role`; `ExperienceSchema` adds `title` (1 to 80) and optional `synopsis` (max 300); no audio-cue type
    - _Requirements: 1.1, 1.4, 10.5, 12.6, 26.3_

  - [x] 1.3 Create protocol schemas: errors, commands, events and nickname validator
    - Create `shared/src/protocol/errors.ts` (closed `EngineErrorCodeSchema`, `EngineErrorSchema`)
    - Create `shared/src/engine/nickname.ts` (`nicknameValidator`: trim, 1 to 24 chars, no control characters, optional blocklist)
    - Create `shared/src/protocol/commands.ts`: `ClientCommandSchema` (13 command types, `setNickname` uses the validator), a separate `SystemCommandSchema` (`vesselConnected`, `vesselDisconnected`, `graceExpired`), `Command`, `Actor`, and the `roleTable` from the design
    - Create `shared/src/protocol/events.ts` with `DomainEventSchema` (every event stamped with `eventId`, `revision` and `index`; `said` carries `lines: { friendly, haunted }` and `essential`)
    - _Requirements: 1.1, 1.4, 5.5, 9.2, 9.3, 9.4, 9.5, 19.5, 20.6_

  - [x] 1.4 Create views, socket contract, SessionState and the barrel
    - Create `shared/src/protocol/views.ts`: `PublicVesselSchema`, `ClueViewSchema`, `DialogueViewSchema`, `LastSaidViewSchema`, `ActivePuzzleViewSchema` (`id, prompt, role, interaction, choices?, hint?, status`), `SpiritViewSchema`, `HostViewSchema` and `VesselViewSchema` (both add `experienceId`, `title`, `synopsis?`, `lastSaid`, `solvedPuzzleIds`), `SnapshotSchema`, the pure `snapshotGuard(currentRevision: number | null, incoming)` (null accepts the first snapshot even at revision 0), and the pure `eventGuard(latestSnapshotRevision, { eventId, revision }, seen) -> "apply" | "hold" | "drop"`
    - Create `shared/src/protocol/socket.ts`: payload and ack schemas for create, hostAttach, join, rejoin, command, plus `ServerToClientEvents` and `ClientToServerEvents`
    - Create `shared/src/schema/sessionState.ts` (`SessionStateSchema` with `sessionId`, `graceMs` and `lastSaid`; phase and pause reason schemas; `eventLog` typed with `DomainEventSchema`, max 50)
    - Create `shared/src/index.ts` barrel exporting all of the above
    - Confirm `shared/` imports nothing from `server/` or `client/` and uses no Node or DOM APIs
    - _Requirements: 1.1, 1.2, 1.3, 1.5, 12.3, 12.8, 17.7, 18.1, 25.1, 25.2, 25.3_

  - [x] 1.5 Create the shared test fixtures helper
    - Create `shared/src/__fixtures__/experiences.ts` with `linearFixture` (2 scenes, one puzzle, one essential clue, one `migrateToRole`, ends with `endExperience`) and `branchingFixture` (3 scenes, two puzzles, branching edges, folklore, a scene whose only compatible role differs)
    - In the same helper (or a sibling `arbitraries.ts`), add fast-check arbitraries: client commands, role-valid command sequences, fixture selection, session states built by folding valid commands
    - Fixtures carry a `title` and full puzzle player data, and must not live in or depend on `content/`
    - _Requirements: 10.8, 24.1, 24.2, 26.11_

- [x] 2. Checkpoint - contracts compile
  - Run `npm run typecheck` from the repo root and report the actual output
  - Ensure all tests pass, ask the user if questions arise.

- [x] 3. Pure deterministic reducer and state invariants
  - [x] 3.1 Implement engine helpers
    - Create `shared/src/engine/ctx.ts` (`Ctx`, `ReduceResult`)
    - Create `moodTable.ts` (data table: every Mood x Outcome pair, clamped deltas, `released` terminal)
    - Create `memory.ts` (append with eviction at 200; nickname map and discovered clue ids never evicted)
    - Create `dialogue.ts` (effective intensity, variant selection by mood and intensity, `{{nickname}}` substitution as plain text)
    - Create `recovery.ts` (Compatible_Vessel filter and Fallback_Order: role preference index, then `seq`, then `vesselId`)
    - Dialogue variant fallback: exact `(mood, intensity)`, then first same-intensity variant in declaration order, then first variant; resolve both intensities into `lines: { friendly, haunted }`
    - Create `answer.ts` exporting `normalizeAnswer` (NFKC, trim, collapse whitespace, lowercase, unify curly/straight quotes, ignore apostrophes and hyphens, keep diacritics)
    - Create `createSessionState.ts` exporting `createSessionState(experience, opts: { intensity?, graceMs?, sessionId? }, ctx)` (deterministic; time and ids only from `ctx`; lobby, revision 0, dormant spirit, `lastSaid` null)
    - Export from the barrel
    - _Requirements: 2.7, 8.1, 8.3, 8.4, 9.9, 9.10, 10.6, 11.3, 12.3, 13.4, 15.1_

  - [x] 3.2 Implement `reduce` core: authorization, lifecycle and preferences
    - Create `shared/src/engine/reduce.ts`; check `roleTable` before applying any command (`forbidden` for wrong actor or acting for another vessel)
    - Implement `start`, `pause`, `resume`, `reset`, `setIntensity`, `setPreferences` (partial merge), `setNickname`, `assignRole` (`invalidCommand` for non-supported roles, `roleConflict` for the active vessel)
    - Enforce `invalidPhase` in `ended`; bump `revision` by exactly 1 on accept; append to the bounded event log (50); return `{ ok:false, error }` and no state change on reject; reducer never throws on unknown ids
    - Read time and ids only from `ctx`; never mutate inputs
    - _Requirements: 2.1, 2.3, 2.4, 2.5, 5.2, 5.3, 5.4, 5.6, 6.1, 6.2, 6.3, 6.4, 7.4, 7.5, 7.8, 7.9, 9.1, 12.1, 12.2, 16.1, 16.2, 16.3, 17.1, 17.3, 17.7_

  - [x] 3.3 Implement story execution, interaction, puzzles and migration
    - Extend `reduce.ts` for `interact`, `submitPuzzle` (compare with `normalizeAnswer`, `puzzleNotActive`), and `migrate` (`invalidTarget`, `invalidPhase`)
    - `say` emits `said` with `lines: { friendly, haunted }` and `essential`, and stores `lastSaid`
    - Run on-enter actions in order, follow the first satisfied edge, execute only allow-listed actions (`unlockClue`, `unlockFolklore` exactly once, `adjustTrust`, `adjustEnergy`, `setMood`, `say`, `goToNode`, `migrateToRole` with `migrationSkipped`, `endExperience`), apply mood table outcomes, append memory entries
    - Handle scene change into an incompatible role (move by Fallback_Order or pause with `noCompatibleVessel`)
    - No experience-specific ids, names or branches anywhere in the reducer
    - _Requirements: 7.6, 7.7, 8.1, 8.2, 9.7, 9.8, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.9, 10.10, 11.1, 11.2, 11.3, 11.4, 11.5, 13.1, 13.2, 13.3, 13.4, 13.5, 13.6_

  - [x] 3.4 Implement system commands, sever/restore, recovery and auto-resume
    - Extend `reduce.ts` for `vesselConnected`, `vesselDisconnected`, `graceExpired` (system actor only), `severVessel`, `restoreVessel`
    - Active vessel disconnect while running: `recovering` plus `vesselLost`; `vesselConnected` on same vessel: `manifested` plus `spiritRecovered`; `graceExpired`: recover to first Compatible_Vessel (outcome `recovered`, one recovery memory entry) or pause with `noCompatibleVessel`; auto-resume on `vesselConnected`, `assignRole`, `restoreVessel`; `graceExpired` when not recovering is a revision-only no-op
    - Host pause: record presence changes and stay paused
    - `severVessel` and `restoreVessel` return `invalidTarget` for unknown or wrong-state targets
    - _Requirements: 5.6, 7.3, 14.4, 14.5, 14.9, 15.1, 15.2, 15.3, 15.4, 15.6, 16.3, 16.4, 27.1, 27.5, 27.7_

  - [x]* 3.5 Write property test for reducer determinism
    - **Property 1: Reducer determinism**
    - File: `shared/src/engine/reduce.determinism.property.test.ts`, `numRuns: 100`
    - **Validates: Requirements 2.2**

  - [x]* 3.6 Write property test for no input mutation
    - **Property 2: No input mutation**
    - File: `shared/src/engine/reduce.immutability.property.test.ts`, `numRuns: 100`
    - **Validates: Requirements 2.4**

  - [x]* 3.7 Write property test for single active vessel
    - **Property 3: At most one active vessel**
    - File: `shared/src/engine/reduce.activeVessel.property.test.ts`, `numRuns: 100`
    - **Validates: Requirements 7.2, 13.10, 19.4**

  - [x]* 3.8 Write property test for mood table totality
    - **Property 4: Mood table totality**
    - File: `shared/src/engine/moodTable.property.test.ts`, `numRuns: 100`
    - **Validates: Requirements 8.4, 7.6**

  - [x]* 3.9 Write property test for monotonic revision
    - **Property 10: Monotonic revision (+1)**
    - File: `shared/src/engine/reduce.revision.property.test.ts`, `numRuns: 100`
    - **Validates: Requirements 17.1, 17.2**

  - [x]* 3.10 Write property test for rejected commands
    - **Property 11: Rejected commands leave state unchanged**
    - File: `shared/src/engine/reduce.rejection.property.test.ts`, `numRuns: 100`
    - **Validates: Requirements 17.3**

  - [x]* 3.11 Write property test for two experiences on one reducer
    - **Property 5: Two experiences run unchanged**
    - File: `shared/src/engine/reduce.experiences.property.test.ts`, `numRuns: 100`
    - **Validates: Requirements 10.8**

  - [x]* 3.12 Write property test for presentation independence
    - **Property 6: Presentation independence**
    - File: `shared/src/engine/reduce.presentation.property.test.ts`, `numRuns: 100`
    - **Validates: Requirements 12.5**

  - [x]* 3.14 Write property test for `createSessionState`
    - **Property 20: createSessionState determinism and invariants**
    - File: `shared/src/engine/createSessionState.property.test.ts`, `numRuns: 100`
    - **Validates: Requirements 2.7, 3.10**

  - [x]* 3.15 Write property test for `normalizeAnswer`
    - **Property 21: Answer normalization**
    - File: `shared/src/engine/answer.property.test.ts`, `numRuns: 100`; idempotent, spelling variants equal, diacritic differences not equal
    - **Validates: Requirements 11.3**

  - [x]* 3.16 Write property test for dialogue variant fallback
    - **Property 22: Dialogue variant fallback**
    - File: `shared/src/engine/dialogue.property.test.ts`, `numRuns: 100`
    - **Validates: Requirements 10.6**

  - [x]* 3.13 Write reducer unit tests
    - File: `shared/src/engine/reduce.test.ts`
    - Cover: start without compatible vessel, reset keeps vessels and prefs, memory eviction at 200, nickname rules, puzzle normalization, role conflict, `ended` phase rejections, dialogue template substitution
    - _Requirements: 6.3, 7.5, 7.8, 7.9, 9.2, 9.9, 11.3, 11.4_

- [x] 4. Experience validation boundary
  - [x] 4.1 Implement `validateExperience`
    - Create `shared/src/engine/validateExperience.ts` returning `{ ok:true, experience, warnings? } | { ok:false, issues }` with issue paths
    - Checks: schema parse; allow-listed types; referenced scene, node, clue, puzzle, folklore ids exist; start scene and node exist; no duplicate ids per category; edge targets exist; roles limited to the three supported; no empty `compatibleRoles`; warning (still accepted) for a single compatible role; essential-clue dialogues have both intensities containing the clue text
    - Pure and replaceable; execute no experience content; do not build the Haunt Compiler
    - Export from the barrel
    - _Requirements: 3.5, 12.6, 20.7, 26.1, 26.2, 26.3, 26.4, 26.5, 26.6, 26.7, 26.8, 26.9, 26.10_

  - [x]* 4.2 Write property test for the validation gate
    - **Property 16: Validation gate accepts built-ins**
    - File: `shared/src/engine/validateExperience.property.test.ts`, `numRuns: 100`; both fixtures are accepted, mutated inputs (bad reference, duplicate id, empty roles, disallowed type) are rejected with issue paths
    - **Validates: Requirements 26.2, 26.3, 26.4, 26.5, 26.6, 26.7, 26.8, 26.11**

  - [x]* 4.3 Write validation unit tests
    - File: `shared/src/engine/validateExperience.test.ts`
    - Cover single-role warning accepted, `portal`/`grimoire` rejected, missing essential variant rejected
    - _Requirements: 26.7, 26.9, 12.6_

- [x] 5. Participant-specific snapshot projections
  - [x] 5.1 Implement `projectForHost` and `projectForVessel`
    - Create `shared/src/engine/projections.ts`; both pure, same `revision` for all views of one state
    - Document signatures `projectForHost(state, joinToken)` and `projectForVessel(state, vesselId)` in code comments
    - Project `experienceId`, `title`, `synopsis`, `lastSaid` (only already-spoken lines), `latestDialogue` (vessel's own effective intensity; session default for host), `activePuzzles` (current-node puzzles `available` plus already `solved` ones, never unreleased) and `solvedPuzzleIds`
    - Strip puzzle answers; null the body of undiscovered clues; always include essential dialogue text, active puzzle prompts and discovered clue bodies regardless of preferences; include `effectiveIntensity` and `suppressFrightEffects`; `joinToken` appears in HostView only (passed in as an argument because it is server-only data); no credentials in any view
    - Export from the barrel
    - _Requirements: 9.11, 12.3, 12.8, 17.4, 28.1, 28.3, 28.4, 28.5_

  - [x]* 5.2 Write property test for snapshot round-trip
    - **Property 12: Snapshot round-trip**
    - File: `shared/src/engine/projections.roundtrip.property.test.ts`, `numRuns: 100`
    - **Validates: Requirements 17.8**

  - [x]* 5.3 Write property test for projection privacy
    - **Property 17: Projection privacy**
    - File: `shared/src/engine/projections.privacy.property.test.ts`, `numRuns: 100`; assert (a) join token in HostView only, (b) no host credential, (c) no reconnect credential, (d) no puzzle answers, (e) no undiscovered clue bodies in VesselView
    - **Validates: Requirements 28.3, 28.4, 28.6, 5.8**

  - [x]* 5.4 Write property test for essential text
    - **Property 18: Preferences never remove essential text**
    - File: `shared/src/engine/projections.essential.property.test.ts`, `numRuns: 100`
    - **Validates: Requirements 12.5, 12.6, 12.8**

- [x] 6. Checkpoint - pure engine complete
  - Run `npm test` and `npm run typecheck` from the repo root and report the actual output
  - Ensure all tests pass, ask the user if questions arise.

- [x] 7. Session creation, authorization and registration (server)
  - [x] 7.1 Implement clock and token minting
    - Create `server/src/sessions/clock.ts` (`Clock` interface with `now()` and cancelable `setTimeout`-style scheduling; `systemClock`) and a `ManualClock` test implementation exported for tests
    - Create `server/src/sessions/tokens.ts` using `crypto.randomBytes(16)` / `randomUUID` (at least 128 bits); never log values
    - _Requirements: 3.2, 5.8, 22.4, 24.4_

  - [x] 7.2 Implement the session store
    - Create `server/src/sessions/sessionStore.ts` with `SessionRecord` (state, host credential, per-vessel reconnect credentials, join token, socket bindings, recent commandIds, grace timers, timestamps)
    - Create: validate the inline experience via `validateExperience` (`invalidExperience` with issue paths; no server registry of built-ins), build the state with `createSessionState`, inline experience over 256 KB gives `payloadTooLarge`, `maxSessions` gives `capacity`, 10 creates per 60 s per address gives `rateLimited`, grace between 1000 and 60000 ms (default 3000), default intensity `friendly`, initial state `lobby` / `dormant` / revision 0
    - Register vessel: next `seq`, default preferences, `maxVesselsPerSession` gives `capacity`, `virtual` flag
    - Build join path from session id and join token only; unknown session and wrong token return identical `notAuthorized`
    - Each session holds its own state objects (no shared mutable data)
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 4.1, 4.2, 4.5, 4.6, 4.7, 4.8, 14.7, 20.4, 21.1_

  - [x] 7.3 Implement the per-session command queue
    - Create `server/src/sessions/commandQueue.ts`: serial application per session in arrival order, call `reduce` with a real `ctx`, keep last 500 accepted `commandId`s with their revision, duplicates skip the reducer and re-ack the original revision, rejected commands leave state untouched
    - _Requirements: 17.1, 17.3, 19.1, 19.2, 19.3_

  - [x] 7.4 Implement the expiry sweeper
    - Create `server/src/sessions/sweeper.ts` on the injected Clock, run at least every 60 s; delete sessions idle over 30 min or older than 6 h (configurable), cancel their grace timers, and call an `onExpire(sessionId)` callback so the gateway can notify and disconnect sockets
    - _Requirements: 22.1, 22.2, 22.3, 22.4, 22.5_

  - [x]* 7.5 Write property test for duplicate commandId idempotency
    - **Property 14: Duplicate commandId idempotent**
    - File: `server/src/sessions/commandQueue.property.test.ts`, `numRuns: 100`
    - **Validates: Requirements 19.3**

  - [x]* 7.6 Write property test for session isolation
    - **Property 15: Session isolation**
    - File: `server/src/sessions/sessionStore.property.test.ts`, `numRuns: 100`
    - **Validates: Requirements 21.4**

  - [x]* 7.7 Write unit tests for store, tokens and sweeper
    - File: `server/src/sessions/sessions.test.ts`, using `ManualClock`
    - Cover limits (`capacity`, `rateLimited`, `payloadTooLarge`), token length and uniqueness, identical `notAuthorized` messages, sweeper idle and max-lifetime deletion with timer cancellation
    - _Requirements: 3.7, 3.8, 20.4, 22.1, 22.2, 24.7_

- [x] 8. Socket.IO integration
  - [x] 8.1 Implement gateway handlers
    - Create `server/src/sockets/handlers.ts` for `session:create`, `session:hostAttach`, `session:join`, `command`
    - Zod-validate every payload before use (`invalidCommand`); enforce 16 KB (`payloadTooLarge`); `ClientCommandSchema` excludes system commands; Actor derived from the authenticated socket binding only, ignoring any payload actor; unauthenticated socket gives `notAuthorized`; command naming another session gives `notAuthorized`; try/catch maps unexpected throws to `internal`
    - Ack shapes exactly as in the design; on accept, project per socket (`projectForHost` / `projectForVessel`) and emit `snapshot` then the command's `event`s to the session room only; rejected commands reply to the sender only with `{ ok:false, error, commandId }`
    - Logs never contain credentials or tokens
    - _Requirements: 4.1, 4.7, 4.9, 5.1, 5.5, 5.7, 5.8, 17.4, 17.5, 17.6, 20.1, 20.2, 20.3, 20.5, 21.2, 21.3, 28.2_

  - [x] 8.2 Implement `attachRealtime`, heartbeat config and the test harness
    - Create `server/src/sockets/heartbeat.ts` (`pingInterval: 5000`, `pingTimeout: 10000`, `maxHttpBufferSize: 16 * 1024`)
    - Create `server/src/sockets/index.ts`: `attachRealtime(httpServer, opts?) -> { io, close() }` with `RealtimeOptions` as designed; start the sweeper and wire `onExpire` to emit `session:expired` and disconnect that session's sockets; `close()` cancels all timers, disconnects every socket and closes Socket.IO
    - Create `server/src/sockets/testHarness.ts`: starts an HTTP server on an ephemeral port with `attachRealtime` and a `ManualClock`, creates typed `socket.io-client` clients, and tears down every client, the io server and the HTTP server
    - _Requirements: 14.3, 20.3, 22.3, 23.1, 23.2, 23.4, 24.3, 24.5_

  - [x] 8.3 Wire the hook-in line in `server/src/index.ts`
    - The user has already approved this one-line change; no further approval is needed
    - Change only the marked "KIRO HOOK-IN POINT" line in `server/src/index.ts` (Claude-owned) to import and call `attachRealtime(httpServer)`; edit nothing else
    - _Requirements: 23.1, 23.3_

  - [x]* 8.4 Write socket integration tests for the basic gateway
    - File: `server/src/sockets/gateway.test.ts`, real clients on an ephemeral port
    - Cover: two or more clients join one session and receive snapshots; participant admin command gives `forbidden`; client-sent system command gives `invalidCommand`; malformed and oversized payloads give typed errors and change nothing; unknown session id and wrong token give identical `notAuthorized`; unauthenticated command; configured small session maximum enforced; duplicate `commandId` applies once
    - _Requirements: 4.1, 5.3, 5.5, 5.7, 19.2, 20.2, 20.3, 24.3, 24.7_

- [x] 9. Checkpoint - realtime gateway works
  - Run `npm test` and `npm run typecheck` from the repo root and report the actual output
  - Ensure all tests pass, ask the user if questions arise.

- [x] 10. Spirit migration and persistent memory over sockets
  - [x] 10.1 Verify and complete the migration flow in the gateway
    - Confirm host `migrate`, `start`, `assignRole`, and story-triggered `migrateToRole` produce one atomic snapshot to every socket in the session room, followed by `spiritMigrated` / `migrationSkipped` events stamped with the new revision
    - Fix any gap found in handlers or queue; do not change contracts (any contract change goes to the design's Contract change log first)
    - _Requirements: 13.1, 13.4, 13.5, 13.7, 13.9_

  - [x]* 10.2 Write property test for memory preserved across migration
    - **Property 7: Memory preserved across migration**
    - File: `shared/src/engine/reduce.migration.property.test.ts`, `numRuns: 100`
    - **Validates: Requirements 13.6**

  - [x]* 10.3 Write integration tests for migration and memory
    - File: `server/src/sockets/migration.test.ts`
    - Cover: host-directed migration between two real clients, snapshot delivery within 200 ms locally, nickname set on one vessel then used in dialogue after migration, `invalidTarget` and `invalidPhase` rejections broadcast nothing, revisions monotonic
    - _Requirements: 9.1, 9.11, 13.1, 13.2, 13.3, 13.6, 13.7, 24.3_

- [x] 11. Disconnect detection, grace timers and resurrection
  - [x] 11.1 Implement the presence tracker
    - Create `server/src/sessions/presence.ts`: map socket connect and disconnect to `vesselConnected` / `vesselDisconnected` system commands through the command queue; record cause `deliberate` (client close, page unload, server-side disconnect after sever) versus `network` (heartbeat timeout); start a grace timer on the Clock when the active vessel disconnects while running; cancel on reconnect; on expiry issue `graceExpired`; cancel timers when a session is deleted
    - _Requirements: 14.1, 14.2, 14.6, 14.8, 14.10, 27.3_

  - [x] 11.2 Wire presence, sever and restore into the gateway
    - Update `server/src/sockets/handlers.ts`: socket disconnect events call presence; accepted `severVessel` emits `vessel:severed` to that socket then disconnects it server-side (runs the normal grace path, single recovery code path); `restoreVessel` allows rejoin; system commands issued only by the server
    - _Requirements: 14.1, 14.2, 14.3, 27.2, 27.3, 27.8_

  - [x]* 11.3 Write property test for recover-or-pause
    - **Property 8: Recover-or-pause on active disconnect**
    - File: `shared/src/engine/reduce.recovery.property.test.ts`, `numRuns: 100`
    - **Validates: Requirements 15.5**

  - [x]* 11.4 Write property test for memory preserved across recovery
    - **Property 9: Memory preserved across recovery**
    - File: `shared/src/engine/reduce.recoveryMemory.property.test.ts`, `numRuns: 100`
    - **Validates: Requirements 15.6**

  - [x]* 11.5 Write integration tests for resurrection
    - File: `server/src/sockets/resurrection.test.ts`, grace driven by `ManualClock`
    - Cover: real client disconnect then recovery to another vessel after grace; disconnect with no compatible vessel gives pause then auto-resume when a vessel appears with no progress loss; reconnect within grace keeps the same vessel; `severVessel` then rejected rejoin then `restoreVessel` then successful rejoin; network-failure disconnect detected through heartbeat settings
    - _Requirements: 14.4, 14.5, 14.8, 14.9, 15.1, 15.2, 15.3, 27.1, 27.2, 27.4, 27.5, 24.3, 24.4_

- [x] 12. Reconnection and state synchronization
  - [x] 12.1 Implement `session:hostAttach` re-attach and `session:rejoin`
    - Update `server/src/sockets/handlers.ts`: `session:rejoin` validates `reconnectCredential` and returns `notAuthorized` (same message) for unknown session or wrong credential, `vesselSevered` for severed vessels; binds the new socket to the existing `vesselId`; disconnects any older socket for that vessel; issues `vesselConnected`; acks with the latest snapshot
    - Host re-attach with the host credential also returns the latest HostView
    - _Requirements: 4.9, 14.8, 18.3, 18.4, 18.5, 18.6, 27.4, 27.6_

  - [x]* 12.2 Write property test for the snapshot guard
    - **Property 13: Stale snapshot never overwrites; first snapshot always accepted**
    - File: `shared/src/protocol/snapshotGuard.property.test.ts`, `numRuns: 100`; include first snapshot at revision 0 from `null`, arbitrary delivery order, and session-switch reset to `null`
    - **Validates: Requirements 18.1, 18.2**

  - [x]* 12.4 Write property test for the event guard
    - **Property 19: Event guard**
    - File: `shared/src/protocol/eventGuard.property.test.ts`, `numRuns: 100`; equal-revision event accepted, duplicate `eventId` ignored, stale (lower revision) rejected, early event held and applied once after its snapshot, held events never change the tracked revision
    - **Validates: Requirements 13.8, 18.7, 18.8**

  - [x]* 12.3 Write integration tests for rejoin
    - File: `server/src/sockets/rejoin.test.ts`
    - Cover: refresh with a credential restores the same `vesselId` and latest snapshot; second socket displaces the first; wrong credential and unknown session give identical `notAuthorized`; server restart (new `attachRealtime`) gives `notAuthorized`
    - _Requirements: 18.3, 18.4, 18.6, 22.5, 24.3_

- [x] 13. Virtual-vessel support
  - [x] 13.1 Verify virtual vessels use the same path
    - Confirm `session:join { virtual: true }` sets the `virtual` flag, and that role table, validation, projections, presence and snapshots treat virtual vessels exactly like real ones; fix any divergence in `server/src/sessions/**` or `server/src/sockets/**`
    - _Requirements: 4.3, 4.4_

  - [x]* 13.2 Write integration test for virtual vessels
    - File: `server/src/sockets/virtual.test.ts`
    - Several virtual vessels from one process: join, role assignment, migration between them, disconnect and recovery between them
    - _Requirements: 4.3, 4.4, 24.3_

- [x] 14. Checkpoint - full feature behaviour
  - Run `npm test` and `npm run typecheck` from the repo root and report the actual output
  - Ensure all tests pass, ask the user if questions arise.

- [x] 15. Remaining integration coverage
  - [x]* 15.1 Write integration tests for expiry and session isolation
    - File: `server/src/sockets/expiry.test.ts`, `ManualClock`
    - Cover: idle expiry emits `session:expired` and disconnects sockets; later requests give `notAuthorized`; two live sessions never leak snapshots or commands to each other
    - _Requirements: 21.2, 21.3, 22.1, 22.3, 22.5, 24.3_

  - [x]* 15.2 Write integration test for simultaneous commands
    - File: `server/src/sockets/concurrency.test.ts`
    - Several clients and the host send commands at once; assert single active vessel, strictly increasing revisions and a final snapshot equal for all sockets of the same actor type
    - _Requirements: 19.1, 19.4, 24.3_

- [x] 16. Final checkpoint - all tests pass
  - Run `npm test` and `npm run typecheck` from the repo root, report the actual output and total `npm test` duration (target under about 30 s)
  - If the suite is too slow or needs root test config changes, report to the user; do not edit Claude-owned root config
  - Ensure all tests pass, ask the user if questions arise.

- [x] 17. Handoff
  - [x] 17.1 Append to the development log (only with user approval)
    - Ask the user whether to append an entry to `docs/development-log.md` (the one Claude-owned docs file Kiro may append to). Append only if approved; record real work done and real test output, no invented history
    - _Requirements: 25.7_

  - [x] 17.2 Record contract changes
    - If any schema, event name, ack shape or projection field changed from the approved design, add a row to the Contract change log table at the end of `.kiro/specs/soul-engine/design.md` (the only permitted edit to that file) and tell the user so Claude can adapt; if none changed, report that explicitly
    - _Requirements: 25.1, 25.2_

  - [x] 17.3 Create the engine-tests Kiro agent hook
    - Create `.kiro/hooks/engine-tests-on-save.kiro.hook` in the supported Kiro IDE hook file format: JSON with a `fileEdited` trigger whose patterns are `shared/**/*.ts` and `server/src/{sessions,sockets}/**/*.ts` (written as separate patterns if brace expansion is not supported), and an `askAgent` action with this prompt: run `npm test` and `npm run typecheck` from the repo root, summarise failures in 3 lines, do not edit files
    - Verify the file is valid JSON (for example with `node -e "JSON.parse(require('fs').readFileSync(...))"`) and, as far as possible without the IDE, that each pattern matches real files in the workspace (for example with a glob check against `shared/src/engine/reduce.ts` and `server/src/sockets/handlers.ts`); state clearly which parts could not be verified without the IDE
    - Document in the task report how to demonstrate the hook in the video (save one matching file in the IDE, show the agent running both commands and the 3-line summary)
    - _Requirements: 25.7_

  - [x] 17.4 Write docs/kiro-usage.md (user-approved file)
    - Create `docs/kiro-usage.md`, a file the user has approved; touch no other docs file
    - Give an honest account of how Kiro was used: steering, native specs, task execution, property-based testing, integration testing, contract evolution, and hooks
    - Include only real numbers and real findings (actual test counts, durations, failing properties and fixes, contract change log entries, the zod advisory outcome); take them from observed command output and repo history, and invent nothing
    - _Requirements: 25.7_

- [x] 18. Release-readiness integration items
  - [x] 18.1 Extract the pure `registerVessel` into `shared/`
    - Create `shared/src/engine/registerVessel.ts` exporting `registerVessel(state, { vesselId, virtual? }, ctx)` and export it from the barrel; pure, deterministic and browser-compatible (no Node or DOM APIs, no input mutation)
    - Adds a vessel with `seq` taken from `state.nextSeq` (then `nextSeq + 1`), `role: null`, `connected: false`, `severed: false`, `virtual` from the input and the default Presentation_Preferences of Requirement 4.6 (`intensityOverride` `default`, `reducedMotion` false, `captions` true, `sound` false); if the current `SessionStore.addVessel` uses `captions: false`, align it to Requirement 4.6 and report the change
    - Returns a typed `ReduceResult`-style failure (`{ ok: false, error }`): `capacity` when the state already holds 16 vessels (`MAX_VESSELS_PER_SESSION`, the server `maxVesselsPerSession` option may lower it) and `invalidTarget` when the `vesselId` already exists
    - Creates no credentials and mints no ids: the server keeps minting `vesselId`, the Reconnect_Credential and all authentication in `server/src/sessions`; the browser Local_Fallback supplies its own `vesselId` from `ctx.newId()` at the call site
    - Does not bump `revision` (documented in the design): the revision increases when the server's `vesselConnected` System_Command is accepted after join
    - Change `server/src/sessions/sessionStore.ts` `addVessel` to call `registerVessel` instead of duplicating the logic
    - Write unit tests and a property test (determinism, no mutation, `seq` strictly increasing, capacity limit never exceeded, duplicate id rejected) with `numRuns: 100`
    - _Requirements: 3.10, 4.5, 4.6, 4.8, 4.11, 6.4_

  - [x] 18.2 Proxy-aware rate-limit key
    - Add a `clientKey(socket, opts)` helper in `server/src/sockets/` and use it wherever session-create rate limiting currently reads `socket.handshake.address`
    - Add the option `trustProxyHops` to `RealtimeOptions`; default 1 when `process.env.RENDER` is set, otherwise 0; read the `TRUST_PROXY_HOPS` environment variable in code as an override (do not edit `.env.example`)
    - With `trustProxyHops = N > 0`, take the `X-Forwarded-For` entry N positions from the RIGHT (the entry appended by the trusted proxies), never the client-controlled first entry; accept it only if it is a valid IPv4 or IPv6 address, otherwise fall back to `handshake.address`; with `trustProxyHops = 0` ignore the header completely
    - Add a per-socket fallback cap on session creation so one visitor cannot create unlimited sessions even when the key is shared or unknown
    - Write unit tests including spoofed `X-Forwarded-For` headers when untrusted, extra left-side entries when trusted, malformed values, IPv6, and the per-socket cap
    - _Requirements: 3.7, 3.11, 21.1_

  - [x] 18.3 Host-visible missing-role information
    - Add the additive field `missingRoles` to `HostViewSchema` and `projectForHost`: a list of `{ role: VesselRole, needs: { kind: "puzzle" | "interaction", id: string }[] }` (shape may be extended); computed from the current scene's Compatible_Roles, the roles of the current node's available puzzles, and the roles in the current node's interaction Triggers, compared with the roles held by connected, non-severed vessels
    - Add no new mechanics; the Reducer behaviour is unchanged. Document that an `interact` or puzzle step needing a role waits (or is answerable through the puzzle fallback rule of the design) until a vessel with that role is connected or the Host uses `assignRole`
    - Write tests including losing the only portrait before a knock ritual (role appears in `missingRoles`), then `assignRole` on another connected vessel clears it, and a property check that `missingRoles` never contains a role held by a connected, non-severed vessel; confirm the projection privacy tests still pass
    - _Requirements: 15.3, 16.3, 28.4, 28.7, 28.8_

  - [x] 18.4 Dependency advisory review (investigation only)
    - Run `npm audit --omit=dev` read-only and record the output; determine the installed `zod` version (the `shared/package.json` range is `^3.25.76`) and whether it is affected by the advisory on oversized constrained collections noted in `docs/integration-requests.md` (fixed in zod 4.6.6)
    - Determine whether a compatible patched version exists inside the current `shared/` and `server/` package ranges; install only a patch-level fix within those ranges; perform no major-version upgrade
    - Do not edit the root `package.json` or the lockfile (Claude-owned); report the findings and propose the exact commands for the user
    - _Requirements: 20.1, 20.3, 20.4_

  - [x] 18.6 Bound untrusted-input collections (zod advisory mitigation)
    - No in-range zod patch exists (advisory GHSA-mrhx-c7xc-m3w5, affects versions below 4.6.6); the zod 4 migration is deferred as a breaking change, so mitigate with input bounds
    - (a) Add explicit `.max(N)` bounds to every unbounded array and record in `shared/src/schema/experience.ts` (scenes, nodes, edges, puzzles, clues, dialogues, variants, acceptedAnswers, choices, onEnter/onSolve actions, folklore, compatibleRoles) and in the other schemas that parse client input; add string `.max()` where missing; choose generous limits that both built-in fixtures, the Architect-generated experiences and the 256 KB cap still satisfy
    - (b) Verify, and enforce if needed, in `server/src/sockets/gateway.ts` (or the handlers file that holds this logic) that the per-event payload size check (16 KB; 256 KB for `session:create`) runs BEFORE any zod `safeParse`, and that arrays in event payloads are bounded
    - (c) Add tests: oversized and huge-array payloads are rejected cheaply (measure that a 300 KB array-of-garbage experience is rejected before deep validation and quickly), and the new bounds do not reject either fixture
    - (d) Report that the zod 4 upgrade is deferred, with the exact command for the user to run (do not edit the root `package.json` or lockfile)
    - _Requirements: 19.1, 19.2, 19.3, 21.1, 26.1, 26.2, 26.3_

  - [x] 18.5 Checkpoint - release-readiness verification
    - Run `npm run typecheck` and `npm test` three times in a row, and report the real output and durations
    - Verify with real Socket.IO clients that laptop-to-phone style migration, disconnect recovery and reconnection with a Reconnect_Credential still pass
    - List the Kiro-owned files changed by task 18 so the user can commit them manually; do not commit
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 13.7, 15.1, 18.3, 24.6_

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP, but the named properties are the evidence for the engine invariants
- Each task references granular requirement clauses for traceability
- Checkpoints run real commands; never claim a pass that was not observed
- A failing property is a finding: fix the code or document why the property is wrong, never weaken it
- Property tests validate universal invariants; unit and integration tests validate concrete examples and the socket layer

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3"] },
    { "id": 2, "tasks": ["1.4"] },
    { "id": 3, "tasks": ["1.5"] },
    { "id": 4, "tasks": ["2"] },
    { "id": 5, "tasks": ["3.1"] },
    { "id": 6, "tasks": ["3.2", "3.8"] },
    { "id": 7, "tasks": ["3.3"] },
    { "id": 8, "tasks": ["3.4"] },
    { "id": 9, "tasks": ["3.5", "3.6", "3.7", "3.9", "3.10", "3.11", "3.12", "3.13", "3.14", "3.15", "3.16", "4.1"] },
    { "id": 10, "tasks": ["4.2", "4.3", "5.1"] },
    { "id": 11, "tasks": ["5.2", "5.3", "5.4"] },
    { "id": 12, "tasks": ["6"] },
    { "id": 13, "tasks": ["7.1"] },
    { "id": 14, "tasks": ["7.2"] },
    { "id": 15, "tasks": ["7.3", "7.4"] },
    { "id": 16, "tasks": ["7.5", "7.6", "7.7"] },
    { "id": 17, "tasks": ["8.1"] },
    { "id": 18, "tasks": ["8.2"] },
    { "id": 19, "tasks": ["8.3", "8.4"] },
    { "id": 20, "tasks": ["9"] },
    { "id": 21, "tasks": ["10.1"] },
    { "id": 22, "tasks": ["10.2", "10.3"] },
    { "id": 23, "tasks": ["11.1"] },
    { "id": 24, "tasks": ["11.2"] },
    { "id": 25, "tasks": ["11.3", "11.4", "11.5"] },
    { "id": 26, "tasks": ["12.1"] },
    { "id": 27, "tasks": ["12.2", "12.3", "12.4"] },
    { "id": 28, "tasks": ["13.1"] },
    { "id": 29, "tasks": ["13.2"] },
    { "id": 30, "tasks": ["14"] },
    { "id": 31, "tasks": ["15.1", "15.2"] },
    { "id": 32, "tasks": ["16"] },
    { "id": 33, "tasks": ["17.2", "17.3", "17.4"] },
    { "id": 34, "tasks": ["17.1"] },
    { "id": 35, "tasks": ["18.1"] },
    { "id": 36, "tasks": ["18.2", "18.3", "18.4"] },
    { "id": 37, "tasks": ["18.6"] },
    { "id": 38, "tasks": ["18.5"] }
  ]
}
```
