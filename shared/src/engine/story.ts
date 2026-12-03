import type { Action, Trigger } from "../schema/experience.ts";
import type { Mood, Outcome, SpiritState } from "../schema/spirit.ts";
import type { SessionState } from "../schema/sessionState.ts";
import type { VesselRole } from "../schema/vessel.ts";
import type { Ctx } from "./ctx.ts";
import { resolveDialogue } from "./dialogue.ts";
import { addDiscoveredClue, appendMemoryEntry } from "./memory.ts";
import { applyMoodTable, clamp100 } from "./moodTable.ts";
import { compatibleRolesOfScene, fallbackOrder, isCompatible, pickFallbackVessel } from "./recovery.ts";
import type { UnstampedEvent } from "./stampEvents.ts";

/**
 * Hard cap on automatic story steps (node entries) triggered by ONE accepted command.
 * Guards against cycles such as A.onEnter goToNode B / B.onEnter goToNode A. On exceed the
 * command is REJECTED with `invalidExperience` and nothing changes (state, revision, events),
 * so a bad experience can never loop forever or leave a half-run chain behind.
 */
export const MAX_AUTO_STEPS = 32;

/** A bounded length for client-supplied text stored in memory. */
const MEMORY_TEXT_MAX = 64;

/** What just happened, for edge evaluation. */
export type Fired =
  | { readonly type: "interaction"; readonly kind: string; readonly role: VesselRole | null }
  | { readonly type: "puzzleSolved"; readonly puzzleId: string }
  | { readonly type: "clueUnlocked"; readonly clueId: string };

export interface StoryError {
  readonly code: "invalidExperience";
  readonly message: string;
}

/** Working copy for one command. `state` is replaced (never mutated) as actions run. */
export interface Work {
  state: SessionState;
  readonly events: UnstampedEvent[];
  readonly ctx: Ctx;
  /** Revision the command will produce (used for `lastSaid`). */
  readonly revision: number;
  steps: number;
  pending: Fired[];
  ended: boolean;
}

export function newWork(state: SessionState, ctx: Ctx, events: UnstampedEvent[] = []): Work {
  return { state, events, ctx, revision: state.revision + 1, steps: 0, pending: [], ended: false };
}

export const boundedText = (s: string): string => s.slice(0, MEMORY_TEXT_MAX);

const setSpirit = (w: Work, patch: Partial<SpiritState>): void => {
  w.state = { ...w.state, spirit: { ...w.state.spirit, ...patch } };
};

/**
 * Applies a mood-table Outcome. When the mood changes, emits `moodChanged` and appends a
 * memory entry. Pure with respect to inputs.
 */
export function applyOutcome(
  spirit: SpiritState,
  outcome: Outcome,
  vesselId: string | null,
  ctx: Ctx,
  events: UnstampedEvent[],
): SpiritState {
  const step = applyMoodTable(spirit, outcome);
  let memory = spirit.memory;
  if (step.mood !== spirit.mood) {
    events.push({ type: "moodChanged", mood: step.mood });
    memory = appendMemoryEntry(memory, {
      kind: "moodChanged",
      at: ctx.now,
      vesselId,
      data: { from: spirit.mood, to: step.mood },
    });
  }
  return { ...spirit, mood: step.mood, energy: step.energy, trust: step.trust, memory };
}

export function outcome(w: Work, o: Outcome, vesselId: string | null): void {
  w.state = {
    ...w.state,
    spirit: applyOutcome(w.state.spirit, o, vesselId, w.ctx, w.events),
  };
}

function setMood(w: Work, mood: Mood): void {
  const spirit = w.state.spirit;
  if (spirit.mood === mood) return;
  w.events.push({ type: "moodChanged", mood });
  setSpirit(w, {
    mood,
    memory: appendMemoryEntry(spirit.memory, {
      kind: "moodChanged",
      at: w.ctx.now,
      vesselId: spirit.activeVesselId,
      data: { from: spirit.mood, to: mood },
    }),
  });
}

/**
 * Atomically moves the spirit to `toId` (no intermediate state). Everything about the spirit
 * is preserved; exactly one `migration` memory entry is appended.
 */
export function moveSpirit(w: Work, toId: string): void {
  const from = w.state.spirit.activeVesselId;
  w.events.push({ type: "spiritMigrated", fromVesselId: from, toVesselId: toId });
  // The spirit has a new active vessel: any pending recovery of the old one is moot.
  w.state = { ...w.state, pendingRecovery: null };
  setSpirit(w, {
    activeVesselId: toId,
    lifecycle: w.state.phase === "running" ? "manifested" : w.state.spirit.lifecycle,
    memory: appendMemoryEntry(w.state.spirit.memory, {
      kind: "migration",
      at: w.ctx.now,
      vesselId: toId,
      data: { from: from ?? "", to: toId },
    }),
  });
}

const triggerMatches = (t: Trigger, f: Fired): boolean => {
  switch (t.type) {
    case "interaction":
      return f.type === "interaction" && f.kind === t.kind && (t.role === undefined || t.role === f.role);
    case "puzzleSolved":
      return f.type === "puzzleSolved" && f.puzzleId === t.puzzleId;
    case "clueUnlocked":
      return f.type === "clueUnlocked" && f.clueId === t.clueId;
  }
};

/** First edge (in listed order) of the current node satisfied by any pending trigger. */
function edgeTarget(w: Work): string | null {
  const node = w.state.experience.nodes.find((n) => n.id === w.state.spirit.currentNodeId);
  if (!node) return null;
  const edge = node.edges.find((e) => w.pending.some((f) => triggerMatches(e.trigger, f)));
  return edge ? edge.targetNodeId : null;
}

/** Moves the spirit if the active vessel cannot serve the current scene, else pauses. */
function ensureSceneCompatible(w: Work): void {
  if (w.state.phase === "paused") return;
  const { spirit, vessels, experience } = w.state;
  const roles = compatibleRolesOfScene(experience, spirit.currentSceneId);
  const active = vessels.find((v) => v.vesselId === spirit.activeVesselId);
  if (active && isCompatible(active, roles)) return;
  const target = pickFallbackVessel(vessels, roles, spirit.activeVesselId);
  if (target) {
    moveSpirit(w, target.vesselId);
    return;
  }
  w.state = { ...w.state, phase: "paused", pauseReason: "noCompatibleVessel", pendingRecovery: null };
  setSpirit(w, { lifecycle: "paused", activeVesselId: null });
  w.events.push({ type: "sessionPaused", reason: "noCompatibleVessel" });
}

function runAction(w: Work, action: Action): string | null {
  const { experience } = w.state;
  const spirit = w.state.spirit;
  switch (action.type) {
    case "unlockClue": {
      const clue = experience.clues.find((c) => c.id === action.clueId);
      if (!clue || spirit.unlockedClueIds.includes(clue.id)) return null;
      w.events.push({ type: "clueDiscovered", clueId: clue.id });
      setSpirit(w, {
        unlockedClueIds: [...spirit.unlockedClueIds, clue.id],
        memory: appendMemoryEntry(addDiscoveredClue(spirit.memory, clue.id), {
          kind: "clueDiscovered",
          at: w.ctx.now,
          vesselId: spirit.activeVesselId,
          data: { clueId: clue.id },
        }),
      });
      outcome(w, "clueFound", spirit.activeVesselId);
      w.pending.push({ type: "clueUnlocked", clueId: clue.id });
      return null;
    }
    case "unlockFolklore": {
      const item = experience.folklore.find((f) => f.id === action.folkloreId);
      if (!item || spirit.unlockedFolkloreIds.includes(item.id)) return null;
      w.events.push({ type: "folkloreUnlocked", folkloreId: item.id });
      setSpirit(w, { unlockedFolkloreIds: [...spirit.unlockedFolkloreIds, item.id] });
      return null;
    }
    case "adjustTrust":
      setSpirit(w, { trust: clamp100(spirit.trust + action.delta) });
      return null;
    case "adjustEnergy":
      setSpirit(w, { energy: clamp100(spirit.energy + action.delta) });
      return null;
    case "setMood":
      setMood(w, action.mood);
      return null;
    case "say": {
      const dialogue = experience.dialogues.find((d) => d.id === action.dialogueId);
      if (!dialogue) return null;
      const r = resolveDialogue(dialogue, spirit.mood, spirit.memory, spirit.activeVesselId);
      // Nothing was spoken for either intensity: emit nothing and keep lastSaid.
      if (r.lines.friendly === "" && r.lines.haunted === "") return null;
      w.events.push({ type: "said", dialogueId: r.dialogueId, lines: r.lines, essential: r.essential });
      w.state = {
        ...w.state,
        lastSaid: { dialogueId: r.dialogueId, revision: w.revision, lines: r.lines, essential: r.essential },
      };
      return null;
    }
    case "goToNode":
      return action.nodeId;
    case "migrateToRole": {
      const roles = compatibleRolesOfScene(experience, spirit.currentSceneId);
      const target = fallbackOrder(
        w.state.vessels.filter((v) => v.role === action.role && v.vesselId !== spirit.activeVesselId),
        roles,
      )[0];
      if (target) moveSpirit(w, target.vesselId);
      else w.events.push({ type: "migrationSkipped", role: action.role });
      return null;
    }
    case "endExperience": {
      setMood(w, "released");
      w.state = { ...w.state, phase: "ended", pauseReason: null };
      setSpirit(w, { lifecycle: "released" });
      w.events.push({ type: "experienceEnded" });
      w.ended = true;
      return null;
    }
  }
}

/**
 * Enters `nodeId`, runs its on-enter actions in order, then follows automatic transitions
 * (goToNode, then the first edge satisfied by triggers raised by those actions). Each node
 * entry is one step; more than MAX_AUTO_STEPS returns an error. `goToNode` transfers control
 * at once: the remaining actions of the current node are skipped.
 */
export function enterNode(w: Work, nodeId: string): StoryError | null {
  let next: string | null = nodeId;
  while (next !== null) {
    if (++w.steps > MAX_AUTO_STEPS) {
      return {
        code: "invalidExperience",
        message: `Story exceeded ${MAX_AUTO_STEPS} automatic steps (possible cycle); command rejected`,
      };
    }
    const node = w.state.experience.nodes.find((n) => n.id === next);
    if (!node) return { code: "invalidExperience", message: "Story references an unknown node" };
    w.pending = [];
    setSpirit(w, { currentNodeId: node.id, currentSceneId: node.sceneId });
    ensureSceneCompatible(w);
    let jump: string | null = null;
    for (const action of node.onEnter) {
      jump = runAction(w, action);
      if (w.ended || jump !== null) break;
    }
    if (w.ended) return null;
    next = jump ?? edgeTarget(w);
  }
  return null;
}

/** Runs actions that are not a node entry (puzzle on-solve), then follows transitions. */
export function runActionsThenSettle(w: Work, actions: readonly Action[]): StoryError | null {
  let jump: string | null = null;
  for (const action of actions) {
    jump = runAction(w, action);
    if (w.ended || jump !== null) break;
  }
  if (w.ended) return null;
  const next = jump ?? edgeTarget(w);
  return next === null ? null : enterNode(w, next);
}

/** Raises triggers for the command, then follows the first satisfied edge. */
export function settleTriggers(w: Work, fired: Fired[]): StoryError | null {
  w.pending = fired;
  const next = edgeTarget(w);
  return next === null ? null : enterNode(w, next);
}
