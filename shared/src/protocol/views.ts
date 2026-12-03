import { z } from "zod";
import { IdSchema } from "../schema/ids.ts";
import { IntensitySchema, PresentationPreferencesSchema } from "../schema/preferences.ts";
import { LastSaidSchema, PauseReasonSchema, SessionPhaseSchema } from "../schema/sessionState.ts";
import { SpiritStateSchema } from "../schema/spirit.ts";
import { VesselRoleSchema } from "../schema/vessel.ts";
import { DomainEventSchema } from "./events.ts";

export const PublicVesselSchema = z.object({
  vesselId: IdSchema,
  role: VesselRoleSchema.nullable(),
  virtual: z.boolean(),
  connected: z.boolean(),
  severed: z.boolean(),
});

// A clue as seen by a client. `body` is null while undiscovered; once discovered it is always present.
export const ClueViewSchema = z.object({
  id: IdSchema,
  role: VesselRoleSchema.optional(), // absent = shown on every vessel
  essential: z.boolean(),
  title: z.string(),
  body: z.string().nullable(),
});

// Latest dialogue line resolved to text. Essential lines are always present.
export const DialogueViewSchema = z.object({
  dialogueId: IdSchema,
  variantId: IdSchema,
  text: z.string(),
  essential: z.boolean(),
});

// Only a line already spoken; no future dialogue is ever projected.
export const LastSaidViewSchema = LastSaidSchema;

// Puzzle player data. Never answers, never unreleased puzzles.
export const ActivePuzzleViewSchema = z.object({
  id: IdSchema,
  prompt: z.string(),
  role: VesselRoleSchema,
  interaction: z.enum(["text", "choice", "dial"]),
  choices: z.array(z.string()).optional(),
  hint: z.string().optional(),
  status: z.enum(["available", "solved"]),
});

/**
 * Host-only. A role the current node needs and no connected, non-severed vessel holds.
 * - `sceneRole`: the scene's compatibleRoles when NO vessel can serve it (the session pauses or cannot start);
 *   one entry per compatible role.
 * - `puzzle`: an available, unsolved puzzle whose role is unheld AND that the puzzle fallback rule cannot
 *   rescue (no connected, non-severed vessel holds any of the scene's compatibleRoles). `refId` is the puzzle
 *   id, `label` its prompt (already in `activePuzzles`). Never an answer.
 * - `interaction`: an interaction edge at the node names this role and nobody holds it. There is no fallback:
 *   the step waits until a vessel with the role connects or the host uses `assignRole`. Deliberately has no
 *   `refId`/`label` (the interaction kind and target node would hint at undiscovered story); one entry per role.
 * Clients must ignore unknown fields. Never present in the VesselView.
 */
export const MissingRoleSchema = z.object({
  role: VesselRoleSchema,
  reason: z.enum(["sceneRole", "puzzle", "interaction"]),
  refId: IdSchema.optional(),
  label: z.string().optional(),
});

const viewMeta = {
  experienceId: IdSchema,
  title: z.string(),
  synopsis: z.string().optional(),
};

export const SpiritViewSchema = SpiritStateSchema.pick({
  id: true,
  name: true,
  lifecycle: true,
  mood: true,
  energy: true,
  trust: true,
  memory: true,
  unlockedFolkloreIds: true,
  currentSceneId: true,
  currentNodeId: true,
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
  latestDialogue: DialogueViewSchema.nullable(),
  lastSaid: LastSaidViewSchema.nullable(),
  activePuzzles: z.array(ActivePuzzleViewSchema),
  solvedPuzzleIds: z.array(IdSchema),
  vessels: z.array(PublicVesselSchema),
  eventLog: z.array(DomainEventSchema),
  missingRoles: z.array(MissingRoleSchema), // host only; empty when nothing blocks
  joinToken: z.string(), // host only
});

export const VesselViewSchema = z.object({
  sessionId: IdSchema,
  ...viewMeta,
  revision: z.number().int(),
  phase: SessionPhaseSchema,
  pauseReason: PauseReasonSchema.nullable(),
  spirit: SpiritViewSchema,
  clues: z.array(ClueViewSchema),
  latestDialogue: DialogueViewSchema.nullable(),
  lastSaid: LastSaidViewSchema.nullable(),
  activePuzzles: z.array(ActivePuzzleViewSchema),
  solvedPuzzleIds: z.array(IdSchema),
  vessels: z.array(PublicVesselSchema),
  selfVesselId: IdSchema,
  role: VesselRoleSchema.nullable(),
  preferences: PresentationPreferencesSchema,
  effectiveIntensity: IntensitySchema,
  suppressFrightEffects: z.boolean(),
});

export const SnapshotSchema = z.discriminatedUnion("for", [
  z.object({ for: z.literal("host"), view: HostViewSchema }),
  z.object({ for: z.literal("vessel"), view: VesselViewSchema }),
]);

export type PublicVessel = z.infer<typeof PublicVesselSchema>;
export type MissingRole = z.infer<typeof MissingRoleSchema>;
export type ClueView = z.infer<typeof ClueViewSchema>;
export type DialogueView = z.infer<typeof DialogueViewSchema>;
export type LastSaidView = z.infer<typeof LastSaidViewSchema>;
export type ActivePuzzleView = z.infer<typeof ActivePuzzleViewSchema>;
export type SpiritView = z.infer<typeof SpiritViewSchema>;
export type HostView = z.infer<typeof HostViewSchema>;
export type VesselView = z.infer<typeof VesselViewSchema>;
export type Snapshot = z.infer<typeof SnapshotSchema>;

/**
 * Pure. True if the incoming snapshot revision should replace the client's current one.
 * `null` means no current session state: the first snapshot is always accepted, even at revision 0.
 * Afterwards only strictly greater revisions are accepted.
 */
export function snapshotGuard(currentRevision: number | null, incoming: number | { revision: number }): boolean {
  const incomingRevision = typeof incoming === "number" ? incoming : incoming.revision;
  return currentRevision === null || incomingRevision > currentRevision;
}

export type EventDecision = "apply" | "hold" | "drop";

/**
 * Pure. The server emits snapshot(R) then the events of revision R.
 * - "drop":  eventId already seen, or revision < latest snapshot revision (stale).
 * - "hold":  no snapshot yet, or revision > latest (arrived before its snapshot).
 * - "apply": revision equals the latest snapshot revision.
 * The caller records the eventId; held events never change authoritative state.
 */
export function eventGuard(
  latestSnapshotRevision: number | null,
  event: { readonly eventId: string; readonly revision: number },
  seen: ReadonlySet<string>,
): EventDecision {
  if (seen.has(event.eventId)) return "drop";
  if (latestSnapshotRevision === null || event.revision > latestSnapshotRevision) return "hold";
  return event.revision < latestSnapshotRevision ? "drop" : "apply";
}
