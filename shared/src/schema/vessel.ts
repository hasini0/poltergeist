import { z } from "zod";
import { IdSchema } from "./ids.ts";
import { PresentationPreferencesSchema } from "./preferences.ts";

export const VesselRoleSchema = z.enum(["portrait", "detector", "radio"]); // portal/grimoire rejected

export const VesselSchema = z.object({
  vesselId: IdSchema, // stable, server-generated; never a socket id
  seq: z.number().int().nonnegative(), // registration sequence number (fallback ordering)
  role: VesselRoleSchema.nullable(), // null until assigned
  virtual: z.boolean(),
  connected: z.boolean(),
  severed: z.boolean(),
  preferences: PresentationPreferencesSchema,
});

export type VesselRole = z.infer<typeof VesselRoleSchema>;
export type Vessel = z.infer<typeof VesselSchema>;
