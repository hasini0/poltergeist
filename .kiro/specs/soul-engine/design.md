# Design Document

## Overview

The Soul Engine is the authoritative core of POLTERGEIST. It is built in three layers that map directly onto the npm workspaces:

- **`shared/` — the pure engine.** Zod schemas, command/event/view contracts, and one deterministic reducer `reduce(state, command, ctx)`. No I/O, no Node or DOM APIs. This layer runs unchanged on the server and, as a Local Fallback, in the browser.
- **`server/src/sessions/` and `server/src/sockets/` — the thin authority.** In-memory session store, a per-session serial command queue, token minting, presence tracking with grace timers, an expiry sweeper driven by an injected clock, and the Socket.IO gateway exposed through one call `attachRealtime(httpServer, opts?)`.
- **The integration seam.** A single marked line in `server/src/index.ts` (Claude-owned) calls `attachRealtime(httpServer)`.

The guiding rules come from the steering docs: the server is the only authority; the reducer is pure and story-agnostic; state is delivered as full snapshots with a monotonic `revision`; experiences are data that must pass a validation gate; tokens are unguessable and never leave the server except to their rightful owner.

This design is the contract Claude Code builds the connected frontend against. Every schema, event name, projection field and workflow below is fixed so the UI can be wired without guessing.

### Approved decisions and contract governance

The user approved this design with the following clarifications. They are part of the contract.

- **Approved mechanisms:** `restoreVessel`, stable logical vessel ids (never socket ids), per-vessel reconnect credentials, deterministic recovery selection (Fallback_Order), and a join token that is visible to the host only.
- **Default intensity:** `friendly` is the default session intensity. Participants may override it locally (`intensityOverride`).
- **Story-agnostic engine:** Hollow Lantern, The Masquerade Guest and template-generated custom experiences all run through the same reducer and the same `validateExperience` gate. Built-in experience files in `content/` are owned by Claude; Kiro tests use their own fixtures in `shared/src/__fixtures__/`.
- **`dormant` is not a mood.** `dormant` is a Spirit_Lifecycle value only. The frontend may render a dormant visual appearance for it, but `Mood` never contains `dormant`.
- **Integration corrections (Dec 3, 2026):** dialogue lines and `lastSaid` in views; puzzle player data (`prompt`, `role`, `interaction`, `choices`, `hint`) and `activePuzzles`; experience `title`/`synopsis` and view metadata; `eventGuard` plus the snapshot-then-events ordering rule; the `createSessionState` factory; `normalizeAnswer`; one socket = one logical vessel identity; opaque `commandId` format; Kiro alone implements `attachRealtime` and the user approved the single hook-in line change; short session codes deferred; built-ins sent inline by the client (<= 256 KB), no server registry. Each is recorded in the Contract change log.
- **Contract governance:** this document is the agreed contract that Claude integrates against. A breaking change (schema, event name, ack shape, projection field) must be documented in the Contract change log at the end of this file and communicated to Claude before the change is made.

### Module resolution and conventions

- `moduleResolution: "Bundler"` with `allowImportingTsExtensions: true` is set in `tsconfig.base.json`. **Intra-package imports carry explicit `.ts` extensions** (e.g. `import { reduce } from "./engine/reduce.ts"`). Cross-workspace imports use the package name `@poltergeist/shared` (which resolves to `shared/src/index.ts`), never a relative path.
- Types are derived from Zod with `z.infer`. No hand-written duplicates, no `any`; narrow `unknown` with Zod at trust boundaries.
- Variants are discriminated unions on a `type` (or `kind`) field, switched exhaustively with a `never` check.
- `socket.io-client` `^4.8.4` is already a dependency of `client/package.json`; no client dependency change is required for this spec. `fast-check` and `vitest` are already at the repo root.

## Architecture

```mermaid
flowchart TB
  subgraph shared["@poltergeist/shared (pure, no I/O)"]
    SCH["schema/*"]
    PROTO["protocol/*"]
    ENG["engine/* — reduce, moodTable, recovery, dialogue, memory, validateExperience"]
  end
  subgraph server["server/src"]
    SESS["sessions/ — SessionStore, CommandQueue, tokens, clock, grace timers, sweeper"]
    SOCK["sockets/ — attachRealtime, handlers, heartbeat"]
    IDX["index.ts (Claude) — one marked attachRealtime line"]
  end
  subgraph client["client/src (Claude)"]
    UI["pages + vessels + host room"]
    TRANSPORT["typed socket + useHaunting + Local Fallback"]
  end

  UI --> TRANSPORT
  TRANSPORT -- "session:create / join / rejoin / command" --> SOCK
  SOCK -- "snapshot / event / error ack" --> TRANSPORT
  SOCK --> SESS
  SESS --> ENG
  SOCK --> PROTO
  ENG --> SCH
  TRANSPORT -. "Local Fallback: same reduce + projections" .-> ENG
  IDX --> SOCK
```

The server never sends `SessionState` to a client. Every outbound payload is a projection (`projectForHost` / `projectForVessel`) built from the current state after a command is accepted.

### Module layout

```
shared/src/
  index.ts                 barrel: re-exports all schemas, types, reduce, createSessionState, normalizeAnswer, roleTable, projections, validateExperience, nicknameValidator, snapshotGuard, eventGuard
  schema/
    ids.ts                 branded id helpers + id/commandId string schemas
    preferences.ts         IntensityOverride, PresentationPreferences, EffectiveIntensity helpers
    vessel.ts              VesselRole, Vessel, connection/severed status
    spirit.ts              SpiritLifecycle, Mood, Outcome, MemoryEntry, SpiritState
    experience.ts          Experience, Scene, StoryNode, Edge, Trigger, Action, Puzzle, Clue, DialogueVariant, Folklore
  protocol/
    errors.ts              EngineErrorCode enum, EngineError
    commands.ts            ClientCommandSchema (union), SystemCommandSchema, Command type, roleTable, Actor
    events.ts              DomainEvent union (stamped with revision)
    views.ts               HostView, VesselView, Snapshot, snapshotGuard
    socket.ts              Socket.IO payloads + ClientToServerEvents / ServerToClientEvents
  engine/
    ctx.ts                 Ctx, ReduceResult
    moodTable.ts           deterministic Mood x Outcome table
    memory.ts              append + bounded(200) eviction, nickname map, discovered clues
    dialogue.ts            effective intensity + variant selection + template substitution
    recovery.ts            compatible-vessel filter + fallback ordering
    nickname.ts            nicknameValidator + optional blocklist
    answer.ts              normalizeAnswer (puzzle answer normalization)
    createSessionState.ts  createSessionState(experience, opts, ctx) initial-state factory
    validateExperience.ts  the Validation_Gate (replaceable boundary for the Haunt Compiler)
    reduce.ts              reduce(state, command, ctx) -> ReduceResult
    projections.ts         projectForHost, projectForVessel
  __fixtures__/
    experiences.ts         two structurally different Experience fixtures + arbitraries entry

server/src/
  index.ts                 (Claude) Express shell; one marked line: attachRealtime(httpServer)
  sessions/
    clock.ts               Clock interface + systemClock
    tokens.ts              unguessable id/credential/token minting (crypto)
    sessionStore.ts        Map<sessionId, SessionRecord>, create/get/delete, limits, rate limit
    commandQueue.ts        per-session serial application + duplicate commandId cache (last 500)
    presence.ts            connect/disconnect -> system commands, grace timers on the Clock
    sweeper.ts             idle/max-lifetime expiry on the Clock
  sockets/
    index.ts               attachRealtime(httpServer, opts?) -> { io, close() }
    handlers.ts            create / host-attach / join / rejoin / command handlers, auth, Zod validation
    heartbeat.ts           Socket.IO pingInterval/pingTimeout config (network failure < 15s)
```

### SessionRecord (server-only wrapper)

The store holds a `SessionRecord` that wraps the pure `SessionState` with server-only data the reducer never sees:

```ts
interface SessionRecord {
  readonly sessionId: string;
  state: SessionState;                 // pure, reducer-owned
  readonly hostCredential: string;     // never projected
  reconnectCredentials: Map<string, string>; // vesselId -> credential, never projected
  sockets: Map<string, SocketBinding>; // vesselId|"host" -> live socket(s)
  recentCommandIds: CommandIdCache;    // last 500 accepted, with their resulting revision
  graceTimers: Map<string, TimerHandle>;
  createdAt: number;
  lastActivityAt: number;
}
```

## Data Models

All schemas live in `shared/src/schema` and `shared/src/protocol`. Types are `z.infer` of the schema. The code below is the authoritative shape; field names are final.

### IDs and primitives (`schema/ids.ts`)

```ts
import { z } from "zod";

export const IdSchema = z.string().min(1).max(64);
// Opaque id, 8-64 chars, URL-safe. NOT UUID-only; shared/ and the Local Fallback Ctx never need crypto.randomUUID.
// A client may build one from crypto.getRandomValues (works on http://LAN origins where randomUUID is unavailable).
export const CommandIdSchema = z.string().min(8).max(64).regex(/^[A-Za-z0-9_-]+$/);

// Entropy for server-minted secrets (sessionId, credentials, tokens): >= 128 bits via crypto.
export type Id = z.infer<typeof IdSchema>;
```

### Preferences (`schema/preferences.ts`)

```ts
export const IntensitySchema = z.enum(["friendly", "haunted"]);
export const IntensityOverrideSchema = z.enum(["friendly", "haunted", "default"]);

export const PresentationPreferencesSchema = z.object({
  intensityOverride: IntensityOverrideSchema,   // default "default" (follow session default, which is "friendly")
  reducedMotion: z.boolean(),                    // default false
  captions: z.boolean(),                         // default true
  sound: z.boolean(),                            // default false
});
// `captions` controls ONLY additional ambient sound descriptions and optional captions.
// It never hides essential dialogue, instructions or puzzle clues (see "Essential text rule").
export type Intensity = z.infer<typeof IntensitySchema>;
export type PresentationPreferences = z.infer<typeof PresentationPreferencesSchema>;

// effectiveIntensity(sessionDefault, override): override === "default" ? sessionDefault : override
```

### Vessel (`schema/vessel.ts`)

```ts
export const VesselRoleSchema = z.enum(["portrait", "detector", "radio"]); // portal/grimoire rejected

export const VesselSchema = z.object({
  vesselId: IdSchema,              // stable, server-generated; never a socket id
  seq: z.number().int().nonnegative(), // registration sequence number (fallback ordering)
  role: VesselRoleSchema.nullable(),   // null until assigned
  virtual: z.boolean(),
  connected: z.boolean(),
  severed: z.boolean(),
  preferences: PresentationPreferencesSchema,
});
export type Vessel = z.infer<typeof VesselSchema>;
```

### Spirit (`schema/spirit.ts`)

```ts
export const SpiritLifecycleSchema = z.enum([
  "dormant", "manifested", "recovering", "paused", "released",
]); // NO transitional "migrating" state — migration is one accepted command
export const MoodSchema = z.enum([
  "curious", "friendly", "suspicious", "angry", "frightened", "released",
]);
export const OutcomeSchema = z.enum([
  "interaction", "clueFound", "puzzleSolved", "puzzleFailed",
  "nicknameSet", "vesselLost", "recovered",
]);

export const MemoryEntrySchema = z.object({
  kind: z.enum([
    "nickname", "interaction", "puzzleSolved", "puzzleFailed",
    "clueDiscovered", "moodChanged", "migration", "recovery",
  ]),
  at: z.number().int(),            // from ctx.now
  vesselId: IdSchema.nullable(),
  data: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
});

export const SpiritMemorySchema = z.object({
  entries: z.array(MemoryEntrySchema).max(200),      // bounded, oldest evicted
  nicknames: z.record(IdSchema, z.string()),          // vesselId -> nickname; never evicted
  discoveredClueIds: z.array(IdSchema),               // never evicted
});

export const SpiritStateSchema = z.object({
  id: IdSchema,
  name: z.string().min(1),
  lifecycle: SpiritLifecycleSchema,
  mood: MoodSchema,
  energy: z.number().int().min(0).max(100),
  trust: z.number().int().min(0).max(100),
  memory: SpiritMemorySchema,
  unlockedClueIds: z.array(IdSchema),
  unlockedFolkloreIds: z.array(IdSchema),
  currentSceneId: IdSchema,
  currentNodeId: IdSchema,
  activeVesselId: IdSchema.nullable(),   // the single Active_Vessel, or null
});
export type SpiritState = z.infer<typeof SpiritStateSchema>;
```

### Experience (`schema/experience.ts`)

Puzzle answers and secret clue content are part of the Experience but are stripped by the projections; they never reach a client.

```ts
export const TriggerSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("interaction"), kind: z.string(), role: VesselRoleSchema.optional() }),
  z.object({ type: z.literal("puzzleSolved"), puzzleId: IdSchema }),
  z.object({ type: z.literal("clueUnlocked"), clueId: IdSchema }),
]);

export const ActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("unlockClue"), clueId: IdSchema }),
  z.object({ type: z.literal("unlockFolklore"), folkloreId: IdSchema }),
  z.object({ type: z.literal("adjustTrust"), delta: z.number().int() }),
  z.object({ type: z.literal("adjustEnergy"), delta: z.number().int() }),
  z.object({ type: z.literal("setMood"), mood: MoodSchema }),
  z.object({ type: z.literal("say"), dialogueId: IdSchema }),
  z.object({ type: z.literal("goToNode"), nodeId: IdSchema }),
  z.object({ type: z.literal("migrateToRole"), role: VesselRoleSchema }),
  z.object({ type: z.literal("endExperience") }),
]);

export const EdgeSchema = z.object({
  trigger: TriggerSchema,
  targetNodeId: IdSchema,
});

export const StoryNodeSchema = z.object({
  id: IdSchema,
  sceneId: IdSchema,
  onEnter: z.array(ActionSchema),       // run in listed order
  activePuzzleIds: z.array(IdSchema),
  edges: z.array(EdgeSchema),           // first satisfied edge wins
});

export const SceneSchema = z.object({
  id: IdSchema,
  compatibleRoles: z.array(VesselRoleSchema).min(1), // preference order; empty rejected by gate
});

export const PuzzleSchema = z.object({
  id: IdSchema,
  prompt: z.string().min(1),                    // visible instruction text; always sent to vessels while the puzzle is active
  role: VesselRoleSchema,                       // which vessel role shows the input
  hint: z.string().optional(),                  // optional, projected with the puzzle
  interaction: z.enum(["text", "choice", "dial"]),
  choices: z.array(z.string()).optional(),      // for "choice" (and optional labels for "dial"); projected
  acceptedAnswers: z.array(z.string()).min(1),  // SERVER-ONLY: stripped by projections; compared with normalizeAnswer
  onSolve: z.array(ActionSchema),
});

export const ClueSchema = z.object({
  id: IdSchema,
  role: VesselRoleSchema.optional(),   // optional: which vessel role reveals the clue; absent = shown everywhere
  essential: z.boolean(),
  title: z.string(),
  // secret body: withheld until the clue is discovered (projection hides body of undiscovered clues)
  body: z.string(),
});

// Dialogue variant selected by mood x effective intensity. Memory templates allow {{nickname}} substitution.
export const DialogueVariantSchema = z.object({
  id: IdSchema,
  mood: MoodSchema,
  intensity: IntensitySchema,
  text: z.string(),   // plain text only; rendered as a text node, never HTML
});
export const DialogueSchema = z.object({
  id: IdSchema,
  essential: z.boolean().default(false),       // true = needed to complete the experience; always shown as text
  // variants.min(1): fallback is exact(mood,intensity) -> same intensity, first in declaration order -> first variant
  revealsClueId: IdSchema.optional(),          // if set, essential-clue dialogues need both intensities
  variants: z.array(DialogueVariantSchema).min(1),
});

export const FolkloreSchema = z.object({
  id: IdSchema,
  title: z.string(),
  source: z.string().min(1),  // must cite a real source
});

export const ExperienceSchema = z.object({
  id: IdSchema,
  title: z.string().min(1).max(80),
  synopsis: z.string().max(300).optional(),
  spiritName: z.string().min(1),
  initialMood: MoodSchema,
  startSceneId: IdSchema,
  startNodeId: IdSchema,
  scenes: z.array(SceneSchema).min(1),
  nodes: z.array(StoryNodeSchema).min(1),
  puzzles: z.array(PuzzleSchema),
  clues: z.array(ClueSchema),
  dialogues: z.array(DialogueSchema),
  folklore: z.array(FolkloreSchema),
}).strict();
export type Experience = z.infer<typeof ExperienceSchema>;
```

### SessionState (internal, server-only — never projected)

```ts
export const SessionPhaseSchema = z.enum(["lobby", "running", "paused", "ended"]);
export const PauseReasonSchema = z.enum(["host", "noCompatibleVessel"]);

export const SessionStateSchema = z.object({
  sessionId: IdSchema,                  // set by createSessionState (opts.sessionId or ctx.newId())
  experience: ExperienceSchema,         // holds answers + secret clue bodies
  phase: SessionPhaseSchema,
  pauseReason: PauseReasonSchema.nullable(),
  spirit: SpiritStateSchema,
  vessels: z.array(VesselSchema),
  solvedPuzzleIds: z.array(IdSchema),
  graceMs: z.number().int().min(1000).max(60000),
  lastSaid: z.object({ dialogueId: IdSchema, revision: z.number().int().nonnegative(),
                       lines: z.object({ friendly: z.string(), haunted: z.string() }),
                       essential: z.boolean() }).nullable(), // only lines already spoken
  sessionDefaultIntensity: IntensitySchema,
  eventLog: z.array(DomainEventSchema).max(50),   // appended by reduce itself (EVENT_LOG_MAX = 50)
  pendingRecovery: z.object({ vesselId: IdSchema, graceDeadline: z.number().int() }).nullable(),
  // set when the active vessel disconnects; the server schedules `graceExpired` from graceDeadline
  revision: z.number().int().nonnegative(),  // starts at 0, +1 per accepted command
  nextSeq: z.number().int().nonnegative(),
});
export type SessionState = z.infer<typeof SessionStateSchema>;
```

### Ctx and ReduceResult (`engine/ctx.ts`)

```ts
export interface Ctx {
  readonly now: number;           // ms; the only time source inside the engine
  readonly newId: () => string;   // deterministic in tests; the only id source
}

export type ReduceResult =
  | { ok: true; state: SessionState; events: DomainEvent[] }
  | { ok: false; error: EngineError };

// engine/reduce.ts (implemented signature; the actor is an explicit argument):
export function reduce(state: SessionState, command: Command, actor: Actor, ctx: Ctx): ReduceResult;
// reduce itself stamps events via stampEvents (eventId `${sessionId}:${revision}:${index}`) and appends them to the
// bounded state.eventLog (EVENT_LOG_MAX = 50). The Command_Queue and the Local Fallback MUST NOT re-stamp events.
// MAX_AUTO_STEPS = 32: an automatic node chain or cycle longer than this fails the command with `invalidExperience`,
// state unchanged.

// engine/createSessionState.ts: the ONE initial-state constructor, used by the server (SessionStore) and the Local Fallback.
// Deterministic for equal inputs; reads time and ids only from ctx. Does NOT validate the experience (callers run validateExperience first).
// Result: phase "lobby", pauseReason null, revision 0, lastSaid null, pendingRecovery null, spirit dormant at experience
// start scene/node with initialMood, energy 50, trust 20, no vessels, nextSeq 0. graceMs is clamped to 1000..60000
// (the session-creation boundary rejects out-of-range external requests instead of clamping). It calls ctx.newId()
// twice: first for the session id (unless opts.sessionId is given), then for the spirit id.
export interface CreateSessionOpts { intensity?: Intensity /* default "friendly" */; graceMs?: number /* default 3000, 1000..60000 */; sessionId?: string /* default ctx.newId() */ }
export function createSessionState(experience: Experience, opts: CreateSessionOpts, ctx: Ctx): SessionState;

// Projections (pure; same revision in every view of one state):
export function projectForHost(state: SessionState, joinToken: string): HostView;   // joinToken is server-only data passed in
export function projectForVessel(state: SessionState, vesselId: string): VesselView | null; // null = unknown vessel; gateway maps to notAuthorized

// engine/answer.ts
export function normalizeAnswer(s: string): string;
```

`normalizeAnswer` applies, in order: Unicode NFKC; unify curly and straight quotes (`‘ ’ ‚ ‛ ′` to `'`, `“ ” „ ‟ ″` to `"`); remove apostrophes (`'`) and hyphens (`-` and Unicode dashes); trim; collapse runs of whitespace to one space; lower-case. Diacritics are kept (no stripping). It is idempotent. `submitPuzzle` compares `normalizeAnswer(answer)` with `normalizeAnswer(a)` for each `a` in `acceptedAnswers`. No fuzzy or AI matching.

### Commands (`protocol/commands.ts`)

`setPreferences` carries a partial update; the reducer merges it. System commands are a **separate schema** and are never accepted from a socket.

```ts
export const ClientCommandSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("setNickname"), commandId: CommandIdSchema, nickname: NicknameSchema }),
  // NicknameSchema: trimmed, 1-24 code points, no control characters. The reducer revalidates => `invalidNickname`.
  z.object({ type: z.literal("start"), commandId: CommandIdSchema }),
  z.object({ type: z.literal("pause"), commandId: CommandIdSchema }),
  z.object({ type: z.literal("resume"), commandId: CommandIdSchema }),
  z.object({ type: z.literal("reset"), commandId: CommandIdSchema }),
  z.object({ type: z.literal("interact"), commandId: CommandIdSchema, kind: z.string() }),
  z.object({ type: z.literal("submitPuzzle"), commandId: CommandIdSchema, puzzleId: IdSchema, answer: z.string() }),
  z.object({ type: z.literal("migrate"), commandId: CommandIdSchema, targetVesselId: IdSchema }),
  z.object({ type: z.literal("assignRole"), commandId: CommandIdSchema, vesselId: IdSchema, role: VesselRoleSchema }),
  z.object({ type: z.literal("setIntensity"), commandId: CommandIdSchema, intensity: IntensitySchema }),
  z.object({ type: z.literal("setPreferences"), commandId: CommandIdSchema,
            preferences: PresentationPreferencesSchema.partial() }),
  z.object({ type: z.literal("severVessel"), commandId: CommandIdSchema, vesselId: IdSchema }),
  z.object({ type: z.literal("restoreVessel"), commandId: CommandIdSchema, vesselId: IdSchema }),
]);

// Issued ONLY by the server. Excluded from ClientCommandSchema, so a client that sends one fails
// validation with code "invalidCommand".
export const SystemCommandSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("vesselConnected"), commandId: CommandIdSchema, vesselId: IdSchema }),
  z.object({ type: z.literal("vesselDisconnected"), commandId: CommandIdSchema, vesselId: IdSchema,
            cause: z.enum(["deliberate", "network"]) }),
  z.object({ type: z.literal("graceExpired"), commandId: CommandIdSchema, vesselId: IdSchema }),
]);

export type ClientCommand = z.infer<typeof ClientCommandSchema>;
export type SystemCommand = z.infer<typeof SystemCommandSchema>;
export type Command = ClientCommand | SystemCommand;

// The authenticated identity attached by the server. Derived from the socket's verified credential,
// NEVER from the command payload.
export type Actor = { kind: "host" } | { kind: "vessel"; vesselId: string } | { kind: "system" };
```

#### Command → allowed-actor table (`roleTable`)

The reducer checks this table before applying any command. Actor identity comes from the authenticated socket binding (host credential, vessel reconnect credential, or server-internal), never from the payload. A `setPreferences`/`interact`/`submitPuzzle`/`setNickname` from a vessel acts only on that same `vesselId`; acting for another vessel is `forbidden`.

| Command | host | vessel | system |
|---|---|---|---|
| `start`, `pause`, `resume`, `reset` | ✅ | ❌ | ❌ |
| `migrate`, `assignRole`, `setIntensity` | ✅ | ❌ | ❌ |
| `severVessel`, `restoreVessel` | ✅ | ❌ | ❌ |
| `setNickname`, `interact`, `submitPuzzle`, `setPreferences` | ❌ | ✅ (self only) | ❌ |
| `vesselConnected`, `vesselDisconnected`, `graceExpired` | ❌ | ❌ | ✅ |

### Domain events (`protocol/events.ts`)

Every event is stamped with the `revision` it belongs to, so the client can reconcile animations against the latest snapshot.

```ts
// Every event carries the same envelope. `eventId` is deterministic: `${sessionId}:${revision}:${index}`,
// where `index` is the event's position within the accepted command's event list (0-based).
// The reducer has no sessionId, so the Command_Queue stamps `eventId` (and the SessionState keeps `sessionId`, see createSessionState).
const envelope = {
  eventId: z.string().min(1),
  revision: z.number().int().nonnegative(),
  index: z.number().int().nonnegative(),
};
export const DomainEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("sessionStarted"), ...envelope }),
  z.object({ type: z.literal("spiritMigrated"), ...envelope,
            fromVesselId: IdSchema.nullable(), toVesselId: IdSchema }),
  z.object({ type: z.literal("migrationSkipped"), ...envelope, role: VesselRoleSchema }),
  z.object({ type: z.literal("vesselLost"), ...envelope, vesselId: IdSchema }),
  z.object({ type: z.literal("spiritRecovered"), ...envelope,
            fromVesselId: IdSchema.nullable(), toVesselId: IdSchema }),
  z.object({ type: z.literal("sessionPaused"), ...envelope, reason: PauseReasonSchema }),
  z.object({ type: z.literal("sessionResumed"), ...envelope }),
  z.object({ type: z.literal("clueDiscovered"), ...envelope, clueId: IdSchema }),
  z.object({ type: z.literal("folkloreUnlocked"), ...envelope, folkloreId: IdSchema }),
  z.object({ type: z.literal("puzzleSolved"), ...envelope, puzzleId: IdSchema }),
  z.object({ type: z.literal("puzzleFailed"), ...envelope, puzzleId: IdSchema }),
  z.object({ type: z.literal("moodChanged"), ...envelope, mood: MoodSchema }),
  z.object({ type: z.literal("said"), ...envelope,
            dialogueId: IdSchema,
            lines: z.object({ friendly: z.string(), haunted: z.string() }), // both resolved, {{nickname}}-substituted, plain text
            essential: z.boolean() }),   // the same data is stored as state.lastSaid and projected as view.lastSaid
  z.object({ type: z.literal("vesselSevered"), ...envelope, vesselId: IdSchema }),
  z.object({ type: z.literal("vesselRestored"), ...envelope, vesselId: IdSchema }),
  z.object({ type: z.literal("experienceEnded"), ...envelope }),
]);
export type DomainEvent = z.infer<typeof DomainEventSchema>;
```

### Errors (`protocol/errors.ts`)

```ts
export const EngineErrorCodeSchema = z.enum([
  "invalidExperience", "invalidCommand", "forbidden", "notAuthorized",
  "noCompatibleVessel", "roleConflict", "invalidTarget", "invalidPhase",
  "puzzleNotActive", "invalidNickname", "vesselSevered",
  "rateLimited", "capacity", "payloadTooLarge", "internal",
]);
export const EngineErrorSchema = z.object({
  code: EngineErrorCodeSchema,
  message: z.string(),
  issues: z.array(z.string()).optional(), // validation issue paths for invalidExperience
});
export type EngineError = z.infer<typeof EngineErrorSchema>;
```

Unknown session id and wrong credential both collapse to `notAuthorized` with the **same message**, so no information leaks about which part failed.

### Projections (`protocol/views.ts`)

```ts
export const PublicVesselSchema = z.object({
  vesselId: IdSchema,
  role: VesselRoleSchema.nullable(),
  virtual: z.boolean(),
  connected: z.boolean(),
  severed: z.boolean(),
});

// A clue as seen by a client. Views list ONLY DISCOVERED clues (undiscovered clues are absent, not null-bodied).
// The body text is ALWAYS present, regardless of any presentation preference. Clue.role is not projected.
export const ClueViewSchema = z.object({
  id: IdSchema, essential: z.boolean(), title: z.string(),
  body: z.string(),
});

// Latest dialogue line as resolved text. Essential lines are always present in the view.
export const DialogueViewSchema = z.object({
  dialogueId: IdSchema, variantId: IdSchema, text: z.string(), essential: z.boolean(),
});
// Active puzzle instruction. `prompt` is always present; answers are never included.
export const LastSaidViewSchema = z.object({
  dialogueId: IdSchema, revision: z.number().int().nonnegative(),
  lines: z.object({ friendly: z.string(), haunted: z.string() }), essential: z.boolean(),
}); // only a line already spoken; no future dialogue is ever projected.
// IMPLEMENTED: in a view, `lines.friendly` and `lines.haunted` BOTH carry the viewer's own-intensity line (the other
// intensity's text never leaves the server). A vessel uses its effective intensity, the host the session default.
// A non-essential dialogue whose viewer line is empty projects lastSaid = null. The host view's eventLog `said`
// entries are collapsed the same way.
// Puzzle player data. Only puzzles released to the players: those of the current node (status "available") and
// those already solved (status "solved"). Never answers, never unreleased puzzles.
export const ActivePuzzleViewSchema = z.object({
  id: IdSchema, prompt: z.string(), role: VesselRoleSchema,
  interaction: z.enum(["text", "choice", "dial"]), choices: z.array(z.string()).optional(),
  hint: z.string().optional(), status: z.enum(["available", "solved"]),
});
// Shared metadata block of both views
const viewMeta = { experienceId: IdSchema, title: z.string(), synopsis: z.string().optional() };

export const SpiritViewSchema = SpiritStateSchema.pick({
  id: true, name: true, lifecycle: true, mood: true, energy: true, trust: true,
  memory: true, unlockedFolkloreIds: true, currentSceneId: true, currentNodeId: true,
  activeVesselId: true,
});

export const HostViewSchema = z.object({
  sessionId: IdSchema,
  ...viewMeta,
  revision: z.number().int(),
  phase: SessionPhaseSchema,
  pauseReason: PauseReasonSchema.nullable(),
  spirit: SpiritViewSchema,
  clues: z.array(ClueViewSchema),
  latestDialogue: DialogueViewSchema.nullable(), // resolved for the SESSION default intensity
  lastSaid: LastSaidViewSchema.nullable(),       // both intensities; a client picks its own
  activePuzzles: z.array(ActivePuzzleViewSchema),
  solvedPuzzleIds: z.array(IdSchema),
  vessels: z.array(PublicVesselSchema),   // host sees roles + connection + severed
  eventLog: z.array(DomainEventSchema),
  joinToken: z.string(),                   // host only; used to render QR/link
  // NO hostCredential, NO reconnect credentials, NO puzzle answers
});

export const VesselViewSchema = z.object({
  sessionId: IdSchema,
  ...viewMeta,
  revision: z.number().int(),
  phase: SessionPhaseSchema,
  pauseReason: PauseReasonSchema.nullable(),
  spirit: SpiritViewSchema,
  clues: z.array(ClueViewSchema),          // discovered clues only
  latestDialogue: DialogueViewSchema.nullable(), // resolved for THIS vessel's effective intensity; essential text present regardless of preferences
  lastSaid: LastSaidViewSchema.nullable(),       // both intensities, so a reconnecting or late-joining device shows the current line
  activePuzzles: z.array(ActivePuzzleViewSchema),
  solvedPuzzleIds: z.array(IdSchema),
  vessels: z.array(PublicVesselSchema),
  selfVesselId: IdSchema,
  role: VesselRoleSchema.nullable(),
  preferences: PresentationPreferencesSchema,
  effectiveIntensity: IntensitySchema,
  suppressFrightEffects: z.boolean(),      // true when effectiveIntensity === "friendly"
  // NO joinToken, NO host credential, NO reconnect credential (own or others'), NO puzzle answers,
  // NO undiscovered clue bodies. A vessel receives ONLY its own reconnect credential, once, in the
  // session:join ack; never in a snapshot.
});

// Audio cues: the schema defines no audio-cue type. `captions` only controls client-side ambient descriptions
// (e.g. "[distant knocking]") that the client renders itself.
// Essential text rule: essential dialogue, instructions (puzzle prompts) and discovered clue text are
// ALWAYS present as visible text in the view. `captions`, `sound`, `reducedMotion` and `intensityOverride`
// never remove them. `captions` only toggles extra ambient sound descriptions / optional captions that
// the client renders itself.

export const SnapshotSchema = z.discriminatedUnion("for", [
  z.object({ for: z.literal("host"), view: HostViewSchema }),
  z.object({ for: z.literal("vessel"), view: VesselViewSchema }),
]);
export type HostView = z.infer<typeof HostViewSchema>;
export type VesselView = z.infer<typeof VesselViewSchema>;
```

### Snapshot guard (`protocol/views.ts`)

```ts
// Pure. Returns true if the incoming revision should replace the client's current one.
// `null` means "no current session state": the first snapshot is ALWAYS accepted, even at revision 0.
// After that, only strictly greater revisions are accepted. `incoming` is a revision number or any { revision } object
// (a view or snapshot-like value).
export function snapshotGuard(currentRevision: number | null, incoming: number | { revision: number }): boolean {
  const incomingRevision = typeof incoming === "number" ? incoming : incoming.revision;
  return currentRevision === null || incomingRevision > currentRevision;
}

// Event guard (pure). Ordering rule: the server emits snapshot(R) then the events of revision R, each event stamped
// { eventId: `${sessionId}:${revision}:${index}`, revision: R, index }.
//  - "apply": revision === latest snapshot revision and eventId not seen (equal revision is ACCEPTED).
//  - "hold":  revision > latest snapshot revision (or no snapshot yet): the event arrived before its snapshot; keep it for
//             presentation and replay once the snapshot arrives. A held event never changes authoritative state.
//  - "drop":  revision < latest snapshot revision (stale), or eventId already in `seen`.
// `seen` is a bounded set (keep the most recent ~200 ids). The guard returns the decision; the caller records the id.
export type EventDecision = "apply" | "hold" | "drop";
export function eventGuard(
  latestSnapshotRevision: number | null,
  event: { eventId: string; revision: number },
  seen: ReadonlySet<string>,
): EventDecision {
  if (seen.has(event.eventId)) return "drop";
  if (latestSnapshotRevision === null || event.revision > latestSnapshotRevision) return "hold";
  return event.revision < latestSnapshotRevision ? "drop" : "apply";
}
```

Ghost location is always read from the latest accepted snapshot's `spirit.activeVesselId`; events only choose the animation.

**Session switching:** a client tracks revision per active session. Any new `session:create`, `session:join` or `session:rejoin` for a *different* `sessionId`, or leaving the session, resets the tracked revision to `null` before the next snapshot is applied.

## Components and Interfaces

### Socket.IO contract (`protocol/socket.ts`)

All client→server messages use acknowledgement callbacks; the ack is the typed success or error. Server→client pushes are `snapshot` and `event`.

**Client → server (with ack):**

| Event | Payload | Ack |
|---|---|---|
| `session:create` | `{ experience: Experience; intensity?: Intensity; graceMs?: number }` (built-ins are sent inline by the client; no server registry; `experienceId` removed) | `{ ok: true; sessionId; hostCredential; joinToken; joinPath } \| { ok: false; error }` |
| `session:hostAttach` | `{ sessionId; hostCredential }` | `{ ok: true; snapshot } \| { ok: false; error }` |
| `session:join` | `{ sessionId; joinToken; virtual?: boolean }` | `{ ok: true; vesselId; reconnectCredential; snapshot } \| { ok: false; error }` |
| `session:rejoin` | `{ sessionId; vesselId; reconnectCredential }` | `{ ok: true; snapshot } \| { ok: false; error }` |
| `command` | `ClientCommand` | `{ ok: true; revision } \| { ok: false; error; commandId }` |

**Server → client (push):**

| Event | Payload |
|---|---|
| `snapshot` | `Snapshot` (projected view + revision) |
| `event` | `DomainEvent` (stamped with revision) |
| `vessel:severed` | `{ sessionId; vesselId }` (then the server disconnects that socket) |
| `session:expired` | `{ sessionId }` (then the server disconnects) |

```ts
export interface ServerToClientEvents {
  snapshot: (s: Snapshot) => void;
  event: (e: DomainEvent) => void;
  "vessel:severed": (p: { sessionId: string; vesselId: string }) => void;
  "session:expired": (p: { sessionId: string }) => void;
}
export interface ClientToServerEvents {
  "session:create": (p: CreatePayload, ack: (r: CreateAck) => void) => void;
  "session:hostAttach": (p: HostAttachPayload, ack: (r: AttachAck) => void) => void;
  "session:join": (p: JoinPayload, ack: (r: JoinAck) => void) => void;
  "session:rejoin": (p: RejoinPayload, ack: (r: AttachAck) => void) => void;
  command: (c: ClientCommand, ack: (r: CommandAck) => void) => void;
}
```

The client constructs `io(url)` typed as `Socket<ServerToClientEvents, ClientToServerEvents>`. All of these payload/ack schemas are Zod schemas exported from `shared/src/protocol/socket.ts`.

### `attachRealtime`

```ts
// server/src/sockets/index.ts
export interface RealtimeOptions {
  clock?: Clock;               // injected; defaults to systemClock
  maxSessions?: number;        // default 50
  maxVesselsPerSession?: number; // default 16
  idleMs?: number;             // default 30 * 60_000
  maxLifetimeMs?: number;      // default 6 * 60 * 60_000
  defaultGraceMs?: number;     // default 3000
}
export interface RealtimeHandle { io: Server; close(): Promise<void>; }
export function attachRealtime(httpServer: http.Server, opts?: RealtimeOptions): RealtimeHandle;
```

`close()` cancels all grace/sweeper timers, disconnects every socket, and closes the Socket.IO server, so tests tear down cleanly.

Kiro alone implements `attachRealtime`. In `server/src/index.ts` (Claude-owned) the single marked line becomes the following; the user has approved this one-line change:

```ts
import { attachRealtime } from "./sockets/index.ts";
attachRealtime(httpServer);
```

### Heartbeat (`sockets/heartbeat.ts`)

Implemented values: `pingInterval: 5000`, `pingTimeout: 8000` → a silent peer is detected within 13 s, inside the 15 s budget. `maxHttpBufferSize` is 300 KB so an inline Experience (≤ 256 KB) plus its envelope fits in `session:create`; the handler enforces the 16 KB limit (`MAX_COMMAND_PAYLOAD_BYTES`) on every other payload.

## Connection and state workflows

### One socket = one logical identity

Each Socket.IO socket authenticates as exactly one identity: the Host (host-attach) or one Vessel (join/rejoin). A browser may open several sockets, for example a Host socket plus a Portrait vessel socket on the laptop, or several virtual vessels. Each Vessel socket has its own `vesselId`, Reconnect_Credential (stored under its own key, e.g. `pg:<sessionId>:<vesselId>`) and connection state. The Host may join as a vessel through a second socket using the join token. The server never merges identities across sockets.

### Host create

```mermaid
sequenceDiagram
  participant H as Host browser
  participant G as Gateway
  participant S as SessionStore
  H->>G: session:create {experience (inline, <= 256 KB), intensity?, graceMs?}
  G->>S: validateExperience + create (limits, rate limit)
  alt invalid / capacity / rateLimited
    S-->>G: EngineError
    G-->>H: ack { ok:false, error }
  else created
    S-->>G: sessionId, hostCredential, joinToken
    G-->>H: ack { ok:true, sessionId, hostCredential, joinToken, joinPath }
    Note over H: store hostCredential in sessionStorage; render QR of joinPath
  end
```

The join URL contains only `sessionId` + `joinToken` (e.g. `/join/:sessionId?t=:joinToken`). The host credential is **never** placed in any URL or QR.

### Participant join by QR

```mermaid
sequenceDiagram
  participant P as Phone
  participant G as Gateway
  P->>G: session:join {sessionId, joinToken, virtual?}
  alt bad sessionId or token
    G-->>P: ack { ok:false, error: notAuthorized } (same message both cases)
  else ok
    G->>G: register vessel (next seq, default prefs), mint reconnectCredential
    G-->>P: ack { ok:true, vesselId, reconnectCredential, snapshot }
    Note over P: store {vesselId, reconnectCredential} in localStorage keyed by sessionId
  end
```

### Refresh / reconnect

```mermaid
sequenceDiagram
  participant P as Phone (reloaded)
  participant G as Gateway
  P->>G: session:rejoin {sessionId, vesselId, reconnectCredential}
  alt session gone or credential mismatch
    G-->>P: ack { ok:false, notAuthorized }
  else severed vessel
    G-->>P: ack { ok:false, vesselSevered }
  else ok
    G->>G: bind socket to existing vesselId; if older socket exists, disconnect it
    G->>G: presence -> vesselConnected system command (cancels grace timer)
    G-->>P: ack { ok:true, snapshot (latest) }
  end
```

### Migration (host-directed)

```mermaid
sequenceDiagram
  participant H as Host
  participant G as Gateway
  participant Q as CommandQueue
  H->>G: command migrate {targetVesselId}
  G->>Q: enqueue (actor=host)
  Q->>Q: reduce -> activeVesselId=target, +1 revision, spiritMigrated event
  Q-->>G: {state, events}
  G-->>H: ack { ok:true, revision }
  G->>G: project + emit snapshot to every socket in room (<200ms local)
  G->>G: emit spiritMigrated event to room
  Note over H: all screens read ghost position from snapshot.activeVesselId
```

### Disconnect → grace → recovery or pause

```mermaid
sequenceDiagram
  participant V as Active vessel
  participant Pr as Presence
  participant Q as CommandQueue
  V--xPr: socket disconnect (deliberate = immediate; network = ping timeout)
  Pr->>Q: vesselDisconnected {vesselId, cause}
  Q->>Q: active vessel -> lifecycle=recovering, vesselLost event
  Pr->>Pr: start grace timer (Clock)
  alt reconnect before grace
    V->>Pr: session:rejoin -> vesselConnected
    Pr->>Q: vesselConnected
    Q->>Q: lifecycle=manifested (same vessel), spiritRecovered event
  else grace expires
    Pr->>Q: graceExpired {vesselId}
    alt a compatible vessel exists
      Q->>Q: activeVesselId=first by fallback, manifested, spiritRecovered(from,to)
    else none
      Q->>Q: clear active, phase=paused(noCompatibleVessel), lifecycle=paused, sessionPaused event
    end
  end
```

### Sever → real disconnect → blocked rejoin → restore

```mermaid
sequenceDiagram
  participant H as Host
  participant G as Gateway
  participant V as Vessel
  H->>G: command severVessel {vesselId}
  G->>G: reduce -> severed=true, vesselSevered event
  G->>V: vessel:severed, then server-side disconnect
  Note over G: severed socket disconnect = deliberate -> disconnect+recovery path runs now
  V->>G: session:rejoin -> ack { ok:false, vesselSevered }
  H->>G: command restoreVessel {vesselId}
  G->>G: reduce -> severed=false, vesselRestored event
  V->>G: session:rejoin -> ack { ok:true, snapshot }
```

**Decision (approved): `severVessel` keeps the normal grace period (default 3 s). There is no separate immediate-recovery path.** The frontend uses this delay for suspense (the ghost visibly "searches" before relocating).

**Grace policy for a severed Active_Vessel:** `severVessel` runs the **normal grace path**, but a severed vessel can never satisfy it, because a rejoin with a severed vessel's credential is rejected with `vesselSevered` and so no `vesselConnected` can arrive. In practice the grace timer expires and recovery proceeds. This is chosen over "skip grace and recover immediately" because it keeps **exactly one** disconnect/recovery code path (simpler, fewer branches, less to test before the deadline) and the behaviour is still deterministic. For a snappier demo, the host can set a short `graceMs` at session creation; the Design keeps the default 3000 ms. This single rule is the one referenced by Requirement 27 criterion 8.

### Implemented reducer rules (recovery, puzzles, reset)

- **Pending recovery.** When the active vessel disconnects, the reducer sets `state.pendingRecovery = { vesselId, graceDeadline }`. The server schedules `graceExpired` from `graceDeadline`. A `graceExpired` that is stale, early or cancelled (no matching `pendingRecovery`) is rejected with `invalidPhase` and no state change. A host `pause` clears `pendingRecovery`.
- **Presence tolerance.** `vesselConnected` on an already connected vessel is rejected `invalidTarget`; on a severed vessel, `vesselSevered`. `vesselDisconnected` on an already disconnected vessel is rejected `invalidTarget`. Server presence code must tolerate these rejections (they are not errors to surface).
- **Puzzle answering.** The vessel holding the puzzle's role can always answer. Other connected, unsevered vessels whose role is in the current scene's `compatibleRoles` may answer only when no connected, unsevered vessel holds the puzzle's role. Anyone else gets `forbidden`; a severed submitter gets `vesselSevered`.
- **reset** keeps vessels, severed flags, preferences, default intensity, spirit id, eventLog and the revision counter (+1); it emits no events.
- **assignRole** on the active vessel with a role not in the scene's `compatibleRoles` is rejected `roleConflict`. `assignRole` and `vesselConnected` auto-resume a session paused for `noCompatibleVessel` when a compatible vessel appears.

### Spirit lifecycle

```mermaid
stateDiagram-v2
  [*] --> dormant: create (lobby)
  dormant --> manifested: start (running)
  manifested --> recovering: active vessel disconnects
  recovering --> manifested: reconnect OR graceExpired + compatible vessel
  recovering --> paused: graceExpired + no compatible vessel
  manifested --> paused: host pause
  paused --> manifested: resume / vessel becomes available
  manifested --> released: endExperience (ended)
  released --> dormant: reset (lobby)
```

### Deterministic recovery / fallback selection (`engine/recovery.ts`)

A **Compatible_Vessel** is: `connected && !severed && role !== null && role ∈ currentScene.compatibleRoles`. Ordering (first wins):

1. index of the vessel's role in the current scene's `compatibleRoles` (role preference), then
2. lowest registration `seq` (join order), then
3. lexicographic `vesselId` (total deterministic tie-break).

The same function serves `start`, `migrateToRole`, grace recovery, auto-resume, and scene changes into an incompatible role.

### Mood table (`engine/moodTable.ts`)

A fixed table defines an entry for **every** (Mood × Outcome) pair → `{ nextMood, energyDelta, trustDelta }`. Deltas are applied then clamped to `[0,100]`, so the result is always valid (mood-table totality). Representative shape (full table is 6 moods × 7 outcomes):

| Mood \ Outcome | interaction | clueFound | puzzleSolved | puzzleFailed | nicknameSet | vesselLost | recovered |
|---|---|---|---|---|---|---|---|
| curious | curious +2/+1 | friendly +5/+3 | friendly +6/+5 | suspicious −4/−3 | friendly +2/+4 | suspicious −6/−2 | curious +4/0 |
| friendly | friendly +2/+1 | friendly +5/+3 | friendly +6/+6 | suspicious −5/−4 | friendly +2/+5 | frightened −8/−3 | friendly +5/+2 |
| suspicious | suspicious +1/0 | curious +4/+2 | curious +5/+4 | angry −6/−5 | curious +1/+3 | angry −8/−4 | suspicious +3/+1 |
| angry | angry 0/0 | suspicious +3/+1 | suspicious +4/+3 | angry −4/−4 | suspicious +1/+2 | angry −6/−3 | angry +2/0 |
| frightened | suspicious +1/0 | curious +3/+2 | friendly +5/+4 | frightened −5/−4 | friendly +2/+3 | frightened −6/−2 | curious +4/+1 |
| released | released 0/0 | released 0/0 | released 0/0 | released 0/0 | released 0/0 | released 0/0 | released 0/0 |

`released` is terminal (reached only via `endExperience`). The exact numbers live in data in `moodTable.ts`; the engine reads them, holding no story-specific logic.

### Memory (`engine/memory.ts`)

Append-only `entries` list bounded at 200: appending the 201st drops the oldest. The `nicknames` map and `discoveredClueIds` are stored separately and are **never** evicted. `setNickname` writes both an entry and the map.

### Dialogue selection (`engine/dialogue.ts`)

On a `say` action the reducer resolves **both** intensities with `selectVariant(variants, mood, intensity, allowCrossIntensity = false)`. For each intensity `i`: (1) exact `(mood, i)`; (2) the first variant with intensity `i` in declaration order. A **non-essential** dialogue with no same-intensity variant resolves to `""` for that intensity; if both intensities are empty, no `said` event is emitted. An **essential** dialogue may cross intensity (exact-mood variant of the other intensity, then the first variant), so essential text is never lost. `{{nickname}}` is substituted as plain text with the speaking vessel's nickname, else the most recent nickname, else `"visitor"`. The reducer emits a `said` event with `dialogueId`, `essential` and `lines: { friendly, haunted }` (live events from `reduce` carry both lines), and stores the same data in `state.lastSaid` (with the event's revision). Views collapse both `lines` fields to the viewer's own intensity, so `latestDialogue` and `lastSaid` never expose the other intensity's text: `projectForVessel` uses the vessel's effective intensity, `projectForHost` the session default.

**Gateway requirement (event leak prevention):** live `said` events from `reduce` contain both intensities. The gateway MUST project or strip events per recipient before emitting, collapsing `said.lines` to the recipient's intensity (both fields set to the recipient's line), so events sent to participants never leak other-intensity text. Snapshots are already collapsed by the projections. `suppressFrightEffects` is true whenever a vessel's effective intensity is `friendly`.

### Snapshot pipeline

Accept → `revision += 1` → for each socket in the session room build the matching projection (`projectForHost` or `projectForVessel`) → emit `snapshot` then the command's `event`s. A rejected command emits **nothing** to the room; only the sending socket gets an error ack with its `commandId`. The server broadcasts only to that session's Socket.IO room (isolation).

Client guards: `snapshotGuard` accepts the first snapshot even at revision 0 and then only strictly greater revisions; `eventGuard` drops an event only when its revision is lower than the latest snapshot revision (equal is accepted), drops duplicate `eventId`s, and holds events that arrive before their snapshot. The server emits `snapshot(R)` then `event(R, index 0..n)`. Ghost position is always read from `snapshot.spirit.activeVesselId`; a late `spiritMigrated` event never moves the ghost onto a stale vessel because the authoritative position is the snapshot's.

### Validation gate (`engine/validateExperience.ts`)

`validateExperience(input: unknown)` returns `{ ok: true; experience: Experience; errors: []; warnings: { path: string; message: string }[] } | { ok: false; errors: { path: string; message: string }[]; warnings: { path: string; message: string }[] }`. The gateway maps `errors` to `EngineError.issues` strings. The 256 KB size cap (`MAX_EXPERIENCE_BYTES`, UTF-8 byte length of the JSON) lives inside the gate. Checks: schema parse; allow-listed trigger/action/node types only; every referenced scene/node/clue/puzzle/folklore id exists; start scene and node exist and the start node is in the start scene; no duplicate ids within a category; every edge target exists; roles only `portrait|detector|radio`; no empty `compatibleRoles`; a **warning** (still accepted) when a scene lists exactly one compatible role; essential dialogues provide both `friendly` and `haunted` variants; essential-clue dialogue variants contain the clue body; an automatic `goToNode` cycle or chain longer than `MAX_AUTO_STEPS` (32) is an error; essential puzzles must be completable. It executes no experience content. This is the **replaceable boundary**: the future Haunt Compiler can wrap or replace this one function without touching the reducer.

### Session store, queue, tokens, sweeper (`server/src/sessions/`)

- **`sessionStore.ts`** — `Map<sessionId, SessionRecord>`. Create enforces `maxSessions` (`capacity`) and a per-address rate limit (10 creates / 60 s → `rateLimited`). Inline experience > 256 KB → `payloadTooLarge`.
- **`commandQueue.ts`** — one serial queue per session; commands apply one at a time in arrival order. A `commandId` cache of the last 500 accepted ids (with the revision each produced) makes duplicates idempotent: a repeat skips the reducer and re-acks the original revision.
- **`tokens.ts`** — `crypto.randomUUID()` / `crypto.randomBytes(16).toString("hex")` for sessionId, hostCredential, joinToken, and each vessel's reconnectCredential (≥128 bits). Never logged.
- **`presence.ts`** — maps socket connect/disconnect to system commands and owns grace timers on the injected `Clock`.
- **`sweeper.ts`** — runs on the `Clock` at least every 60 s; deletes sessions idle > 30 min or older than 6 h, cancels their timers, emits `session:expired`, and disconnects their sockets.

### Local Fallback

When the socket cannot connect, the client imports `reduce`, `projectForVessel`, `validateExperience`, and `snapshotGuard` from `@poltergeist/shared` and runs a session entirely in-process against a built-in experience, supplying its own `Ctx` (`{ now: Date.now(), newId }` where `newId` is built from `crypto.getRandomValues`, provided at the call site; no `crypto.randomUUID` dependency). It builds the initial state with `createSessionState(experience, { intensity, graceMs }, ctx)`, the same factory the server uses. Because the engine is pure and dependency-free, behaviour matches the server. It reuses the same `reduce` and `validateExperience`. The UI labels this mode **"Local fallback — no network"** and must not claim real physical-device communication: virtual vessels in this mode are in-process only. The browser bundle contains no production secrets (tokens, keys); local mode generates its own throwaway ids only. Single-browser virtual mode still prefers real sockets to the live server and only drops to Local Fallback when the server is unreachable.

### Implementation notes for Claude

Import these from `@poltergeist/shared` for the frontend and the Local Fallback:

- `validateExperience(input)`: run first; returns `errors`/`warnings` as `{ path, message }`.
- `createSessionState(experience, opts, ctx)`: the one initial-state factory.
- `reduce(state, command, actor, ctx)`: events come back already stamped and appended to `eventLog`; do not re-stamp.
- `projectForHost(state, joinToken)` / `projectForVessel(state, vesselId)`: the latter returns `null` for an unknown vessel.
- `snapshotGuard(currentRevision, incoming)` and `eventGuard(latestSnapshotRevision, event, seen)`.
- `normalizeAnswer(s)`.

In Local Fallback, live `said` events from `reduce` carry both intensities. Pick the line for your own effective intensity and do not render the other one.

## Frontend integration examples

```ts
// 1. Typed socket
import { io, type Socket } from "socket.io-client";
import type { ServerToClientEvents, ClientToServerEvents } from "@poltergeist/shared";
const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io({ path: "/socket.io" });
```

```ts
// 2. Join + store credentials (phone)
socket.emit("session:join", { sessionId, joinToken }, (res) => {
  if (!res.ok) return showError(res.error);
  localStorage.setItem(`pg:${sessionId}`, JSON.stringify({ vesselId: res.vesselId, cred: res.reconnectCredential }));
  applySnapshot(res.snapshot);
});

// 2b. Rejoin after refresh
const saved = JSON.parse(localStorage.getItem(`pg:${sessionId}`) ?? "null");
if (saved) socket.emit("session:rejoin",
  { sessionId, vesselId: saved.vesselId, reconnectCredential: saved.cred },
  (res) => res.ok ? applySnapshot(res.snapshot) : handleSevered(res.error));
```

```ts
// 3. Snapshot guard hook
import { snapshotGuard, eventGuard } from "@poltergeist/shared";
export function useHaunting(socket, sessionId: string | null) {
  const [view, setView] = useState<VesselView | null>(null); // null initially
  const rev = useRef<number | null>(null);                     // null initially: first snapshot (even revision 0) is accepted
  useEffect(() => {
    // New session (create/join/rejoin of a different sessionId) or leaving: reset before any new snapshot.
    rev.current = null;
    setView(null);
    const onSnap = (s: Snapshot) => {
      if (!snapshotGuard(rev.current, s.view.revision)) return;
      rev.current = s.view.revision;
      setView(s.view as VesselView);
      for (const e of held.splice(0)) if (eventGuard(rev.current, e, seen) === "apply") run(e);
    };
    const seen = new Set<string>();                 // bounded in real code (~200 ids)
    const held: DomainEvent[] = [];                 // events that arrived before their snapshot
    const run = (e: DomainEvent) => {               // presentation only; never changes authoritative state
      seen.add(e.eventId);
      if (e.type === "spiritMigrated") animateGhostTo(e.toVesselId);
    };
    const onEvent = (e: DomainEvent) => {
      const d = eventGuard(rev.current, e, seen);
      if (d === "apply") run(e); else if (d === "hold") held.push(e);
    };
    socket.on("snapshot", onSnap); socket.on("event", onEvent);
    return () => { socket.off("snapshot", onSnap); socket.off("event", onEvent); };
  }, [socket, sessionId]);
  return view;
}
```

```ts
// 4. Send a command with a commandId (opaque 8-64 chars [A-Za-z0-9_-]; works on http://LAN where randomUUID is missing)
const bytes = crypto.getRandomValues(new Uint8Array(12));
const commandId = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
socket.emit("command", { type: "interact", commandId, kind: "knock" },
  (ack) => { if (!ack.ok) toast(ack.error.message); });
```

```ts
// 5. Severed screen
socket.on("vessel:severed", () => showSeveredScreen()); // offer a "Reconnect" button that calls session:rejoin
```

## Release-readiness additions (task 18)

### `registerVessel` (`engine/registerVessel.ts`)

```ts
export function registerVessel(
  state: SessionState,
  input: { vesselId: string; virtual?: boolean },
  ctx: Ctx,
  opts?: { maxVessels?: number },
): { ok: true; state: SessionState } | { ok: false; error: EngineError };
```

- Pure and browser-compatible, exported from `@poltergeist/shared`. Adds one vessel: `seq = state.nextSeq` (then `nextSeq + 1`), `role: null`, `connected: false`, `severed: false`, default preferences from Requirement 4.6 (`captions` true, `sound` false; the server previously used `captions: false`).
- Rejects with `capacity` when the session already holds `opts.maxVessels` vessels (default and upper bound 16; the server passes `maxVesselsPerSession`) and `invalidTarget` for a duplicate `vesselId`. Input is never mutated.
- It creates no credentials and mints no ids. The server (`SessionStore.addVessel`) mints `vesselId` and the Reconnect_Credential and calls `registerVessel` for the state change; the Local Fallback calls it with an id from its own `ctx.newId()`. Authentication stays in `server/src/sessions`.
- It does **not** bump `revision`. Join becomes visible when the gateway's `vesselConnected` system command is accepted (revision +1), so the first snapshot a joining client receives has revision >= 1.

### Rate-limit key behind a proxy (`sockets/clientKey.ts`)

`clientKey(socket, opts)` replaces `socket.handshake.address` for the session-create rate limit. `trustProxyHops` (option; else `TRUST_PROXY_HOPS` env, an integer 0-5; else 1 when `process.env.RENDER` is set, else 0) says how many proxies are trusted. With N > 0 the key is the `X-Forwarded-For` entry N positions from the **right** (the one the trusted proxy appended); the client-controlled left entries are never used. The value must parse as an IP address, otherwise the key falls back to `handshake.address`. With N = 0 the header is ignored. A per-socket cap on session creation (`maxCreatesPerSocket`, default 3) bounds a visitor even when the key is spoofed or shared. The per-key limit is `createRateMax` (default 10 per window).

### Host view: `missingRoles` (additive, may be extended)

`HostView.missingRoles: { role: VesselRole; reason: "sceneRole" | "puzzle" | "interaction"; refId?: string; label?: string }[]`. Host-only, always present (empty when nothing blocks), never in a VesselView. `projectForHost` lists the scene's compatible roles (`sceneRole`) when no connected, non-severed vessel serves the scene, then, outside the lobby, each role needed by the current node's available puzzles (`puzzle`) and interaction triggers (`interaction`) that no connected, non-severed vessel holds. It is empty once the session has ended. The reducer is unchanged: such a step waits (or is answerable through the puzzle fallback rule) until a vessel with that role connects or the Host uses `assignRole`. The shape may gain fields; clients must ignore unknown fields.

### `ClueView.role?`

`ClueViewSchema` carries the optional `role` of the clue (already implemented). Only discovered clues are projected, so an undiscovered clue's role is never visible. This supersedes the earlier note that `Clue.role` is not projected.

### Input bounds

`EXPERIENCE_LIMITS` (`schema/experience.ts`) caps collection sizes and string lengths so a hostile payload cannot make validation walk unbounded data: scenes 64, nodes 256, edges per node 32, `onEnter`/`onSolve` actions 32, puzzles 128, `acceptedAnswers` 64, `choices` 32, clues 256, dialogues 512, variants 64, folklore 128, short strings 200, long strings 4000 (prompts, hints, clue bodies, dialogue lines, sources). `validateExperience` checks the byte size before schema parsing. Command and attach payloads are also bounded: `interact.kind` max 64, `submitPuzzle.answer` max 200, host/join/reconnect credentials max 256, nickname max 256 before trimming (then 1-24 code points after).

### Dependency note

`zod` 3.25.76 has no in-range fix for GHSA-mrhx-c7xc-m3w5 (fixed in 4.6.6). The mitigation is the input bounds above. A zod 4 migration is deferred (`npm install zod@^4.6.6 -w shared`). The `ws` 8.21.x and `react-router` 6.30.x advisories concern Claude's client package, not this spec.

### Gateway notes

- `session:create` binds no identity to the socket. The client must call `session:hostAttach` with the returned `hostCredential` before sending commands.
- `session:join` and `session:rejoin` cause a `vesselConnected` command, so the first snapshot after them has revision >= 1.
- Heartbeat is 5 s interval / 8 s timeout (see Heartbeat).

## Error Handling

- Every inbound socket payload is Zod-validated before it reaches the queue. Failure → `invalidCommand` ack, no state change. A system-command `type` from any client (including host) fails `ClientCommandSchema` and is rejected as `invalidCommand`.
- Payload > 16 KB → `payloadTooLarge` (enforced by `maxHttpBufferSize` and re-checked in the handler). Inline experience > 256 KB → `payloadTooLarge`.
- An unexpected throw in a handler → `internal` ack, state unchanged, process stays up.
- Rejected commands never broadcast; the sender gets `{ ok:false, error, commandId }`.
- Unknown session id and wrong credential both return `notAuthorized` with identical messaging.
- Experiences are always treated as data; the engine contains no `eval`, `Function` constructor, or dynamic execution. Nicknames and dialogue are plain strings rendered as text nodes (documented for the client).

## Testing Strategy

A Kiro hook, `.kiro/hooks/engine-tests-on-agent-stop.json` (v1 format, `Stop` trigger, `command` action), runs `npm test` and `npm run typecheck` when an agent turn ends and writes the result to `/tmp/poltergeist-agent-stop-hook.log`. It replaced the earlier `engine-tests-on-save.json` (`PostFileSave`), which never fired. It needs a trusted workspace and a new agent session, and its firing has not yet been observed. Dual approach: fast-check **properties** for universal invariants (pure engine) and **example/integration** tests for concrete behaviour and the socket layer. Properties run with explicit `numRuns` (100 for pure-engine checks, fewer for socket-backed ones). Shared arbitraries (commands, role-valid command sequences, the two experience fixtures) live in one helper file under `shared/src/__fixtures__/`. Each property test is tagged `Feature: soul-engine, Property N: <text>`. The whole suite must finish `npm test` in under 30 s; timers are driven by the injected `Clock`; socket tests use real Socket.IO clients on an ephemeral port and close every socket/server in teardown. The named fast-check properties are specified in the Correctness Properties section below.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — a formal statement about what the system should do. Properties bridge human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Reducer determinism
*For all* session states, commands and ctx values, calling `reduce` twice with equal inputs produces equal outputs.
**Validates: Requirements 2.2**

### Property 2: No input mutation
*For all* reduce calls, the input state and command are structurally unchanged after the call.
**Validates: Requirements 2.4**

### Property 3: At most one active vessel
*For all* sequences of accepted commands, the session state names at most one `activeVesselId`.
**Validates: Requirements 7.2, 13.10, 19.4**

### Property 4: Mood table totality
*For all* moods and outcomes, applying the mood table yields a valid mood and energy/trust both within `[0,100]`.
**Validates: Requirements 8.4, 7.6**

### Property 5: Two experiences run unchanged
*For all* valid command sequences, both structurally different experience fixtures run on the same reducer code and preserve every engine invariant.
**Validates: Requirements 10.8**

### Property 6: Presentation independence
*For all* command sequences differing only in `setIntensity`/`setPreferences`, puzzle results, unlocked clues, spirit id/name, memory, story position and phase are identical.
**Validates: Requirements 12.5**

### Property 7: Memory preserved across migration
*For all* valid migrations, spirit id/name/mood/energy/trust, unlocked clues/folklore, nickname map and existing memory entries are unchanged except for one appended migration entry.
**Validates: Requirements 13.6**

### Property 8: Recover-or-pause on active disconnect
*For all* sequences that disconnect the active vessel during `running` and then expire grace, the spirit ends either `manifested` on a connected compatible vessel or `paused` with reason `noCompatibleVessel`.
**Validates: Requirements 15.5**

### Property 9: Memory preserved across recovery
*For all* valid recoveries, spirit id/name, unlocked clues/folklore, nickname map and existing memory entries are unchanged except for one appended recovery entry.
**Validates: Requirements 15.6**

### Property 10: Monotonic revision (+1)
*For all* command sequences, revision increases by exactly 1 on each accepted command and never decreases.
**Validates: Requirements 17.1, 17.2**

### Property 11: Rejected commands leave state unchanged
*For all* rejected commands, the session state and revision are unchanged and no snapshot is produced.
**Validates: Requirements 17.3**

### Property 12: Snapshot round-trip
*For all* session states, serializing a host or vessel view to JSON and parsing it with the matching schema yields an equal snapshot.
**Validates: Requirements 17.8**

### Property 13: Stale snapshot never overwrites; first snapshot always accepted
*For all* orderings of a set of delivered snapshots (including a first snapshot at revision 0), applying the guard starting from `null` leaves the client holding the highest revision, and the first snapshot is always accepted. *For all* session switches, revision tracking resets to `null`, so the first snapshot of the new session is accepted regardless of the previous session's revision.
**Validates: Requirements 18.1, 18.2**


### Property 14: Duplicate commandId idempotent
*For all* command sequences, delivering any command a second time with the same `commandId` yields the same session state as delivering it once.
**Validates: Requirements 19.3**

### Property 15: Session isolation
*For all* pairs of sessions and command sequences, applying commands to one session leaves the other's state and revision unchanged.
**Validates: Requirements 21.4**

### Property 16: Validation gate accepts built-ins
*For all* built-in experiences and fixtures, `validateExperience` accepts the experience; for inputs with a bad reference, duplicate id, empty compatible-roles list or disallowed type, it rejects with issue paths.
**Validates: Requirements 26.2, 26.3, 26.4, 26.5, 26.6, 26.7, 26.8, 26.11**

### Property 17: Projection privacy
*For all* session states and vessel ids, the test asserts: (a) the join token is present in the HostView only and absent from every VesselView; (b) the host credential is absent from every snapshot (host and vessel); (c) no reconnect credential, own or another vessel's, appears in any snapshot (a vessel receives only its own via the join ack); (d) no puzzle-answer field appears in any view; (e) no undiscovered clue body appears in a VesselView.
**Validates: Requirements 28.3, 28.4, 28.6, 5.8**

### Property 18: Preferences never remove essential text
*For all* session states, vessel ids and `PresentationPreferences` values (any `captions`, `sound`, `reducedMotion`, `intensityOverride`), the VesselView contains the full text of every essential dialogue line in `latestDialogue`, every active puzzle `prompt`, and the body of every discovered clue, identical to the view produced with default preferences.
**Validates: Requirements 12.5, 12.6, 12.8**

### Property 19: Event guard
*For all* latest snapshot revisions `R` (including null) and events: an event with revision equal to `R` and an unseen `eventId` is applied; an event with the same `eventId` delivered again is dropped; an event with revision lower than `R` is dropped; an event with revision greater than `R` (or any event while `R` is null) is held and, once a snapshot at its revision arrives, is applied exactly once; holding or applying an event never changes the tracked snapshot revision or authoritative state.
**Validates: Requirements 13.8, 18.7, 18.8**

### Property 20: createSessionState determinism and invariants
*For all* valid experiences (both fixtures and generated ones), options and ctx values, `createSessionState` called twice with equal inputs returns equal states, and the result is in phase `lobby` at revision 0 with lifecycle `dormant`, no active vessel, energy and trust within `[0,100]`, `lastSaid` null, and passes `SessionStateSchema`.
**Validates: Requirements 2.7, 3.10**

### Property 21: Answer normalization
*For all* strings `s`, `normalizeAnswer(normalizeAnswer(s)) = normalizeAnswer(s)`, and for all strings that differ only by letter case, surrounding or repeated whitespace, curly versus straight quotes, apostrophes or hyphens, `normalizeAnswer` returns equal results; strings that differ by a diacritic are not equal.
**Validates: Requirements 11.3**

### Property 22: Dialogue variant fallback
*For all* dialogues with at least one variant and all (mood, intensity) pairs, `selectVariant` prefers the exact (mood, intensity) match, then the first same-intensity variant in declaration order. With `allowCrossIntensity` (essential dialogue only) it then falls back to the exact-mood variant of the other intensity, then the first variant, so an essential dialogue always resolves to a variant. A non-essential dialogue with no same-intensity variant resolves to no variant (empty line).
**Validates: Requirements 10.6**

## Integration and Example Tests (real Socket.IO on an ephemeral port)

- Two or more clients join one session and all receive snapshots.
- Host-directed migration between two clients.
- Real client disconnect → recovery to another vessel.
- Disconnect with no compatible vessel → pause, then a vessel becomes available → auto-resume with no progress loss.
- Reconnect with a reconnect credential restores the same `vesselId` and latest snapshot; a second socket for the same vessel displaces the first.
- Simultaneous commands from several clients keep single-active-vessel and monotonic revision.
- Duplicate `commandId` delivery applies once.
- Participant sending an admin command → `forbidden`; a system-command `type` from a client → `invalidCommand`.
- Malformed and oversized payloads → typed error, no state change.
- Unknown session id and wrong token → identical `notAuthorized`.
- `severVessel` → real server-side disconnect → rejoin blocked with `vesselSevered` → `restoreVessel` → rejoin succeeds.
- Session isolation across two live sessions; memory preserved across migrate and recovery; revisions monotonic.
- Live session maximum enforced with a configured (small) value.

### Test experience fixtures

Two fixtures in `shared/src/__fixtures__/experiences.ts`, deliberately distinct in shape and **separate from `content/`** (which is Claude's):

- **`linearFixture`** — 2 scenes, a single puzzle, one essential clue, one `migrateToRole`, a linear node chain ending in `endExperience`. Each scene lists two compatible roles.
- **`branchingFixture`** — 3 scenes, two puzzles, a branching node with two edges (interaction vs. clue trigger), folklore unlocks, and a scene whose only compatible role differs from the start scene (to exercise scene-change migration and the single-compatible-role warning).

Both must pass `validateExperience` (Property 16) and drive the two-experiences property (Property 5).

---

## Key architectural decisions

- **One pure reducer, data-driven stories.** All rules live in `reduce`; experiences are validated data. This makes the invariants directly property-testable and lets the same code power the Local Fallback.
- **Full snapshots + monotonic revision, no diffs.** State is small; every accepted command broadcasts a projected full view. The client guard (drop `revision <= current`) removes a whole class of sync bugs, and ghost position is always read from `snapshot.activeVesselId`.
- **Projections are the only thing clients see.** `SessionState` (with puzzle answers, secret clue bodies, credentials) never leaves the server; `projectForHost`/`projectForVessel` strip secrets, enforced by a privacy property.
- **System commands are a separate schema.** Clients physically cannot author `vesselConnected`/`vesselDisconnected`/`graceExpired`; attempts fail as `invalidCommand`.
- **One disconnect/recovery path for sever, too.** `severVessel` reuses the normal grace/recovery path; a severed vessel simply cannot satisfy grace, so recovery proceeds deterministically. Fewer branches to build and test before the deadline.
- **Injected clock everywhere.** Grace timers and the expiry sweeper take the clock, so the full suite stays under 30 s without sleeping.
- **Single integration seam.** `attachRealtime(httpServer)` on one marked line in `server/src/index.ts`; `close()` makes teardown clean.
- **Essential text is never preference-gated.** Accessibility preferences change presentation extras only; the information needed to finish the experience is always in the view.

## Blocking questions

None. The requirements, steering, existing scaffold and client dependencies (`socket.io-client` already present) are sufficient to proceed to tasks. The severed-vessel grace behaviour is decided and approved above (reuse the single 3 s grace path).

## Contract change log

| Date | Change | Reason | Approved by |
|---|---|---|---|
| Dec 3 2026 | `said` event carries `lines: { friendly, haunted }` + `essential` (no `variantId`); `lastSaid: { dialogueId, revision, lines, essential } \| null` added to SessionState, HostView, VesselView; `latestDialogue` resolved per viewer; variant fallback rule | Screens need spoken text for both intensities; reconnecting devices need the current line | user |
| Dec 3 2026 | `PuzzleSchema` adds `role`, `hint?`, `interaction`, `choices?`; `ClueSchema.role?`; views add `activePuzzles { id, prompt, role, interaction, choices?, hint?, status }[]` and `solvedPuzzleIds` | Custom experiences must be playable from data alone | user |
| Dec 3 2026 | `ExperienceSchema` adds `title` (1-80), `synopsis?` (<=300); both views add `experienceId`, `title`, `synopsis?`; built-in content needs `title` | Host room and join screen show the title | user |
| Dec 3 2026 | Events carry `eventId`/`revision`/`index`; snapshot(R) then events(R); new `eventGuard(latestSnapshotRevision, event, seen) -> apply\|hold\|drop`; events dropped only if `revision < latest`; Requirement 18 updated | Old rule `<= current` dropped every event | user |
| Dec 3 2026 | New exports `createSessionState(experience, opts, ctx)`, documented `projectForHost(state, joinToken)` / `projectForVessel(state, vesselId)`; `SessionState` adds `sessionId`, `graceMs`, `lastSaid` | Local Fallback needs an initial-state constructor | user |
| Dec 3 2026 | New export `normalizeAnswer` (NFKC, trim, collapse, lowercase, unify quotes, ignore apostrophes/hyphens, keep diacritics) | Content should not list every spelling | user |
| Dec 3 2026 | One socket = one logical vessel identity; host may also join as a vessel on a second socket | Laptop is host and portrait vessel | user |
| Dec 3 2026 | `CommandIdSchema` is `/^[A-Za-z0-9_-]{8,64}$/`, not UUID-only; no `randomUUID` in shared or Local Fallback Ctx | `randomUUID` missing on http LAN origins | user |
| Dec 3 2026 | Kiro alone implements `attachRealtime`; hook-in line change pre-approved | Task 8.3 no longer waits for approval | user |
| Dec 3 2026 | Audio-cue schema scope dropped (Req 12.7); `captions` controls only client-side ambient descriptions | No audio-cue type exists | user |
| Dec 3 2026 | `session:create` takes only inline `experience` (no `experienceId`, no server registry); short session code deferred | Hackathon scope | user |
| Dec 3 2026 | `reduce(state, command, actor, ctx)` takes the actor explicitly; reduce stamps events with `stampEvents` and appends to the bounded `eventLog` (EVENT_LOG_MAX 50); Command_Queue and Local Fallback must not re-stamp | Single place owns event identity | user (implementation-driven; flagged to Claude) |
| Dec 3 2026 | `SessionState.pendingRecovery { vesselId, graceDeadline } \| null`; server schedules `graceExpired` from `graceDeadline`; stale/early/cancelled `graceExpired` => `invalidPhase`; `vesselConnected` on connected => `invalidTarget`, on severed => `vesselSevered`; `vesselDisconnected` on disconnected => `invalidTarget` | Deterministic grace handling | user (implementation-driven; flagged to Claude) |
| Dec 3 2026 | `projectForVessel` returns `VesselView \| null` (null => gateway `notAuthorized`) | Unknown vessel must not throw | user (implementation-driven; flagged to Claude) |
| Dec 3 2026 | Views collapse `lastSaid` and host eventLog `said` to the viewer's own intensity (both `lines` fields carry it); non-essential empty line => `lastSaid` null; gateway must collapse live `said.lines` per recipient before emitting | Other intensity's text must never leave the server | user (implementation-driven; flagged to Claude) |
| Dec 3 2026 | Views list only discovered clues (no null-body entries); `Clue.role` not projected | Undiscovered clues must not be visible at all | user (implementation-driven; flagged to Claude) |
| Dec 3 2026 | `selectVariant(variants, mood, intensity, allowCrossIntensity=false)`: non-essential with no same-intensity variant resolves to ""; no `said` if both empty; essential may cross intensity; Property 22 adjusted | Non-essential lines must not leak across intensity | user (implementation-driven; flagged to Claude) |
| Dec 3 2026 | `{{nickname}}` = speaking vessel's nickname, else most recent nickname, else "visitor" | Defined substitution fallback | user (implementation-driven; flagged to Claude) |
| Dec 3 2026 | `validateExperience` result is `{ ok, experience, errors, warnings }` with `{ path, message }` entries; 256 KB cap inside the gate; extra checks (start node in start scene, essential dialogue both intensities, essential-clue variants contain body, auto `goToNode` cycle/chain > MAX_AUTO_STEPS, essential puzzle completability); gateway maps errors to `EngineError.issues` | Stronger gate | user (implementation-driven; flagged to Claude) |
| Dec 3 2026 | `MAX_AUTO_STEPS = 32`; a longer automatic chain/cycle fails the command with `invalidExperience`, state unchanged | Bounded execution | user (implementation-driven; flagged to Claude) |
| Dec 3 2026 | Puzzle answering: role holder always; other compatible-role vessels only when no connected unsevered vessel holds the puzzle's role; else `forbidden` (severed => `vesselSevered`) | Playable with fewer devices | user (implementation-driven; flagged to Claude) |
| Dec 3 2026 | `reset` keeps vessels, severed flags, preferences, default intensity, spirit id, eventLog, revision +1, no events; `assignRole` on active vessel with incompatible role => `roleConflict`; `assignRole`/`vesselConnected` auto-resume `noCompatibleVessel` pauses; host `pause` clears `pendingRecovery` | Defined edge behaviour | user (implementation-driven; flagged to Claude) |
| Dec 3 2026 | `createSessionState` clamps `graceMs` to 1000-60000 (external create requests out of range rejected at the creation boundary); initial energy 50, trust 20; calls `ctx.newId()` twice (session id unless provided, then spirit id) | Deterministic factory | user (implementation-driven; flagged to Claude) |
| Dec 3 2026 | `setNickname` uses `NicknameSchema` (trim, 1-24 code points, no control chars); reducer revalidates => `invalidNickname` | Nickname safety | user (implementation-driven; flagged to Claude) |
| Dec 3 2026 | `snapshotGuard` accepts `number \| { revision }` | Convenience for views/snapshots | user (implementation-driven; flagged to Claude) |
| Dec 3 2026 | New pure export `registerVessel(state, { vesselId, virtual? }, ctx)`; no revision bump, no credentials; `capacity` at 16 vessels, `invalidTarget` for duplicate id; `SessionStore.addVessel` uses it | Local Fallback needs vessel registration without duplicated logic | user |
| Dec 3 2026 | Session-create rate limit keyed by `clientKey(socket)`: `X-Forwarded-For` trusted only through `trustProxyHops` (default 1 on Render, else 0; `TRUST_PROXY_HOPS` override), entry counted from the right, IP-validated; per-socket fallback cap | Behind Render's proxy all visitors shared one address | user |
| Dec 3 2026 | `HostView.missingRoles` added (additive, may be extended); reducer unchanged | Host must see why a step is waiting | user |
| Dec 3 2026 | `ClueViewSchema.role?` projected on discovered clues only (already implemented) | Clients can place clues by role | user (implementation-driven; flagged to Claude) |
| Dec 3 2026 | `registerVessel(state, input, ctx, opts?: { maxVessels? })` exported from shared; `capacity` / `invalidTarget` (duplicate); no revision bump; default preferences `captions: true`, `sound: false` (Req 4.6; the server used `captions: false`); `SessionStore.addVessel` now calls it | One registration path for server and Local Fallback | user |
| Dec 3 2026 | `HostView.missingRoles` entries are `{ role, reason: "sceneRole" \| "puzzle" \| "interaction", refId?, label? }`; host-only, always present | Replaces the earlier `needs` shape | user |
| Dec 3 2026 | `ClueView.role?` on discovered clues only | Clients place clues by role | user |
| Dec 3 2026 | Rate limiting: `clientKey` with `trustProxyHops` option / `TRUST_PROXY_HOPS` env (default 1 when `RENDER` set, else 0), rightmost-N `X-Forwarded-For` entry, never the client-controlled leftmost; `maxCreatesPerSocket` default 3; `createRateMax` option | Behind a proxy all visitors shared one key | user |
| Dec 3 2026 | `EXPERIENCE_LIMITS` bounds; `interact.kind` max 64, `submitPuzzle.answer` max 200, credentials max 256, nickname pre-trim max 256; `validateExperience` checks size before schema parse | Mitigate unbounded-input risk | user |
| Dec 3 2026 | Dependency note: zod 3.25.76 has no in-range fix for GHSA-mrhx-c7xc-m3w5 (< 4.6.6); zod 4 migration deferred (`npm install zod@^4.6.6 -w shared`); `ws` 8.21.x and `react-router` 6.30.x advisories belong to Claude's client package | Record known advisory and ownership | user |
| Dec 3 2026 | Heartbeat implemented as 5 s / 8 s; `maxHttpBufferSize` 300 KB with a 16 KB handler limit for all payloads except `session:create` | Inline Experience up to 256 KB must fit | user (implementation-driven; flagged to Claude) |
| Dec 3 2026 | Gateway: `session:create` binds no identity (client must `hostAttach`); join/rejoin bump revision through `vesselConnected` so the first snapshot revision is >= 1 | Documented existing behaviour | user (implementation-driven; flagged to Claude) |
| Dec 3 2026 | Host `pause` clears `activeVesselId` when the active vessel is dead (disconnected or severed); `vesselDisconnected` / `severVessel` while host-paused clears `activeVesselId` with no grace window; `resume` re-evaluates and recovers | A paused session must not point at a dead vessel | user (implementation-driven; flagged to Claude) |
| Dec 3 2026 | Gateway enforces a 16 KB payload cap (`MAX_COMMAND_PAYLOAD_BYTES`) on every event except `session:create` (256 KB) BEFORE any schema parse; `maxHttpBufferSize` is 300 KB | Cheap rejection of hostile payloads | user (implementation-driven; flagged to Claude) |
| Dec 3 2026 | `session:rejoin` always submits `vesselConnected` through the command queue and ignores an "already connected" (`invalidTarget`) rejection | Displaced-socket rejoin must still return the latest snapshot | user (implementation-driven; flagged to Claude) |
| Dec 3 2026 | Heartbeat defaults confirmed: `pingInterval` 5000 ms, `pingTimeout` 8000 ms (13 s worst case), overridable through `RealtimeOptions` | Matches the 15 s network-failure budget | user (implementation-driven; flagged to Claude) |
| Dec 3 2026 | `validateExperience` known gaps: nested objects strip unknown keys instead of rejecting them (only the top-level Experience is `.strict()`); the cycle check follows `onEnter` `goToNode` jumps only, and the runtime `MAX_AUTO_STEPS` = 32 cap guards every other automatic chain | Documented limitation, not a contract change | user (implementation-driven; flagged to Claude) |
| Dec 3 2026 | Kiro hook `.kiro/hooks/engine-tests-on-save.json` (v1 format, `PostFileSave`) runs `npm test` and `npm run typecheck` on save of engine files | Task 17.3 | user |
| Dec 4 2026 | Hook replaced: `.kiro/hooks/engine-tests-on-agent-stop.json` (`Stop` trigger) instead of `engine-tests-on-save.json`, which never fired; firing of the new hook not yet observed. Testing Strategy paragraph and the socket schema path (`shared/src/protocol/socket.ts`) corrected | Keep the design in step with the repo | user |
| Dec 3 2026 | UNRESOLVED: Render's `X-Forwarded-For` semantics (how many proxy hops append entries) must be confirmed after deploy; adjust `TRUST_PROXY_HOPS` if the rate-limit key is wrong | Cannot be verified locally | open |
