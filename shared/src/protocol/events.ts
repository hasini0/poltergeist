import { z } from "zod";
import { IdSchema } from "../schema/ids.ts";
import { MoodSchema } from "../schema/spirit.ts";
import { VesselRoleSchema } from "../schema/vessel.ts";

// Defined here (not in schema/sessionState.ts) because events reference it and SessionState
// references DomainEventSchema; sessionState.ts re-uses this export to avoid an import cycle.
export const PauseReasonSchema = z.enum(["host", "noCompatibleVessel"]);

// Every event carries the same envelope. `eventId` is `${sessionId}:${revision}:${index}`,
// where `index` is the event's 0-based position in the accepted command's event list.
// The Command_Queue stamps `eventId` (the reducer has no sessionId).
const envelope = {
  eventId: z.string().min(1),
  revision: z.number().int().nonnegative(),
  index: z.number().int().nonnegative(),
};

export const DomainEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("sessionStarted"), ...envelope }),
  z.object({
    type: z.literal("spiritMigrated"),
    ...envelope,
    fromVesselId: IdSchema.nullable(),
    toVesselId: IdSchema,
  }),
  z.object({ type: z.literal("migrationSkipped"), ...envelope, role: VesselRoleSchema }),
  z.object({ type: z.literal("vesselLost"), ...envelope, vesselId: IdSchema }),
  z.object({
    type: z.literal("spiritRecovered"),
    ...envelope,
    fromVesselId: IdSchema.nullable(),
    toVesselId: IdSchema,
  }),
  z.object({ type: z.literal("sessionPaused"), ...envelope, reason: PauseReasonSchema }),
  z.object({ type: z.literal("sessionResumed"), ...envelope }),
  z.object({ type: z.literal("clueDiscovered"), ...envelope, clueId: IdSchema }),
  z.object({ type: z.literal("folkloreUnlocked"), ...envelope, folkloreId: IdSchema }),
  z.object({ type: z.literal("puzzleSolved"), ...envelope, puzzleId: IdSchema }),
  z.object({ type: z.literal("puzzleFailed"), ...envelope, puzzleId: IdSchema }),
  z.object({ type: z.literal("moodChanged"), ...envelope, mood: MoodSchema }),
  z.object({
    type: z.literal("said"),
    ...envelope,
    dialogueId: IdSchema,
    // Both intensities resolved, {{nickname}}-substituted, plain text.
    lines: z.object({ friendly: z.string(), haunted: z.string() }),
    essential: z.boolean(),
  }),
  z.object({ type: z.literal("vesselSevered"), ...envelope, vesselId: IdSchema }),
  z.object({ type: z.literal("vesselRestored"), ...envelope, vesselId: IdSchema }),
  z.object({ type: z.literal("experienceEnded"), ...envelope }),
]);

export type PauseReason = z.infer<typeof PauseReasonSchema>;
export type DomainEvent = z.infer<typeof DomainEventSchema>;
