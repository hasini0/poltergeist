import { createServer } from "node:http";
import type { Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import type {
  AttachAck,
  ClientToServerEvents,
  CommandAck,
  CreateAck,
  DomainEvent,
  Experience,
  JoinAck,
  ServerToClientEvents,
  Snapshot,
} from "@poltergeist/shared";
import { io as connect } from "socket.io-client";
import type { Socket } from "socket.io-client";
import { ManualClock } from "../sessions/clock.ts";
import { attachRealtime } from "./index.ts";
import type { RealtimeHandle, RealtimeOptions } from "./index.ts";
import { linearFixture } from "../../../shared/src/__fixtures__/experiences.ts";

export type TestSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/** A real socket.io client that records everything the server pushes. */
export interface TestClient {
  readonly socket: TestSocket;
  /** Every pushed `snapshot`, in arrival order (acks are not included). */
  readonly snapshots: Snapshot[];
  /** Every pushed `event`, in arrival order. */
  readonly events: DomainEvent[];
  readonly severed: Array<{ sessionId: string; vesselId: string }>;
  readonly expired: Array<{ sessionId: string }>;
  /** Resolves with the first recorded snapshot whose revision is >= `minRevision`. */
  waitForSnapshot(minRevision: number, timeoutMs?: number): Promise<Snapshot>;
  /** Resolves when the server has disconnected this client. */
  waitForDisconnect(timeoutMs?: number): Promise<string>;
}

export interface HostSession {
  readonly client: TestClient;
  readonly sessionId: string;
  readonly joinToken: string;
  readonly hostCredential: string;
  readonly snapshot: Snapshot;
}

export interface JoinedVessel {
  readonly client: TestClient;
  readonly vesselId: string;
  readonly reconnectCredential: string;
  readonly snapshot: Snapshot;
}

export interface Harness {
  readonly url: string;
  readonly port: number;
  readonly http: HttpServer;
  readonly realtime: RealtimeHandle;
  readonly clock: ManualClock;
  /** A connected, unauthenticated client. */
  connectClient(): Promise<TestClient>;
  /** Connect, `session:create`, then `session:hostAttach`. */
  createHost(experience?: Experience, create?: { intensity?: "friendly" | "haunted"; graceMs?: number }): Promise<HostSession>;
  /** Connect and `session:join` with the token. Throws if the join is refused. */
  joinVessel(session: { sessionId: string; joinToken: string }, opts?: { virtual?: boolean }): Promise<JoinedVessel>;
  /** Disconnect every client this harness created, then stop the server. Idempotent. */
  closeAll(): Promise<void>;
}

const DEFAULT_TIMEOUT_MS = 2000;

/** Emit a client event and resolve with its ack. Rejects if no ack arrives in time. */
export function emitWithAck(
  client: TestClient | TestSocket,
  event: "session:create",
  payload: Parameters<ClientToServerEvents["session:create"]>[0],
  timeoutMs?: number,
): Promise<CreateAck>;
export function emitWithAck(
  client: TestClient | TestSocket,
  event: "session:hostAttach",
  payload: Parameters<ClientToServerEvents["session:hostAttach"]>[0],
  timeoutMs?: number,
): Promise<AttachAck>;
export function emitWithAck(
  client: TestClient | TestSocket,
  event: "session:join",
  payload: Parameters<ClientToServerEvents["session:join"]>[0],
  timeoutMs?: number,
): Promise<JoinAck>;
export function emitWithAck(
  client: TestClient | TestSocket,
  event: "session:rejoin",
  payload: Parameters<ClientToServerEvents["session:rejoin"]>[0],
  timeoutMs?: number,
): Promise<AttachAck>;
/** `payload` is `unknown` here so tests can send malformed commands. */
export function emitWithAck(client: TestClient | TestSocket, event: "command", payload: unknown, timeoutMs?: number): Promise<CommandAck>;
export function emitWithAck(
  client: TestClient | TestSocket,
  event: string,
  payload: unknown,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<unknown> {
  const socket = "socket" in client ? client.socket : client;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`No ack for "${event}" within ${timeoutMs} ms`)), timeoutMs);
    (socket.emit as (ev: string, ...args: unknown[]) => void)(event, payload, (ack: unknown) => {
      clearTimeout(timer);
      resolve(ack);
    });
  });
}

function wrap(socket: TestSocket): TestClient {
  const snapshots: Snapshot[] = [];
  const events: DomainEvent[] = [];
  const severed: Array<{ sessionId: string; vesselId: string }> = [];
  const expired: Array<{ sessionId: string }> = [];
  const waiters: Array<() => void> = [];
  const wake = () => {
    for (const w of waiters.splice(0)) w();
  };
  socket.on("snapshot", (s) => {
    snapshots.push(s);
    wake();
  });
  socket.on("event", (e) => events.push(e));
  socket.on("vessel:severed", (p) => severed.push(p));
  socket.on("session:expired", (p) => expired.push(p));

  return {
    socket,
    snapshots,
    events,
    severed,
    expired,
    waitForSnapshot(minRevision, timeoutMs = DEFAULT_TIMEOUT_MS) {
      return new Promise<Snapshot>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`No snapshot with revision >= ${minRevision} within ${timeoutMs} ms (have ${snapshots.map((s) => s.view.revision).join(",") || "none"})`)),
          timeoutMs,
        );
        const check = () => {
          const hit = snapshots.find((s) => s.view.revision >= minRevision);
          if (hit) {
            clearTimeout(timer);
            resolve(hit);
          } else {
            waiters.push(check);
          }
        };
        check();
      });
    },
    waitForDisconnect(timeoutMs = DEFAULT_TIMEOUT_MS) {
      return new Promise<string>((resolve, reject) => {
        if (socket.disconnected) return resolve("already disconnected");
        const timer = setTimeout(() => reject(new Error(`Not disconnected within ${timeoutMs} ms`)), timeoutMs);
        socket.once("disconnect", (reason) => {
          clearTimeout(timer);
          resolve(reason);
        });
      });
    },
  };
}

/** Start a real HTTP + Socket.IO server on an ephemeral port. Always call `closeAll()` in teardown. */
export async function startHarness(opts: RealtimeOptions = {}): Promise<Harness> {
  const clock = (opts.clock as ManualClock | undefined) ?? new ManualClock(1_000_000);
  const http = createServer();
  const realtime = attachRealtime(http, { ...opts, clock });
  await new Promise<void>((resolve, reject) => {
    http.once("error", reject);
    http.listen(0, "127.0.0.1", () => resolve());
  });
  const port = (http.address() as AddressInfo).port;
  const url = `http://127.0.0.1:${port}`;
  const clients = new Set<TestClient>();
  let closed: Promise<void> | null = null;

  const connectClient = (): Promise<TestClient> =>
    new Promise((resolve, reject) => {
      const socket: TestSocket = connect(url, { transports: ["websocket"], reconnection: false, forceNew: true });
      const client = wrap(socket);
      clients.add(client);
      const timer = setTimeout(() => reject(new Error("connect timeout")), DEFAULT_TIMEOUT_MS);
      socket.once("connect", () => {
        clearTimeout(timer);
        resolve(client);
      });
      socket.once("connect_error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
    });

  return {
    url,
    port,
    http,
    realtime,
    clock,
    connectClient,
    async createHost(experience = linearFixture, create = {}) {
      const client = await connectClient();
      const created = await emitWithAck(client, "session:create", { experience, ...create });
      if (!created.ok) throw new Error(`session:create refused: ${created.error.code}`);
      const attached = await emitWithAck(client, "session:hostAttach", {
        sessionId: created.sessionId,
        hostCredential: created.hostCredential,
      });
      if (!attached.ok) throw new Error(`session:hostAttach refused: ${attached.error.code}`);
      return {
        client,
        sessionId: created.sessionId,
        joinToken: created.joinToken,
        hostCredential: created.hostCredential,
        snapshot: attached.snapshot,
      };
    },
    async joinVessel(session, joinOpts = {}) {
      const client = await connectClient();
      const joined = await emitWithAck(client, "session:join", {
        sessionId: session.sessionId,
        joinToken: session.joinToken,
        ...(joinOpts.virtual ? { virtual: true } : {}),
      });
      if (!joined.ok) throw new Error(`session:join refused: ${joined.error.code}`);
      return { client, vesselId: joined.vesselId, reconnectCredential: joined.reconnectCredential, snapshot: joined.snapshot };
    },
    closeAll() {
      closed ??= (async () => {
        for (const c of clients) c.socket.close();
        clients.clear();
        await realtime.close();
        http.closeAllConnections();
      })();
      return closed;
    },
  };
}
