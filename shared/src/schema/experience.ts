import { z } from "zod";
import { IdSchema } from "./ids.ts";
import { IntensitySchema } from "./preferences.ts";
import { MoodSchema } from "./spirit.ts";
import { VesselRoleSchema } from "./vessel.ts";

// Bounds (zod advisory mitigation, task 18.6): generous caps so real content never hits them,
// but a hostile payload cannot make validation walk an unbounded collection.
export const EXPERIENCE_LIMITS = {
  scenes: 64,
  nodes: 256,
  edgesPerNode: 32,
  actionsPerList: 32,
  activePuzzlesPerNode: 32,
  puzzles: 128,
  acceptedAnswers: 64,
  choices: 32,
  clues: 256,
  dialogues: 512,
  variantsPerDialogue: 64,
  folklore: 128,
  shortText: 200, // titles, answers, choices, kinds
  longText: 4000, // prompts, hints, clue bodies, dialogue lines, sources
} as const;
const L = EXPERIENCE_LIMITS;
// Experiences are data. Puzzle answers and secret clue bodies live here but are
// stripped by the projections; they never reach a client.

export const TriggerSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("interaction"), kind: z.string().max(64), role: VesselRoleSchema.optional() }),
  z.object({ type: z.literal("puzzleSolved"), puzzleId: IdSchema }),
  z.object({ type: z.literal("clueUnlocked"), clueId: IdSchema }),
]);

// Allow-listed actions only. No audio-cue type.
export const ActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("unlockClue"), clueId: IdSchema }),
  z.object({ type: z.literal("unlockFolklore"), folkloreId: IdSchema }),
  z.object({ type: z.literal("adjustTrust"), delta: z.number().int() }),
  z.object({ type: z.literal("adjustEnergy"), delta: z.number().int() }),
  z.object({ type: z.literal("setMood"), mood: MoodSchema }),
  z.object({ type: z.literal("say"), dialogueId: IdSchema }),
  z.object({ type: z.literal("goToNode"), nodeId: IdSchema }),
  z.object({ type: z.literal("migrateToRole"), role: VesselRoleSchema }),
  z.object({ type: z.literal("endExperience") }),
]);

export const EdgeSchema = z.object({
  trigger: TriggerSchema,
  targetNodeId: IdSchema,
});

export const StoryNodeSchema = z.object({
  id: IdSchema,
  sceneId: IdSchema,
  onEnter: z.array(ActionSchema).max(L.actionsPerList), // run in listed order
  activePuzzleIds: z.array(IdSchema).max(L.activePuzzlesPerNode),
  edges: z.array(EdgeSchema).max(L.edgesPerNode), // first satisfied edge wins
});

export const SceneSchema = z.object({
  id: IdSchema,
  compatibleRoles: z.array(VesselRoleSchema).min(1).max(3), // preference order
});

export const PuzzleSchema = z.object({
  id: IdSchema,
  prompt: z.string().min(1).max(L.longText), // visible instruction; always sent to vessels while active
  role: VesselRoleSchema, // which vessel role shows the input
  hint: z.string().max(L.longText).optional(),
  interaction: z.enum(["text", "choice", "dial"]),
  choices: z.array(z.string().max(L.shortText)).max(L.choices).optional(),
  acceptedAnswers: z.array(z.string().max(L.shortText)).min(1).max(L.acceptedAnswers), // SERVER-ONLY: stripped by projections
  onSolve: z.array(ActionSchema).max(L.actionsPerList),
});

export const ClueSchema = z.object({
  id: IdSchema,
  role: VesselRoleSchema.optional(), // absent = shown everywhere
  essential: z.boolean(),
  title: z.string().max(L.shortText),
  body: z.string().max(L.longText), // secret until discovered
});

export const DialogueVariantSchema = z.object({
  id: IdSchema,
  mood: MoodSchema,
  intensity: IntensitySchema,
  text: z.string().max(L.longText), // plain text only; may contain {{nickname}}
});

export const DialogueSchema = z.object({
  id: IdSchema,
  essential: z.boolean().default(false),
  revealsClueId: IdSchema.optional(),
  variants: z.array(DialogueVariantSchema).min(1).max(L.variantsPerDialogue),
});

export const FolkloreSchema = z.object({
  id: IdSchema,
  title: z.string().max(L.shortText),
  source: z.string().min(1).max(L.longText), // must cite a real source
});

export const ExperienceSchema = z
  .object({
    id: IdSchema,
    title: z.string().min(1).max(80),
    synopsis: z.string().max(300).optional(),
    spiritName: z.string().min(1).max(L.shortText),
    initialMood: MoodSchema,
    startSceneId: IdSchema,
    startNodeId: IdSchema,
    scenes: z.array(SceneSchema).min(1).max(L.scenes),
    nodes: z.array(StoryNodeSchema).min(1).max(L.nodes),
    puzzles: z.array(PuzzleSchema).max(L.puzzles),
    clues: z.array(ClueSchema).max(L.clues),
    dialogues: z.array(DialogueSchema).max(L.dialogues),
    folklore: z.array(FolkloreSchema).max(L.folklore),
  })
  .strict();

export type Trigger = z.infer<typeof TriggerSchema>;
export type Action = z.infer<typeof ActionSchema>;
export type Edge = z.infer<typeof EdgeSchema>;
export type StoryNode = z.infer<typeof StoryNodeSchema>;
export type Scene = z.infer<typeof SceneSchema>;
export type Puzzle = z.infer<typeof PuzzleSchema>;
export type Clue = z.infer<typeof ClueSchema>;
export type DialogueVariant = z.infer<typeof DialogueVariantSchema>;
export type Dialogue = z.infer<typeof DialogueSchema>;
export type Folklore = z.infer<typeof FolkloreSchema>;
export type Experience = z.infer<typeof ExperienceSchema>;
