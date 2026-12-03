import { z } from "zod";

export const EngineErrorCodeSchema = z.enum([
  "invalidExperience",
  "invalidCommand",
  "forbidden",
  "notAuthorized",
  "noCompatibleVessel",
  "roleConflict",
  "invalidTarget",
  "invalidPhase",
  "puzzleNotActive",
  "invalidNickname",
  "vesselSevered",
  "rateLimited",
  "capacity",
  "payloadTooLarge",
  "internal",
]);

export const EngineErrorSchema = z.object({
  code: EngineErrorCodeSchema,
  message: z.string(),
  issues: z.array(z.string()).optional(), // validation issue paths for invalidExperience
});

// Unknown session id and wrong credential both collapse to `notAuthorized` with the same message.
export type EngineErrorCode = z.infer<typeof EngineErrorCodeSchema>;
export type EngineError = z.infer<typeof EngineErrorSchema>;
