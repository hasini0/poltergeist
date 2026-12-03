import type { Experience } from "../schema/experience.ts";

// Test-only experiences. Deliberately separate from content/ (owned by Claude Code).
// Two structurally different shapes run through the same reducer in the engine tests.

/**
 * Dialogue helper: friendly and haunted variants for one mood, so every
 * (mood, intensity) lookup used by the fixtures resolves without fallback.
 */
function variants(id: string, mood: Experience["initialMood"], friendly: string, haunted: string) {
  return [
    { id: `${id}-${mood}-f`, mood, intensity: "friendly" as const, text: friendly },
    { id: `${id}-${mood}-h`, mood, intensity: "haunted" as const, text: haunted },
  ];
}

/**
 * Linear shape: 2 scenes, one puzzle, one essential clue, one migrateToRole,
 * a straight node chain that ends in endExperience.
 */
export const linearFixture: Experience = {
  id: "fixture-linear",
  title: "The Linear Fixture",
  synopsis: "A straight chain: greet, solve one riddle, move rooms, end.",
  spiritName: "Wren",
  initialMood: "curious",
  startSceneId: "scene-attic",
  startNodeId: "node-intro",
  scenes: [
    { id: "scene-attic", compatibleRoles: ["portrait", "detector"] },
    { id: "scene-cellar", compatibleRoles: ["detector", "radio"] },
  ],
  nodes: [
    {
      id: "node-intro",
      sceneId: "scene-attic",
      onEnter: [{ type: "say", dialogueId: "dlg-greet" }],
      activePuzzleIds: [],
      edges: [
        { trigger: { type: "interaction", kind: "greet" }, targetNodeId: "node-riddle" },
      ],
    },
    {
      id: "node-riddle",
      sceneId: "scene-attic",
      onEnter: [],
      activePuzzleIds: ["puzzle-riddle"],
      edges: [{ trigger: { type: "puzzleSolved", puzzleId: "puzzle-riddle" }, targetNodeId: "node-cellar" }],
    },
    {
      id: "node-cellar",
      sceneId: "scene-cellar",
      onEnter: [
        { type: "migrateToRole", role: "detector" },
        { type: "say", dialogueId: "dlg-key" },
      ],
      activePuzzleIds: [],
      edges: [{ trigger: { type: "interaction", kind: "listen" }, targetNodeId: "node-end" }],
    },
    {
      id: "node-end",
      sceneId: "scene-cellar",
      onEnter: [{ type: "endExperience" }],
      activePuzzleIds: [],
      edges: [],
    },
  ],
  puzzles: [
    {
      id: "puzzle-riddle",
      prompt: "What has keys but opens no doors?",
      role: "portrait",
      hint: "Think of music.",
      interaction: "text",
      acceptedAnswers: ["piano", "a piano"],
      onSolve: [
        { type: "unlockClue", clueId: "clue-key" },
        { type: "adjustTrust", delta: 10 },
      ],
    },
  ],
  clues: [
    {
      id: "clue-key",
      essential: true,
      title: "The brass key",
      body: "The brass key is hidden behind the loose cellar stair.",
    },
  ],
  dialogues: [
    {
      id: "dlg-greet",
      essential: false,
      variants: [
        ...variants("greet", "curious", "Hello, {{nickname}}. Is someone there?", "Who disturbs the dust?"),
        ...variants("greet", "friendly", "Welcome back, {{nickname}}.", "You return, {{nickname}}."),
        ...variants("greet", "suspicious", "Who are you, really?", "I am watching you."),
        ...variants("greet", "angry", "Leave this place.", "Get out."),
        ...variants("greet", "frightened", "Please be quiet.", "It is coming."),
      ],
    },
    {
      id: "dlg-key",
      essential: true,
      revealsClueId: "clue-key",
      variants: [
        ...variants(
          "key",
          "curious",
          "The brass key is hidden behind the loose cellar stair.",
          "Beneath the rot... the brass key is hidden behind the loose cellar stair.",
        ),
        ...variants(
          "key",
          "friendly",
          "The brass key is hidden behind the loose cellar stair.",
          "Take it. The brass key is hidden behind the loose cellar stair.",
        ),
      ],
    },
  ],
  folklore: [],
};

/**
 * Branching shape: 3 scenes, two puzzles, a node with two interaction edges plus a
 * clue-triggered edge, folklore unlocks, and scenes whose only compatible role differs
 * from the start scene (study: detector only, vault: radio only).
 */
export const branchingFixture: Experience = {
  id: "fixture-branching",
  title: "The Branching Fixture",
  synopsis: "Two ways out of the hall, two puzzles, folklore along the way.",
  spiritName: "Marrow",
  initialMood: "suspicious",
  startSceneId: "scene-hall",
  startNodeId: "node-hall",
  scenes: [
    { id: "scene-hall", compatibleRoles: ["portrait", "radio"] },
    { id: "scene-study", compatibleRoles: ["detector"] },
    { id: "scene-vault", compatibleRoles: ["radio"] },
  ],
  nodes: [
    {
      id: "node-hall",
      sceneId: "scene-hall",
      onEnter: [
        { type: "unlockFolklore", folkloreId: "folk-athens" },
        { type: "say", dialogueId: "dlg-hall" },
      ],
      activePuzzleIds: [],
      edges: [
        { trigger: { type: "interaction", kind: "knock" }, targetNodeId: "node-study" },
        { trigger: { type: "interaction", kind: "call" }, targetNodeId: "node-vault" },
      ],
    },
    {
      id: "node-study",
      sceneId: "scene-study",
      onEnter: [{ type: "adjustEnergy", delta: -5 }],
      activePuzzleIds: ["puzzle-cipher"],
      edges: [
        { trigger: { type: "clueUnlocked", clueId: "clue-ledger" }, targetNodeId: "node-vault" },
      ],
    },
    {
      id: "node-vault",
      sceneId: "scene-vault",
      onEnter: [{ type: "setMood", mood: "friendly" }],
      activePuzzleIds: ["puzzle-chant"],
      edges: [{ trigger: { type: "puzzleSolved", puzzleId: "puzzle-chant" }, targetNodeId: "node-end" }],
    },
    {
      id: "node-end",
      sceneId: "scene-vault",
      onEnter: [{ type: "endExperience" }],
      activePuzzleIds: [],
      edges: [],
    },
  ],
  puzzles: [
    {
      id: "puzzle-cipher",
      prompt: "Turn the dial to the year the ledger closed.",
      role: "detector",
      interaction: "dial",
      acceptedAnswers: ["1893"],
      onSolve: [{ type: "unlockClue", clueId: "clue-ledger" }],
    },
    {
      id: "puzzle-chant",
      prompt: "Choose the name the spirit answers to.",
      role: "radio",
      hint: "It was carved over the door.",
      interaction: "choice",
      choices: ["Marrow", "Ashby", "Lowell"],
      acceptedAnswers: ["Marrow"],
      onSolve: [{ type: "adjustTrust", delta: 15 }],
    },
  ],
  clues: [
    {
      id: "clue-ledger",
      role: "detector",
      essential: false,
      title: "The closed ledger",
      body: "The last entry was signed in the vault.",
    },
  ],
  dialogues: [
    {
      id: "dlg-hall",
      essential: false,
      variants: [
        ...variants("hall", "suspicious", "I do not know you yet.", "You should not have come."),
        ...variants("hall", "friendly", "Come in, {{nickname}}.", "Come closer, {{nickname}}."),
      ],
    },
  ],
  folklore: [
    {
      id: "folk-athens",
      title: "The haunted house of Athens",
      source: "Pliny the Younger, Letters 7.27",
    },
  ],
};

export const allFixtures: readonly Experience[] = [linearFixture, branchingFixture];
