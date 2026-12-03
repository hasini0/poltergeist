/**
 * LOCAL FALLBACK (no network). An in-browser stand-in for the server's session store and gateway,
 * used only when the real Socket.IO server cannot be reached.
 *
 * It contains NO game logic. Every rule comes from Kiro's shared engine, called the same way the
 * server calls it (server/src/sessions/sessionStore.ts, presence.ts and sockets/gateway.ts):
 *   create  → validateExperience, then createSessionState
 *   join    → registerVessel, then reduce(vesselConnected) as the system actor
 *   rejoin  → reduce(vesselConnected); a severed vessel is refused with `vesselSevered`
 *   command → reduce(command, actor) with the actor taken from the socket's binding, never the payload
 *   grace   → after every accepted command, one timer follows state.pendingRecovery and sends
 *             reduce(graceExpired) at its deadline
 *   output  → projectForHost / projectForVessel snapshots, then that revision's events
 *
 * LocalSocket speaks the same events as the Socket.IO contract (ClientToServerEvents /
 * ServerToClientEvents), so useLink, its snapshot/event guards and every screen run unchanged.
 * Everything lives in this tab's memory: there is no persistence, no other device and no network.
 */
import {
  ClientCommandSchema,
  createSessionState,
  effectiveIntensity,
  projectForHost,
  projectForVessel,
  reduce,
  registerVessel,
  validateExperience,
  type Actor,
  type AttachAck,
  type Command,
  type CommandAck,
  type CreateAck,
  type CreatePayload,
  type Ctx,
  type DomainEvent,
  type EngineError,
  type HostAttachPayload,
  type Intensity,
  type JoinAck,
  type JoinPayload,
  type RejoinPayload,
  type SessionState,
  type Snapshot,
} from "@poltergeist/shared";

/** Random URL-safe id (works on plain-HTTP origins and in Node). */
function newId(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

const err = (code: EngineError["code"], message: string): EngineError => ({ code, message });
const NOT_AUTHORIZED = () => err("notAuthorized", "This invitation is not valid.");
const SYSTEM: Actor = { kind: "system" };

type Binding = { kind: "host" } | { kind: "vessel"; vesselId: string };

interface LocalSession {
  state: SessionState;
  joinToken: string;
  hostCredential: string;
  vesselCredentials: Map<string, string>;
  bindings: Map<LocalSocket, Binding>;
  grace: { vesselId: string; deadline: number; handle: ReturnType<typeof setTimeout> } | null;
}

export interface LocalHauntOptions {
  /** Clock override for tests. Defaults to Date.now. */
  now?: () => number;
}

export class LocalHaunt {
  private readonly sessions = new Map<string, LocalSession>();
  private readonly now: () => number;

  constructor(opts: LocalHauntOptions = {}) {
    this.now = opts.now ?? (() => Date.now());
  }

  private ctx(): Ctx {
    return { now: this.now(), newId };
  }

  /** A socket-shaped client of this local engine. */
  openSocket(): LocalSocket {
    return new LocalSocket(this);
  }

  /** Stop every timer and forget every session. */
  dispose(): void {
    for (const s of this.sessions.values()) if (s.grace) clearTimeout(s.grace.handle);
    this.sessions.clear();
  }

  /** Test hook: the authoritative state of a session (read only). */
  stateOf(sessionId: string): SessionState | undefined {
    return this.sessions.get(sessionId)?.state;
  }

  // ---- handlers (mirroring the gateway) --------------------------------------------------------

  create(payload: CreatePayload): CreateAck {
    const validation = validateExperience(payload?.experience);
    if (!validation.ok) {
      return {
        ok: false,
        error: { code: "invalidExperience", message: "Experience failed validation", issues: validation.errors.map((e) => `${e.path}: ${e.message}`) },
      };
    }
    const state = createSessionState(
      validation.experience,
      { ...(payload.intensity ? { intensity: payload.intensity } : {}), ...(payload.graceMs !== undefined ? { graceMs: payload.graceMs } : {}) },
      this.ctx(),
    );
    const joinToken = newId();
    const hostCredential = newId();
    this.sessions.set(state.sessionId, { state, joinToken, hostCredential, vesselCredentials: new Map(), bindings: new Map(), grace: null });
    return { ok: true, sessionId: state.sessionId, hostCredential, joinToken, joinPath: `/join/${encodeURIComponent(state.sessionId)}?t=${encodeURIComponent(joinToken)}` };
  }

  hostAttach(socket: LocalSocket, p: HostAttachPayload): AttachAck {
    const s = this.sessions.get(p?.sessionId);
    if (!s || p.hostCredential !== s.hostCredential) return { ok: false, error: NOT_AUTHORIZED() };
    this.bind(s, socket, { kind: "host" });
    return { ok: true, snapshot: this.snapshotFor(s, { kind: "host" })! };
  }

  join(socket: LocalSocket, p: JoinPayload): JoinAck {
    const s = this.sessions.get(p?.sessionId);
    if (!s || p.joinToken !== s.joinToken) return { ok: false, error: NOT_AUTHORIZED() };
    const vesselId = newId();
    const registered = registerVessel(s.state, { vesselId, virtual: p.virtual === true }, this.ctx());
    if (!registered.ok) return { ok: false, error: registered.error };
    s.state = registered.state;
    const reconnectCredential = newId();
    s.vesselCredentials.set(vesselId, reconnectCredential);
    this.bind(s, socket, { kind: "vessel", vesselId });
    const connected = this.submit(s, { type: "vesselConnected", commandId: newId(), vesselId }, SYSTEM);
    if (!connected.ok) {
      s.bindings.delete(socket);
      return { ok: false, error: connected.error };
    }
    return { ok: true, vesselId, reconnectCredential, snapshot: this.snapshotFor(s, { kind: "vessel", vesselId })! };
  }

  rejoin(socket: LocalSocket, p: RejoinPayload): AttachAck {
    const s = this.sessions.get(p?.sessionId);
    const vessel = s?.state.vessels.find((v) => v.vesselId === p.vesselId);
    if (!s || !vessel || s.vesselCredentials.get(vessel.vesselId) !== p.reconnectCredential) return { ok: false, error: NOT_AUTHORIZED() };
    if (vessel.severed) return { ok: false, error: err("vesselSevered", "This vessel has been severed") };
    this.bind(s, socket, { kind: "vessel", vesselId: vessel.vesselId });
    const connected = this.submit(s, { type: "vesselConnected", commandId: newId(), vesselId: vessel.vesselId }, SYSTEM);
    if (!connected.ok) {
      // "Already connected" is a harmless no-op, exactly as on the server.
      const now = s.state.vessels.find((v) => v.vesselId === vessel.vesselId);
      if (!(now && now.connected && !now.severed)) {
        s.bindings.delete(socket);
        return { ok: false, error: connected.error };
      }
    }
    return { ok: true, snapshot: this.snapshotFor(s, { kind: "vessel", vesselId: vessel.vesselId })! };
  }

  command(socket: LocalSocket, raw: unknown): CommandAck {
    const found = this.findBinding(socket);
    if (!found) return { ok: false, error: NOT_AUTHORIZED() };
    const [s, binding] = found;
    // Same gate as the gateway: system commands are not in ClientCommandSchema, so they fail here.
    const parsed = ClientCommandSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: err("invalidCommand", "Invalid command") };
    const command = parsed.data;
    const actor: Actor = binding.kind === "host" ? { kind: "host" } : { kind: "vessel", vesselId: binding.vesselId };
    const out = this.submit(s, command, actor);
    if (!out.ok) return { ok: false, error: out.error, commandId: command.commandId };
    if (command.type === "severVessel") this.severSocket(s, command.vesselId);
    return { ok: true, revision: out.revision };
  }

  /** A socket went away (tab cleared, sever, retry). Mirrors gateway.onSocketDisconnect. */
  socketClosed(socket: LocalSocket, cause: "deliberate" | "network"): void {
    const found = this.findBinding(socket);
    if (!found) return;
    const [s, binding] = found;
    s.bindings.delete(socket);
    if (binding.kind !== "vessel") return;
    const vessel = s.state.vessels.find((v) => v.vesselId === binding.vesselId);
    if (!vessel || !vessel.connected) return; // already lost (e.g. severed): nothing to submit
    this.submit(s, { type: "vesselDisconnected", commandId: newId(), vesselId: binding.vesselId, cause }, SYSTEM);
  }

  // ---- internals -------------------------------------------------------------------------------

  private bind(s: LocalSession, socket: LocalSocket, who: Binding): void {
    // One identity per seat: a newer socket for the same identity replaces the older one.
    for (const [other, b] of s.bindings) {
      const same = b.kind === who.kind && (b.kind === "host" || (who.kind === "vessel" && b.vesselId === who.vesselId));
      if (same && other !== socket) s.bindings.delete(other);
    }
    s.bindings.set(socket, who);
  }

  private findBinding(socket: LocalSocket): [LocalSession, Binding] | null {
    for (const s of this.sessions.values()) {
      const b = s.bindings.get(socket);
      if (b) return [s, b];
    }
    return null;
  }

  private snapshotFor(s: LocalSession, who: Binding): Snapshot | null {
    if (who.kind === "host") return { for: "host", view: projectForHost(s.state, s.joinToken) };
    const view = projectForVessel(s.state, who.vesselId);
    return view ? { for: "vessel", view } : null;
  }

  /** Run one command through the reducer; on success broadcast and re-sync the grace timer. */
  private submit(s: LocalSession, command: Command, actor: Actor): { ok: true; revision: number } | { ok: false; error: EngineError } {
    const r = reduce(s.state, command, actor, this.ctx());
    if (!r.ok) return r;
    s.state = r.state;
    this.broadcast(s, r.events);
    this.syncGrace(s);
    return { ok: true, revision: r.state.revision };
  }

  /** snapshot(R) then events(R), per recipient; `said` lines collapsed to the recipient's own intensity. */
  private broadcast(s: LocalSession, events: DomainEvent[]): void {
    for (const [socket, who] of s.bindings) {
      const snap = this.snapshotFor(s, who);
      if (!snap) continue;
      socket.deliver("snapshot", snap);
      const intensity = this.intensityOf(s, who);
      if (!intensity) continue;
      for (const e of events) {
        socket.deliver("event", e.type === "said" ? { ...e, lines: { friendly: e.lines[intensity], haunted: e.lines[intensity] } } : e);
      }
    }
  }

  private intensityOf(s: LocalSession, who: Binding): Intensity | null {
    if (who.kind === "host") return s.state.sessionDefaultIntensity;
    const v = s.state.vessels.find((x) => x.vesselId === who.vesselId);
    return v ? effectiveIntensity(s.state.sessionDefaultIntensity, v.preferences.intensityOverride) : null;
  }

  /** One timer per session that follows state.pendingRecovery (as server presence.sync does). */
  private syncGrace(s: LocalSession): void {
    const pending = s.state.pendingRecovery;
    if (s.grace && pending && s.grace.vesselId === pending.vesselId && s.grace.deadline === pending.graceDeadline) return;
    if (s.grace) clearTimeout(s.grace.handle);
    s.grace = null;
    if (!pending) return;
    const { vesselId, graceDeadline: deadline } = pending;
    const fire = () => {
      if (!s.grace || s.grace.vesselId !== vesselId || s.grace.deadline !== deadline) return;
      const remaining = deadline - this.now();
      if (remaining > 0) {
        s.grace = { vesselId, deadline, handle: setTimeout(fire, remaining) };
        return;
      }
      s.grace = null;
      // A stale graceExpired is rejected by the reducer: a normal no-op.
      this.submit(s, { type: "graceExpired", commandId: newId(), vesselId }, SYSTEM);
    };
    s.grace = { vesselId, deadline, handle: setTimeout(fire, Math.max(0, deadline - this.now())) };
  }

  /** Same as the gateway: tell the severed vessel, then drop its connection. */
  private severSocket(s: LocalSession, vesselId: string): void {
    for (const [socket, b] of s.bindings) {
      if (b.kind !== "vessel" || b.vesselId !== vesselId) continue;
      socket.deliver("vessel:severed", { sessionId: s.state.sessionId, vesselId });
      s.bindings.delete(socket);
      socket.serverDisconnect();
    }
  }
}

type Listener = (...args: never[]) => void;

/**
 * The subset of the Socket.IO client that useLink and useHostSession use: on, removeAllListeners,
 * connect, disconnect, connected, timeout(ms).emitWithAck(event, payload).
 * Pushes and acks are delivered on later microtasks, in the same order the server sends them.
 */
export class LocalSocket {
  connected = false;
  private listeners = new Map<string, Set<Listener>>();

  constructor(private readonly engine: LocalHaunt) {
    queueMicrotask(() => this.connect());
  }

  on(event: string, cb: Listener): this {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(cb);
    return this;
  }

  removeAllListeners(): this {
    this.listeners.clear();
    return this;
  }

  connect(): this {
    if (this.connected) return this;
    this.connected = true;
    this.deliver("connect");
    return this;
  }

  disconnect(): this {
    if (!this.connected) return this;
    this.connected = false;
    this.engine.socketClosed(this, "deliberate");
    this.deliver("disconnect", "io client disconnect");
    return this;
  }

  /** Called by the engine host (sever). */
  serverDisconnect(): void {
    if (!this.connected) return;
    this.connected = false;
    this.deliver("disconnect", "io server disconnect");
  }

  timeout(_ms: number) {
    return { emitWithAck: (event: string, payload: unknown) => this.emitWithAck(event, payload) };
  }

  emitWithAck(event: string, payload: unknown): Promise<unknown> {
    return new Promise((resolve) => {
      queueMicrotask(() => {
        const e = this.engine;
        const p = payload as never;
        let ack: unknown;
        try {
          if (event === "session:create") ack = e.create(p);
          else if (!this.connected) ack = { ok: false, error: err("internal", "Not connected to the local engine.") };
          else if (event === "session:hostAttach") ack = e.hostAttach(this, p);
          else if (event === "session:join") ack = e.join(this, p);
          else if (event === "session:rejoin") ack = e.rejoin(this, p);
          else if (event === "command") ack = e.command(this, p);
          else ack = { ok: false, error: err("invalidCommand", "Unknown event") };
        } catch {
          ack = { ok: false, error: err("internal", "The local engine failed.") };
        }
        // Acks after the pushes queued by the same command, as the server replies after broadcast.
        queueMicrotask(() => resolve(ack));
      });
    });
  }

  deliver(event: string, ...args: unknown[]): void {
    queueMicrotask(() => {
      for (const cb of [...(this.listeners.get(event) ?? [])]) (cb as (...a: unknown[]) => void)(...args);
    });
  }
}
