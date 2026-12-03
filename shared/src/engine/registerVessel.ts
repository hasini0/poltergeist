import type { EngineError } from "../protocol/errors.ts";
import type { PresentationPreferences } from "../schema/preferences.ts";
import type { SessionState } from "../schema/sessionState.ts";
import type { Vessel } from "../schema/vessel.ts";
import type { Ctx } from "./ctx.ts";

/** Hard limit on vessels in one session (Requirement 3.10). */
export const MAX_VESSELS_PER_SESSION = 16;

/** Default Presentation_Preferences for a new vessel (Requirement 4.6). */
export const DEFAULT_VESSEL_PREFERENCES: PresentationPreferences = {
  intensityOverride: "default",
  reducedMotion: false,
  captions: true,
  sound: false,
};

export type RegisterVesselResult =
  | { readonly ok: true; readonly state: SessionState }
  | { readonly ok: false; readonly error: EngineError };

/**
 * Registers a vessel in the session state.
 *
 * Pure and deterministic: no clock, randomness, ids, credentials or I/O. The caller supplies
 * `vesselId` (the server mints it; the Local Fallback takes it from its own `ctx.newId()`).
 * The input state is never mutated; a new state is returned.
 *
 * Adds `{ seq: state.nextSeq, role: null, connected: false, severed: false }` with default
 * preferences and sets `nextSeq` to `seq + 1`.
 *
 * Does NOT bump `revision` and emits no event. The revision increases when the gateway's
 * `vesselConnected` system command is accepted after join.
 *
 * Fails with `capacity` when the session already holds `opts.maxVessels` vessels
 * (default and upper bound `MAX_VESSELS_PER_SESSION`), and with `invalidTarget` when
 * `vesselId` is already registered.
 *
 * `ctx` is accepted for signature parity with `reduce`; it is not read.
 */
export function registerVessel(
  state: SessionState,
  input: { readonly vesselId: string; readonly virtual?: boolean },
  _ctx: Ctx,
  opts: { readonly maxVessels?: number } = {},
): RegisterVesselResult {
  const requested = opts.maxVessels;
  const max =
    requested !== undefined && Number.isFinite(requested)
      ? Math.max(0, Math.min(MAX_VESSELS_PER_SESSION, Math.floor(requested)))
      : MAX_VESSELS_PER_SESSION;

  if (state.vessels.some((v) => v.vesselId === input.vesselId)) {
    return { ok: false, error: { code: "invalidTarget", message: "Vessel is already registered" } };
  }
  if (state.vessels.length >= max) {
    return { ok: false, error: { code: "capacity", message: "This session is full" } };
  }

  const seq = state.nextSeq;
  const vessel: Vessel = {
    vesselId: input.vesselId,
    seq,
    role: null,
    virtual: input.virtual === true,
    connected: false,
    severed: false,
    preferences: { ...DEFAULT_VESSEL_PREFERENCES },
  };
  return { ok: true, state: { ...state, vessels: [...state.vessels, vessel], nextSeq: seq + 1 } };
}
