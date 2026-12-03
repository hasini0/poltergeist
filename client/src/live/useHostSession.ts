/**
 * Host side: create a session (built-in or Architect experience, always sent inline), then attach as host.
 * Survives refresh via sessionStorage. Admin commands only; the server enforces the role table.
 */
import { useCallback, useState } from "react";
import type { CreatePayload, EngineError, Intensity, VesselRole } from "@poltergeist/shared";
import { hostStore, type HostCredentials } from "./credentials.ts";
import { ACK_TIMEOUT_MS } from "./socket.ts";
import { useTransport } from "./transport.tsx";
import { useLink } from "./useLink.ts";

/** `purpose` separates pages that resume "their last session" (only the landing stage does today). */
export function useHostSession(initial?: HostCredentials | null, purpose = "any") {
  const [creds, setCreds] = useState<HostCredentials | null>(initial ?? null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<EngineError | null>(null);
  const transport = useTransport();

  const link = useLink("host", {
    enabled: creds !== null,
    attach: (socket) => socket.timeout(ACK_TIMEOUT_MS).emitWithAck("session:hostAttach", { sessionId: creds!.sessionId, hostCredential: creds!.hostCredential }),
    onDenied: () => creds && hostStore.clear(creds.sessionId, purpose),
  });

  /** Create on a short-lived socket; the link then attaches with the returned credential. */
  const create = useCallback(async (payload: CreatePayload) => {
    setCreating(true);
    setCreateError(null);
    const socket = transport.open();
    try {
      const ack = await socket.timeout(ACK_TIMEOUT_MS * 2).emitWithAck("session:create", payload);
      if (!ack.ok) {
        setCreateError(ack.error);
        return null;
      }
      const c: HostCredentials = {
        sessionId: ack.sessionId,
        hostCredential: ack.hostCredential,
        joinToken: ack.joinToken,
        joinPath: ack.joinPath,
        experienceId: payload.experience.id,
      };
      hostStore.save(c, purpose);
      setCreds(c);
      return c;
    } catch {
      setCreateError({ code: "internal", message: "The engine did not answer. It may still be waking up; try again in a moment." });
      return null;
    } finally {
      socket.disconnect();
      setCreating(false);
    }
  }, [purpose, transport]);

  const end = useCallback(() => {
    if (creds) hostStore.clear(creds.sessionId, purpose);
    link.close();
    setCreds(null);
  }, [creds, link, purpose]);

  const { send } = link;
  const admin = {
    start: () => send({ type: "start" }),
    pause: () => send({ type: "pause" }),
    resume: () => send({ type: "resume" }),
    reset: () => send({ type: "reset" }),
    migrate: (targetVesselId: string) => send({ type: "migrate", targetVesselId }),
    assignRole: (vesselId: string, role: VesselRole) => send({ type: "assignRole", vesselId, role }),
    setIntensity: (intensity: Intensity) => send({ type: "setIntensity", intensity }),
    sever: (vesselId: string) => send({ type: "severVessel", vesselId }),
    restore: (vesselId: string) => send({ type: "restoreVessel", vesselId }),
  };

  return { creds, create, creating, createError, end, link, admin };
}
