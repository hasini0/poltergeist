import { roleTable } from "../protocol/commands.ts";
import type { Actor, Command } from "../protocol/commands.ts";
import type { EngineErrorCode } from "../protocol/errors.ts";
import { IntensitySchema, PresentationPreferencesSchema } from "../schema/preferences.ts";
import type { SpiritState } from "../schema/spirit.ts";
import type { SessionState } from "../schema/sessionState.ts";
import { VesselRoleSchema } from "../schema/vessel.ts";
import type { Vessel } from "../schema/vessel.ts";
import { createSessionState } from "./createSessionState.ts";
import type { Ctx, ReduceResult } from "./ctx.ts";
import { appendMemoryEntry, setNicknameInMemory } from "./memory.ts";
import { normalizeAnswer } from "./answer.ts";
import { validateNickname } from "./nickname.ts";
import { compatibleRolesOfScene, isCompatible, pickFallbackVessel } from "./recovery.ts";
import { EVENT_LOG_MAX, stampEvents } from "./stampEvents.ts";
import type { UnstampedEvent } from "./stampEvents.ts";
import {
  applyOutcome,
  boundedText,
  enterNode,
  moveSpirit,
  newWork,
  outcome,
  runActionsThenSettle,
  settleTriggers,
} from "./story.ts";

const fail = (code: EngineErrorCode, message: string): ReduceResult => ({
  ok: false,
  error: { code, message },
});

/** Commands accepted while the phase is `ended` (besides `reset`). */
const SYSTEM_TYPES: ReadonlySet<string> = new Set([
  "vesselConnected",
  "vesselDisconnected",
  "graceExpired",
]);

/** Result of a command handler: a new state (revision not yet bumped) and unstamped events. */
type HandlerResult =
  | { readonly ok: true; readonly state: SessionState; readonly events: UnstampedEvent[] }
  | { readonly ok: false; readonly code: EngineErrorCode; readonly message: string };

const reject = (code: EngineErrorCode, message: string): HandlerResult => ({ ok: false, code, message });

/**
 * The Soul Engine reducer. Pure and deterministic: time and ids come only from `ctx`,
 * inputs are never mutated and the function never throws on unknown ids.
 *
 * `actor` is the authenticated identity attached by the server (never read from the command).
 * An accepted command bumps `revision` by exactly 1 and its events are stamped with the new
 * revision through `stampEvents`. A rejected command returns `{ ok:false, error }` only.
 */
export function reduce(
  state: SessionState,
  command: Command,
  actor: Actor,
  ctx: Ctx,
): ReduceResult {
  const row = roleTable[command.type as keyof typeof roleTable] as
    | Readonly<Record<Actor["kind"], boolean>>
    | undefined;
  if (row === undefined) return fail("invalidCommand", "Unknown command type");
  if (!row[actor.kind]) return fail("forbidden", `Actor "${actor.kind}" may not send "${command.type}"`);
  if (
    actor.kind === "vessel" &&
    "vesselId" in command &&
    (command as { vesselId: unknown }).vesselId !== actor.vesselId
  ) {
    return fail("forbidden", "A vessel may only act for itself");
  }
  if (state.phase === "ended" && command.type !== "reset" && !SYSTEM_TYPES.has(command.type)) {
    return fail("invalidPhase", "The experience has ended");
  }

  const out = dispatch(state, command, actor, ctx);
  if (!out.ok) return fail(out.code, out.message);

  const revision = state.revision + 1;
  const events = stampEvents(state.sessionId, revision, out.events);
  return {
    ok: true,
    state: {
      ...out.state,
      revision,
      eventLog: [...state.eventLog, ...events].slice(-EVENT_LOG_MAX),
    },
    events,
  };
}

function dispatch(state: SessionState, command: Command, actor: Actor, ctx: Ctx): HandlerResult {
  switch (command.type) {
    case "start":
      return start(state, ctx);
    case "pause":
      return pause(state);
    case "resume":
      return resume(state, ctx);
    case "reset":
      return resetSession(state, ctx);
    case "setIntensity":
      return setIntensity(state, command.intensity);
    case "setPreferences":
      return setPreferences(state, actor, command.preferences);
    case "setNickname":
      return setNickname(state, actor, command.nickname, ctx);
    case "assignRole":
      return assignRole(state, command.vesselId, command.role, ctx);
    case "interact":
      return interact(state, actor, command.kind, ctx);
    case "submitPuzzle":
      return submitPuzzle(state, actor, command.puzzleId, command.answer, ctx);
    case "migrate":
      return migrate(state, command.targetVesselId, ctx);
    case "severVessel":
      return severVessel(state, command.vesselId, ctx);
    case "restoreVessel":
      return restoreVessel(state, command.vesselId, ctx);
    case "vesselConnected":
      return vesselConnected(state, command.vesselId, ctx);
    case "vesselDisconnected":
      return vesselDisconnected(state, command.vesselId, ctx);
    case "graceExpired":
      return graceExpired(state, command.vesselId, ctx);
    default: {
      const exhaustive: never = command;
      return reject("invalidCommand", `Unknown command ${String((exhaustive as { type?: unknown }).type)}`);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

const withVessel = (state: SessionState, vesselId: string, patch: Partial<Vessel>): SessionState => ({
  ...state,
  vessels: state.vessels.map((v) => (v.vesselId === vesselId ? { ...v, ...patch } : v)),
});

// ---------------------------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------------------------

function start(state: SessionState, ctx: Ctx): HandlerResult {
  if (state.phase !== "lobby") return reject("invalidPhase", "start is only valid in the lobby");
  const roles = compatibleRolesOfScene(state.experience, state.spirit.currentSceneId);
  const target = pickFallbackVessel(state.vessels, roles);
  if (!target) return reject("noCompatibleVessel", "No compatible vessel is connected");
  const started: SessionState = {
    ...state,
    phase: "running",
    pauseReason: null,
    spirit: { ...state.spirit, lifecycle: "manifested", activeVesselId: target.vesselId },
  };
  const w = newWork(started, ctx, [
    { type: "sessionStarted" },
    { type: "spiritMigrated", fromVesselId: null, toVesselId: target.vesselId },
  ]);
  const err = enterNode(w, state.spirit.currentNodeId);
  if (err) return reject(err.code, err.message);
  return { ok: true, state: w.state, events: w.events };
}

function pause(state: SessionState): HandlerResult {
  if (state.phase !== "running") return reject("invalidPhase", "pause is only valid while running");
  // A paused spirit never points at a dead vessel: if the active vessel is disconnected, severed
  // or absent, clear the id. Memory, clues, scene, node and mood are kept; resume recovers.
  const active = state.vessels.find((v) => v.vesselId === state.spirit.activeVesselId);
  const activeLost = state.spirit.activeVesselId !== null && (!active || !active.connected || active.severed);
  return {
    ok: true,
    state: {
      ...state,
      phase: "paused",
      pauseReason: "host",
      pendingRecovery: null, // a host pause cancels any grace window; resume re-evaluates
      spirit: { ...state.spirit, lifecycle: "paused", ...(activeLost ? { activeVesselId: null } : {}) },
    },
    events: [{ type: "sessionPaused", reason: "host" }],
  };
}

function resume(state: SessionState, ctx: Ctx): HandlerResult {
  if (state.phase !== "paused" || state.pauseReason !== "host") {
    return reject("invalidPhase", "resume is only valid while paused by the host");
  }
  const activeId = state.spirit.activeVesselId;
  const active = state.vessels.find((v) => v.vesselId === activeId);
  if (active && active.connected && !active.severed) {
    return {
      ok: true,
      state: {
        ...state,
        phase: "running",
        pauseReason: null,
        spirit: { ...state.spirit, lifecycle: "manifested" },
      },
      events: [{ type: "sessionResumed" }],
    };
  }
  // Active vessel disconnected, severed or absent: recover (Requirement 15.1) or stay paused.
  const roles = compatibleRolesOfScene(state.experience, state.spirit.currentSceneId);
  const target = pickFallbackVessel(state.vessels, roles, activeId);
  if (!target) {
    return {
      ok: true,
      state: { ...state, pauseReason: "noCompatibleVessel" },
      events: [{ type: "sessionPaused", reason: "noCompatibleVessel" }],
    };
  }
  const events: UnstampedEvent[] = [];
  const recovered = recoverSpirit(state, target, ctx, events);
  events.push({ type: "sessionResumed" });
  return { ok: true, state: recovered, events };
}

function resetSession(state: SessionState, ctx: Ctx): HandlerResult {
  // Rebuild initial values through the one factory. The id source returns the existing spirit
  // id so the session keeps one stable spirit and reset consumes no ids from ctx.
  const fresh = createSessionState(
    state.experience,
    { intensity: state.sessionDefaultIntensity, graceMs: state.graceMs, sessionId: state.sessionId },
    { now: ctx.now, newId: () => state.spirit.id },
  );
  return {
    ok: true,
    state: {
      ...fresh,
      vessels: state.vessels, // registered vessels, roles, severed flags and preferences kept
      nextSeq: state.nextSeq,
      eventLog: state.eventLog,
      revision: state.revision,
    },
    events: [],
  };
}

// ---------------------------------------------------------------------------------------------
// Preferences, nickname, roles
// ---------------------------------------------------------------------------------------------

function setIntensity(state: SessionState, intensity: unknown): HandlerResult {
  const parsed = IntensitySchema.safeParse(intensity);
  if (!parsed.success) return reject("invalidCommand", "Unknown intensity");
  return { ok: true, state: { ...state, sessionDefaultIntensity: parsed.data }, events: [] };
}

function setPreferences(state: SessionState, actor: Actor, preferences: unknown): HandlerResult {
  if (actor.kind !== "vessel") return reject("forbidden", "Only a vessel sets its preferences");
  if (!state.vessels.some((v) => v.vesselId === actor.vesselId)) {
    return reject("invalidTarget", "Unknown vessel");
  }
  const parsed = PresentationPreferencesSchema.partial().safeParse(preferences);
  if (!parsed.success) return reject("invalidCommand", "Invalid preferences");
  const patch = Object.fromEntries(
    Object.entries(parsed.data).filter(([, value]) => value !== undefined),
  );
  const vessel = state.vessels.find((v) => v.vesselId === actor.vesselId) as Vessel;
  return {
    ok: true,
    state: withVessel(state, actor.vesselId, { preferences: { ...vessel.preferences, ...patch } }),
    events: [],
  };
}

function setNickname(state: SessionState, actor: Actor, raw: string, ctx: Ctx): HandlerResult {
  if (actor.kind !== "vessel") return reject("forbidden", "Only a vessel sets its nickname");
  if (!state.vessels.some((v) => v.vesselId === actor.vesselId)) {
    return reject("invalidTarget", "Unknown vessel");
  }
  const checked = validateNickname(typeof raw === "string" ? raw : "");
  if (!checked.ok) return reject("invalidNickname", checked.message);

  const events: UnstampedEvent[] = [];
  let spirit: SpiritState = {
    ...state.spirit,
    memory: appendMemoryEntry(
      setNicknameInMemory(state.spirit.memory, actor.vesselId, checked.nickname),
      { kind: "nickname", at: ctx.now, vesselId: actor.vesselId, data: { nickname: checked.nickname } },
    ),
  };
  // A dormant spirit (lobby) has not manifested yet; its mood does not react.
  if (spirit.lifecycle !== "dormant") {
    spirit = applyOutcome(spirit, "nicknameSet", actor.vesselId, ctx, events);
  }
  return { ok: true, state: { ...state, spirit }, events };
}

function assignRole(state: SessionState, vesselId: string, role: unknown, ctx: Ctx): HandlerResult {
  const parsedRole = VesselRoleSchema.safeParse(role);
  if (!parsedRole.success) return reject("invalidCommand", "Unsupported vessel role");
  if (!state.vessels.some((v) => v.vesselId === vesselId)) {
    return reject("invalidTarget", "Unknown vessel");
  }
  if (state.spirit.activeVesselId === vesselId) {
    const roles = compatibleRolesOfScene(state.experience, state.spirit.currentSceneId);
    if (!roles.includes(parsedRole.data)) {
      return reject("roleConflict", "The active vessel's role must suit the current scene");
    }
  }
  const events: UnstampedEvent[] = [];
  const assigned = withVessel(state, vesselId, { role: parsedRole.data });
  // Auto-resume from `noCompatibleVessel` when this assignment makes a vessel compatible.
  const resumed = autoResume(assigned, ctx, events);
  return { ok: true, state: resumed ?? assigned, events };
}

// ---------------------------------------------------------------------------------------------
// Story: interact, puzzles, migration
// ---------------------------------------------------------------------------------------------

/** Sender vessel for a vessel-only command, or a rejection. */
function senderVessel(state: SessionState, actor: Actor): Vessel | HandlerResult {
  if (actor.kind !== "vessel") return reject("forbidden", "Only a vessel may send this command");
  const v = state.vessels.find((x) => x.vesselId === actor.vesselId);
  if (!v) return reject("invalidTarget", "Unknown vessel");
  if (v.severed) return reject("vesselSevered", "This vessel is severed");
  return v;
}

const isRejection = (x: Vessel | HandlerResult): x is HandlerResult => "ok" in x;

function interact(state: SessionState, actor: Actor, kind: string, ctx: Ctx): HandlerResult {
  if (state.phase !== "running") return reject("invalidPhase", "interact is only valid while running");
  const sender = senderVessel(state, actor);
  if (isRejection(sender)) return sender;
  if (typeof kind !== "string" || kind === "") return reject("invalidCommand", "Missing interaction kind");

  const w = newWork(
    {
      ...state,
      spirit: {
        ...state.spirit,
        memory: appendMemoryEntry(state.spirit.memory, {
          kind: "interaction",
          at: ctx.now,
          vesselId: sender.vesselId,
          data: { interaction: boundedText(kind) },
        }),
      },
    },
    ctx,
  );
  outcome(w, "interaction", sender.vesselId);
  const err = settleTriggers(w, [{ type: "interaction", kind, role: sender.role }]);
  if (err) return reject(err.code, err.message);
  return { ok: true, state: w.state, events: w.events };
}

/**
 * Wrong-vessel rule: the puzzle's own role may always submit. Any OTHER connected, unsevered
 * vessel whose role is in the scene's compatibleRoles may submit only while NO connected,
 * unsevered vessel holds the puzzle's role, so a lost vessel never blocks an essential puzzle.
 */
function mayAnswer(state: SessionState, sender: Vessel, puzzleRole: string): boolean {
  if (sender.role === puzzleRole) return true;
  const roleVesselPresent = state.vessels.some(
    (v) => v.role === puzzleRole && v.connected && !v.severed,
  );
  if (roleVesselPresent) return false;
  return isCompatible(sender, compatibleRolesOfScene(state.experience, state.spirit.currentSceneId));
}

function submitPuzzle(
  state: SessionState,
  actor: Actor,
  puzzleId: string,
  answer: string,
  ctx: Ctx,
): HandlerResult {
  if (state.phase !== "running") return reject("invalidPhase", "submitPuzzle is only valid while running");
  const sender = senderVessel(state, actor);
  if (isRejection(sender)) return sender;
  const node = state.experience.nodes.find((n) => n.id === state.spirit.currentNodeId);
  const puzzle = state.experience.puzzles.find((p) => p.id === puzzleId);
  if (
    !node ||
    !puzzle ||
    !node.activePuzzleIds.includes(puzzleId) ||
    state.solvedPuzzleIds.includes(puzzleId)
  ) {
    return reject("puzzleNotActive", "That puzzle is not active");
  }
  if (!mayAnswer(state, sender, puzzle.role)) {
    return reject("forbidden", "This puzzle belongs to another vessel role");
  }

  // The answer is compared and discarded: never stored in events, memory or lastSaid.
  const given = normalizeAnswer(typeof answer === "string" ? answer : "");
  const correct = puzzle.acceptedAnswers.some((a) => normalizeAnswer(a) === given);
  const w = newWork(state, ctx);

  if (!correct) {
    w.events.push({ type: "puzzleFailed", puzzleId });
    w.state = {
      ...w.state,
      spirit: {
        ...w.state.spirit,
        memory: appendMemoryEntry(w.state.spirit.memory, {
          kind: "puzzleFailed",
          at: ctx.now,
          vesselId: sender.vesselId,
          data: { puzzleId },
        }),
      },
    };
    outcome(w, "puzzleFailed", sender.vesselId);
    return { ok: true, state: w.state, events: w.events };
  }

  w.events.push({ type: "puzzleSolved", puzzleId });
  w.state = {
    ...w.state,
    solvedPuzzleIds: [...w.state.solvedPuzzleIds, puzzleId],
    spirit: {
      ...w.state.spirit,
      memory: appendMemoryEntry(w.state.spirit.memory, {
        kind: "puzzleSolved",
        at: ctx.now,
        vesselId: sender.vesselId,
        data: { puzzleId },
      }),
    },
  };
  outcome(w, "puzzleSolved", sender.vesselId);
  w.pending = [{ type: "puzzleSolved", puzzleId }];
  const err = runActionsThenSettle(w, puzzle.onSolve);
  if (err) return reject(err.code, err.message);
  return { ok: true, state: w.state, events: w.events };
}

function migrate(state: SessionState, targetVesselId: string, ctx: Ctx): HandlerResult {
  if (state.phase !== "running") return reject("invalidPhase", "migrate is only valid while running");
  const target = state.vessels.find((v) => v.vesselId === targetVesselId);
  const roles = compatibleRolesOfScene(state.experience, state.spirit.currentSceneId);
  if (!target || target.vesselId === state.spirit.activeVesselId || !isCompatible(target, roles)) {
    return reject("invalidTarget", "Target is not a compatible, connected vessel other than the active one");
  }
  const w = newWork(state, ctx);
  moveSpirit(w, target.vesselId);
  return { ok: true, state: w.state, events: w.events };
}

// ---------------------------------------------------------------------------------------------
// Presence, sever/restore, recovery (task 3.4)
//
// The reducer never sets timers. Losing the ACTIVE vessel while running records
// `pendingRecovery { vesselId, graceDeadline: ctx.now + graceMs }` and sets lifecycle
// `recovering`; the server schedules `graceExpired` from that deadline. Sever uses the same path.
//
// `graceExpired` is REJECTED (`invalidPhase`, state unchanged, no revision bump) unless it matches
// the pending recovery (same vesselId), the session is running and `ctx.now >= graceDeadline`.
// A cancelled, stale, early or repeated `graceExpired` is therefore harmless and idempotent.
// ---------------------------------------------------------------------------------------------

/**
 * Moves the spirit to `target` as a recovery: one `spiritRecovered`, the `recovered` mood outcome
 * and one `recovery` memory entry. Clears any pending recovery and leaves the session running.
 * Identity, memory, clues, scene and node are untouched.
 */
function recoverSpirit(
  state: SessionState,
  target: Vessel,
  ctx: Ctx,
  events: UnstampedEvent[],
): SessionState {
  const from = state.spirit.activeVesselId;
  events.push({ type: "spiritRecovered", fromVesselId: from, toVesselId: target.vesselId });
  let spirit = applyOutcome(state.spirit, "recovered", target.vesselId, ctx, events);
  spirit = {
    ...spirit,
    lifecycle: "manifested",
    activeVesselId: target.vesselId,
    memory: appendMemoryEntry(spirit.memory, {
      kind: "recovery",
      at: ctx.now,
      vesselId: target.vesselId,
      data: { from: from ?? "", to: target.vesselId },
    }),
  };
  return { ...state, phase: "running", pauseReason: null, pendingRecovery: null, spirit };
}

/**
 * If paused for `noCompatibleVessel` and a Compatible_Vessel now exists, recover to the first one
 * by Fallback_Order and resume. Returns null when nothing applies. Keeps memory, clues, scene, node.
 */
function autoResume(state: SessionState, ctx: Ctx, events: UnstampedEvent[]): SessionState | null {
  if (state.phase !== "paused" || state.pauseReason !== "noCompatibleVessel") return null;
  const roles = compatibleRolesOfScene(state.experience, state.spirit.currentSceneId);
  const target = pickFallbackVessel(state.vessels, roles, null);
  if (!target) return null;
  const recovered = recoverSpirit(state, target, ctx, events);
  events.push({ type: "sessionResumed" });
  return recovered;
}

/**
 * Applies the consequences of the ACTIVE vessel having just been lost (disconnect or sever).
 * While running: lifecycle `recovering`, grace window recorded, `vesselLost` mood outcome.
 * While host-paused (or any other phase): only the presence change is recorded.
 */
function startGraceIfActive(
  state: SessionState,
  vesselId: string,
  ctx: Ctx,
  events: UnstampedEvent[],
): SessionState {
  if (state.spirit.activeVesselId !== vesselId) return state;
  // Lost while paused: no grace window; clear the id so recovery happens at resume.
  if (state.phase === "paused") return { ...state, spirit: { ...state.spirit, activeVesselId: null } };
  if (state.phase !== "running") return state;
  const lost: SessionState = {
    ...state,
    pendingRecovery: { vesselId, graceDeadline: ctx.now + state.graceMs },
    spirit: { ...state.spirit, lifecycle: "recovering" },
  };
  return {
    ...lost,
    spirit: applyOutcome(lost.spirit, "vesselLost", vesselId, ctx, events),
  };
}

function vesselDisconnected(state: SessionState, vesselId: string, ctx: Ctx): HandlerResult {
  const v = state.vessels.find((x) => x.vesselId === vesselId);
  if (!v) return reject("invalidTarget", "Unknown vessel");
  if (!v.connected) return reject("invalidTarget", "Vessel is already disconnected");
  const events: UnstampedEvent[] = [];
  let next = withVessel(state, vesselId, { connected: false });
  if (state.spirit.activeVesselId === vesselId && state.phase !== "ended") {
    events.push({ type: "vesselLost", vesselId });
    next = startGraceIfActive(next, vesselId, ctx, events);
  }
  return { ok: true, state: next, events };
}

function vesselConnected(state: SessionState, vesselId: string, ctx: Ctx): HandlerResult {
  const v = state.vessels.find((x) => x.vesselId === vesselId);
  if (!v) return reject("invalidTarget", "Unknown vessel");
  if (v.severed) return reject("vesselSevered", "This vessel is severed");
  if (v.connected) return reject("invalidTarget", "Vessel is already connected");
  const events: UnstampedEvent[] = [];
  const connected = withVessel(state, vesselId, { connected: true });
  // Reconnect within the grace window: cancel the recovery, the spirit stays where it is.
  if (
    state.phase === "running" &&
    state.pendingRecovery?.vesselId === vesselId &&
    state.spirit.activeVesselId === vesselId
  ) {
    return { ok: true, state: recoverSpirit(connected, { ...v, connected: true }, ctx, events), events };
  }
  const resumed = autoResume(connected, ctx, events);
  return { ok: true, state: resumed ?? connected, events };
}

function graceExpired(state: SessionState, vesselId: string, ctx: Ctx): HandlerResult {
  const pending = state.pendingRecovery;
  if (
    !pending ||
    pending.vesselId !== vesselId ||
    state.phase !== "running" ||
    state.spirit.activeVesselId !== vesselId ||
    ctx.now < pending.graceDeadline
  ) {
    return reject("invalidPhase", "No matching recovery is pending for that vessel");
  }
  const roles = compatibleRolesOfScene(state.experience, state.spirit.currentSceneId);
  const target = pickFallbackVessel(state.vessels, roles, vesselId);
  const events: UnstampedEvent[] = [];
  if (target) return { ok: true, state: recoverSpirit(state, target, ctx, events), events };
  events.push({ type: "sessionPaused", reason: "noCompatibleVessel" });
  return {
    ok: true,
    state: {
      ...state,
      phase: "paused",
      pauseReason: "noCompatibleVessel",
      pendingRecovery: null,
      spirit: { ...state.spirit, lifecycle: "paused", activeVesselId: null },
    },
    events,
  };
}

function severVessel(state: SessionState, vesselId: string, ctx: Ctx): HandlerResult {
  const v = state.vessels.find((x) => x.vesselId === vesselId);
  if (!v) return reject("invalidTarget", "Unknown vessel");
  if (v.severed) return reject("invalidTarget", "Vessel is already severed");
  const events: UnstampedEvent[] = [{ type: "vesselSevered", vesselId }, { type: "vesselLost", vesselId }];
  let next = withVessel(state, vesselId, { severed: true, connected: false });
  // Same grace path as a disconnect, only when the vessel was connected (an already-lost active
  // vessel keeps its existing grace window).
  if (v.connected) next = startGraceIfActive(next, vesselId, ctx, events);
  return { ok: true, state: next, events };
}

function restoreVessel(state: SessionState, vesselId: string, ctx: Ctx): HandlerResult {
  const v = state.vessels.find((x) => x.vesselId === vesselId);
  if (!v) return reject("invalidTarget", "Unknown vessel");
  if (!v.severed) return reject("invalidTarget", "Vessel is not severed");
  const events: UnstampedEvent[] = [{ type: "vesselRestored", vesselId }];
  // Clears `severed` only. The device rejoins itself (vesselConnected); the ghost is not moved.
  const restored = withVessel(state, vesselId, { severed: false });
  const resumed = autoResume(restored, ctx, events);
  return { ok: true, state: resumed ?? restored, events };
}
