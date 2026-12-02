/**
 * The core realtime hook. One instance = one socket = one identity (host or a vessel).
 *
 * Rules from design.md:
 * - The latest snapshot is the only authority. `snapshotGuard` drops anything not newer.
 * - Events never move state; they only tell the UI which animation to play.
 *   (Events share the revision of the snapshot sent just before them, so they are accepted when
 *   `revision >= current`; see docs/integration-requests.md #12.)
 * - Every command carries a fresh commandId; the ack is the only success signal.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { snapshotGuard } from "@poltergeist/shared";
import type { AttachAck, ClientCommand, DomainEvent, EngineError, Snapshot } from "@poltergeist/shared";
import { ACK_TIMEOUT_MS, makeId, openSocket, type HauntSocket } from "./socket.ts";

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
type ViewOf<E extends Expect> = Extract<Snapshot, { for: E }>["view"];

/** Commands without the id; the hook adds it. */
export type CommandInput = ClientCommand extends infer C ? (C extends { commandId: string } ? Omit<C, "commandId"> : never) : never;

export interface LinkOptions<E extends Expect> {
  expect: E;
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
  /** Close deliberately (e.g. leaving the page). The server treats it as a deliberate disconnect. */
  close: () => void;
}

const OFFLINE_AFTER_FAILED_ATTEMPTS = 6;

export function useLink<E extends Expect>({ expect, enabled, attach, onDenied }: LinkOptions<E>): Link<E> {
  const [status, setStatus] = useState<LinkStatus>(enabled ? "connecting" : "idle");
  const [view, setView] = useState<ViewOf<E> | null>(null);
  const [lastError, setLastError] = useState<EngineError | null>(null);

  const socketRef = useRef<HauntSocket | null>(null);
  const revRef = useRef<number | null>(null);
  const listeners = useRef(new Set<(e: DomainEvent) => void>());
  const terminal = useRef<LinkStatus | null>(null); // severed/expired/denied stop auto-recovery
  const attachRef = useRef(attach);
  attachRef.current = attach;
  const deniedRef = useRef(onDenied);
  deniedRef.current = onDenied;

  const applySnapshot = useCallback(
    (s: Snapshot) => {
      if (s.for !== expect) return;
      if (!snapshotGuard(revRef.current, s.view.revision)) return;
      revRef.current = s.view.revision;
      setView(s.view as ViewOf<E>);
    },
    [expect],
  );

  useEffect(() => {
    if (!enabled) return;
    terminal.current = null;
    revRef.current = null;
    const socket = openSocket();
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
      // "io server disconnect" disables auto-reconnect; reconnect by hand unless the server ended us.
      if (reason === "io server disconnect") socket.connect();
      setStatus("reconnecting");
    });
    socket.on("connect_error", () => {
      failed += 1;
      if (!terminal.current) setStatus(failed >= OFFLINE_AFTER_FAILED_ATTEMPTS ? "offline" : "connecting");
    });
    socket.on("snapshot", applySnapshot);
    socket.on("event", (e) => {
      if (revRef.current !== null && e.revision < revRef.current) return; // older than what we show
      listeners.current.forEach((cb) => cb(e));
    });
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
  }, [enabled, applySnapshot]);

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
    return () => listeners.current.delete(cb);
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
