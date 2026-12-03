# Requirements Document

## Introduction

The Soul Engine is the core of POLTERGEIST, a reusable platform that turns browser-enabled devices people already own into connected props for a Halloween haunting. One persistent spirit lives on the server, moves between connected devices (vessels), remembers what visitors did, and recovers onto another device when its current device disconnects.

This spec covers:

- The pure, deterministic engine in `shared/` (`schema/`, `protocol/`, `engine/`): Zod schemas, command and event contracts, the reducer `reduce(state, command, ctx) -> { state, events } | { error }`, the client-view projections `projectForHost` and `projectForVessel`, the nickname validator and the minimum Experience validation gate `validateExperience`.
- The thin authoritative server layer in `server/src/sessions/` and `server/src/sockets/`: in-memory sessions, credentials, a per-session command queue, Socket.IO transport, presence tracking, reconnection grace periods, severing and restoring vessels, spirit recovery and session expiry.
- The single integration call `attachRealtime(httpServer)` at the marked hook-in line in `server/src/index.ts`.

### Scope and assumptions

- Resurrection (disconnect detection, grace period, relocation, pause and resume) is inside this spec.
- The full Haunt Compiler and AI experience generation are out of scope. This spec provides a minimum safe validation gate as one replaceable function that the compiler can extend or replace later.
- The engine is story-agnostic. The same Reducer runs the built-in Experiences (for example Hollow Lantern and The Masquerade Guest) and future custom Experiences. Built-in Experience files live in `content/` and are owned by Claude Code.
- Migration is one atomic authoritative transition. No `migrating` lifecycle state exists. Authoritative uniqueness (at most one Active_Vessel in server state) is a hard invariant. Temporary visual overlap while clients animate a migration across devices is allowed and is not a violation.
- Nickname handling is basic validation only. The optional built-in blocklist is not a comprehensive safety mechanism. Experience-specific moderation is out of scope.
- During implementation Kiro edits only the marked `attachRealtime` hook-in line in `server/src/index.ts` and no other Claude-owned file.
- Hackathon constraints apply: single Node process on Render free tier, in-memory state only, no Redis, database, microservices or auth provider. A server restart ends all live Sessions. Submission is due by Dec 5, 2026 01:30 IST.

## Glossary

- **Soul_Engine**: The complete feature described in this spec, made of the Reducer, the Projections, the Validation_Gate, the Session_Manager, the Command_Queue, the Presence_Tracker and the Realtime_Gateway.
- **Reducer**: The pure function in `shared/engine` with signature `reduce(state, command, ctx)` that returns either `{ state, events }` or `{ error }`.
- **Ctx**: The context object passed to the Reducer that supplies the current time in milliseconds and a deterministic id generator. The Reducer reads time and ids only from Ctx.
- **Session_Manager**: The server module in `server/src/sessions/` that creates, stores, looks up, expires and deletes Sessions in memory.
- **Command_Queue**: The per-Session queue in `server/src/sessions/` that applies Commands to one Session one at a time.
- **Presence_Tracker**: The server module that records socket connections and disconnections for Vessels, runs Grace_Period timers through the Clock, and issues System_Commands.
- **Realtime_Gateway**: The Socket.IO layer in `server/src/sockets/`, exported through `attachRealtime(httpServer)`, that authenticates sockets, validates payloads, forwards Commands to the Command_Queue and sends Projections.
- **Clock**: An injected time source used by the Session_Manager and Presence_Tracker for timers, so tests can advance time without sleeping.
- **Session**: One live haunting. A Session holds one Experience, one Spirit, the registered Vessels, the Session_State and the Revision.
- **Session_State**: The full authoritative state object of one Session that the Reducer reads and returns. Session_State stays on the server and is never sent to clients unprojected.
- **Server_Only_Data**: Data held by the server outside or inside Session_State that no client receives: credentials, timers, the `commandId` cache, accepted puzzle answers and undiscovered clue content.
- **Session_Phase**: The lifecycle of a Session: `lobby`, `running`, `paused`, `ended`.
- **Pause_Reason**: The reason a Session is in the `paused` phase: `host` (paused by the Host) or `noCompatibleVessel` (no Compatible_Vessel available).
- **Host**: The person or client that created a Session and holds the Host_Credential.
- **Participant**: A person or client that joined a Session with the Join_Token.
- **Host_Credential**: An Unguessable secret returned only to the Host at Session creation. It authorizes Admin_Commands and is separate from the Join_Token.
- **Join_Token**: An Unguessable participant invitation secret. The join URL and QR code contain only the Session id and the Join_Token.
- **Reconnect_Credential**: An Unguessable secret issued to one Vessel at registration. It lets that Vessel rejoin as the same Vessel after a reconnect or page refresh. Each Reconnect_Credential is sent only to its own Vessel.
- **Unguessable**: Generated with Node `crypto.randomBytes` or `crypto.randomUUID` and carrying at least 128 bits of entropy.
- **Vessel**: One registered client endpoint in a Session that can host the Spirit and render the story. A Vessel is identified by a stable, server-generated `vesselId`, never by a Socket.IO socket id.
- **Virtual_Vessel**: A Vessel flagged `virtual: true`, typically one of several sockets opened by one browser in virtual mode. A Virtual_Vessel uses the same protocol as any other Vessel.
- **Vessel_Role**: The role assigned to a Vessel. Supported values are `portrait` (Haunted Portrait), `detector` (Spirit Detector) and `radio` (Spirit Radio). The values `portal` and `grimoire` are reserved and rejected by this spec.
- **Severed_Vessel**: A Vessel that the Host disconnected with `severVessel`. A Severed_Vessel cannot rejoin and is not a Compatible_Vessel until the Host sends `restoreVessel`.
- **Deliberate_Disconnect**: A disconnect the server observes immediately: a client-initiated socket close, a page unload, or a server-side disconnect caused by `severVessel`.
- **Network_Failure**: A disconnect the server detects only through the Socket.IO heartbeat (ping) timeout.
- **Spirit**: The single supernatural entity of a Session, with id, name, Spirit_Lifecycle, Mood, energy, trust, Spirit_Memory, unlocked clue ids, unlocked folklore ids, current scene and Story_Node, and Active_Vessel id.
- **Spirit_Lifecycle**: The Spirit's lifecycle value: `dormant`, `manifested`, `recovering`, `paused`, `released`.
- **Mood**: The Spirit's mood value: `curious`, `friendly`, `suspicious`, `angry`, `frightened`, `released`.
- **Mood_Table**: A fixed, data-defined table that maps (current Mood, Outcome) to the next Mood and to bounded changes of energy and trust.
- **Outcome**: A named engine result used as Mood_Table input: `interaction`, `clueFound`, `puzzleSolved`, `puzzleFailed`, `nicknameSet`, `vesselLost`, `recovered`.
- **Spirit_Memory**: The Spirit's memory, made of the bounded ordered list of Memory_Entries, the nickname map (Vessel id to visitor nickname) and the discovered clue ids. The nickname map and discovered clue ids are stored separately from the Memory_Entry list and are never evicted.
- **Memory_Entry**: One recorded fact in Spirit_Memory, with a kind (`nickname`, `interaction`, `puzzleSolved`, `puzzleFailed`, `clueDiscovered`, `moodChanged`, `migration`, `recovery`), a timestamp from Ctx, the Vessel id involved, and kind-specific data.
- **Active_Vessel**: The single Vessel that currently holds the Spirit in Session_State, or none.
- **Compatible_Vessel**: A Vessel that is connected, is not a Severed_Vessel, has a Vessel_Role, and whose Vessel_Role is in the Compatible_Roles of the current scene.
- **Compatible_Roles**: The ordered list of Vessel_Roles that a scene of the Experience declares as able to host the Spirit. The list order is the scene's role preference.
- **Fallback_Order**: The deterministic rule for choosing one Compatible_Vessel: first by position of the Vessel_Role in the current scene's Compatible_Roles, then by the lowest Vessel registration sequence number.
- **Grace_Period**: The configurable time, in milliseconds, that the Soul_Engine waits for a disconnected Active_Vessel to reconnect before relocating the Spirit.
- **Experience**: A data document that defines a story: spirit name and personality, scenes with Compatible_Roles, Story_Nodes, edges, Triggers, puzzles, clues, dialogue variants per Mood and Intensity, folklore unlock ids, the start scene and Story_Node, and the initial Mood. An Experience contains no executable code.
- **Experience_Schema**: The Zod schema in `shared/schema` that describes the structure of an Experience.
- **Validation_Gate**: The single replaceable function `validateExperience` in `shared/` that every Experience must pass before a Session can use it. It runs Experience_Schema validation and the structural checks of Requirement 26. The Haunt Compiler extends or replaces it later.
- **Story_Node**: One node of the Experience story graph, belonging to one scene, with on-enter Actions, active puzzle ids and outgoing edges.
- **Trigger**: A data condition on an Experience edge that the Reducer evaluates generically, for example an interaction of a given kind on a given Vessel_Role, a solved puzzle id, or an unlocked clue id.
- **Action**: One allow-listed engine effect named in Experience data: `unlockClue`, `unlockFolklore`, `adjustTrust`, `adjustEnergy`, `setMood`, `say`, `goToNode`, `migrateToRole`, `endExperience`.
- **Essential_Clue**: A clue marked `essential: true` in the Experience. Every Essential_Clue is required to finish the story.
- **Intensity**: A presentation level: `friendly` or `haunted`.
- **Session_Default_Intensity**: The Intensity the Host sets for the whole Session.
- **Intensity_Override**: A Vessel's local presentation choice: `friendly`, `haunted` or `default` (follow the Session_Default_Intensity).
- **Effective_Intensity**: The Intensity a Vessel presents: the Intensity_Override when it is `friendly` or `haunted`, otherwise the Session_Default_Intensity.
- **Presentation_Preferences**: The per-Vessel settings `intensityOverride`, `reducedMotion`, `captions` and `sound`.
- **Command**: A Zod-validated request with a `commandId`, a `type` and a typed payload. Command types are `setNickname`, `start`, `pause`, `resume`, `reset`, `interact`, `submitPuzzle`, `migrate`, `assignRole`, `setIntensity`, `setPreferences`, `severVessel`, `restoreVessel`, plus System_Commands.
- **Client_Command_Schema**: The Zod discriminated union of Command types a client socket may send. The Client_Command_Schema excludes every System_Command type.
- **Admin_Command**: A Command that only the Host may send: `start`, `pause`, `resume`, `reset`, `migrate`, `assignRole`, `setIntensity`, `severVessel`, `restoreVessel`.
- **Participant_Command**: A Command a registered Vessel may send for itself: `setNickname`, `interact`, `submitPuzzle`, `setPreferences`.
- **System_Command**: A Command issued only by the server itself: `vesselConnected`, `vesselDisconnected`, `graceExpired`.
- **Actor**: The authenticated identity attached to a Command by the server: Host, a specific Vessel, or System. The Actor is derived from the socket's verified credential and never from the Command payload.
- **Role_Table**: The table in `shared/engine` that maps each Command type to the Actors allowed to send it.
- **Revision**: A per-Session integer that starts at 0 when the Session is created and increases by exactly 1 for every accepted Command. All Projections of one Session_State carry the same Revision.
- **Projection**: A pure function in `shared/` that turns Session_State into an authorized client view. The two Projections are `projectForHost` (Host_View) and `projectForVessel` (Vessel_View).
- **Host_View**: The output of `projectForHost`: Spirit, story position, unlocked clues and folklore, Spirit_Memory, the Vessel list with roles, connection and severed status, the Event_Log, and the Join_Token. Host_View excludes puzzle answers, the Host_Credential, every Reconnect_Credential and all other Server_Only_Data.
- **Vessel_View**: The output of `projectForVessel` for one Vessel: Spirit, story position, unlocked clues and folklore, Spirit_Memory, that Vessel's role, Presentation_Preferences and Effective_Intensity, and the public Vessel list. Vessel_View excludes puzzle answers, undiscovered clue content, every credential and all other Server_Only_Data.
- **Snapshot**: A Projection together with the Session id and Revision, sent after every accepted Command. "Full snapshot" means a complete authorized client view, not a serialization of Session_State.
- **Engine_Event**: A typed record returned by the Reducer alongside the new state and stamped with the Revision it belongs to, for example `spiritMigrated`, `spiritRecovered`, `sessionPaused`, `clueUnlocked`. Clients use Engine_Events to drive animations and captions.
- **Event_Log**: The bounded list of recent Engine_Events kept in Session_State for the Host Control room.
- **Engine_Error**: The typed error shape `{ code, message }` returned for rejected Commands and failed requests.
- **Snapshot_Guard**: A pure helper `snapshotGuard` in `shared/protocol` that decides whether a client accepts an incoming Snapshot based on its Revision.
- **Event_Guard**: A pure helper `eventGuard` in `shared/protocol` that decides whether a client applies, holds or drops an incoming Engine_Event based on its Revision, its `eventId` and the client's latest Snapshot Revision.
- **createSessionState**: The pure factory `createSessionState(experience, opts, ctx)` in `shared/engine` that builds the initial Session_State. The server and the Local_Fallback both use it.
- **normalizeAnswer**: The pure function in `shared/engine` that normalizes puzzle answers before comparison (Requirement 11).
- **Nickname_Validator**: The pure function in `shared/` that trims a nickname and checks length and characters.
- **Local_Fallback**: A browser-only mode in which the client runs the Reducer locally because the server cannot be reached. The UI labels it "Local fallback — no network".
- **Experience_Fixture**: A test Experience stored with the tests. Two structurally different Experience_Fixtures exist.
- **Test_Suite**: The Vitest and fast-check tests for the Soul_Engine.
- **Design_Document**: The file `.kiro/specs/soul-engine/design.md` produced in the next phase.

## Requirements

### Requirement 1: Shared contracts

**User Story:** As a frontend developer (Claude), I want every schema, command, event and state type defined once in `shared/`, so that the connected UI and the server use the same contract.

#### Acceptance Criteria

1. THE Soul_Engine SHALL define every Command, Engine_Event, Snapshot, Host_View, Vessel_View, Engine_Error, Experience and socket payload as a Zod schema in `shared/schema` or `shared/protocol`.
2. THE Soul_Engine SHALL derive every exported TypeScript type for these contracts with `z.infer` from the corresponding Zod schema.
3. THE Soul_Engine SHALL export all schemas, types, the Reducer, the Role_Table, the Projections, the Validation_Gate, the Nickname_Validator, the Snapshot_Guard, the Event_Guard, `createSessionState` and `normalizeAnswer` from `@poltergeist/shared`.
4. THE Soul_Engine SHALL model Command, Engine_Event and Action variants as discriminated unions on a `type` field.
5. THE Soul_Engine SHALL keep `shared/` free of Node APIs, DOM APIs, network I/O, file I/O and imports from `server/` or `client/`.

### Requirement 2: Pure deterministic Reducer

**User Story:** As an engine developer, I want all game rules in one pure function, so that the rules are testable and reusable on the server and in the Local_Fallback.

#### Acceptance Criteria

1. WHEN the Reducer receives a Session_State, a Command and a Ctx, THE Reducer SHALL return either a new Session_State with a list of Engine_Events or an Engine_Error.
2. FOR ALL Session_States, Commands and Ctx values, calling the Reducer twice with equal inputs SHALL produce equal outputs (determinism property).
3. THE Reducer SHALL read the current time and new ids only from Ctx.
4. FOR ALL Reducer calls, THE Reducer SHALL leave the input Session_State and input Command structurally unchanged (no-mutation property).
5. IF the Reducer encounters a Command that references an unknown Vessel, puzzle, clue, Story_Node or folklore id, THEN THE Reducer SHALL return an Engine_Error instead of throwing an exception.
6. THE Reducer SHALL run in a browser bundle with no server dependency, so that the client can use the Reducer for the Local_Fallback.
7. THE Soul_Engine SHALL export `createSessionState(experience, opts: { intensity?, graceMs?, sessionId? }, ctx)` that deterministically builds an initial Session_State in the `lobby` phase at Revision 0, reading time and ids only from Ctx, and that satisfies every Session_State invariant (factory determinism property).

### Requirement 3: Session creation

**User Story:** As a party host, I want to create a haunting session from my browser, so that other devices can join it with a link or QR code.

#### Acceptance Criteria

1. WHEN a client sends a valid session-create request with an inline Experience document, THE Session_Manager SHALL create a Session and return the Session id, the Host_Credential, the Join_Token and a relative join path.
2. THE Session_Manager SHALL generate the Session id, Host_Credential, Join_Token and every Reconnect_Credential as Unguessable values.
3. THE Session_Manager SHALL build the join path from the Session id and the Join_Token only.
4. WHEN a Session is created, THE Session_Manager SHALL set the Session_Phase to `lobby`, the Spirit_Lifecycle to `dormant`, the Mood to the Experience's initial Mood, the Session_Default_Intensity to the requested value or `friendly` when none is given, and the Revision to 0.
5. IF the Experience fails the Validation_Gate, THEN THE Session_Manager SHALL reject the request with an Engine_Error with code `invalidExperience` and the list of validation issue paths, and create no Session.
6. IF the request carries no inline Experience document, THEN THE Session_Manager SHALL reject the request with an Engine_Error with code `invalidExperience`.
7. IF a session-create request arrives from a client address that has already created 10 Sessions in the previous 60 seconds, THEN THE Session_Manager SHALL reject the request with an Engine_Error with code `rateLimited`.
8. IF the number of live Sessions equals the configured maximum (default 50), THEN THE Session_Manager SHALL reject a session-create request with an Engine_Error with code `capacity`.
9. THE Session_Manager SHALL receive built-in Experiences only as inline Experience documents sent by the client (at most 256 kilobytes) and SHALL keep no server-side registry of built-in Experience ids. A short typed session code is deferred and out of scope.
10. THE Session_Manager SHALL build the initial Session_State with `createSessionState`.
11. THE Session_Manager SHALL key the session-create rate limit of criterion 7 by the client address derived from the socket. WHERE a trusted-proxy hop count N greater than 0 is configured (default 1 when running behind Render, otherwise 0, overridable by the `TRUST_PROXY_HOPS` environment variable), THE Session_Manager SHALL use the `X-Forwarded-For` entry N positions from the right, only when it is a valid IP address, and otherwise SHALL use the socket's own address. WHEN no trusted proxy is configured, THE Session_Manager SHALL ignore `X-Forwarded-For`. THE Session_Manager SHALL also cap session creation per socket.

### Requirement 4: Joining and Vessel registration

**User Story:** As a participant, I want my phone to join the session by scanning a QR code, so that my phone becomes a vessel the ghost can possess.

#### Acceptance Criteria

1. WHEN a client sends a valid join request with a Session id and the matching Join_Token, THE Realtime_Gateway SHALL register a new Vessel with a server-generated `vesselId`, return the `vesselId` and that Vessel's Reconnect_Credential to that client only, and send the latest Vessel_View Snapshot to that client.
2. THE Soul_Engine SHALL identify Vessels by `vesselId` in Session_State, Commands, Engine_Events and Snapshots, and SHALL keep Socket.IO socket ids out of Session_State.
3. WHEN a join request includes `virtual: true`, THE Realtime_Gateway SHALL register the Vessel with the Virtual_Vessel flag set.
4. THE Soul_Engine SHALL apply the same Role_Table, Command validation and Snapshot delivery to Virtual_Vessels as to other Vessels.
5. WHEN a Vessel is registered, THE Soul_Engine SHALL assign the Vessel the next registration sequence number in that Session.
6. WHEN a Vessel is registered, THE Soul_Engine SHALL set the Vessel's Presentation_Preferences to `intensityOverride` `default`, `reducedMotion` false, `captions` true and `sound` false.
7. IF the Session id is unknown or the Join_Token does not match, THEN THE Realtime_Gateway SHALL reject the join request with an Engine_Error with code `notAuthorized` and the same message for both cases.
8. IF a Session already has the configured maximum number of Vessels (default 16), THEN THE Realtime_Gateway SHALL reject the join request with an Engine_Error with code `capacity`.
9. WHEN a client sends a valid host-attach request with a Session id and the matching Host_Credential, THE Realtime_Gateway SHALL authenticate the socket as the Host of that Session and send the latest Host_View Snapshot to that client.
10. THE Realtime_Gateway SHALL treat one socket as exactly one logical identity (the Host or one Vessel). A browser MAY open several sockets, for example a Host socket plus a Portrait Vessel socket, or several Virtual_Vessels, and each Vessel socket SHALL have its own `vesselId`, Reconnect_Credential and connection state. THE Host MAY also join as a Vessel through a second socket that uses the Join_Token.
11. THE Soul_Engine SHALL export a pure, deterministic, browser-compatible `registerVessel(state, { vesselId, virtual? }, ctx)` that adds a Vessel with the next registration sequence number, no Vessel_Role, `connected` false, `severed` false and the default Presentation_Preferences of criterion 6, rejects a duplicate `vesselId` with an Engine_Error with code `invalidTarget` and a Session already holding 16 Vessels with code `capacity`, never mutates its input, and creates no credentials. THE Session_Manager and the Local_Fallback SHALL both use `registerVessel`, and the server alone SHALL mint `vesselId` values, Reconnect_Credentials and authentication.

### Requirement 5: Authorization

**User Story:** As a host, I want only my device to control the session, so that participants cannot pause, reset or move the ghost.

#### Acceptance Criteria

1. THE Realtime_Gateway SHALL attach the Actor to every Command from the socket's verified credential and ignore any actor field in the Command payload.
2. THE Reducer SHALL check every Command against the Role_Table before applying the Command.
3. IF a Participant sends an Admin_Command, THEN THE Reducer SHALL reject the Command with an Engine_Error with code `forbidden`.
4. IF a Vessel sends a Participant_Command on behalf of a different Vessel id, THEN THE Reducer SHALL reject the Command with an Engine_Error with code `forbidden`.
5. THE Realtime_Gateway SHALL validate every client Command with the Client_Command_Schema, so that a System_Command type from any client socket, including the Host, fails validation with an Engine_Error with code `invalidCommand`.
6. IF the Reducer receives a System_Command whose Actor is not System, THEN THE Reducer SHALL reject the Command with an Engine_Error with code `forbidden`.
7. IF a socket that has not completed a join or host-attach request sends a Command, THEN THE Realtime_Gateway SHALL reject the Command with an Engine_Error with code `notAuthorized`.
8. THE Soul_Engine SHALL exclude the Host_Credential and every Reconnect_Credential from Snapshots, Engine_Events, Engine_Errors and server logs, and SHALL exclude the Join_Token from everything except the session-create response and the Host_View.

### Requirement 6: Vessel role assignment

**User Story:** As a host, I want to assign each device a role, so that the story knows which screen is the portrait, the detector and the radio.

#### Acceptance Criteria

1. WHEN the Host sends `assignRole` with a registered Vessel id and a supported Vessel_Role, THE Reducer SHALL set that Vessel's Vessel_Role.
2. IF `assignRole` names the Vessel_Role `portal`, `grimoire` or any value outside the supported Vessel_Roles, THEN THE Reducer SHALL reject the Command with an Engine_Error with code `invalidCommand`.
3. IF `assignRole` would give the Active_Vessel a Vessel_Role outside the Compatible_Roles of the current scene, THEN THE Reducer SHALL reject the Command with an Engine_Error with code `roleConflict`.
4. THE Soul_Engine SHALL allow more than one Vessel in a Session to hold the same Vessel_Role.

### Requirement 7: Spirit state and lifecycle

**User Story:** As a player, I want one persistent ghost with a name, mood and memory, so that the haunting feels like one character moving through the house.

#### Acceptance Criteria

1. THE Session_State SHALL hold exactly one Spirit per Session.
2. FOR ALL sequences of accepted Commands, THE Session_State SHALL have at most one Active_Vessel (single active vessel property).
3. WHILE the Spirit_Lifecycle is `manifested`, THE Session_State SHALL name an Active_Vessel that is a registered Vessel of the same Session.
4. WHEN the Host sends `start` while the Session_Phase is `lobby`, THE Reducer SHALL set the Session_Phase to `running`, enter the Experience start Story_Node, set the Spirit_Lifecycle to `manifested` and set the Active_Vessel to the first Compatible_Vessel by Fallback_Order.
5. IF the Host sends `start` while no Compatible_Vessel exists, THEN THE Reducer SHALL reject the Command with an Engine_Error with code `noCompatibleVessel`.
6. THE Reducer SHALL keep energy and trust as integers between 0 and 100 inclusive.
7. WHEN an `endExperience` Action runs, THE Reducer SHALL set the Session_Phase to `ended`, the Spirit_Lifecycle to `released` and the Mood to `released`.
8. WHILE the Session_Phase is `ended`, THE Reducer SHALL reject every Command except `reset` and System_Commands with an Engine_Error with code `invalidPhase`.
9. WHEN the Host sends `reset`, THE Reducer SHALL restore the Spirit, story position, clues, folklore and Spirit_Memory to the Experience's initial values, set the Session_Phase to `lobby`, and keep the registered Vessels, Vessel_Roles, severed flags, Presentation_Preferences and Session_Default_Intensity.
10. THE Spirit_Lifecycle SHALL contain no transitional migration value, so that a migration changes the Active_Vessel in one accepted Command.

### Requirement 8: Mood and deterministic mood table

**User Story:** As a story author, I want the ghost's mood to react to what players do in a predictable way, so that two runs with the same actions behave the same.

#### Acceptance Criteria

1. WHEN the Reducer produces an Outcome, THE Reducer SHALL set the next Mood, energy change and trust change from the Mood_Table entry for the current Mood and that Outcome.
2. WHEN a `setMood` Action runs, THE Reducer SHALL set the Mood to the value named in the Action.
3. THE Mood_Table SHALL define an entry for every combination of Mood and Outcome.
4. FOR ALL Moods and Outcomes, applying the Mood_Table SHALL produce a valid Mood, an energy value between 0 and 100 and a trust value between 0 and 100 (mood table totality property).

### Requirement 9: Spirit memory and visitor nicknames

**User Story:** As a visitor, I want the ghost to remember my nickname and what I did, so that the ghost can address me after it moves to another screen.

#### Acceptance Criteria

1. WHEN a Vessel sends a valid `setNickname`, THE Reducer SHALL store the nickname for that Vessel in the nickname map and append a Memory_Entry of kind `nickname`.
2. THE Nickname_Validator SHALL trim the nickname and accept the nickname only when the result is 1 to 24 characters long and contains no control characters.
3. THE Soul_Engine SHALL apply the Nickname_Validator in the `setNickname` Command schema, so that the Realtime_Gateway and the Local_Fallback use the same rule.
4. IF a nickname fails the Nickname_Validator, THEN THE Soul_Engine SHALL reject the Command with an Engine_Error with code `invalidNickname`.
5. WHERE the built-in blocklist in `shared/` is enabled, IF a nickname matches a blocklist entry, THEN THE Reducer SHALL reject the Command with an Engine_Error with code `invalidNickname`.
6. THE Soul_Engine SHALL carry nicknames only as plain string fields with no markup, and the Design_Document SHALL state that clients render nicknames as text nodes.
7. WHEN the Reducer accepts an `interact`, a solved or failed `submitPuzzle`, a clue discovery, a Mood change, a migration or a recovery, THE Reducer SHALL append one Memory_Entry of the matching kind.
8. WHEN the Reducer unlocks a clue, THE Reducer SHALL add the clue id to the discovered clue ids in Spirit_Memory.
9. WHILE the Memory_Entry list holds 200 Memory_Entries, THE Reducer SHALL drop the oldest Memory_Entry when appending a new one and keep the nickname map and discovered clue ids unchanged.
10. WHEN a `say` Action selects dialogue, THE Reducer SHALL evaluate dialogue conditions and template placeholders against Spirit_Memory using data rules only, with no runtime AI.
11. THE Host_View and Vessel_View SHALL include Spirit_Memory, so that Vessels can show dialogue that names visitors after migration or recovery.

### Requirement 10: Generic story execution from Experience data

**User Story:** As a creator, I want any valid experience file to run on the same engine, so that POLTERGEIST is a platform and not one hardcoded game.

#### Acceptance Criteria

1. THE Reducer SHALL contain no Experience-specific ids, names, text or branches.
2. WHEN the Reducer enters a Story_Node, THE Reducer SHALL run the Story_Node's on-enter Actions in the listed order.
3. WHEN an accepted Command satisfies the Trigger of an outgoing edge of the current Story_Node, THE Reducer SHALL move the story to the edge's target Story_Node.
4. IF more than one outgoing edge Trigger is satisfied by one Command, THEN THE Reducer SHALL follow the first satisfied edge in the Experience's listed order.
5. THE Reducer SHALL execute only Actions from the allow-listed Action set.
6. WHEN a `say` Action runs, THE Reducer SHALL select a dialogue variant for each Intensity (`friendly` and `haunted`) and emit a `said` Engine_Event carrying the dialogue id, `essential`, and `lines: { friendly, haunted }` with nickname placeholders already substituted. Variant selection SHALL try an exact (Mood, Intensity) match, then the first variant of the same Intensity in declaration order with any Mood, then the first variant of the dialogue. Every dialogue SHALL have at least one variant.
7. WHEN an `unlockClue` or `unlockFolklore` Action runs, THE Reducer SHALL add the id to the Spirit's unlocked clue ids or unlocked folklore ids exactly once.
8. FOR ALL valid command sequences, THE Reducer SHALL run both Experience_Fixtures with the same Reducer code and preserve every invariant in Requirements 7, 11, 14 and 15 (two experiences property).
9. WHEN a Vessel sends a valid `interact` with an interaction kind, THE Reducer SHALL record the interaction and evaluate edge Triggers that match the interaction kind and the sending Vessel's Vessel_Role.
10. WHEN the story enters a Story_Node in a different scene and the Active_Vessel's Vessel_Role is outside the new scene's Compatible_Roles, THE Reducer SHALL move the Spirit to the first Compatible_Vessel by Fallback_Order or apply the pause rule of Requirement 15 criterion 2.

### Requirement 11: Puzzles and clues

**User Story:** As a player, I want to submit puzzle answers that the server checks, so that nobody can cheat by reading the answer from the page.

#### Acceptance Criteria

1. WHEN a Vessel sends `submitPuzzle` for a puzzle that is active in the current Story_Node with a correct answer, THE Reducer SHALL mark the puzzle solved, produce the Outcome `puzzleSolved` and run the puzzle's on-solve Actions.
2. WHEN a Vessel sends `submitPuzzle` for an active puzzle with an incorrect answer, THE Reducer SHALL record the attempt and produce the Outcome `puzzleFailed`.
3. THE Reducer SHALL compare puzzle answers by equality of `normalizeAnswer` output for the submission and for each accepted answer. `normalizeAnswer` SHALL apply Unicode NFKC, trim, collapse inner whitespace, lower-case, unify curly and straight quotes, and ignore apostrophes and hyphens. `normalizeAnswer` SHALL NOT strip diacritics and SHALL use no AI. `normalizeAnswer` SHALL be idempotent, and spelling variants that differ only by these rules SHALL compare equal (answer normalization property).
4. IF a Vessel sends `submitPuzzle` for a puzzle that is not active in the current Story_Node or is already solved, THEN THE Reducer SHALL reject the Command with an Engine_Error with code `puzzleNotActive`.
5. WHILE the Session_Phase is not `running`, THE Reducer SHALL reject `interact` and `submitPuzzle` with an Engine_Error with code `invalidPhase`.
6. THE Experience_Schema SHALL give every puzzle a `prompt`, a `role` (the Vessel_Role whose Vessel shows the input), an `interaction` of `text`, `choice` or `dial`, optional `choices` and an optional `hint`, and MAY give a clue an optional `role`, so that a custom Experience is playable from this data alone.

### Requirement 12: Presentation and accessibility preferences

**User Story:** As a participant who is sensitive to scares or motion, I want Friendly mode, reduced motion, captions and sound settings, so that I can play the full story comfortably.

#### Acceptance Criteria

1. WHEN the Host sends `setIntensity` with an Intensity value, THE Reducer SHALL set the Session_Default_Intensity.
2. WHEN a Vessel sends `setPreferences` for itself, THE Reducer SHALL update that Vessel's `intensityOverride`, `reducedMotion`, `captions` and `sound` values.
3. THE `projectForVessel` Projection SHALL include the Vessel's Effective_Intensity and a `suppressFrightEffects` flag that is true when the Effective_Intensity is `friendly`.
4. THE Design_Document SHALL state that clients honour `suppressFrightEffects` by omitting jump scares, harsh audio and aggressive visuals.
5. FOR ALL command sequences that differ only in `setIntensity` and `setPreferences` Commands, THE Reducer SHALL produce the same puzzle results, unlocked clue ids, Spirit id and name, Spirit_Memory, story position and Session_Phase (presentation independence property).
6. THE Experience_Schema SHALL require every dialogue that reveals an Essential_Clue to provide both a `friendly` and a `haunted` variant that each contain the Essential_Clue text.
7. THE Experience_Schema SHALL define no audio-cue type. THE `captions` preference SHALL only control client-side ambient descriptions (for example "[distant knocking]") that the client renders itself, and essential text SHALL always be projected.
8. THE Vessel_View and Host_View SHALL always include the visible text of essential dialogue, active puzzle instructions and discovered clues, and Presentation_Preferences (including `captions`) SHALL only control additional ambient sound descriptions and optional captions, never information needed to complete the Experience (essential text property).

### Requirement 13: Atomic host-directed and story-triggered migration

**User Story:** As a host, I want to move the ghost from the laptop to a phone, so that the room sees the ghost jump between devices.

#### Acceptance Criteria

1. WHEN the Host sends `migrate` with a target Vessel id that is a Compatible_Vessel other than the Active_Vessel, THE Reducer SHALL set the Active_Vessel to the target Vessel in that one accepted Command and emit a `spiritMigrated` Engine_Event with `fromVesselId`, `toVesselId` and the new Revision.
2. IF the `migrate` target Vessel is unknown, disconnected, severed, not a Compatible_Vessel or already the Active_Vessel, THEN THE Reducer SHALL reject the Command with an Engine_Error with code `invalidTarget`.
3. WHILE the Session_Phase is not `running`, THE Reducer SHALL reject `migrate` with an Engine_Error with code `invalidPhase`.
4. WHEN a `migrateToRole` Action runs and a Compatible_Vessel with the named Vessel_Role exists other than the Active_Vessel, THE Reducer SHALL move the Spirit to the first such Vessel by Fallback_Order and emit a `spiritMigrated` Engine_Event.
5. IF a `migrateToRole` Action runs and no Compatible_Vessel with the named Vessel_Role exists, THEN THE Reducer SHALL keep the Active_Vessel unchanged and emit a `migrationSkipped` Engine_Event.
6. FOR ALL valid migrations, THE Reducer SHALL keep the Spirit id, name, Mood, energy, trust, unlocked clue ids, unlocked folklore ids, nickname map and existing Memory_Entries unchanged except for appending one migration Memory_Entry (memory preservation property).
7. WHEN the Reducer accepts a migration, THE Realtime_Gateway SHALL send the new Snapshot to every socket of the Session within 200 milliseconds on a local server.
8. THE Event_Guard SHALL drop an Engine_Event only when its Revision is lower than the client's latest Snapshot Revision, SHALL accept an Engine_Event whose Revision equals that Revision, and SHALL drop an Engine_Event whose `eventId` was already seen.
9. THE Design_Document SHALL state that clients take the ghost's position from the Active_Vessel id of the latest accepted Snapshot, so that a delayed `spiritMigrated` Engine_Event never shows the ghost on an outdated Vessel.
10. THE single active vessel property of Requirement 7 SHALL apply to Session_State only, and overlapping migration animations on several devices SHALL count as presentation, not as a second Active_Vessel.

### Requirement 14: Disconnect detection and grace period

**User Story:** As a host, I want the engine to notice when a phone dies, so that the ghost does not stay trapped on a dead device.

#### Acceptance Criteria

1. WHEN a Vessel's socket disconnects, THE Presence_Tracker SHALL issue a `vesselDisconnected` System_Command for that Vessel that records whether the disconnect was a Deliberate_Disconnect or a Network_Failure.
2. WHEN a Deliberate_Disconnect occurs, THE Presence_Tracker SHALL issue `vesselDisconnected` without waiting for a heartbeat timeout.
3. THE Realtime_Gateway SHALL configure Socket.IO heartbeats so that a Network_Failure is detected as a disconnect within 15 seconds on a server that is not suspended.
4. WHEN the Reducer accepts `vesselDisconnected` for a Vessel that is not the Active_Vessel, THE Reducer SHALL mark the Vessel disconnected and keep the Spirit unchanged.
5. WHEN the Reducer accepts `vesselDisconnected` for the Active_Vessel while the Session_Phase is `running`, THE Reducer SHALL mark the Vessel disconnected, set the Spirit_Lifecycle to `recovering` and emit a `vesselLost` Engine_Event.
6. WHEN the Active_Vessel disconnects while the Session_Phase is `running`, THE Presence_Tracker SHALL start a Grace_Period timer on the Clock for that Vessel.
7. THE Session_Manager SHALL accept a Grace_Period between 1000 and 60000 milliseconds at Session creation and use 3000 milliseconds when no value is given.
8. WHEN a disconnected Vessel that is not a Severed_Vessel reconnects with a valid Reconnect_Credential, THE Presence_Tracker SHALL cancel any Grace_Period timer for that Vessel and issue a `vesselConnected` System_Command.
9. WHEN the Reducer accepts `vesselConnected` for the Vessel that was the Active_Vessel while the Spirit_Lifecycle is `recovering`, THE Reducer SHALL set the Spirit_Lifecycle to `manifested` on the same Vessel and emit a `spiritRecovered` Engine_Event.
10. WHEN a Grace_Period timer expires, THE Presence_Tracker SHALL issue a `graceExpired` System_Command for that Vessel.

### Requirement 15: Spirit recovery and pause when no vessel is available

**User Story:** As a player, I want the ghost to come back on another screen when its device is killed, so that the haunting continues with its memory intact.

#### Acceptance Criteria

1. WHEN the Reducer accepts `graceExpired` while the Spirit_Lifecycle is `recovering` and a Compatible_Vessel exists, THE Reducer SHALL set the Active_Vessel to the first Compatible_Vessel by Fallback_Order, set the Spirit_Lifecycle to `manifested`, produce the Outcome `recovered` and emit a `spiritRecovered` Engine_Event with the lost and new Vessel ids.
2. IF the Reducer accepts `graceExpired` while the Spirit_Lifecycle is `recovering` and no Compatible_Vessel exists, THEN THE Reducer SHALL clear the Active_Vessel, set the Session_Phase to `paused` with Pause_Reason `noCompatibleVessel`, set the Spirit_Lifecycle to `paused`, keep story position, clues, puzzles and Spirit_Memory unchanged, and emit a `sessionPaused` Engine_Event.
3. WHILE the Session_Phase is `paused` with Pause_Reason `noCompatibleVessel`, WHEN the Reducer accepts `vesselConnected`, `assignRole` or `restoreVessel` that makes a Compatible_Vessel available, THE Reducer SHALL set the Active_Vessel to the first Compatible_Vessel by Fallback_Order, set the Session_Phase to `running`, set the Spirit_Lifecycle to `manifested` and emit a `sessionResumed` Engine_Event.
4. IF the Reducer receives a `graceExpired` System_Command that is stale, early, repeated or cancelled (no matching pending recovery for that Vessel, or the Spirit_Lifecycle is not `recovering` for that Vessel), THEN THE Reducer SHALL reject the Command with an Engine_Error with code `invalidPhase` and keep the Session_State and Revision unchanged.
5. FOR ALL command sequences that disconnect the Active_Vessel during the `running` phase and then expire the Grace_Period, THE Reducer SHALL reach either `manifested` on a connected Compatible_Vessel or `paused` with Pause_Reason `noCompatibleVessel` (recover-or-pause property).
6. FOR ALL valid recoveries, THE Reducer SHALL keep the Spirit id, name, unlocked clue ids, unlocked folklore ids, nickname map and existing Memory_Entries unchanged except for appending one recovery Memory_Entry (memory preservation property).

### Requirement 16: Host pause and resume

**User Story:** As a host, I want to pause and resume the haunting, so that I can stop it if someone is scared or the room needs a break.

#### Acceptance Criteria

1. WHEN the Host sends `pause` while the Session_Phase is `running`, THE Reducer SHALL set the Session_Phase to `paused` with Pause_Reason `host`.
2. WHEN the Host sends `resume` while the Session_Phase is `paused` with Pause_Reason `host` and the Active_Vessel is connected, THE Reducer SHALL set the Session_Phase to `running`.
3. IF the Host sends `resume` while the Session_Phase is `paused` with Pause_Reason `host` and the Active_Vessel is disconnected, severed or absent, THEN THE Reducer SHALL apply the recovery rule of Requirement 15 criterion 1 or set Pause_Reason to `noCompatibleVessel`.
4. WHILE the Session_Phase is `paused` with Pause_Reason `host`, THE Reducer SHALL record `vesselConnected` and `vesselDisconnected` presence changes and keep the Session_Phase `paused`.

### Requirement 17: Revisions and snapshots

**User Story:** As a frontend developer, I want every change delivered as a full snapshot with a revision number, so that every screen shows the same state without merge bugs.

#### Acceptance Criteria

1. WHEN the Reducer accepts a Command, THE Command_Queue SHALL store the new Session_State with the Revision increased by exactly 1.
2. FOR ALL command sequences, THE Session Revision SHALL never decrease (monotonic revision property).
3. FOR ALL rejected Commands, THE Command_Queue SHALL keep the Session_State and Revision unchanged and send no Snapshot (rejection safety property).
4. WHEN the Command_Queue stores a new Session_State, THE Realtime_Gateway SHALL send each socket of that Session one Snapshot built with the Projection for that socket's Actor, carrying the new Revision and the Engine_Events of that Command.
5. WHEN the Command_Queue rejects a Command from a client, THE Realtime_Gateway SHALL reply to the sending socket only with the Engine_Error and the `commandId`.
6. WHEN the Command_Queue accepts a Command from a client, THE Realtime_Gateway SHALL reply to the sending socket with an acknowledgement carrying the `commandId` and the new Revision.
7. THE Session_State SHALL keep the 50 most recent Engine_Events in the Event_Log.
8. FOR ALL Session_States, serializing a Host_View or Vessel_View Snapshot to JSON and parsing the JSON with the matching Snapshot schema SHALL produce an equal Snapshot (snapshot round-trip property).

### Requirement 18: Stale updates and reconnect synchronization

**User Story:** As a participant whose phone refreshes, I want my screen to catch up to the current story, so that an old update never rolls my screen back.

#### Acceptance Criteria

1. THE Snapshot_Guard SHALL accept the first Snapshot when the client has no current Revision (null), even at Revision 0, and SHALL otherwise accept an incoming Snapshot only when the incoming Revision is greater than the client's current Revision for the same Session id. A client SHALL reset its tracked Revision to null when it creates, joins or rejoins a different Session id or leaves the Session.
2. FOR ALL orderings of a set of delivered Snapshots, applying the Snapshot_Guard SHALL leave the client holding the Snapshot with the highest Revision (stale snapshot property).
3. WHEN a client rejoins with a valid Session id and a Reconnect_Credential of a Vessel that is not a Severed_Vessel, THE Realtime_Gateway SHALL bind the socket to the existing `vesselId` and send the latest Vessel_View Snapshot to that socket.
4. WHEN a Vessel rejoins on a new socket while an older socket for the same Vessel is still connected, THE Realtime_Gateway SHALL disconnect the older socket and keep the new socket as the Vessel's connection.
5. THE Realtime_Gateway SHALL accept Snapshots only from the server, and THE Soul_Engine SHALL provide no Command that sets authoritative Session_State from client data.
6. IF a client rejoins with a Session id that no longer exists or a Reconnect_Credential that does not match, THEN THE Realtime_Gateway SHALL reply with an Engine_Error with code `notAuthorized`.
7. THE Command_Queue SHALL stamp every Engine_Event with `eventId` equal to `${sessionId}:${revision}:${index}`, the `revision` of its Command and its zero-based `index`, and THE Realtime_Gateway SHALL emit the Snapshot at Revision R before the Engine_Events at Revision R.
8. THE Event_Guard SHALL keep a bounded set of seen `eventId` values, and SHALL hold an Engine_Event whose Revision is greater than the client's latest Snapshot Revision until its Snapshot arrives. A held Engine_Event SHALL only drive presentation and SHALL NOT change authoritative state. The ghost location SHALL always come from the latest accepted Snapshot (event guard property).

### Requirement 19: Duplicate and simultaneous commands

**User Story:** As a host on a flaky phone network, I want retried or simultaneous taps to be safe, so that the ghost never ends up in two places or a puzzle is counted twice.

#### Acceptance Criteria

1. THE Command_Queue SHALL apply the Commands of one Session one at a time in arrival order.
2. WHEN the Command_Queue receives a Command whose `commandId` matches one of the last 500 accepted `commandId` values of that Session, THE Command_Queue SHALL skip the Reducer, keep the Session_State unchanged and acknowledge with the Revision recorded for the original Command.
3. FOR ALL command sequences, delivering any Command a second time with the same `commandId` SHALL produce the same Session_State as delivering the Command once (duplicate idempotency property).
4. FOR ALL interleavings of Commands from several Vessels and the Host, the Session_State after every accepted Command SHALL satisfy the single active vessel property and the monotonic revision property.
5. THE Client_Command_Schema SHALL require a `commandId` that is an opaque string of 8 to 64 characters matching `/^[A-Za-z0-9_-]+$/` on every client Command, without requiring a UUID format. `shared/` and the Local_Fallback Ctx SHALL NOT depend on `crypto.randomUUID`, while server secrets still use Node `crypto.randomBytes`.

### Requirement 20: Input validation and error handling

**User Story:** As a host running a public link, I want bad or malicious messages to be refused safely, so that nobody can crash or corrupt the haunting.

#### Acceptance Criteria

1. WHEN the Realtime_Gateway receives a socket payload, THE Realtime_Gateway SHALL validate the payload with the matching Zod schema before the payload reaches the Command_Queue.
2. IF a socket payload fails Zod validation, THEN THE Realtime_Gateway SHALL reply with an Engine_Error with code `invalidCommand` and keep the Session_State unchanged.
3. IF a socket payload is larger than 16 kilobytes, THEN THE Realtime_Gateway SHALL reject the payload with an Engine_Error with code `payloadTooLarge`.
4. IF an inline Experience document is larger than 256 kilobytes, THEN THE Session_Manager SHALL reject the document with an Engine_Error with code `payloadTooLarge`.
5. IF a handler in the Realtime_Gateway throws an unexpected exception, THEN THE Realtime_Gateway SHALL reply with an Engine_Error with code `internal`, keep the Session_State unchanged and keep the server process running.
6. THE Engine_Error code SHALL be one value of a closed Zod enum defined in `shared/protocol`.
7. THE Soul_Engine SHALL treat every Experience string as plain data and SHALL contain no `eval`, `Function` constructor or dynamic code execution.

### Requirement 21: Session isolation

**User Story:** As a host at a school event with several groups, I want each group's haunting to be separate, so that one group's actions never affect another group.

#### Acceptance Criteria

1. THE Session_Manager SHALL store each Session_State as a separate value with no mutable object shared between Sessions.
2. THE Realtime_Gateway SHALL send each Snapshot only to sockets in the Socket.IO room of the Snapshot's Session.
3. IF a socket authenticated for one Session sends a Command naming a different Session id, THEN THE Realtime_Gateway SHALL reject the Command with an Engine_Error with code `notAuthorized`.
4. FOR ALL pairs of Sessions and command sequences, applying Commands to one Session SHALL leave the other Session's Session_State and Revision unchanged (session isolation property).

### Requirement 22: Session expiry and cleanup

**User Story:** As the operator of a free-tier server, I want old sessions removed automatically, so that memory stays small and stale links stop working.

#### Acceptance Criteria

1. WHEN a Session has received no accepted Command and has had no connected socket for the configured idle time (default 30 minutes), THE Session_Manager SHALL delete the Session.
2. WHEN a Session reaches the configured maximum lifetime (default 6 hours), THE Session_Manager SHALL delete the Session.
3. WHEN the Session_Manager deletes a Session, THE Session_Manager SHALL cancel every Grace_Period timer of that Session, send a `sessionExpired` notice to the Session's sockets and disconnect those sockets.
4. THE Session_Manager SHALL run the expiry check on the injected Clock at least once every 60 seconds.
5. WHEN the server process restarts, THE Soul_Engine SHALL hold no earlier Sessions, and THE Realtime_Gateway SHALL answer later requests for those Sessions with an Engine_Error with code `notAuthorized`.

### Requirement 23: Server integration

**User Story:** As the owner of the Express shell, I want the realtime layer to plug in with one call, so that the two codebases stay separate.

#### Acceptance Criteria

1. THE Realtime_Gateway SHALL export `attachRealtime(httpServer)` from `server/src/sockets/index.ts`.
2. WHEN `attachRealtime(httpServer)` is called, THE Realtime_Gateway SHALL attach a Socket.IO server to the given HTTP server and start the Session_Manager expiry check.
3. Kiro alone SHALL implement `attachRealtime`, and THE Soul_Engine implementation SHALL change only the marked `attachRealtime` "KIRO HOOK-IN POINT" line in `server/src/index.ts` and no other Claude-owned file. The user has approved this line change.
4. THE Realtime_Gateway SHALL return a handle with a `close()` function that stops timers, disconnects sockets and closes the Socket.IO server, so that tests can tear down cleanly.

### Requirement 24: Test coverage

**User Story:** As the team, I want the invariants proven by tests that actually run, so that the demo does not break in front of judges.

#### Acceptance Criteria

1. THE Test_Suite SHALL include a named fast-check property for each property named in Requirements 2, 7, 8, 10, 11, 12, 13, 15, 17, 18, 19, 21, 26 and 28, with an explicit `numRuns` value.
2. THE Test_Suite SHALL place shared fast-check arbitraries for Commands, role-valid command sequences and Experience_Fixtures in one helper file.
3. THE Test_Suite SHALL include integration tests that use real Socket.IO clients against a server on an ephemeral port for: two or more clients joining one Session, migration between clients, a real client disconnect, recovery to another Vessel, pause when no Compatible_Vessel exists, reconnection with a Reconnect_Credential, `severVessel` followed by a rejected rejoin, `restoreVessel` followed by a successful rejoin, simultaneous Commands, duplicate Commands, unauthorized Commands, System_Commands sent by a client, session isolation, memory preservation and monotonic Revisions.
4. THE Test_Suite SHALL drive Grace_Period and expiry timers through the injected Clock.
5. WHEN an integration test finishes, THE Test_Suite SHALL close every client socket, the Socket.IO server and the HTTP server.
6. THE Test_Suite SHALL complete `npm test` from the repository root in under 30 seconds on a developer laptop.
7. THE Test_Suite SHALL include tests showing that a Participant cannot send Admin_Commands, that malformed and oversized payloads are rejected with no state change, that an unknown Session id and a wrong token produce the same Engine_Error, and that the live Session maximum is enforced with a configured value.

### Requirement 25: Design handoff contract

**User Story:** As the frontend developer (Claude), I want the design document to spell out the exact contract, so that I can wire the existing UI without guessing.

#### Acceptance Criteria

1. THE Design_Document SHALL list the exact TypeScript types and Zod schemas for Session_State, Spirit, Vessel, Experience, Host_View, Vessel_View, Snapshot, every Command, every Engine_Event and Engine_Error.
2. THE Design_Document SHALL list every Socket.IO event name with its direction, payload schema and acknowledgement shape.
3. THE Design_Document SHALL include the Role_Table that maps every Command type to its allowed Actors.
4. THE Design_Document SHALL describe the connection workflow for create, host-attach, join, rejoin after refresh, sever, restore, and cold-start reconnect.
5. THE Design_Document SHALL include short frontend integration examples for connecting a Vessel, sending a Command with a `commandId`, applying the Snapshot_Guard to Snapshots and Engine_Events, reading `suppressFrightEffects`, and running the Reducer in Local_Fallback.
6. THE Design_Document SHALL state the deterministic Grace_Period rule applied after `severVessel`.
7. THE Design_Document SHALL include a Correctness Properties section that names each property test from Requirement 24.

### Requirement 26: Experience validation gate

**User Story:** As a host loading a custom experience, I want unsafe or broken experience files refused before the session starts, so that the engine only runs well-formed story data.

#### Acceptance Criteria

1. THE Validation_Gate SHALL be one exported function `validateExperience(input)` that returns either a valid Experience or a list of issues with paths, so that the Haunt Compiler can extend or replace the function without changing the Reducer.
2. THE Validation_Gate SHALL reject an Experience that fails Experience_Schema validation.
3. THE Validation_Gate SHALL reject an Experience that contains a Story_Node, Trigger or Action type outside the allow-listed types.
4. THE Validation_Gate SHALL reject an Experience in which any referenced scene, Story_Node, clue, puzzle or folklore id does not exist.
5. THE Validation_Gate SHALL reject an Experience whose start scene or start Story_Node does not exist.
6. THE Validation_Gate SHALL reject an Experience that contains duplicate ids within one id category or an edge whose target Story_Node does not exist.
7. THE Validation_Gate SHALL reject an Experience that names a Vessel_Role outside `portrait`, `detector` and `radio`.
8. THE Validation_Gate SHALL reject an Experience that contains a scene with an empty Compatible_Roles list.
9. WHEN a scene lists exactly one Compatible_Role, THE Validation_Gate SHALL return a warning recommending more than one Compatible_Role and accept the Experience.
10. THE Validation_Gate SHALL treat the Experience as data only and execute no code contained in the Experience.
11. FOR ALL built-in Experiences and Experience_Fixtures, THE Validation_Gate SHALL accept the Experience (built-in validity property).
12. THE Experience_Schema SHALL require a `title` of 1 to 80 characters and SHALL allow an optional `synopsis` of at most 300 characters. Built-in Experience files in `content/` (owned by Claude Code) therefore need a `title`.

### Requirement 27: Severing and restoring a vessel

**User Story:** As a host, I want to kill a device for real during the demo and bring it back later, so that the audience sees genuine recovery and not an animation.

#### Acceptance Criteria

1. WHEN the Host sends `severVessel` with a registered Vessel id, THE Reducer SHALL mark the Vessel as a Severed_Vessel and emit a `vesselSevered` Engine_Event.
2. WHEN the Reducer accepts `severVessel`, THE Realtime_Gateway SHALL send that Vessel's socket a `vesselSevered` notice and disconnect that socket from the server side.
3. WHEN a severed socket disconnects, THE Presence_Tracker SHALL treat the event as a Deliberate_Disconnect and run the disconnect and recovery path of Requirements 14 and 15.
4. IF a client rejoins with the Reconnect_Credential of a Severed_Vessel, THEN THE Realtime_Gateway SHALL reject the rejoin with an Engine_Error with code `vesselSevered`.
5. WHEN the Host sends `restoreVessel` with the id of a Severed_Vessel, THE Reducer SHALL clear the severed flag and emit a `vesselRestored` Engine_Event.
6. WHEN a restored Vessel rejoins with its Reconnect_Credential, THE Realtime_Gateway SHALL bind the socket to the same `vesselId` as in Requirement 18 criterion 3.
7. IF `severVessel` names an unknown or already severed Vessel, or `restoreVessel` names an unknown or non-severed Vessel, THEN THE Reducer SHALL reject the Command with an Engine_Error with code `invalidTarget`.
8. THE Presence_Tracker SHALL apply one fixed Grace_Period rule to a severed Active_Vessel, as stated in the Design_Document.

### Requirement 28: Authorized snapshot projections

**User Story:** As a player, I want my screen to receive only what my role may see, so that nobody can read answers, secrets or other people's credentials from the network.

#### Acceptance Criteria

1. THE `projectForHost` and `projectForVessel` Projections SHALL be pure functions in `shared/` that take a Session_State (and, for `projectForVessel`, a Vessel id) and return a Host_View or Vessel_View.
2. THE Realtime_Gateway SHALL send clients only Projection output and never the Session_State itself.
3. THE Vessel_View SHALL exclude accepted puzzle answers, undiscovered clue content, the Host_Credential, the Join_Token, every Reconnect_Credential and all other Server_Only_Data.
4. THE Host_View SHALL exclude accepted puzzle answers, the Host_Credential, every Reconnect_Credential and all other Server_Only_Data.
5. THE Host_View and every Vessel_View built from one Session_State SHALL carry the same Revision.
6. FOR ALL Session_States and Vessel ids, the Host_View and Vessel_View SHALL contain no puzzle answer field and no credential field other than the Join_Token in the Host_View (projection privacy property).
7. THE Host_View and Vessel_View SHALL include `experienceId`, `title`, optional `synopsis`, `lastSaid` (`{ dialogueId, revision, lines, essential }` or null, holding only lines already spoken and never future dialogue) and `activePuzzles` (id, prompt, role, interaction, optional choices, optional hint, status `available` or `solved`) with `solvedPuzzleIds`, and SHALL NOT include puzzle answers or puzzles not yet released.
8. THE Host_View SHALL include `missingRoles`, listing each Vessel_Role that the current Story_Node needs for an available puzzle or an interaction Trigger and that no connected, non-severed Vessel holds, with the puzzle or interaction that needs it. THE Reducer SHALL keep its behaviour unchanged: such a step waits, or is answerable by the puzzle rule of the design, until a Vessel with that Vessel_Role connects or the Host uses `assignRole`. THE Vessel_View SHALL NOT include `missingRoles`.
