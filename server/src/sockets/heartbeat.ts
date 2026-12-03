/**
 * Socket.IO liveness and size limits. A silent peer is declared dead after at most
 * pingInterval + pingTimeout (13 s with the defaults), inside the 15 s network-failure budget.
 */
export const DEFAULT_PING_INTERVAL_MS = 5000;
export const DEFAULT_PING_TIMEOUT_MS = 8000;
/** Experience JSON is capped at 256 KB; the buffer leaves room for the envelope. Larger frames close the connection. */
export const DEFAULT_MAX_HTTP_BUFFER_SIZE = 300 * 1024;
/** Cap for every client payload except `session:create`. */
export const MAX_COMMAND_PAYLOAD_BYTES = 16 * 1024;

export interface HeartbeatOptions {
  readonly pingInterval?: number;
  readonly pingTimeout?: number;
  readonly maxHttpBufferSize?: number;
}

export function heartbeatConfig(opts: HeartbeatOptions = {}): {
  pingInterval: number;
  pingTimeout: number;
  maxHttpBufferSize: number;
} {
  return {
    pingInterval: opts.pingInterval ?? DEFAULT_PING_INTERVAL_MS,
    pingTimeout: opts.pingTimeout ?? DEFAULT_PING_TIMEOUT_MS,
    maxHttpBufferSize: opts.maxHttpBufferSize ?? DEFAULT_MAX_HTTP_BUFFER_SIZE,
  };
}
