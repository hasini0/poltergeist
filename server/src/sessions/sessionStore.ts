import type { EngineError, Intensity, SessionState, Vessel } from "@poltergeist/shared";
import { IntensitySchema, createSessionState, registerVessel, validateExperience } from "@poltergeist/shared";
import { systemClock } from "./clock.ts";
import type { Clock, TimerHandle } from "./clock.ts";
import {
  mintHostCredential,
  mintJoinToken,
  mintReconnectCredential,
  mintSessionId,
  mintVesselId,
  safeEqual,
} from "./tokens.ts";

export const DEFAULT_MAX_SESSIONS = 50;
export const DEFAULT_MAX_VESSELS_PER_SESSION = 16;
export const DEFAULT_CREATE_RATE_MAX = 10;
export const DEFAULT_CREATE_RATE_WINDOW_MS = 60_000;
export const DEFAULT_GRACE_MS_STORE = 3000;
export const COMMAND_ID_CACHE_MAX = 500;
export const MIN_GRACE_MS = 1000;
export const MAX_GRACE_MS = 60_000;

export type StoreResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: EngineError };

/** Who a socket is bound to. A socket is bound to at most one identity (one socket, one vessel). */
export type SocketBinding =
  | { readonly sessionId: string; readonly kind: "host" }
  | { readonly sessionId: string; readonly kind: "vessel"; readonly vesselId: string };

/**
 * Internal record. Credentials live here, never in `state` (which feeds projections and the event log).
 * `state` is replaced (not mutated) by the command queue after each accepted command.
 */
export interface SessionRecord {
  readonly sessionId: string;
  state: SessionState;
  readonly joinToken: string;
  readonly hostCredential: string;
  /** vesselId -> reconnectCredential. Kept out of SessionState. */
  readonly vesselCredentials: Map<string, string>;
  /** Current host socket id, or null. */
  hostSocketId: string | null;
  /** vesselId -> current socket id. */
  readonly vesselSocketIds: Map<string, string>;
  /** commandId -> revision it produced. Insertion-ordered; capped at COMMAND_ID_CACHE_MAX. */
  readonly commandIds: Map<string, number>;
  /** vesselId -> pending grace timer (owned by presence; the store only cancels them on delete). */
  readonly graceTimers: Map<string, TimerHandle>;
  readonly createdAt: number;
  lastActivityAt: number;
}

export interface SessionStoreOptions {
  readonly clock?: Clock;
  readonly maxSessions?: number;
  readonly maxVesselsPerSession?: number;
  readonly createRateMax?: number;
  readonly createRateWindowMs?: number;
  readonly defaultGraceMs?: number;
}

export interface CreateSessionInput {
  /** Untrusted experience JSON (inline). */
  readonly experience: unknown;
  readonly intensity?: unknown;
  readonly graceMs?: unknown;
  /** Rate-limit key, normally the client address. */
  readonly rateKey: string;
}

export interface CreatedSession {
  readonly sessionId: string;
  readonly joinToken: string;
  readonly hostCredential: string;
  readonly joinPath: string;
}

export interface AddedVessel {
  readonly vesselId: string;
  readonly reconnectCredential: string;
  readonly seq: number;
}

const NOT_AUTHORIZED: EngineError = { code: "notAuthorized", message: "Not authorized" };
const fail = (error: EngineError): { readonly ok: false; readonly error: EngineError } => ({ ok: false, error });
const ok = <T>(value: T): StoreResult<T> => ({ ok: true, value });
/** A fresh object per call so callers cannot share mutable data. */
const notAuthorized = () => fail({ ...NOT_AUTHORIZED });

/** Used so an unknown session does the same comparison work as a known one. */
const DUMMY_SECRET = mintJoinToken();

export const joinPathFor = (sessionId: string, joinToken: string): string =>
  `/join/${encodeURIComponent(sessionId)}?t=${encodeURIComponent(joinToken)}`;

export class SessionStore {
  private readonly records = new Map<string, SessionRecord>();
  private readonly bindings = new Map<string, SocketBinding>();
  private readonly createLog = new Map<string, number[]>();
  readonly clock: Clock;
  readonly maxSessions: number;
  readonly maxVesselsPerSession: number;
  private readonly createRateMax: number;
  private readonly createRateWindowMs: number;
  private readonly defaultGraceMs: number;

  constructor(opts: SessionStoreOptions = {}) {
    this.clock = opts.clock ?? systemClock;
    this.maxSessions = opts.maxSessions ?? DEFAULT_MAX_SESSIONS;
    this.maxVesselsPerSession = opts.maxVesselsPerSession ?? DEFAULT_MAX_VESSELS_PER_SESSION;
    this.createRateMax = opts.createRateMax ?? DEFAULT_CREATE_RATE_MAX;
    this.createRateWindowMs = opts.createRateWindowMs ?? DEFAULT_CREATE_RATE_WINDOW_MS;
    this.defaultGraceMs = opts.defaultGraceMs ?? DEFAULT_GRACE_MS_STORE;
  }

  // ---- Create ------------------------------------------------------------------------------

  createSession(input: CreateSessionInput): StoreResult<CreatedSession> {
    const now = this.clock.now();
    // Every attempt counts toward the rate limit, including rejected ones.
    if (!this.takeCreateSlot(input.rateKey, now)) {
      return fail({ code: "rateLimited", message: "Too many sessions created; try again shortly" });
    }
    if (this.records.size >= this.maxSessions) {
      return fail({ code: "capacity", message: "The server is at its session capacity" });
    }

    let graceMs = this.defaultGraceMs;
    if (input.graceMs !== undefined) {
      const g = input.graceMs;
      if (typeof g !== "number" || !Number.isInteger(g) || g < MIN_GRACE_MS || g > MAX_GRACE_MS) {
        return fail({ code: "invalidCommand", message: `graceMs must be an integer from ${MIN_GRACE_MS} to ${MAX_GRACE_MS}` });
      }
      graceMs = g;
    }
    let intensity: Intensity | undefined;
    if (input.intensity !== undefined) {
      const parsed = IntensitySchema.safeParse(input.intensity);
      if (!parsed.success) return fail({ code: "invalidCommand", message: "intensity must be friendly or haunted" });
      intensity = parsed.data;
    }

    const validation = validateExperience(input.experience);
    if (!validation.ok) {
      const tooLarge = validation.errors.some((e) => e.path === "(root)" && /bytes; the maximum is/.test(e.message));
      const issues = validation.errors.map((e) => `${e.path}: ${e.message}`);
      return fail(
        tooLarge
          ? { code: "payloadTooLarge", message: "Experience is too large", issues }
          : { code: "invalidExperience", message: "Experience failed validation", issues },
      );
    }

    const state = createSessionState(
      validation.experience,
      { graceMs, ...(intensity ? { intensity } : {}) },
      { now, newId: mintSessionId },
    );
    const joinToken = mintJoinToken();
    const hostCredential = mintHostCredential();
    this.records.set(state.sessionId, {
      sessionId: state.sessionId,
      state,
      joinToken,
      hostCredential,
      vesselCredentials: new Map(),
      hostSocketId: null,
      vesselSocketIds: new Map(),
      commandIds: new Map(),
      graceTimers: new Map(),
      createdAt: now,
      lastActivityAt: now,
    });
    return ok({
      sessionId: state.sessionId,
      joinToken,
      hostCredential,
      joinPath: joinPathFor(state.sessionId, joinToken),
    });
  }

  /** Sliding window: at most `createRateMax` attempts per key in `createRateWindowMs`. */
  private takeCreateSlot(key: string, now: number): boolean {
    const cutoff = now - this.createRateWindowMs;
    // Drop idle keys so the map cannot grow without bound.
    for (const [k, times] of this.createLog) {
      if (times.length === 0 || times[times.length - 1]! <= cutoff) this.createLog.delete(k);
    }
    const recent = (this.createLog.get(key) ?? []).filter((t) => t > cutoff);
    if (recent.length >= this.createRateMax) {
      this.createLog.set(key, recent);
      return false;
    }
    recent.push(now);
    this.createLog.set(key, recent);
    return true;
  }

  // ---- Lookup and authorization ------------------------------------------------------------

  getRecord(sessionId: string): SessionRecord | undefined {
    return this.records.get(sessionId);
  }

  get sessionCount(): number {
    return this.records.size;
  }

  listSessions(): SessionRecord[] {
    return [...this.records.values()];
  }

  /** Host authorization. Unknown session and wrong credential are indistinguishable. */
  authorizeHost(sessionId: unknown, hostCredential: unknown): StoreResult<SessionRecord> {
    const record = typeof sessionId === "string" ? this.records.get(sessionId) : undefined;
    const good = safeEqual(hostCredential, record ? record.hostCredential : DUMMY_SECRET);
    return record && good ? ok(record) : notAuthorized();
  }

  /** Participant join authorization by join token. */
  authorizeJoin(sessionId: unknown, joinToken: unknown): StoreResult<SessionRecord> {
    const record = typeof sessionId === "string" ? this.records.get(sessionId) : undefined;
    const good = safeEqual(joinToken, record ? record.joinToken : DUMMY_SECRET);
    return record && good ? ok(record) : notAuthorized();
  }

  // ---- Vessels -----------------------------------------------------------------------------

  /**
   * Authorize by join token and register a vessel (connected=false, role=null, next seq, default
   * preferences). Replaces `record.state` with a new object; no revision bump, no event.
   */
  addVessel(sessionId: unknown, joinToken: unknown, opts: { readonly virtual?: boolean } = {}): StoreResult<AddedVessel> {
    const auth = this.authorizeJoin(sessionId, joinToken);
    if (!auth.ok) return auth;
    const record = auth.value;
    const vesselId = mintVesselId();
    const registered = registerVessel(
      record.state,
      { vesselId, virtual: opts.virtual === true },
      { now: this.clock.now(), newId: mintVesselId },
      { maxVessels: this.maxVesselsPerSession },
    );
    if (!registered.ok) return fail(registered.error);
    const reconnectCredential = mintReconnectCredential();
    record.state = registered.state;
    record.vesselCredentials.set(vesselId, reconnectCredential);
    this.touch(record.sessionId);
    return ok({ vesselId, reconnectCredential, seq: registered.state.nextSeq - 1 });
  }

  /**
   * Authenticate a rejoin. Bad session / vessel / credential are indistinguishable (`notAuthorized`).
   * A valid credential for a severed vessel gets `vesselSevered` (only the credential holder sees it).
   */
  authenticateVessel(sessionId: unknown, vesselId: unknown, reconnectCredential: unknown): StoreResult<{ record: SessionRecord; vessel: Vessel }> {
    const record = typeof sessionId === "string" ? this.records.get(sessionId) : undefined;
    const vessel = record && typeof vesselId === "string" ? record.state.vessels.find((v) => v.vesselId === vesselId) : undefined;
    const expected = record && vessel ? record.vesselCredentials.get(vessel.vesselId) : undefined;
    const good = safeEqual(reconnectCredential, expected ?? DUMMY_SECRET);
    if (!record || !vessel || expected === undefined || !good) return notAuthorized();
    if (vessel.severed) return fail({ code: "vesselSevered", message: "This vessel has been severed" });
    return ok({ record, vessel });
  }

  // ---- Socket bindings (one socket, one identity) ------------------------------------------

  getBinding(socketId: string): SocketBinding | undefined {
    return this.bindings.get(socketId);
  }

  /**
   * Bind a socket to the host seat. Returns the previous host socket id (to evict), if any.
   * A socket already bound to another identity is refused with `forbidden`.
   */
  bindHost(record: SessionRecord, socketId: string): StoreResult<{ previousSocketId: string | null }> {
    const existing = this.bindings.get(socketId);
    if (existing && !(existing.kind === "host" && existing.sessionId === record.sessionId)) {
      return fail({ code: "forbidden", message: "This connection is already attached" });
    }
    const previousSocketId = record.hostSocketId !== socketId ? record.hostSocketId : null;
    if (previousSocketId) this.bindings.delete(previousSocketId);
    record.hostSocketId = socketId;
    this.bindings.set(socketId, { sessionId: record.sessionId, kind: "host" });
    return ok({ previousSocketId });
  }

  /** Bind a socket to a vessel. Returns the previous socket for that vessel (to evict), if any. */
  bindVessel(record: SessionRecord, vesselId: string, socketId: string): StoreResult<{ previousSocketId: string | null }> {
    const existing = this.bindings.get(socketId);
    if (existing && !(existing.kind === "vessel" && existing.sessionId === record.sessionId && existing.vesselId === vesselId)) {
      return fail({ code: "forbidden", message: "This connection is already attached" });
    }
    const prev = record.vesselSocketIds.get(vesselId) ?? null;
    const previousSocketId = prev !== socketId ? prev : null;
    if (previousSocketId) this.bindings.delete(previousSocketId);
    record.vesselSocketIds.set(vesselId, socketId);
    this.bindings.set(socketId, { sessionId: record.sessionId, kind: "vessel", vesselId });
    return ok({ previousSocketId });
  }

  /** Remove a socket's binding (on disconnect). Returns what it was bound to, if it was still current. */
  unbindSocket(socketId: string): SocketBinding | undefined {
    const binding = this.bindings.get(socketId);
    if (!binding) return undefined;
    this.bindings.delete(socketId);
    const record = this.records.get(binding.sessionId);
    if (record) {
      if (binding.kind === "host") {
        if (record.hostSocketId === socketId) record.hostSocketId = null;
      } else if (record.vesselSocketIds.get(binding.vesselId) === socketId) {
        record.vesselSocketIds.delete(binding.vesselId);
      }
    }
    return binding;
  }

  // ---- Command id cache --------------------------------------------------------------------

  /** Revision the earlier command with this id produced, if it is still in the cache. */
  lookupCommandId(record: SessionRecord, commandId: string): number | undefined {
    return record.commandIds.get(commandId);
  }

  rememberCommandId(record: SessionRecord, commandId: string, revision: number): void {
    record.commandIds.delete(commandId);
    record.commandIds.set(commandId, revision);
    while (record.commandIds.size > COMMAND_ID_CACHE_MAX) {
      const oldest = record.commandIds.keys().next();
      if (oldest.done) break;
      record.commandIds.delete(oldest.value);
    }
  }

  // ---- Lifecycle ---------------------------------------------------------------------------

  touch(sessionId: string): void {
    const record = this.records.get(sessionId);
    if (record) record.lastActivityAt = this.clock.now();
  }

  /** Delete a session, cancel its grace timers and drop its socket bindings. Returns the removed record. */
  deleteSession(sessionId: string): SessionRecord | undefined {
    const record = this.records.get(sessionId);
    if (!record) return undefined;
    for (const handle of record.graceTimers.values()) this.clock.clearTimeout(handle);
    record.graceTimers.clear();
    if (record.hostSocketId) this.bindings.delete(record.hostSocketId);
    for (const socketId of record.vesselSocketIds.values()) this.bindings.delete(socketId);
    this.records.delete(sessionId);
    return record;
  }
}
