/**
 * Typed Socket.IO client for the Soul Engine contract (design.md → "Socket.IO contract").
 * All types come from @poltergeist/shared; nothing here redefines them.
 */
import { io, type Socket } from "socket.io-client";
import type { ClientToServerEvents, ServerToClientEvents } from "@poltergeist/shared";

export type HauntSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/**
 * One socket = one identity (host or one vessel). `forceNew` lets a single page hold several
 * (the landing laptop is host + Portrait; virtual mode holds three vessels).
 */
export function openSocket(): HauntSocket {
  return io({
    path: "/socket.io",
    forceNew: true,
    autoConnect: true,
    reconnection: true,
    reconnectionDelay: 700,
    reconnectionDelayMax: 4000,
    timeout: 20_000,
  });
}

/** Acks time out so a sleeping free-tier server can't hang the UI forever. */
export const ACK_TIMEOUT_MS = 12_000;

/** commandIds must work on plain-HTTP LAN addresses where crypto.randomUUID is unavailable. */
export function makeId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
