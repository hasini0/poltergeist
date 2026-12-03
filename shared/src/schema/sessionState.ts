import { z } from "zod";
import { DomainEventSchema, PauseReasonSchema } from "../protocol/events.ts";
import { ExperienceSchema } from "./experience.ts";
import { IdSchema } from "./ids.ts";
import { IntensitySchema } from "./preferences.ts";
import { SpiritStateSchema } from "./spirit.ts";
import { VesselSchema } from "./vessel.ts";

// PauseReasonSchema is defined in protocol/events.ts (events reference it); re-exported here.
export { PauseReasonSchema };

export const SessionPhaseSchema = z.enum(["lobby", "running", "paused", "ended"]);

// Only a line already spoken. Stored in state and projected as view.lastSaid.
export const LastSaidSchema = z.object({
  dialogueId: IdSchema,
  revision: z.number().int().nonnegative(),
  lines: z.object({ friendly: z.string(), haunted: z.string() }),
  essential: z.boolean(),
});

// Recovery in progress after the active vessel was lost. The reducer never sets timers: the
// server reads `graceDeadline` (ctx.now + graceMs at loss time) and issues `graceExpired`.
export const PendingRecoverySchema = z.object({
  vesselId: IdSchema, // the lost active vessel
  graceDeadline: z.number().int(),
});

// Internal, server-only. Holds puzzle answers and secret clue bodies; never sent to a client.
export const SessionStateSchema = z.object({
  sessionId: IdSchema,
  experience: ExperienceSchema,
  phase: SessionPhaseSchema,
  pauseReason: PauseReasonSchema.nullable(),
  spirit: SpiritStateSchema,
  vessels: z.array(VesselSchema),
  solvedPuzzleIds: z.array(IdSchema),
  graceMs: z.number().int().min(1000).max(60000),
  lastSaid: LastSaidSchema.nullable(),
  pendingRecovery: PendingRecoverySchema.nullable(),
  sessionDefaultIntensity: IntensitySchema,
  eventLog: z.array(DomainEventSchema).max(50),
  revision: z.number().int().nonnegative(),
  nextSeq: z.number().int().nonnegative(),
});

export type SessionPhase = z.infer<typeof SessionPhaseSchema>;
export type PendingRecovery = z.infer<typeof PendingRecoverySchema>;
export type LastSaid = z.infer<typeof LastSaidSchema>;
export type SessionState = z.infer<typeof SessionStateSchema>;
