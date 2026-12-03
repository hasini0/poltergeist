# How Kiro was used in POLTERGEIST

Written for the Kiroween judges and for the project write-up. Every number below was read from the repo or from
one `npm test` run made while writing this file. Where something is only reported by the task runs and not
reproducible from files in the repo, the text says so.

## 1. Summary

| What | Count / value | Where |
|---|---|---|
| Steering files | 6 (2 always, 1 auto, 3 fileMatch) | `.kiro/steering/*.md` |
| Native spec | 1: `soul-engine`, requirements-first, feature spec | `.kiro/specs/soul-engine/` |
| Requirements | 28, written as "THE Soul_Engine SHALL ..." / "WHEN ..." acceptance criteria | `requirements.md` (503 lines) |
| Design | 1245 lines: architecture, module layout, schemas, 22 named Correctness Properties, Contract change log | `design.md` |
| Tasks | 83 checklist items, 32 of them optional test tasks; all 83 checked (79 when this file was first written; re-counted Dec 3 evening) | `tasks.md` |
| Task execution history | 180 execution entries over 82 task ids, 6 distinct execution ids | `tasks.meta.json` |
| Property-test files | 21 `*.property.test.ts` (19 in `shared/src/engine/properties/`, 2 in `server/src/sessions/`) | see section 5 |
| Test suite (one run today) | **50 files, 486 tests, all passed, Duration 4.33 s** (transform 960 ms, collect 5.79 s, tests 14.66 s) | `npm test` from repo root |
| Non-test `.ts` files under `shared/src` and `server/src` | 41 (this count includes Claude's `server/src/index.ts`) | `find shared/src server/src` |
| Test files | 50 (equals the vitest file count) | co-located `*.test.ts` |
| Agent hook | 1: `engine-tests-on-agent-stop` (`Stop` trigger; created, automatic firing **not yet observed**, see section 8). The earlier `engine-tests-on-save` hook never fired and was removed | `.kiro/hooks/engine-tests-on-agent-stop.json` |

Spec status: all tasks 1 to 18 are checked in `tasks.md` (83 of 83). When this file was first written, task 17
(handoff) was still open: 17.1 (development-log entry) done by another agent, 17.2 (record contract changes) with its
rows in the design's Contract change log, and 17.4 (this file); they were ticked afterwards.

## 2. Steering

Six files in `.kiro/steering/`, written first (prompt saved in `docs/kiro-prompts/01-steering-and-soul-engine-spec.md`).

| File | Inclusion | Why this mode |
|---|---|---|
| `structure.md` | `always` | Ownership split between Kiro and Claude Code. Every edit by either agent must respect it, so it is always loaded. |
| `tech.md` | `always` | Stack and TypeScript conventions (strict, ESM, Zod 3, Vitest 3 + fast-check 4). Needed for every file. |
| `product.md` | `auto` (with `name` and `description`) | Product vision, "Possess My Phone", MUST/SHOULD/CUT scope. Pulled in only when product, scope or story decisions come up. |
| `engine-invariants.md` | `fileMatch`: `shared/**`, `server/src/sessions/**`, `server/src/sockets/**`, `**/*.property.test.ts` | Invariants matter only when touching the engine or its tests. |
| `testing.md` | `fileMatch`: `**/*.test.ts`, `**/*.property.test.ts`, `shared/**`, `server/src/sessions/**`, `server/src/sockets/**` | Test rules load when tests or engine code are open. |
| `accessibility-security.md` | `fileMatch`: `client/**`, `content/**`, `server/src/sockets/**` | UI and content rules, plus the socket boundary for payload validation. |

Note: `docs/kiro-prompts/...` proposed the accessibility file with only `client/**`. The file on disk also matches
`content/**` and `server/src/sockets/**`.

### How steering shaped the output (concrete cases)

- **Invariants became properties.** `engine-invariants.md` lists rules such as "a spirit has at most one active
  vessel", "a rejected command changes nothing", "a duplicate `commandId` applies at most once", "sessions never share
  mutable state". `testing.md` says every rule gets a named fast-check property. The design's Correctness
  Properties 3, 11, 14 and 15 are those rules, and the files `singleActiveVessel`, `rejectedUnchanged`,
  `commandQueue` and `sessionIsolation` exist because of that instruction.
- **Required-property list.** `testing.md` lists seven required properties (single active vessel, revision never
  decreases, rejected unchanged, duplicate `commandId`, session isolation, memory across migrate, two experiences on one
  reducer). All seven exist in the repo.
- **"A failing property is a finding."** `testing.md` forbids weakening a property to get green. Section 5.2 shows
  where that rule mattered.
- **Friendly/haunted rule leading to a code change.** The product rule is that Friendly mode must never show
  Haunted-only text, while essential text must always appear. Property 18 caught a gap in the first fallback logic,
  and `selectVariant(variants, mood, intensity, allowCrossIntensity = false)` in `shared/src/engine/dialogue.ts` was
  the fix (see the change log row on `selectVariant` and section 5.2).
- **Ownership rule.** `structure.md` is why `server/src/index.ts`, `client/`, `content/` and root config were never edited
  by Kiro. Needed changes (e.g. the one-line `attachRealtime` hook-in) went through the user. The same file said
  "Kiro-authored records must be real. Never write fake Kiro history."; this document follows that.
- **Speed budget.** `testing.md` asks for a suite under about 30 s so the test hook stays useful. The suite ran in 4.33 s.

## 3. Native specs (requirements-first)

The spec was created in Kiro's requirements-first feature workflow (`.config.kiro`: `workflowType:
"requirements-first"`, `specType: "feature"`). Order: requirements, then design, then tasks. The prompt that started it is
`docs/kiro-prompts/01-steering-and-soul-engine-spec.md` (01b) and ends with "Review requirements.md and design.md
before letting Kiro write tasks.md".

- **Requirements:** 28 numbered requirements with glossary terms (Soul_Engine, Vessel, Reducer, Projections, Validation_Gate
  and so on) and acceptance criteria in EARS style. Examples: Requirement 21 session isolation, 26 experience
  validation gate, 27 severing and restoring a vessel, 28 authorized snapshot projections.
- **Design:** module layout for `shared/` and `server/`, Zod schemas, a command-to-role table, socket events and
  payloads, the error shape, `attachRealtime`, and 22 numbered Correctness Properties, each naming the property test.
- **Tasks:** top-level tasks 1 to 18. Each task cites requirement clauses. Property tests are marked optional (`*`) but
  the design says the named properties are the evidence for the invariants. `tasks.md` ends with a Task Dependency Graph
  (a JSON block with waves 0 to 38; e.g. wave 9 holds the property tests plus 4.1 after the reducer is complete, wave 17 is
  gateway handlers). The first task was "shared schemas + protocol types" so the UI could be built against them.

### How the user's review changed the spec

These are the decisions recorded in the spec and design (several appear in the Contract change log with "user" as approver):

- **Atomic migration.** A migration is one revision and one snapshot to every socket of the session, followed by
  `spiritMigrated` stamped with the same revision (tested in `migration.verify.test.ts`). It is not a two-step state.
- **No migrating state.** `SpiritLifecycleSchema` is `dormant, manifested, recovering, paused, released`. The first
  prompt listed `migrating` as a lifecycle value; the spec dropped it because migration is atomic and no client can observe
  an in-between state.
- **Host-controlled default intensity plus per-vessel override.** `setIntensity` is a host command; each vessel has
  `intensityOverride: friendly | haunted | default`, and `effectiveIntensity` is projected per viewer.
- **Join token is host-only in views.** `projectForHost(state, joinToken)` takes the token as an argument because it is
  server-only data; Property 17 asserts it never appears in a vessel view.
- **Snapshot privacy projections.** Requirement 28 plus Property 17: no puzzle answers, no undiscovered clue bodies, no
  credentials; `projectForVessel` returns `null` for an unknown vessel (gateway answers `notAuthorized`).
- **`severVessel` keeps the 3 s grace.** A severed vessel is disconnected server-side and goes through the same grace path
  as a real disconnect (single recovery code path); default `graceMs` is 3000, clamped to 1000 to 60000.
- **Other scope decisions in the log:** inline `experience` only on `session:create` (no server registry), short session
  codes deferred, Resurrection and the Haunt Compiler left as extension points rather than built into this spec.

## 4. Task execution

Tasks were run through Kiro's spec-task-execution agents (each task dispatched to a sub-agent by the orchestrator),
following the dependency graph in `tasks.md`.

- **Order and waves.** Contracts first (1.x), checkpoint, pure reducer (3.1 to 3.4), then the ~12 property and unit test
  tasks together in wave 9, then validation and projections, session store, gateway, migration, resurrection,
  rejoin, virtual vessels, expiry and concurrency tests. Checkpoint tasks (2, 6, 9, 14, 16, 18.5) run `npm test` and
  `npm run typecheck` and require real output.
- **What `tasks.meta.json` records.** 180 execution entries across 82 task ids (20 tasks have 1 entry, 28 have 2, 32
  have 3, 2 have 4), 6 distinct `executionId` values and one `chatSessionId`. 51 tasks have a single execution id, 31 have
  two. The file stores timestamps only, so it does not say why a task has several entries. The first entry is at
  01:56 and the last at 18:49 on the same (machine-clock) day.
- **PBT bookkeeping.** `pbtResults` holds 9 entries, all `passed` (3.5, 3.6, 3.7, 3.8, 3.10, 3.11, 3.14, 5.4, 7.5). The
  other property tasks have no entry there; their pass state is the `[x]` in `tasks.md` and the live suite.
- **What failed (as reported by the task runs; the repo does not store transcripts).** Some sub-agent runs stopped on
  network errors and were re-dispatched; at least one run stalled and was restarted. The multiple execution entries
  above are consistent with retries but do not prove the cause. Retried tasks were re-checked by running the tests,
  not by trusting the report.
- **Spec drift the executions produced.** Task text and reality diverged in places, and the design's change log says so
  ("implementation-driven; flagged to Claude"): e.g. task 8.2 specified `pingTimeout: 10000`, the implementation uses 5 s
  / 8 s (13 s worst case, inside the 15 s network-failure budget); property test file names in `tasks.md`
  (`reduce.determinism.property.test.ts`) differ from the files on disk (`determinism.property.test.ts`). Task 17.3 asked for
  a `.kiro.hook` file with `fileEdited` and `askAgent`; the file actually created uses the v1 JSON format with `PostFileSave`
  and, after correction, a `command` action. It never fired and was replaced by a `Stop` hook (section 8).
- **Concurrent work by two agents.** `docs/integration-requests.md` records that Claude Code ran the suite while Kiro's
  `final.verify.integration.test.ts` was still being written: at 18:28 it reported 49 files / 480 tests with 2 failing in that
  one in-progress file, plus a type error. It was fixed later; the run today has 50 files / 486 tests green.

## 5. Property-based testing

fast-check 4 with Vitest 3. Every property uses an explicit `numRuns`: 100 everywhere (three files declare
`const NUM_RUNS = 100`). Seeds appear in failure output. All 21 property files pass in today's run.

### 5.1 The 22 design properties and where they live

| # | Property (design name) | File | What it checks |
|---|---|---|---|
| 1 | Reducer determinism | `shared/src/engine/properties/determinism.property.test.ts` | Same state, command, ctx always gives the same result |
| 2 | No input mutation | `noMutation.property.test.ts` | `reduce` never mutates its inputs (inputs are deep-frozen) |
| 3 | At most one active vessel | `singleActiveVessel.property.test.ts` | After every accepted step `activeVesselId` is null or one connected, non-severed, compatible vessel |
| 4 | Mood table totality | `moodTable.property.test.ts` | Every mood × outcome pair is defined, values clamped, `released` terminal |
| 5 | Two experiences run unchanged | `twoExperiences.property.test.ts` | Linear and branching fixtures run on the same reducer with no code change |
| 6 | Presentation independence | `presentationIndependence.property.test.ts` | Preference changes do not alter story state |
| 7 (and 9) | Memory preserved across migration, recovery, pause/resume | `memoryPreserved.property.test.ts` | Nicknames, clues, folklore, memory survive; the file notes it also covers Property 9 |
| 8 | Recover-or-pause on active disconnect | `recoverOrPause.property.test.ts` | Active vessel lost leads to recovery to a compatible vessel or a pause |
| 10 | Monotonic revision (+1) | `monotonicRevision.property.test.ts` | Accepted command bumps revision by exactly 1; event ids deterministic |
| 11 | Rejected commands change nothing | `rejectedUnchanged.property.test.ts` | State and revision identical after rejection |
| 12 | Snapshot round-trip | `snapshotRoundTrip.property.test.ts` | Projected snapshots survive schema parse and serialization |
| 13 | Stale snapshot never overwrites | no dedicated file; `snapshotGuard` is exercised in `eventGuard.property.test.ts`, `snapshotRoundTrip.property.test.ts`, and the `(12.2)` real-socket test in `server/src/sockets/final.verify.integration.test.ts` (shuffled delivery order, `numRuns: 100`) | Guard accepts first snapshot (including revision 0) and never accepts a lower one |
| 14 | Duplicate `commandId` idempotent | `server/src/sessions/commandQueue.property.test.ts` | Duplicate applies once and re-acks the original revision |
| 15 | Session isolation | `server/src/sessions/sessionIsolation.property.test.ts` | Interleaved commands on two sessions never affect each other |
| 16 | Validation gate | `validateExperience.property.test.ts` | Built-ins accepted; mutated experiences rejected with issue paths |
| 17 | Projection privacy | `projectionPrivacy.property.test.ts` | Join token host-only; no credentials, answers or undiscovered clue bodies in vessel views |
| 18 | Preferences never remove essential text | `essentialText.property.test.ts` and `presentationIndependence.property.test.ts` | Essential text in every view; friendly views hold no haunted-only text |
| 19 | Event guard | `eventGuard.property.test.ts` | apply/hold/drop decisions; client simulator under arbitrary interleavings |
| 20 | `createSessionState` | `createSessionState.property.test.ts` | Deterministic and invariant-respecting initial state |
| 21 | Answer normalization | `normalizeAnswer.property.test.ts` | Idempotent, spelling variants equal, diacritic differences not equal |
| 22 | Dialogue variant fallback | `dialogueFallback.property.test.ts` | Exact, then same-intensity, then first variant; no cross-intensity leak for non-essential lines |

Extra property files beyond the 22 design items: `registerVessel.property.test.ts` (task 18.1: determinism, no mutation, `seq`
strictly increasing, capacity never exceeded, duplicate id rejected). Property-style checks also appear in
`shared/src/__fixtures__/fixtures.test.ts`, `shared/src/engine/projections.missingRoles.test.ts` and the final real-socket test.

### 5.2 Findings from the tests

Each of these is backed by something in the repo (change-log row, code comment, or regression test). Where the shrunk
output itself was not saved, that is said.

1. **Pause left the ghost on a dead vessel (Property 3, single active vessel).** Reduced sequence: start, then the
   active vessel disconnects, then the host pauses. The spirit stayed attached to a disconnected vessel while paused.
   Fixed in the engine: `reduce.ts` (around lines 169 to 180) now clears `activeVesselId` on host pause when the active
   vessel is disconnected or severed, and `vesselDisconnected` / `severVessel` while paused do the same (lines ~504 to 514).
   Design change log row: "A paused session must not point at a dead vessel". Regression tests:
   `reduce.test.ts` ("pause during grace clears the dead active vessel; resume recovers and keeps memory", "losing the
   active vessel while host-paused clears the id; resume recovers") and `recovery.test.ts`. The raw fast-check output was
   not kept in the repo; the sequence above is from the task report and is consistent with these tests.
2. **Friendly view leaked or lost text (Property 18 / 22).** A non-essential line with only a Haunted variant must not
   appear in a Friendly view, but essential lines must still be delivered. Fix: `selectVariant(..., allowCrossIntensity=false)`;
   only essential dialogue may cross intensity; a non-essential line with no same-intensity variant resolves to `""`
   and no `said` event is emitted if both are empty (change-log row; Property 22 adjusted accordingly, see
   `dialogueFallback.property.test.ts`). The gateway also collapses live `said.lines` per recipient so the other
   intensity's text never leaves the server.
3. **The presentation-independence test's own flaw.** The Property 18 oracle for "haunted-only text" had to be
   refined: it now ignores essential dialogue that has no Friendly variant (cross-intensity fallback is allowed
   there) and compares against both the raw template and the nickname-substituted text
   (`presentationIndependence.property.test.ts`, the `hauntedOnly` set). The first version of the oracle was wrong,
   not the engine. The exact original flaw is inferred from the current test code; no transcript of it is in the repo.
4. **Payload limit not enforced at the gateway (found while building 8.x).** The 16 KB cap must run before any Zod parse.
   Implemented as `oversized()` in `server/src/sockets/gateway.ts` using `MAX_COMMAND_PAYLOAD_BYTES`, with 256 KB for
   `session:create` and `maxHttpBufferSize` 300 KB (change-log rows). Tests: `inputBounds.integration.test.ts` spies on
   the schemas' `safeParse` and asserts they are never called for oversized payloads. That the gap was first noticed
   during 8.2 is from the task report; the change-log rows only say "implementation-driven".
5. **Rejoin saw stale connected state (found in 11.2).** `handleRejoin` in `gateway.ts` now always submits `vesselConnected`
   through the command queue, because a queued `vesselDisconnected` for the displaced socket may still be ahead of it; a
   direct state read would be stale. A rejected "already connected" is ignored (change-log row; the code comment says the
   same). Test: `reconnection.integration.test.ts`.
6. **Validation gap documented, not hidden.** `validateExperience.checklist.test.ts` has a `FINDING:` comment: only
   the root `ExperienceSchema` is `.strict()`; nested objects strip unknown keys. It is recorded as a known gap in the
   change log, not fixed.
7. **Flaky timeout under CPU contention.** Reported in the task runs: a real-socket test timed out when the machine
   was busy. The repo shows helper timeouts of 2000 ms and 3000 ms (`until(...)` in the integration files) and no
   `sleep`-based waits for grace periods (they use `ManualClock`). I cannot point at a commit or comment for the
   specific failure, so treat this as reported, not demonstrated.
8. **Task-text versus code mismatches caught by checkpoints.** For example the heartbeat default (section 4) and the
   `projections.missingRoles.test.ts` type error that Claude's run caught and Kiro then fixed (recorded in
   `docs/integration-requests.md`).

## 6. Integration testing

Nine files under `server/src/sockets/*.integration.test.ts` / `*.verify.test.ts` use real `socket.io-client` clients against
an HTTP server on an ephemeral port (`testHarness.ts`), with a `ManualClock` so grace periods and expiry need no sleeping.
Every client, the io server and the HTTP server are closed in teardown.

Scenarios covered (file names in `server/src/sockets/`):

- Gateway basics: several clients join one session; participant admin command gives `forbidden`; client-sent system
  command rejected; malformed and oversized payloads give typed errors; unknown session and wrong token give an identical
  `notAuthorized`; duplicate `commandId` applies once (`gateway.integration.test.ts`, `basic.integration.test.ts`).
- Migration: atomic single snapshot, snapshot before event within 200 ms, story-triggered `migrateToRole` and
  `migrationSkipped`, rejections broadcast nothing (`migration.verify.test.ts`).
- Memory over sockets (`memory.integration.test.ts`).
- Resurrection: disconnect, recovery after grace, pause with no compatible vessel then auto-resume, reconnect within grace,
  sever then rejected rejoin then restore, stale `graceExpired` never bumps revision (`resurrection.integration.test.ts`).
- Heartbeat: a peer that stops answering pings is declared lost and enters the grace path (`final.verify.integration.test.ts`).
- Rejoin: same `vesselId` and latest snapshot, displacement of the old socket, server restart gives `notAuthorized`
  (`reconnection.integration.test.ts`, `final.verify...`).
- Virtual vessels use the same path; missing roles shown to the host only; privacy sweep across a full play (no
  credential, token, answer or undiscovered clue reaches the wrong client); two sessions never cross-deliver; idle expiry
  affects one session only (`final.verify.integration.test.ts`).
- Simultaneous commands: invariants hold and the outcome equals some serial order (`simultaneous.integration.test.ts`).
- Input bounds (`inputBounds.integration.test.ts`): 300 KB array-of-garbage experience rejected with `payloadTooLarge` and
  `ExperienceSchema` never run.

Real-server smoke (reported by the task 18.5 run, not committed as a script): migration, abrupt close followed by
recovery after the 3 s grace, rejoin with a credential, sever and restore, and a forged `X-Forwarded-For` header. There is no
smoke script in the repo, so a reader cannot re-run it; the committed equivalents are the integration tests above and
`clientKey.test.ts` (15 tests, spoofed and malformed headers, IPv6, per-socket cap).

## 7. Contract evolution

Claude Code (client) read `design.md` and wrote `docs/integration-requests.md` with numbered gaps; the user routed them to
Kiro. Each accepted change went into the design's **Contract change log** (`design.md`, ends at line 1245; 44 rows).
The mapping:

| Request | Result in the contract |
|---|---|
| Spoken text never reached screens (#1) | `said.lines { friendly, haunted }`, `lastSaid`, `latestDialogue` resolved per viewer |
| Puzzles had no player data (#2) | `PuzzleSchema` adds `prompt`, `role`, `hint?`, `interaction`, `choices?`; views add `activePuzzles`, `solvedPuzzleIds` |
| No title (#3) | `ExperienceSchema.title` and `synopsis?`; views add `experienceId`, `title` |
| Clue placement (#4) | `ClueSchema.role?` and `ClueView.role?` on discovered clues only |
| Answer matching (#5) | `normalizeAnswer` exported |
| Variant fallback (#6) | Rule defined, later tightened by `selectVariant(..., allowCrossIntensity)` |
| Local Fallback constructor (#7) | `createSessionState(experience, opts, ctx)` |
| Event guard bug (#12) | `eventGuard`; events dropped only when `revision < latest`; snapshot-then-events ordering |
| `randomUUID` missing on LAN http (#13) | `commandId` is an opaque `[A-Za-z0-9_-]{8,64}` string |
| Local Fallback vessel registration (#14) | Pure `registerVessel`, same code as `SessionStore.addVessel`; default `captions: true` fixed |
| Rate limiting behind Render (#15) | `clientKey` with `trustProxyHops`, rightmost-N `X-Forwarded-For`, per-socket cap of 3 creates |
| zod advisory (#16) | Input bounds (`EXPERIENCE_LIMITS`, answer and credential max lengths); upgrade deferred |
| Stuck story when a role has no device (#17) | `HostView.missingRoles` (additive, host only); reducer unchanged |

Kiro-originated changes flagged as "implementation-driven; flagged to Claude" include: `reduce` takes an explicit actor,
`pendingRecovery` in state, `projectForVessel` may return `null`, views collapse text to the viewer's own intensity,
`MAX_AUTO_STEPS = 32`, puzzle-answer role fallback, and the `validateExperience` result shape. One row is still open:
Render's `X-Forwarded-For` hop count must be confirmed after deploy.

## 8. Hooks

One hook: `.kiro/hooks/engine-tests-on-agent-stop.json` ("Engine tests on agent stop"). It replaced
`engine-tests-on-save.json`, which was deleted after it never fired.

### Current hook: `Stop` trigger

- Created on Dec 3 with Kiro's native `createHook` tool (Kiro IDE). The tool reported "The hook will be active on the next
  session start."
- Format: `"version": "v1"`, one entry, `trigger: "Stop"`, action type `command`, `timeout: 180`, no matcher (`Stop`
  ignores matchers). `Stop` fires when an agent turn ends.
- Command: adds `/opt/homebrew/bin` and `/usr/local/bin` to `PATH`, changes to the git top-level directory, then runs
  `npm test` and `npm run typecheck`. It writes a header, start and end timestamps, the JSON context Kiro passes on stdin,
  the working directory, all output and both exit codes to `/tmp/poltergeist-agent-stop-hook.log` (overwritten each run).
  Only the hook writes this file, so its presence is the evidence of automatic execution.
- It always exits 0 with empty stdout. For `Stop`, exit 1 or a `{"decision":"block"}` stdout would keep the agent working,
  so the hook never extends or blocks a turn, even when tests fail. Failures show only in the log.
- Checked so far: the JSON file has the shape above, and the command string passes `bash -n`.
  `/tmp/poltergeist-agent-stop-hook.log` did not exist when the hook was created.

**Automatic execution: unverified.** After a test in a new session following the one that created the hook, `/tmp/poltergeist-agent-stop-hook.log` still did not exist. The hook configuration is left in place. Cause not established and not troubleshot further; do not treat this hook as a working check. Run `npm test` and `npm run typecheck` manually. Public deployment proceeds with this unverified.

Original verification steps: hooks load at session start, so the hook cannot fire in the session that
created it. To verify: start a new Kiro session in this trusted workspace, send any prompt, let the turn finish, then run
`cat /tmp/poltergeist-agent-stop-hook.log`. A pass shows a fresh timestamp, a stdin block with session context,
`test-exit=0` and `typecheck-exit=0`. Update this section with the date, IDE version and result once observed.

### Removed hook: `PostFileSave` (never fired)

`engine-tests-on-save.json` used `trigger: "PostFileSave"`, a matcher for `.ts` files under `shared/`,
`server/src/sessions/` and `server/src/sockets/`, and a `command` action writing to `/tmp/poltergeist-engine-hook.log`.

- An earlier version used an `agent` action, which on `PostFileSave` only adds a prompt to the next model turn and runs
  nothing. It was changed to a `command` action.
- A session started at 00:50 logged `hooks.v2.executionDisabledUntrustedWorkspace` (v2 hooks need a trusted workspace)
  and `hooks.reload.loaded {"read":0,"registered":0}`.
- Test 1 (about 20:22 IST, same session that created it): a whitespace edit to `shared/src/engine/moodTable.ts`. No log.
- Test 2 (after the user trusted the workspace, reloaded Kiro and started a fresh session): a whitespace edit to
  `shared/src/engine/moodTable.ts` with the agent's file-edit tool, then a second save reverting it. After about 95 s of
  waiting, `/tmp/poltergeist-engine-hook.log` did not exist; the user confirmed with `cat` ("No such file or directory").
  The edits were reverted.
- Cause not established. Possibilities: agent file-tool writes do not raise `PostFileSave`, or the hook was not
  registered. Instead of further troubleshooting, it was replaced by the `Stop` hook above.

## 9. Dependency and security review

Task 18.4 was investigation only. I re-ran `npm audit --omit=dev` today (read-only): 6 vulnerabilities (1 moderate, 5 high).

- **zod.** Installed version 3.25.76 (`shared/package.json`: `^3.25.76`). Advisory GHSA-mrhx-c7xc-m3w5 (memory
  exhaustion on oversized constrained collections) affects versions below 4.6.6. No fix exists inside the 3.x range; npm's
  suggested fix is zod 4.6.7, a breaking change. Decision: defer the upgrade (suggested command in the change log:
  `npm install zod@^4.6.6 -w shared`, to be run by the user, since root files are Claude's).
- **Mitigations in place.** 16 KB cap on every event except `session:create` (256 KB), enforced before any parse;
  `maxHttpBufferSize` 300 KB; explicit `.max()` bounds on every experience array and on string inputs (`EXPERIENCE_LIMITS`);
  `validateExperience` checks size before schema parse. Tests: `inputBounds.integration.test.ts`, `shared/src/schema/bounds.test.ts`.
  This lowers the risk; it does not remove the advisory.
- **Not Kiro's to fix.** `react-router` (6.0.0 to 7.18.2) and `ws` through `engine.io-client` / `socket.io-client` are in
  the client package, owned by Claude. The audit's suggested `--force` fixes would downgrade or break major versions; they
  were not applied.

## 10. Limits and honesty

Not verified:

- **Real phone.** All "phone" tests used browser tabs or Node socket clients. No physical-device run is recorded in the repo.
- **Render's `X-Forwarded-For` semantics.** `trustProxyHops` defaults to 1 when `RENDER` is set; this is a guess until a
  deployed instance is checked (open row in the change log).
- **Hook firing** in the IDE (section 8).
- **Real-server smoke** has no committed script (section 6).
- The flaky-timeout finding and the original fast-check output for finding 1 are from task reports, not repo artifacts.
- Test counts are one run on one Mac (`npm test`, 4.33 s). A later full run by Claude Code (Dec 3 evening, after the
  static-asset caching change to `server/src/index.ts`) gave the same 50 files / 486 tests passing, and
  `npm run typecheck` exited 0 across all three workspaces.
- Known gaps: nested experience objects strip unknown keys; the auto-chain cycle check only follows `onEnter`
  `goToNode`, with the runtime cap `MAX_AUTO_STEPS = 32` guarding the rest; sessions are in memory, so a server restart ends
  live sessions.

Who built what:

- **Kiro:** `.kiro/**`, `shared/**` (schemas, protocol, engine, projections, validation gate), `server/src/sessions/**`,
  `server/src/sockets/**`, all property tests and the socket integration tests. One edit outside that tree: the marked
  `attachRealtime` line in `server/src/index.ts`, pre-approved by the user.
- **Claude Code:** `client/**`, `content/**`, the Express shell, root config, deploy files, `docs/**`, the Local Fallback built
  on Kiro's exports, the Architect, the scripts in `scripts/`, and the integration requests that drove contract changes.
- **The user:** reviewed requirements and design, approved contract changes, routed requests between the two agents.

AI-assisted caveats: the code, the tests and this document were produced with AI agents under human review. Passing
property tests show the stated invariants hold for the generated inputs, not that the engine is bug-free. Orchestrator and
sub-agent reports were used for the history of retries and findings; where the repo cannot confirm a claim, the text says so.
