import type { Server as HttpServer } from "node:http";
import type { ClientToServerEvents, ServerToClientEvents } from "@poltergeist/shared";
import { Server } from "socket.io";
import { systemClock } from "../sessions/clock.ts";
import type { Clock } from "../sessions/clock.ts";
import { ExpirySweeper } from "../sessions/expirySweeper.ts";
import type { Presence } from "../sessions/presence.ts";
import { SessionStore } from "../sessions/sessionStore.ts";
import { registerGateway } from "./gateway.ts";
import type { Gateway, GatewayServer } from "./gateway.ts";
import { heartbeatConfig } from "./heartbeat.ts";

export interface RealtimeOptions {
  /** Injected time source; defaults to the system clock. */
  readonly clock?: Clock;
  readonly maxSessions?: number; // default 50
  readonly maxVesselsPerSession?: number; // default 16
  readonly idleMs?: number; // default 30 min
  readonly maxLifetimeMs?: number; // default 6 h
  readonly defaultGraceMs?: number; // default 3000
  readonly sweepIntervalMs?: number; // default 60 s
  readonly pingInterval?: number; // default 5000
  readonly pingTimeout?: number; // default 8000
  readonly maxHttpBufferSize?: number; // default 300 KB
  /**
   * Browser origins allowed to connect cross-origin. Same-origin always works. When omitted,
   * any origin is allowed unless NODE_ENV is "production" (so the Vite dev server on :5173 works).
   */
  readonly allowedOrigins?: readonly string[];
  /**
   * Trusted reverse-proxy hops for the session-create rate-limit key (0 ignores X-Forwarded-For).
   * Default: env TRUST_PROXY_HOPS if set (integer 0-5), else 1 when RENDER is set, else 0.
   */
  readonly trustProxyHops?: number;
  /** Successful session creates allowed per socket; default 3. */
  readonly maxCreatesPerSocket?: number;
  /** Session creates per rate-limit key per window; passed to the store (default 10). */
  readonly createRateMax?: number;
}

export interface RealtimeHandle {
  readonly io: GatewayServer;
  readonly store: SessionStore;
  readonly gateway: Gateway;
  /** The shared presence (grace timers) instance. */
  readonly presence: Presence;
  /** Stop the sweeper, disconnect every socket, close Socket.IO and clear timers. Idempotent. */
  close(): Promise<void>;
}

export function attachRealtime(httpServer: HttpServer, opts: RealtimeOptions = {}): RealtimeHandle {
  const clock = opts.clock ?? systemClock;
  const store = new SessionStore({
    clock,
    ...(opts.maxSessions !== undefined ? { maxSessions: opts.maxSessions } : {}),
    ...(opts.maxVesselsPerSession !== undefined ? { maxVesselsPerSession: opts.maxVesselsPerSession } : {}),
    ...(opts.defaultGraceMs !== undefined ? { defaultGraceMs: opts.defaultGraceMs } : {}),
    ...(opts.createRateMax !== undefined ? { createRateMax: opts.createRateMax } : {}),
  });

  const cors =
    opts.allowedOrigins !== undefined
      ? { origin: [...opts.allowedOrigins] }
      : process.env.NODE_ENV !== "production"
        ? { origin: true }
        : undefined;

  const io: GatewayServer = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    path: "/socket.io",
    ...heartbeatConfig(opts),
    ...(cors ? { cors } : {}),
  });

  let closing: Promise<void> | null = null;
  let shuttingDown = false;
  const gateway = registerGateway(io, {
    store,
    clock,
    isClosing: () => shuttingDown,
    ...(opts.trustProxyHops !== undefined ? { trustProxyHops: opts.trustProxyHops } : {}),
    ...(opts.maxCreatesPerSocket !== undefined ? { maxCreatesPerSocket: opts.maxCreatesPerSocket } : {}),
  });
  const presence = gateway.presence;

  const sweeper = new ExpirySweeper({
    store,
    clock,
    ...(opts.idleMs !== undefined ? { idleExpiryMs: opts.idleMs } : {}),
    ...(opts.maxLifetimeMs !== undefined ? { maxLifetimeMs: opts.maxLifetimeMs } : {}),
    ...(opts.sweepIntervalMs !== undefined ? { sweepIntervalMs: opts.sweepIntervalMs } : {}),
    onExpire: (record) => {
      presence.dispose(record);
      const ids = [...(record.hostSocketId ? [record.hostSocketId] : []), ...record.vesselSocketIds.values()];
      for (const id of ids) {
        const s = io.sockets.sockets.get(id);
        if (!s) continue;
        s.emit("session:expired", { sessionId: record.sessionId });
        s.disconnect(true);
      }
    },
  });
  sweeper.start();

  const close = (): Promise<void> => {
    if (closing) return closing;
    shuttingDown = true; // set first so the disconnects below never submit commands or arm timers.
    closing = new Promise<void>((resolve) => {
      sweeper.stop();
      presence.dispose();
      for (const record of store.listSessions()) {
        for (const handle of record.graceTimers.values()) clock.clearTimeout(handle);
        record.graceTimers.clear();
      }
      io.disconnectSockets(true);
      // io.close() also closes the underlying HTTP server; one already closed is not an error here.
      void io.close(() => {
        presence.dispose();
        resolve();
      });
    });
    return closing;
  };

  return { io, store, gateway, presence, close };
}
