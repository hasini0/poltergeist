import { z } from "zod";
import { ExperienceSchema } from "../schema/experience.ts";
import { CommandIdSchema, IdSchema } from "../schema/ids.ts";
import { IntensitySchema } from "../schema/preferences.ts";
import type { ClientCommand } from "./commands.ts";
import { EngineErrorSchema } from "./errors.ts";
import type { DomainEvent } from "./events.ts";
import { type Snapshot, SnapshotSchema } from "./views.ts";

// ---- Client -> server payloads ----
export const CreatePayloadSchema = z.object({
  experience: ExperienceSchema,
  intensity: IntensitySchema.optional(),
  graceMs: z.number().int().min(1000).max(60000).optional(),
});
export const HostAttachPayloadSchema = z.object({
  sessionId: IdSchema,
  hostCredential: z.string().min(1).max(256),
});
export const JoinPayloadSchema = z.object({
  sessionId: IdSchema,
  joinToken: z.string().min(1).max(256),
  virtual: z.boolean().optional(),
});
export const RejoinPayloadSchema = z.object({
  sessionId: IdSchema,
  vesselId: IdSchema,
  reconnectCredential: z.string().min(1).max(256),
});

// ---- Acks ----
const ErrAck = z.object({ ok: z.literal(false), error: EngineErrorSchema });

export const CreateAckSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    sessionId: IdSchema,
    hostCredential: z.string(),
    joinToken: z.string(),
    joinPath: z.string(),
  }),
  ErrAck,
]);
export const AttachAckSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), snapshot: SnapshotSchema }),
  ErrAck,
]);
export const JoinAckSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    vesselId: IdSchema,
    reconnectCredential: z.string(),
    snapshot: SnapshotSchema,
  }),
  ErrAck,
]);
export const CommandAckSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), revision: z.number().int().nonnegative() }),
  z.object({ ok: z.literal(false), error: EngineErrorSchema, commandId: CommandIdSchema.optional() }),
]);

// ---- Server -> client pushes ----
export const VesselSeveredPayloadSchema = z.object({ sessionId: IdSchema, vesselId: IdSchema });
export const SessionExpiredPayloadSchema = z.object({ sessionId: IdSchema });

export type CreatePayload = z.infer<typeof CreatePayloadSchema>;
export type HostAttachPayload = z.infer<typeof HostAttachPayloadSchema>;
export type JoinPayload = z.infer<typeof JoinPayloadSchema>;
export type RejoinPayload = z.infer<typeof RejoinPayloadSchema>;
export type CreateAck = z.infer<typeof CreateAckSchema>;
export type AttachAck = z.infer<typeof AttachAckSchema>;
export type JoinAck = z.infer<typeof JoinAckSchema>;
export type CommandAck = z.infer<typeof CommandAckSchema>;
export type VesselSeveredPayload = z.infer<typeof VesselSeveredPayloadSchema>;
export type SessionExpiredPayload = z.infer<typeof SessionExpiredPayloadSchema>;

export interface ServerToClientEvents {
  snapshot: (s: Snapshot) => void;
  event: (e: DomainEvent) => void;
  "vessel:severed": (p: VesselSeveredPayload) => void;
  "session:expired": (p: SessionExpiredPayload) => void;
}

export interface ClientToServerEvents {
  "session:create": (p: CreatePayload, ack: (r: CreateAck) => void) => void;
  "session:hostAttach": (p: HostAttachPayload, ack: (r: AttachAck) => void) => void;
  "session:join": (p: JoinPayload, ack: (r: JoinAck) => void) => void;
  "session:rejoin": (p: RejoinPayload, ack: (r: AttachAck) => void) => void;
  command: (c: ClientCommand, ack: (r: CommandAck) => void) => void;
}
