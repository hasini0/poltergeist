/**
 * The core realtime hook. One instance = one socket = one identity (host or a vessel).
 *
 * Contract (shared/src/protocol/views.ts):
 * - `snapshotGuard` decides whether a snapshot replaces the current one (first one always accepted,
 *   even at revision 0; afterwards only strictly newer).
 * - `eventGuard` decides per event: apply (same revision as the latest snapshot), hold (arrived before
 *   its snapshot), or drop (stale or already seen by eventId). Held events are re-checked whenever a new
 *   snapshot lands. Seen ids and the hold queue are bounded.
 * - Events never move authoritative state; they only tell the UI which animation to play.
 * - Attaching to a different sessionId resets revision tracking, held events and seen ids.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { eventGuard, snapshotGuard } from "@poltergeist/shared";
import type { AttachAck, ClientCommand, DomainEvent, EngineError, HostView, Snapshot, VesselView } from "@poltergeist/shared";
import { ACK_TIMEOUT_MS, makeId, type HauntSocket } from "./socket.ts";
import { useTransport } from "./transport.tsx";

export type LinkStatus =
  | "idle" // not started
  | "connecting" // first connection / waking server
  | "live" // attached, receiving snapshots
  | "reconnecting" // lost connection, Socket.IO retrying
  | "severed" // host cut this vessel; rejoin is blocked until restored
  | "expired" // session ended or swept
  | "denied" // invite or credential not valid
  | "offline"; // server unreachable after retries

type Expect = "host" | "vessel";
type ViewOf<E extends Expect> = E extends "host" ? HostView : VesselView;

/** Commands without the id; the hook adds it. */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type CommandInput = DistributiveOmit<ClientCommand, "commandId">;

export interface LinkOptions {
  enabled: boolean;
  /** Called on every (re)connect: hostAttach, join or rejoin. Must resolve with the attach ack. */
  attach: (socket: HauntSocket) => Promise<AttachAck>;
  /** Called when attach fails with notAuthorized (e.g. clear stored credentials). */
  onDenied?: (error: EngineError) => void;
}

export interface Link<E extends Expect> {
  status: LinkStatus;
  view: ViewOf<E> | null;
  lastError: EngineError | null;
  send: (command: CommandInput) => Promise<{ ok: true; revision: number } | { ok: false; error: EngineError }>;
  onEvent: (cb: (e: DomainEvent) => void) => () => void;
  retry: () => void;
  close: () => void;
}

const OFFLINE_AFTER_FAILED_ATTEMPTS = 6;
const MAX_SEEN = 500;
const MAX_HELD = 64;

function narrow<E extends Expect>(expect: E, s: Snapshot): ViewOf<E> | null {
  // Discriminated union: only accept the projection meant for this identity.
  if (expect === "host" && s.for === "host") return s.view as ViewOf<E>;
  if (expect === "vessel" && s.for === "vessel") return s.view as ViewOf<E>;
  return null;
}

export function useLink<E extends Expect>(expect: E, { enabled, attach, onDenied }: LinkOptions): Link<E> {
  const [status, setStatus] = useState<LinkStatus>(enabled ? "connecting" : "idle");
  const [view, setView] = useState<ViewOf<E> | null>(null);
  const [lastError, setLastError] = useState<EngineError | null>(null);

  const socketRef = useRef<HauntSocket | null>(null);
  const sessionRef = useRef<string | null>(null);
  const revRef = useRef<number | null>(null);
  const seen = useRef<Set<string>>(new Set());
  const seenOrder = useRef<string[]>([]);
  const held = useRef<DomainEvent[]>([]);
  const listeners = useRef(new Set<(e: DomainEvent) => void>());
  const terminal = useRef<LinkStatus | null>(null);
  const attachRef = useRef(attach);
  attachRef.current = attach;
  const deniedRef = useRef(onDenied);
  deniedRef.current = onDenied;
  const transport = useTransport();

  const resetTracking = () => {
    revRef.current = null;
    seen.current = new Set();
    seenOrder.current = [];
    held.current = [];
  };

  const remember = (id: string) => {
    seen.current.add(id);
    seenOrder.current.push(id);
    while (seenOrder.current.length > MAX_SEEN) seen.current.delete(seenOrder.current.shift()!);
  };

  const offer = useCallback((e: DomainEvent) => {
    const decision = eventGuard(revRef.current, e, seen.current);
    if (decision === "drop") return;
    if (decision === "hold") {
      if (!held.current.some((h) => h.eventId === e.eventId)) held.current = [...held.current, e].slice(-MAX_HELD);
      return;
    }
    remember(e.eventId);
    listeners.current.forEach((cb) => cb(e));
  }, []);

  const applySnapshot = useCallback(
    (s: Snapshot) => {
      const v = narrow(expect, s);
      if (!v) return;
      if (sessionRef.current !== v.sessionId) {
        sessionRef.current = v.sessionId;
        resetTracking();
      }
      if (!snapshotGuard(revRef.current, v.revision)) return;
      revRef.current = v.revision;
      setView(v);
      // Re-check events that arrived before this snapshot (in order).
      const pending = held.current.sort((a, b) => a.revision - b.revision || a.index - b.index);
      held.current = [];
      pending.forEach(offer);
    },
    [expect, offer],
  );

  useEffect(() => {
    if (!enabled) return;
    terminal.current = null;
    sessionRef.current = null;
    resetTracking();
    setView(null);
    const socket = transport.open();
    socketRef.current = socket;
    let failed = 0;
    setStatus("connecting");

    const doAttach = async () => {
      try {
        const ack = await attachRef.current(socket);
        if (ack.ok) {
          failed = 0;
          terminal.current = null;
          setLastError(null);
          applySnapshot(ack.snapshot);
          setStatus("live");
        } else {
          setLastError(ack.error);
          if (ack.error.code === "vesselSevered") terminal.current = "severed";
          else if (ack.error.code === "notAuthorized") {
            terminal.current = "denied";
            deniedRef.current?.(ack.error);
          } else terminal.current = null;
          setStatus(terminal.current ?? "reconnecting");
        }
      } catch {
        setStatus("reconnecting"); // ack timeout: server waking or network flaky
      }
    };

    socket.on("connect", () => void doAttach());
    socket.on("disconnect", (reason) => {
      if (terminal.current) return setStatus(terminal.current);
      if (reason === "io server disconnect") socket.connect();
      setStatus("reconnecting");
    });
    socket.on("connect_error", () => {
      failed += 1;
      if (!terminal.current) setStatus(failed >= OFFLINE_AFTER_FAILED_ATTEMPTS ? "offline" : "connecting");
    });
    socket.on("snapshot", applySnapshot);
    socket.on("event", offer);
    socket.on("vessel:severed", () => {
      terminal.current = "severed";
      setStatus("severed");
    });
    socket.on("session:expired", () => {
      terminal.current = "expired";
      setStatus("expired");
    });

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [enabled, applySnapshot, offer, transport]);

  const send = useCallback<Link<E>["send"]>(async (command) => {
    const socket = socketRef.current;
    if (!socket?.connected) return { ok: false, error: { code: "internal", message: "Not connected to the engine." } };
    try {
      const ack = await socket.timeout(ACK_TIMEOUT_MS).emitWithAck("command", { ...command, commandId: makeId() } as ClientCommand);
      if (!ack.ok) setLastError(ack.error);
      return ack.ok ? { ok: true, revision: ack.revision } : { ok: false, error: ack.error };
    } catch {
      return { ok: false, error: { code: "internal", message: "The engine did not answer in time." } };
    }
  }, []);

  const onEvent = useCallback((cb: (e: DomainEvent) => void) => {
    listeners.current.add(cb);
    return () => void listeners.current.delete(cb);
  }, []);

  const retry = useCallback(() => {
    const s = socketRef.current;
    if (!s) return;
    terminal.current = null;
    setStatus("connecting");
    if (s.connected) s.disconnect();
    s.connect();
  }, []);

  const close = useCallback(() => {
    terminal.current = "idle";
    socketRef.current?.disconnect();
    setStatus("idle");
  }, []);

  return { status, view, lastError, send, onEvent, retry, close };
}
