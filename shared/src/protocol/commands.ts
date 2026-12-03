import { z } from "zod";
import { NicknameSchema } from "../engine/nickname.ts";
import { CommandIdSchema, IdSchema } from "../schema/ids.ts";
import { IntensitySchema, PresentationPreferencesSchema } from "../schema/preferences.ts";
import { VesselRoleSchema } from "../schema/vessel.ts";

export const ClientCommandSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("setNickname"), commandId: CommandIdSchema, nickname: NicknameSchema }),
  z.object({ type: z.literal("start"), commandId: CommandIdSchema }),
  z.object({ type: z.literal("pause"), commandId: CommandIdSchema }),
  z.object({ type: z.literal("resume"), commandId: CommandIdSchema }),
  z.object({ type: z.literal("reset"), commandId: CommandIdSchema }),
  z.object({ type: z.literal("interact"), commandId: CommandIdSchema, kind: z.string().max(64) }),
  z.object({
    type: z.literal("submitPuzzle"),
    commandId: CommandIdSchema,
    puzzleId: IdSchema,
    answer: z.string().max(200),
  }),
  z.object({ type: z.literal("migrate"), commandId: CommandIdSchema, targetVesselId: IdSchema }),
  z.object({
    type: z.literal("assignRole"),
    commandId: CommandIdSchema,
    vesselId: IdSchema,
    role: VesselRoleSchema,
  }),
  z.object({ type: z.literal("setIntensity"), commandId: CommandIdSchema, intensity: IntensitySchema }),
  z.object({
    type: z.literal("setPreferences"),
    commandId: CommandIdSchema,
    preferences: PresentationPreferencesSchema.partial(),
  }),
  z.object({ type: z.literal("severVessel"), commandId: CommandIdSchema, vesselId: IdSchema }),
  z.object({ type: z.literal("restoreVessel"), commandId: CommandIdSchema, vesselId: IdSchema }),
]);

// Issued ONLY by the server. Excluded from ClientCommandSchema, so a client that sends one
// fails validation with code "invalidCommand".
export const SystemCommandSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("vesselConnected"), commandId: CommandIdSchema, vesselId: IdSchema }),
  z.object({
    type: z.literal("vesselDisconnected"),
    commandId: CommandIdSchema,
    vesselId: IdSchema,
    cause: z.enum(["deliberate", "network"]),
  }),
  z.object({ type: z.literal("graceExpired"), commandId: CommandIdSchema, vesselId: IdSchema }),
]);

export type ClientCommand = z.infer<typeof ClientCommandSchema>;
export type SystemCommand = z.infer<typeof SystemCommandSchema>;
export type Command = ClientCommand | SystemCommand;
export type CommandType = Command["type"];

// The authenticated identity attached by the server, derived from the socket's verified
// credential and NEVER from the command payload.
export type Actor =
  | { readonly kind: "host" }
  | { readonly kind: "vessel"; readonly vesselId: string }
  | { readonly kind: "system" };

export type ActorKind = Actor["kind"];

/**
 * Command -> allowed-actor table. The reducer checks it before applying any command.
 * Vessel-allowed commands act on the sender's own vesselId only (self only).
 */
export const roleTable: Readonly<Record<CommandType, Readonly<Record<ActorKind, boolean>>>> = {
  start: { host: true, vessel: false, system: false },
  pause: { host: true, vessel: false, system: false },
  resume: { host: true, vessel: false, system: false },
  reset: { host: true, vessel: false, system: false },
  migrate: { host: true, vessel: false, system: false },
  assignRole: { host: true, vessel: false, system: false },
  setIntensity: { host: true, vessel: false, system: false },
  severVessel: { host: true, vessel: false, system: false },
  restoreVessel: { host: true, vessel: false, system: false },
  setNickname: { host: false, vessel: true, system: false },
  interact: { host: false, vessel: true, system: false },
  submitPuzzle: { host: false, vessel: true, system: false },
  setPreferences: { host: false, vessel: true, system: false },
  vesselConnected: { host: false, vessel: false, system: true },
  vesselDisconnected: { host: false, vessel: false, system: true },
  graceExpired: { host: false, vessel: false, system: true },
};
