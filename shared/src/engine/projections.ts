import { DomainEventSchema } from "../protocol/events.ts";
import type { DomainEvent } from "../protocol/events.ts";
import type {
  ActivePuzzleView,
  ClueView,
  DialogueView,
  HostView,
  LastSaidView,
  MissingRole,
  PublicVessel,
  SpiritView,
  VesselView,
} from "../protocol/views.ts";
import type { Dialogue, Puzzle } from "../schema/experience.ts";
import type { Intensity } from "../schema/preferences.ts";
import type { SessionState } from "../schema/sessionState.ts";
import type { Vessel } from "../schema/vessel.ts";
import { compatibleRolesOfScene, isCompatible } from "./recovery.ts";
import { effectiveIntensity, selectVariant, substituteTemplate } from "./dialogue.ts";

// Participant-specific projections. Both functions are pure and WHITELIST based: every view
// field is built explicitly from the state. Internal objects (experience, pendingRecovery,
// vessel records, event log entries) are never spread into a view.
//
// Signatures:
//   projectForHost(state: SessionState, joinToken: string): HostView
//   projectForVessel(state: SessionState, vesselId: string): VesselView | null
//
// `projectForVessel` returns `null` for an unknown vesselId. It never throws; the gateway maps
// null to `notAuthorized`.
//
// SessionState holds no credentials (host credential, reconnect credentials, commandId cache
// and timers live in the server's SessionRecord). The join token is server-only data, so it is
// passed in and appears in HostView only.
//
// Presentation preferences only choose which already-resolved line text is shown and set the
// effectiveIntensity / suppressFrightEffects flags. Clues, puzzles and progress do not depend
// on them.

function projectVessels(state: SessionState): PublicVessel[] {
  return state.vessels.map((v) => ({
    vesselId: v.vesselId,
    role: v.role,
    virtual: v.virtual,
    connected: v.connected,
    severed: v.severed,
  }));
}

function projectSpirit(state: SessionState): SpiritView {
  const s = state.spirit;
  return {
    id: s.id,
    name: s.name,
    lifecycle: s.lifecycle,
    mood: s.mood,
    energy: s.energy,
    trust: s.trust,
    memory: {
      entries: s.memory.entries.map((e) => ({
        kind: e.kind,
        at: e.at,
        vesselId: e.vesselId,
        data: { ...e.data },
      })),
      nicknames: { ...s.memory.nicknames },
      discoveredClueIds: [...s.memory.discoveredClueIds],
    },
    unlockedFolkloreIds: [...s.unlockedFolkloreIds],
    currentSceneId: s.currentSceneId,
    currentNodeId: s.currentNodeId,
    activeVesselId: s.activeVesselId,
  };
}

/** Only clues the spirit has already revealed, in experience declaration order. */
function projectClues(state: SessionState): ClueView[] {
  const found = new Set<string>([...state.spirit.unlockedClueIds, ...state.spirit.memory.discoveredClueIds]);
  return state.experience.clues
    .filter((c) => found.has(c.id))
    .map((c): ClueView => {
      const view: ClueView = { id: c.id, essential: c.essential, title: c.title, body: c.body };
      if (c.role !== undefined) view.role = c.role;
      return view;
    });
}

/** FNV-1a 32-bit hash, used only to seed a deterministic choice shuffle. */
function hash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Deterministic shuffle seeded by sessionId + puzzleId only (never by the answer), so the
 * authored order cannot reveal which choice is correct and every projection agrees.
 */
function shuffleChoices(choices: readonly string[], seed: string): string[] {
  const out = [...choices];
  let s = hash32(seed) || 1;
  const next = (): number => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s;
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = next() % (i + 1);
    const tmp = out[i] as string;
    out[i] = out[j] as string;
    out[j] = tmp;
  }
  return out;
}

function puzzleView(state: SessionState, p: Puzzle, solved: boolean): ActivePuzzleView {
  const view: ActivePuzzleView = {
    id: p.id,
    prompt: p.prompt,
    role: p.role,
    interaction: p.interaction,
    status: solved ? "solved" : "available",
  };
  if (p.choices !== undefined) {
    view.choices =
      p.interaction === "choice"
        ? shuffleChoices(p.choices, `${state.sessionId}:${p.id}`)
        : [...p.choices];
  }
  if (p.hint !== undefined) view.hint = p.hint;
  return view;
}

/** Puzzles available at the current node, plus every already-solved puzzle. Never answers. */
function projectPuzzles(state: SessionState): ActivePuzzleView[] {
  const node = state.experience.nodes.find((n) => n.id === state.spirit.currentNodeId);
  const available = new Set<string>(node ? node.activePuzzleIds : []);
  const solved = new Set<string>(state.solvedPuzzleIds);
  return state.experience.puzzles
    .filter((p) => solved.has(p.id) || available.has(p.id))
    .map((p) => puzzleView(state, p, solved.has(p.id)));
}

function projectSolved(state: SessionState): string[] {
  return [...state.solvedPuzzleIds];
}

/**
 * The line shown to a viewer: the stored line for their intensity. Both `lines` fields carry
 * that same line, so the other intensity's text never leaves the server. A non-essential line
 * with no variant for the intensity resolves to "" and is projected as null (nothing spoken).
 */
function projectLastSaid(state: SessionState, intensity: Intensity): LastSaidView | null {
  const said = state.lastSaid;
  if (!said) return null;
  const line = said.lines[intensity];
  if (line === "" && !said.essential) return null;
  return {
    dialogueId: said.dialogueId,
    revision: said.revision,
    lines: { friendly: line, haunted: line },
    essential: said.essential,
  };
}

function findVariantId(
  dialogue: Dialogue,
  line: string,
  state: SessionState,
  intensity: Intensity,
  vesselId: string | null,
): string | null {
  const sameIntensity = dialogue.variants.filter((v) => v.intensity === intensity);
  const pool = sameIntensity.length > 0 ? sameIntensity : dialogue.variants;
  const matched = pool.find(
    (v) => substituteTemplate(v.text, state.spirit.memory, vesselId) === line || v.text === line,
  );
  if (matched) return matched.id;
  const fallback = selectVariant(dialogue.variants, state.spirit.mood, intensity, dialogue.essential);
  return fallback ? fallback.id : (pool[0]?.id ?? null);
}

/** latestDialogue is derived from lastSaid only: a line already spoken, resolved per viewer. */
function projectLatestDialogue(
  state: SessionState,
  intensity: Intensity,
  vesselId: string | null,
): DialogueView | null {
  const said = projectLastSaid(state, intensity);
  if (!said) return null;
  const dialogue = state.experience.dialogues.find((d) => d.id === said.dialogueId);
  if (!dialogue) return null;
  const variantId = findVariantId(dialogue, said.lines[intensity], state, intensity, vesselId);
  if (variantId === null) return null;
  return {
    dialogueId: said.dialogueId,
    variantId,
    text: said.lines[intensity],
    essential: said.essential,
  };
}

/** Event log for the host: `said` events are collapsed to the host's intensity. */
function projectEventLog(state: SessionState, intensity: Intensity): DomainEvent[] {
  return state.eventLog.map((e): DomainEvent => {
    if (e.type === "said") {
      const line = e.lines[intensity];
      return {
        type: "said",
        eventId: e.eventId,
        revision: e.revision,
        index: e.index,
        dialogueId: e.dialogueId,
        lines: { friendly: line, haunted: line },
        essential: e.essential,
      };
    }
    // Re-parse: zod object parsing builds a fresh object containing only schema fields.
    return DomainEventSchema.parse(e);
  });
}

/**
 * Host-only. Roles the CURRENT node needs that no connected, non-severed vessel holds.
 * Pure read of state; the reducer is unchanged (see MissingRoleSchema for the three reasons).
 * Order: sceneRole entries (scene order), puzzle entries (node order), interaction entries (edge order).
 * Empty when the session has ended. In the lobby only `sceneRole` is reported (steps cannot run yet).
 */
function projectMissingRoles(state: SessionState): MissingRole[] {
  if (state.phase === "ended") return [];
  const node = state.experience.nodes.find((n) => n.id === state.spirit.currentNodeId);
  if (!node) return [];
  const held = new Set<string>();
  for (const v of state.vessels) if (v.connected && !v.severed && v.role !== null) held.add(v.role);
  const sceneRoles = compatibleRolesOfScene(state.experience, state.spirit.currentSceneId);
  const out: MissingRole[] = [];
  const seen = new Set<string>();
  const add = (m: MissingRole): void => {
    const key = `${m.reason}|${m.role}|${m.refId ?? ""}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(m);
  };

  const sceneServed = state.vessels.some((v) => isCompatible(v, sceneRoles));
  if (!sceneServed) for (const role of sceneRoles) add({ role, reason: "sceneRole" });
  if (state.phase === "lobby") return out;

  // Puzzle fallback rule (reduce.mayAnswer): any compatible vessel may answer while the puzzle's own
  // role is unheld, so a puzzle is only reported when no vessel at all can answer it.
  const solved = new Set<string>(state.solvedPuzzleIds);
  for (const id of node.activePuzzleIds) {
    const p = state.experience.puzzles.find((x) => x.id === id);
    if (!p || solved.has(p.id) || held.has(p.role) || sceneServed) continue;
    add({ role: p.role, reason: "puzzle", refId: p.id, label: p.prompt });
  }

  for (const edge of node.edges) {
    const t = edge.trigger;
    if (t.type === "interaction" && t.role !== undefined && !held.has(t.role)) {
      add({ role: t.role, reason: "interaction" });
    }
  }
  return out;
}

export function projectForHost(state: SessionState, joinToken: string): HostView {
  const intensity = state.sessionDefaultIntensity;
  const view: HostView = {
    sessionId: state.sessionId,
    experienceId: state.experience.id,
    title: state.experience.title,
    revision: state.revision,
    phase: state.phase,
    pauseReason: state.pauseReason,
    spirit: projectSpirit(state),
    clues: projectClues(state),
    latestDialogue: projectLatestDialogue(state, intensity, state.spirit.activeVesselId),
    lastSaid: projectLastSaid(state, intensity),
    activePuzzles: projectPuzzles(state),
    solvedPuzzleIds: projectSolved(state),
    vessels: projectVessels(state),
    eventLog: projectEventLog(state, intensity),
    missingRoles: projectMissingRoles(state),
    joinToken,
  };
  if (state.experience.synopsis !== undefined) view.synopsis = state.experience.synopsis;
  return view;
}

/** Returns null when `vesselId` is not a vessel of this session (never throws). */
export function projectForVessel(state: SessionState, vesselId: string): VesselView | null {
  const self: Vessel | undefined = state.vessels.find((v) => v.vesselId === vesselId);
  if (!self) return null;
  const intensity = effectiveIntensity(state.sessionDefaultIntensity, self.preferences.intensityOverride);
  const view: VesselView = {
    sessionId: state.sessionId,
    experienceId: state.experience.id,
    title: state.experience.title,
    revision: state.revision,
    phase: state.phase,
    pauseReason: state.pauseReason,
    spirit: projectSpirit(state),
    clues: projectClues(state),
    latestDialogue: projectLatestDialogue(state, intensity, self.vesselId),
    lastSaid: projectLastSaid(state, intensity),
    activePuzzles: projectPuzzles(state),
    solvedPuzzleIds: projectSolved(state),
    vessels: projectVessels(state),
    selfVesselId: self.vesselId,
    role: self.role,
    preferences: {
      intensityOverride: self.preferences.intensityOverride,
      reducedMotion: self.preferences.reducedMotion,
      captions: self.preferences.captions,
      sound: self.preferences.sound,
    },
    effectiveIntensity: intensity,
    suppressFrightEffects: intensity === "friendly",
  };
  if (state.experience.synopsis !== undefined) view.synopsis = state.experience.synopsis;
  return view;
}
