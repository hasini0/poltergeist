import type {
  Actor,
  AttachAck,
  ClientToServerEvents,
  CommandAck,
  CreateAck,
  EngineError,
  JoinAck,
  ServerToClientEvents,
} from "@poltergeist/shared";
import {
  ClientCommandSchema,
  CommandIdSchema,
  HostAttachPayloadSchema,
  JoinPayloadSchema,
  RejoinPayloadSchema,
} from "@poltergeist/shared";
import type { Server, Socket } from "socket.io";
import { CommandQueue } from "../sessions/commandQueue.ts";
import type { AcceptedInfo } from "../sessions/commandQueue.ts";
import type { Clock } from "../sessions/clock.ts";
import { createPresence } from "../sessions/presence.ts";
import type { DisconnectCause, Presence } from "../sessions/presence.ts";
import type { SessionRecord, SessionStore, SocketBinding } from "../sessions/sessionStore.ts";
import { mintSessionId } from "../sessions/tokens.ts";
import { DEFAULT_MAX_CREATES_PER_SOCKET, clientKey, resolveTrustProxyHops } from "./clientKey.ts";
import { MAX_COMMAND_PAYLOAD_BYTES } from "./heartbeat.ts";
import { collapseEvent, recipientIntensity, snapshotFor } from "./project.ts";
import type { Recipient } from "./project.ts";

export type GatewayServer = Server<ClientToServerEvents, ServerToClientEvents>;
export type GatewaySocket = Socket<ClientToServerEvents, ServerToClientEvents>;

export interface GatewayOptions {
  readonly store: SessionStore;
  /** Clock for the command queue. Defaults to the store's clock. */
  readonly clock?: Clock;
  /** Id source for reducer ids and system commandIds. */
  readonly newId?: () => string;
  /** When it returns true (server shutting down) socket disconnects are only unbound, never submitted. */
  readonly isClosing?: () => boolean;
  /** Trusted proxy hops for the rate-limit key; see `resolveTrustProxyHops` for the default. */
  readonly trustProxyHops?: number;
  /** Successful session creates allowed per socket (default 3). */
  readonly maxCreatesPerSocket?: number;
}

export interface Gateway {
  /** The serial command queue. */
  readonly queue: CommandQueue;
  /** The single presence instance (grace timers) for this gateway. */
  readonly presence: Presence;
  /**
   * Called for every socket disconnect. Unbinds the socket; if it was a vessel's CURRENT binding
   * the vessel's loss goes through presence. A host disconnect only clears the host seat.
   */
  onSocketDisconnect(socket: GatewaySocket, reason: string): SocketBinding | undefined;
  /** Emit `snapshot` to every connected socket of ONE session (never global). */
  pushSnapshots(record: SessionRecord): void;
}

/** Client-initiated closes are deliberate; heartbeat and transport failures are network loss. */
function causeOf(reason: string): DisconnectCause {
  switch (reason) {
    case "client namespace disconnect":
    case "transport close":
    case "server namespace disconnect":
    case "server shutting down":
      return "deliberate";
    default:
      return "network"; // "ping timeout", "transport error", "parse error", unknown
  }
}

const err = (code: EngineError["code"], message: string): EngineError => ({ code, message });
const NOT_AUTHORIZED = (): EngineError => err("notAuthorized", "Not authorized");
const INTERNAL = (): EngineError => err("internal", "Internal error");

/** True when the payload serializes beyond `MAX_COMMAND_PAYLOAD_BYTES` (or cannot be measured). */
function oversized(payload: unknown): boolean {
  try {
    const json = JSON.stringify(payload);
    return json !== undefined && Buffer.byteLength(json, "utf8") > MAX_COMMAND_PAYLOAD_BYTES;
  } catch {
    return true;
  }
}
const TOO_LARGE = (): EngineError => err("payloadTooLarge", "Payload is too large");

/** Call the ack at most once and never throw; a missing ack (non-function) is ignored. */
function reply<T>(ack: unknown, value: T): void {
  if (typeof ack !== "function") return;
  try {
    (ack as (v: T) => void)(value);
  } catch {
    // A broken ack callback must not affect the server.
  }
}

/** Register every client->server handler on `io`. Returns the gateway handle. */
export function registerGateway(io: GatewayServer, opts: GatewayOptions): Gateway {
  const { store } = opts;
  const newId = opts.newId ?? mintSessionId;
  const trustProxyHops = resolveTrustProxyHops(opts.trustProxyHops);
  const maxCreatesPerSocket = opts.maxCreatesPerSocket ?? DEFAULT_MAX_CREATES_PER_SOCKET;
  const createdBySocket = new WeakMap<GatewaySocket, number>();

  const socketOf = (id: string): GatewaySocket | undefined => io.sockets.sockets.get(id);

  /** Connected recipients of one session, resolved from the record (isolation by construction). */
  function recipients(record: SessionRecord): Array<{ socket: GatewaySocket; who: Recipient }> {
    const out: Array<{ socket: GatewaySocket; who: Recipient }> = [];
    if (record.hostSocketId) {
      const s = socketOf(record.hostSocketId);
      if (s) out.push({ socket: s, who: { kind: "host" } });
    }
    for (const [vesselId, socketId] of record.vesselSocketIds) {
      const s = socketOf(socketId);
      if (s) out.push({ socket: s, who: { kind: "vessel", vesselId } });
    }
    return out;
  }

  /** snapshot(R) then events(R), per recipient. Runs synchronously inside the queue. */
  function broadcast(info: AcceptedInfo): void {
    const { record, state, events } = info;
    for (const { socket, who } of recipients(record)) {
      const snap = snapshotFor(record, state, who);
      if (!snap) continue;
      socket.emit("snapshot", snap);
      const intensity = recipientIntensity(state, who);
      if (!intensity) continue;
      for (const e of events) socket.emit("event", collapseEvent(e, intensity));
    }
  }

  const clock = opts.clock ?? store.clock;
  const queue = new CommandQueue({
    clock,
    newId,
    onAccepted: (info) => {
      broadcast(info);
      presence.sync(info.record);
    },
  });
  // Only dereferenced inside onAccepted, which runs after construction.
  const presence: Presence = createPresence({ queue, store, clock, newCommandId: newId });

  function pushSnapshots(record: SessionRecord): void {
    for (const { socket, who } of recipients(record)) {
      const snap = snapshotFor(record, record.state, who);
      if (snap) socket.emit("snapshot", snap);
    }
  }

  function evict(socketId: string | null): void {
    if (!socketId) return;
    // The binding was already replaced, so this disconnect is a no-op for presence.
    socketOf(socketId)?.disconnect(true);
  }

  function onSocketDisconnect(socket: GatewaySocket, reason: string): SocketBinding | undefined {
    // unbindSocket only returns a binding that was still current: an evicted or replaced socket
    // (or one whose session was deleted) has none, so it can never mark a reconnected vessel lost.
    const binding = store.unbindSocket(socket.id);
    if (!binding || binding.kind !== "vessel" || opts.isClosing?.()) return binding;
    const record = store.getRecord(binding.sessionId);
    if (!record) return binding;
    const vessel = record.state.vessels.find((v) => v.vesselId === binding.vesselId);
    // Already lost (for example after severVessel): nothing to submit, no revision bump.
    if (!vessel || !vessel.connected) return binding;
    // A rejected vesselDisconnected (stale or duplicate) is a normal no-op.
    void presence.onVesselDisconnected(record, binding.vesselId, causeOf(reason)).catch(() => undefined);
    return binding;
  }

  const systemConnected = (record: SessionRecord, vesselId: string) =>
    queue.submit(record, { command: { type: "vesselConnected", commandId: newId(), vesselId }, actor: { kind: "system" } });

  function onConnection(socket: GatewaySocket): void {
    socket.on("session:create", (payload, ack) => guard(ack, () => handleCreate(socket, payload, ack)));
    socket.on("session:hostAttach", (payload, ack) => guard(ack, () => handleHostAttach(socket, payload, ack)));
    socket.on("session:join", (payload, ack) => guard(ack, () => handleJoin(socket, payload, ack)));
    socket.on("session:rejoin", (payload, ack) => guard(ack, () => handleRejoin(socket, payload, ack)));
    socket.on("command", (cmd, ack) => guard(ack, () => handleCommand(socket, cmd, ack)));
    socket.on("disconnect", (reason) => {
      try {
        onSocketDisconnect(socket, reason);
      } catch {
        // never throw out of a socket listener
      }
    });
  }

  /** Run a handler; any throw or rejection becomes an `internal` error ack. */
  function guard(ack: unknown, fn: () => void | Promise<void>): void {
    const fail = () => reply(ack, { ok: false, error: INTERNAL() });
    try {
      const r = fn();
      if (r instanceof Promise) r.catch(fail);
    } catch {
      fail();
    }
  }

  // ---- session:create ---------------------------------------------------------------------

  function handleCreate(socket: GatewaySocket, payload: unknown, ack: unknown): void {
    if (typeof payload !== "object" || payload === null) {
      return reply<CreateAck>(ack, { ok: false, error: err("invalidCommand", "Invalid create payload") });
    }
    // The store validates the experience (with issue paths), intensity and graceMs itself.
    const p = payload as { experience?: unknown; intensity?: unknown; graceMs?: unknown };
    // Fallback cap: a rotating (spoofed) key must not let one socket mint unlimited sessions.
    if ((createdBySocket.get(socket) ?? 0) >= maxCreatesPerSocket) {
      return reply<CreateAck>(ack, { ok: false, error: err("rateLimited", "Too many sessions created on this connection") });
    }
    const res = store.createSession({
      experience: p.experience,
      intensity: p.intensity,
      graceMs: p.graceMs,
      rateKey: clientKey(socket, { trustProxyHops }),
    });
    if (!res.ok) return reply<CreateAck>(ack, { ok: false, error: res.error });
    createdBySocket.set(socket, (createdBySocket.get(socket) ?? 0) + 1);
    reply<CreateAck>(ack, { ok: true, ...res.value });
  }

  // ---- session:hostAttach -----------------------------------------------------------------

  function handleHostAttach(socket: GatewaySocket, payload: unknown, ack: unknown): void {
    if (oversized(payload)) return reply<AttachAck>(ack, { ok: false, error: TOO_LARGE() });
    const parsed = HostAttachPayloadSchema.safeParse(payload);
    if (!parsed.success) return reply<AttachAck>(ack, { ok: false, error: err("invalidCommand", "Invalid host attach payload") });
    const auth = store.authorizeHost(parsed.data.sessionId, parsed.data.hostCredential);
    if (!auth.ok) return reply<AttachAck>(ack, { ok: false, error: auth.error });
    const record = auth.value;
    const bound = store.bindHost(record, socket.id);
    if (!bound.ok) return reply<AttachAck>(ack, { ok: false, error: bound.error });
    evict(bound.value.previousSocketId);
    store.touch(record.sessionId);
    const snapshot = snapshotFor(record, record.state, { kind: "host" });
    if (!snapshot) return reply<AttachAck>(ack, { ok: false, error: INTERNAL() });
    reply<AttachAck>(ack, { ok: true, snapshot });
  }

  // ---- session:join -----------------------------------------------------------------------

  async function handleJoin(socket: GatewaySocket, payload: unknown, ack: unknown): Promise<void> {
    if (oversized(payload)) return reply<JoinAck>(ack, { ok: false, error: TOO_LARGE() });
    const parsed = JoinPayloadSchema.safeParse(payload);
    if (!parsed.success) return reply<JoinAck>(ack, { ok: false, error: err("invalidCommand", "Invalid join payload") });
    // One socket, one identity: refuse before registering a vessel that could never be bound.
    if (store.getBinding(socket.id)) {
      return reply<JoinAck>(ack, { ok: false, error: err("forbidden", "This connection is already attached") });
    }
    const added = store.addVessel(parsed.data.sessionId, parsed.data.joinToken, { virtual: parsed.data.virtual === true });
    if (!added.ok) return reply<JoinAck>(ack, { ok: false, error: added.error });
    const record = store.getRecord(parsed.data.sessionId);
    if (!record) return reply<JoinAck>(ack, { ok: false, error: NOT_AUTHORIZED() });
    const { vesselId, reconnectCredential } = added.value;

    const bound = store.bindVessel(record, vesselId, socket.id);
    if (!bound.ok) return reply<JoinAck>(ack, { ok: false, error: bound.error });
    evict(bound.value.previousSocketId);

    const outcome = await systemConnected(record, vesselId);
    if (!outcome.ok) {
      store.unbindSocket(socket.id);
      return reply<JoinAck>(ack, { ok: false, error: outcome.error });
    }
    const snapshot = snapshotFor(record, record.state, { kind: "vessel", vesselId });
    if (!snapshot) return reply<JoinAck>(ack, { ok: false, error: INTERNAL() });
    reply<JoinAck>(ack, { ok: true, vesselId, reconnectCredential, snapshot });
  }

  // ---- session:rejoin ---------------------------------------------------------------------

  async function handleRejoin(socket: GatewaySocket, payload: unknown, ack: unknown): Promise<void> {
    if (oversized(payload)) return reply<AttachAck>(ack, { ok: false, error: TOO_LARGE() });
    const parsed = RejoinPayloadSchema.safeParse(payload);
    if (!parsed.success) return reply<AttachAck>(ack, { ok: false, error: err("invalidCommand", "Invalid rejoin payload") });
    const { sessionId, vesselId, reconnectCredential } = parsed.data;
    const auth = store.authenticateVessel(sessionId, vesselId, reconnectCredential);
    if (!auth.ok) return reply<AttachAck>(ack, { ok: false, error: auth.error });
    const { record } = auth.value;

    const bound = store.bindVessel(record, vesselId, socket.id);
    if (!bound.ok) return reply<AttachAck>(ack, { ok: false, error: bound.error });
    evict(bound.value.previousSocketId);

    // Always go through the queue: a vesselDisconnected for the old socket may still be queued
    // ahead of this command, and state read now would be stale. If the vessel turns out to be
    // connected already, the reducer's "already connected" rejection is a harmless no-op.
    const outcome = await systemConnected(record, vesselId);
    if (!outcome.ok) {
      const now = record.state.vessels.find((v) => v.vesselId === vesselId);
      if (!(now && now.connected && !now.severed)) {
        if (store.getBinding(socket.id)) store.unbindSocket(socket.id);
        return reply<AttachAck>(ack, { ok: false, error: outcome.error });
      }
    }
    const snapshot = snapshotFor(record, record.state, { kind: "vessel", vesselId });
    if (!snapshot) return reply<AttachAck>(ack, { ok: false, error: INTERNAL() });
    reply<AttachAck>(ack, { ok: true, snapshot });
  }

  // ---- command ----------------------------------------------------------------------------

  async function handleCommand(socket: GatewaySocket, raw: unknown, ack: unknown): Promise<void> {
    const rawId = (raw as { commandId?: unknown } | null)?.commandId;
    const idParsed = CommandIdSchema.safeParse(rawId);
    const withId = idParsed.success ? { commandId: idParsed.data } : {};
    const fail = (error: EngineError) => reply<CommandAck>(ack, { ok: false, error, ...withId });

    // Identity comes only from the socket binding.
    const binding = store.getBinding(socket.id);
    const record = binding ? store.getRecord(binding.sessionId) : undefined;
    if (!binding || !record) return fail(NOT_AUTHORIZED());
    const actor: Actor = binding.kind === "host" ? { kind: "host" } : { kind: "vessel", vesselId: binding.vesselId };

    if (oversized(raw)) return fail(TOO_LARGE());

    // System commands are not in ClientCommandSchema, so they fail here.
    const parsed = ClientCommandSchema.safeParse(raw);
    if (!parsed.success) return fail(err("invalidCommand", "Invalid command"));
    const command = parsed.data;

    const outcome = await queue.submit(record, { command, actor });
    if (!outcome.ok) return fail(outcome.error);
    reply<CommandAck>(ack, { ok: true, revision: outcome.revision });

    if (!outcome.duplicate && command.type === "severVessel") severSocket(record, command.vesselId);
  }

  /** Real disconnect for a severed vessel: notify, then drop the socket through the normal path. */
  function severSocket(record: SessionRecord, vesselId: string): void {
    const socketId = record.vesselSocketIds.get(vesselId);
    const target = socketId ? socketOf(socketId) : undefined;
    if (!target) return;
    target.emit("vessel:severed", { sessionId: record.sessionId, vesselId });
    target.disconnect(true);
  }

  io.on("connection", onConnection);

  return { queue, presence, onSocketDisconnect, pushSnapshots };
}
