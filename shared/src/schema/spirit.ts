import { z } from "zod";
import { IdSchema } from "./ids.ts";

// No transitional "migrating" state: migration is one accepted command.
export const SpiritLifecycleSchema = z.enum([
  "dormant",
  "manifested",
  "recovering",
  "paused",
  "released",
]);

export const MoodSchema = z.enum([
  "curious",
  "friendly",
  "suspicious",
  "angry",
  "frightened",
  "released",
]);

export const OutcomeSchema = z.enum([
  "interaction",
  "clueFound",
  "puzzleSolved",
  "puzzleFailed",
  "nicknameSet",
  "vesselLost",
  "recovered",
]);

export const MemoryEntrySchema = z.object({
  kind: z.enum([
    "nickname",
    "interaction",
    "puzzleSolved",
    "puzzleFailed",
    "clueDiscovered",
    "moodChanged",
    "migration",
    "recovery",
  ]),
  at: z.number().int(), // from ctx.now
  vesselId: IdSchema.nullable(),
  data: z.record(z.string(), z.union([z.string().max(500), z.number(), z.boolean()])).default({}),
});

export const SpiritMemorySchema = z.object({
  entries: z.array(MemoryEntrySchema).max(200), // bounded, oldest evicted
  nicknames: z.record(IdSchema, z.string()), // vesselId -> nickname; never evicted
  discoveredClueIds: z.array(IdSchema), // never evicted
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
  activeVesselId: IdSchema.nullable(), // the single Active_Vessel, or null
});

export type SpiritLifecycle = z.infer<typeof SpiritLifecycleSchema>;
export type Mood = z.infer<typeof MoodSchema>;
export type Outcome = z.infer<typeof OutcomeSchema>;
export type MemoryEntry = z.infer<typeof MemoryEntrySchema>;
export type SpiritMemory = z.infer<typeof SpiritMemorySchema>;
export type SpiritState = z.infer<typeof SpiritStateSchema>;
