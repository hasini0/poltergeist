import { isIP } from "node:net";

/** Largest number of trusted proxy hops accepted from options or the environment. */
export const MAX_TRUST_PROXY_HOPS = 5;

/** Default sessions one socket may successfully create. */
export const DEFAULT_MAX_CREATES_PER_SOCKET = 3;

/** The slice of a Socket.IO socket this module reads (keeps it testable without a server). */
export interface ClientKeySocket {
  readonly id: string;
  readonly handshake: {
    readonly address?: string;
    readonly headers: { readonly [name: string]: string | string[] | undefined };
  };
}

export interface ClientKeyOptions {
  /** Number of trusted reverse proxies in front of the server. 0 ignores X-Forwarded-For. */
  readonly trustProxyHops: number;
}

/**
 * Resolve the number of trusted proxy hops. Precedence: explicit option, then the
 * `TRUST_PROXY_HOPS` environment variable (non-negative integer, capped), then 1 when running on
 * Render (`RENDER` set) and 0 otherwise. An unparsable env value is ignored.
 */
export function resolveTrustProxyHops(
  option: number | undefined,
  env: Readonly<Record<string, string | undefined>> = process.env,
): number {
  const clamp = (n: number) => Math.min(MAX_TRUST_PROXY_HOPS, Math.max(0, Math.trunc(n)));
  if (option !== undefined && Number.isFinite(option)) return clamp(option);
  const raw = env.TRUST_PROXY_HOPS?.trim();
  if (raw !== undefined && /^\d+$/.test(raw)) return clamp(Number(raw));
  return env.RENDER ? 1 : 0;
}

/** Normalize a candidate to a bare IP string (no port, brackets or case differences), or null. */
export function parseIp(candidate: string): string | null {
  let s = candidate.trim();
  if (s === "") return null;
  const bracket = /^\[([^\]]+)\](?::\d{1,5})?$/.exec(s);
  if (bracket) s = bracket[1] as string;
  else if (isIP(s) === 0) {
    // "1.2.3.4:5678"; a bare IPv6 address has several colons and was already handled by isIP.
    const v4port = /^([^:]+):\d{1,5}$/.exec(s);
    if (v4port) s = v4port[1] as string;
  }
  const family = isIP(s);
  if (family === 0) return null;
  if (family === 4) return s;
  const lower = s.toLowerCase();
  // Treat ::ffff:1.2.3.4 as the IPv4 address so one client has one key.
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(lower);
  if (mapped && isIP(mapped[1] as string) === 4) return mapped[1] as string;
  return lower;
}

function forwardedEntries(header: string | string[] | undefined): string[] {
  if (header === undefined) return [];
  const joined = Array.isArray(header) ? header.join(",") : header;
  return joined
    .split(",")
    .map((e) => e.trim())
    .filter((e) => e !== "");
}

/**
 * Key used to rate-limit session creation for one client.
 *
 * With `trustProxyHops = N > 0` the address is the `X-Forwarded-For` entry N positions from the
 * RIGHT. Each trusted proxy appends the address it saw connecting to it (Render appends the
 * connecting address), so the rightmost entries are proxy-written and the leftmost are whatever
 * the client claimed and are never used. With `trustProxyHops = 0` the header is ignored. An
 * entry that is missing or not a valid IPv4/IPv6 address falls back to the socket's own address.
 */
export function clientKey(socket: ClientKeySocket, opts: ClientKeyOptions): string {
  const fallback = socket.handshake.address || socket.id;
  const hops = Math.trunc(opts.trustProxyHops);
  if (!(hops > 0)) return fallback;
  const entries = forwardedEntries(socket.handshake.headers["x-forwarded-for"]);
  const entry = entries[entries.length - hops];
  if (entry === undefined) return fallback;
  return parseIp(entry) ?? fallback;
}
