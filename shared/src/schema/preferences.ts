import { z } from "zod";

export const IntensitySchema = z.enum(["friendly", "haunted"]);
export const IntensityOverrideSchema = z.enum(["friendly", "haunted", "default"]);

// `captions` controls ONLY additional ambient sound descriptions and optional captions.
// It never hides essential dialogue, instructions or puzzle clues.
export const PresentationPreferencesSchema = z.object({
  intensityOverride: IntensityOverrideSchema, // "default" follows the session default
  reducedMotion: z.boolean(),
  captions: z.boolean(),
  sound: z.boolean(),
});

export type Intensity = z.infer<typeof IntensitySchema>;
export type IntensityOverride = z.infer<typeof IntensityOverrideSchema>;
export type PresentationPreferences = z.infer<typeof PresentationPreferencesSchema>;
