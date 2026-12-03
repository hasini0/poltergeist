/**
 * Where secrets live in the browser (design.md → Host create / Participant join).
 * - Host credential: sessionStorage (this tab only). Never in a URL or QR.
 * - Vessel reconnect credential: localStorage under `pg:<sessionId>[:<slot>]` so a refresh rejoins.
 * Every access is wrapped: storage can be blocked (private mode), and the app must still work this visit.
 */

export interface HostCredentials {
  sessionId: string;
  hostCredential: string;
  joinToken: string;
  joinPath: string;
  /** Which experience this host started (public; lets the host room show built-in titles). */
  experienceId?: string;
}

export interface VesselCredentials {
  vesselId: string;
  reconnectCredential: string;
}

const hostKey = (sessionId: string) => `pg:host:${sessionId}`;
/** The last session a page started, per page purpose (the landing stage must never resume the demo's session). */
const lastHostKey = (purpose: string) => `pg:host:last:${purpose}`;
const vesselKey = (sessionId: string, slot?: string) => (slot ? `pg:${sessionId}:${slot}` : `pg:${sessionId}`);

function read<T>(store: Storage, key: string): T | null {
  try {
    const raw = store.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
function write(store: Storage, key: string, value: unknown) {
  try {
    store.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable: credentials live only in memory for this visit */
  }
}
function remove(store: Storage, key: string) {
  try {
    store.removeItem(key);
  } catch {
    /* ignore */
  }
}

export const hostStore = {
  save(c: HostCredentials, purpose = "any") {
    write(sessionStorage, hostKey(c.sessionId), c);
    write(sessionStorage, lastHostKey(purpose), c.sessionId);
  },
  load(sessionId: string) {
    return read<HostCredentials>(sessionStorage, hostKey(sessionId));
  },
  last(purpose: string): HostCredentials | null {
    const id = read<string>(sessionStorage, lastHostKey(purpose));
    return id ? read<HostCredentials>(sessionStorage, hostKey(id)) : null;
  },
  clear(sessionId: string, purpose = "any") {
    remove(sessionStorage, hostKey(sessionId));
    if (read<string>(sessionStorage, lastHostKey(purpose)) === sessionId) remove(sessionStorage, lastHostKey(purpose));
  },
};

export const vesselStore = {
  save(sessionId: string, c: VesselCredentials, slot?: string) {
    write(localStorage, vesselKey(sessionId, slot), c);
  },
  load(sessionId: string, slot?: string) {
    return read<VesselCredentials>(localStorage, vesselKey(sessionId, slot));
  },
  clear(sessionId: string, slot?: string) {
    remove(localStorage, vesselKey(sessionId, slot));
  },
};

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/** True when a URL only works on this computer (a phone scanning it would fail). */
export function isLoopbackUrl(url: string): boolean {
  try {
    return LOOPBACK.has(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * Join URL from the server's joinPath (only sessionId + joinToken; never the host credential).
 * When the host browses at localhost during development, swap in this machine's LAN address so the
 * QR code works from a phone on the same Wi-Fi.
 */
export function joinUrl(joinPath: string): string {
  const here = new URL(window.location.href);
  if (LOOPBACK.has(here.hostname) && typeof __LAN_HOST__ === "string" && __LAN_HOST__) here.hostname = __LAN_HOST__;
  return new URL(joinPath, here.origin).toString();
}
