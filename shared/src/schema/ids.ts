import { z } from "zod";

export const IdSchema = z.string().min(1).max(64);

// Opaque id, 8-64 chars, URL-safe. NOT UUID-only: shared/ and clients never need crypto.randomUUID.
// A client may build one from crypto.getRandomValues (works on http://LAN origins).
export const CommandIdSchema = z
  .string()
  .min(8)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/);

export type Id = z.infer<typeof IdSchema>;
export type CommandId = z.infer<typeof CommandIdSchema>;
