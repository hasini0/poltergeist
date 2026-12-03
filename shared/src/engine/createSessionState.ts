import type { Experience } from "../schema/experience.ts";
import type { Intensity } from "../schema/preferences.ts";
import type { SessionState } from "../schema/sessionState.ts";
import type { Ctx } from "./ctx.ts";
import { emptyMemory } from "./memory.ts";

export interface CreateSessionOpts {
  /** Default "friendly". */
  readonly intensity?: Intensity;
  /** Default 3000, must be 1000..60000. */
  readonly graceMs?: number;
  /** Default ctx.newId(). */
  readonly sessionId?: string;
}

export const DEFAULT_GRACE_MS = 3000;
export const INITIAL_ENERGY = 50;
export const INITIAL_TRUST = 20;

/**
 * The one initial-state constructor (server and Local Fallback). Deterministic for equal
 * inputs; time and ids come only from ctx. Does not validate the experience
 * (callers run validateExperience first). Out-of-range graceMs is clamped to 1000..60000.
 */
export function createSessionState(
  experience: Experience,
  opts: CreateSessionOpts,
  ctx: Ctx,
): SessionState {
  const sessionId = opts.sessionId ?? ctx.newId();
  const spiritId = ctx.newId();
  const graceMs = Math.min(60000, Math.max(1000, Math.trunc(opts.graceMs ?? DEFAULT_GRACE_MS)));
  return {
    sessionId,
    experience,
    phase: "lobby",
    pauseReason: null,
    spirit: {
      id: spiritId,
      name: experience.spiritName,
      lifecycle: "dormant",
      mood: experience.initialMood,
      energy: INITIAL_ENERGY,
      trust: INITIAL_TRUST,
      memory: emptyMemory(),
      unlockedClueIds: [],
      unlockedFolkloreIds: [],
      currentSceneId: experience.startSceneId,
      currentNodeId: experience.startNodeId,
      activeVesselId: null,
    },
    vessels: [],
    solvedPuzzleIds: [],
    graceMs,
    lastSaid: null,
    pendingRecovery: null,
    sessionDefaultIntensity: opts.intensity ?? "friendly",
    eventLog: [],
    revision: 0,
    nextSeq: 0,
  };
}
