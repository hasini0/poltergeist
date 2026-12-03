// OWNED BY KIRO. Schemas, protocol and the Soul Engine reducer live here.
// Claude Code must not add types or contracts to this package.

// Primitives
export { CommandIdSchema, IdSchema } from "./schema/ids.ts";
export type { CommandId, Id } from "./schema/ids.ts";

// Preferences
export {
  IntensityOverrideSchema,
  IntensitySchema,
  PresentationPreferencesSchema,
} from "./schema/preferences.ts";
export type {
  Intensity,
  IntensityOverride,
  PresentationPreferences,
} from "./schema/preferences.ts";

// Vessel
export { VesselRoleSchema, VesselSchema } from "./schema/vessel.ts";
export type { Vessel, VesselRole } from "./schema/vessel.ts";

// Spirit
export {
  MemoryEntrySchema,
  MoodSchema,
  OutcomeSchema,
  SpiritLifecycleSchema,
  SpiritMemorySchema,
  SpiritStateSchema,
} from "./schema/spirit.ts";
export type {
  MemoryEntry,
  Mood,
  Outcome,
  SpiritLifecycle,
  SpiritMemory,
  SpiritState,
} from "./schema/spirit.ts";

// Experience
export {
  ActionSchema,
  ClueSchema,
  DialogueSchema,
  DialogueVariantSchema,
  EdgeSchema,
  ExperienceSchema,
  FolkloreSchema,
  PuzzleSchema,
  SceneSchema,
  StoryNodeSchema,
  TriggerSchema,
} from "./schema/experience.ts";
export type {
  Action,
  Clue,
  Dialogue,
  DialogueVariant,
  Edge,
  Experience,
  Folklore,
  Puzzle,
  Scene,
  StoryNode,
  Trigger,
} from "./schema/experience.ts";

// SessionState (server-only; exported for the engine and server)
export {
  LastSaidSchema,
  PendingRecoverySchema,
  PauseReasonSchema,
  SessionPhaseSchema,
  SessionStateSchema,
} from "./schema/sessionState.ts";
export type { LastSaid, PendingRecovery, SessionPhase, SessionState } from "./schema/sessionState.ts";

// Errors
export { EngineErrorCodeSchema, EngineErrorSchema } from "./protocol/errors.ts";
export type { EngineError, EngineErrorCode } from "./protocol/errors.ts";

// Nickname
export {
  NICKNAME_MAX_LENGTH,
  NicknameSchema,
  nicknameValidator,
  validateNickname,
} from "./engine/nickname.ts";
export type { NicknameValidationResult, NicknameValidatorOptions } from "./engine/nickname.ts";

// Commands
export { ClientCommandSchema, roleTable, SystemCommandSchema } from "./protocol/commands.ts";
export type {
  Actor,
  ActorKind,
  ClientCommand,
  Command,
  CommandType,
  SystemCommand,
} from "./protocol/commands.ts";

// Events
export { DomainEventSchema } from "./protocol/events.ts";
export type { DomainEvent, PauseReason } from "./protocol/events.ts";

// Views, snapshot and event guards
export {
  ActivePuzzleViewSchema,
  ClueViewSchema,
  DialogueViewSchema,
  eventGuard,
  HostViewSchema,
  LastSaidViewSchema,
  MissingRoleSchema,
  PublicVesselSchema,
  SnapshotSchema,
  snapshotGuard,
  SpiritViewSchema,
  VesselViewSchema,
} from "./protocol/views.ts";
export type {
  ActivePuzzleView,
  ClueView,
  DialogueView,
  EventDecision,
  HostView,
  LastSaidView,
  MissingRole,
  PublicVessel,
  Snapshot,
  SpiritView,
  VesselView,
} from "./protocol/views.ts";

// Socket.IO contract
export {
  AttachAckSchema,
  CommandAckSchema,
  CreateAckSchema,
  CreatePayloadSchema,
  HostAttachPayloadSchema,
  JoinAckSchema,
  JoinPayloadSchema,
  RejoinPayloadSchema,
  SessionExpiredPayloadSchema,
  VesselSeveredPayloadSchema,
} from "./protocol/socket.ts";
export type {
  AttachAck,
  ClientToServerEvents,
  CommandAck,
  CreateAck,
  CreatePayload,
  HostAttachPayload,
  JoinAck,
  JoinPayload,
  RejoinPayload,
  ServerToClientEvents,
  SessionExpiredPayload,
  VesselSeveredPayload,
} from "./protocol/socket.ts";
// Engine helpers
export type { Ctx, ReduceResult } from "./engine/ctx.ts";
export { applyMoodTable, clamp100, moodTable, MOODS, OUTCOMES } from "./engine/moodTable.ts";
export type { MoodStep, MoodTableEntry } from "./engine/moodTable.ts";
export {
  addDiscoveredClue,
  appendMemoryEntry,
  emptyMemory,
  MEMORY_MAX_ENTRIES,
  setNicknameInMemory,
} from "./engine/memory.ts";
export {
  DEFAULT_NICKNAME,
  effectiveIntensity,
  resolveDialogue,
  selectVariant,
  substituteTemplate,
} from "./engine/dialogue.ts";
export type { ResolvedDialogue } from "./engine/dialogue.ts";
export {
  compatibleRolesOfScene,
  fallbackOrder,
  isCompatible,
  pickFallbackVessel,
} from "./engine/recovery.ts";
export { normalizeAnswer } from "./engine/answer.ts";
export {
  createSessionState,
  DEFAULT_GRACE_MS,
  INITIAL_ENERGY,
  INITIAL_TRUST,
} from "./engine/createSessionState.ts";
export type { CreateSessionOpts } from "./engine/createSessionState.ts";
export { reduce } from "./engine/reduce.ts";
export {
  DEFAULT_VESSEL_PREFERENCES,
  MAX_VESSELS_PER_SESSION,
  registerVessel,
} from "./engine/registerVessel.ts";
export type { RegisterVesselResult } from "./engine/registerVessel.ts";
export { projectForHost, projectForVessel } from "./engine/projections.ts";
export { MAX_AUTO_STEPS } from "./engine/story.ts";
export { EVENT_LOG_MAX, stampEvents } from "./engine/stampEvents.ts";
export type { UnstampedEvent } from "./engine/stampEvents.ts";
export { MAX_EXPERIENCE_BYTES, validateExperience } from "./engine/validateExperience.ts";
export type { ValidationIssue, ValidationResult } from "./engine/validateExperience.ts";
