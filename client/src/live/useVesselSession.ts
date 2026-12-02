/**
 * Vessel side: join with an invitation (sessionId + joinToken) or rejoin with stored credentials.
 * `slot` lets one page hold several vessels of the same session (virtual mode, landing laptop).
 */
import { useCallback } from "react";
import type { AttachAck, IntensityOverride, PresentationPreferences } from "@poltergeist/shared";
import { vesselStore } from "./credentials.ts";
import { ACK_TIMEOUT_MS, type HauntSocket } from "./socket.ts";
import { useLink } from "./useLink.ts";

interface Options {
  sessionId: string | null;
  joinToken?: string | null;
  virtual?: boolean;
  slot?: string;
  /** Don't connect until the participant has agreed to join. */
  consented: boolean;
}

export function useVesselSession({ sessionId, joinToken, virtual = false, slot, consented }: Options) {
  const attach = useCallback(
    async (socket: HauntSocket): Promise<AttachAck> => {
      const sid = sessionId!;
      const saved = vesselStore.load(sid, slot);
      if (saved) {
        const ack = await socket
          .timeout(ACK_TIMEOUT_MS)
          .emitWithAck("session:rejoin", { sessionId: sid, vesselId: saved.vesselId, reconnectCredential: saved.reconnectCredential });
        // Stale credentials (e.g. session recreated): fall through to a fresh join if we still have an invite.
        if (ack.ok || ack.error.code !== "notAuthorized" || !joinToken) return ack;
        vesselStore.clear(sid, slot);
      }
      if (!joinToken) return { ok: false, error: { code: "notAuthorized", message: "This invitation is not valid." } };
      const joined = await socket.timeout(ACK_TIMEOUT_MS).emitWithAck("session:join", { sessionId: sid, joinToken, virtual });
      if (!joined.ok) return joined;
      vesselStore.save(sid, { vesselId: joined.vesselId, reconnectCredential: joined.reconnectCredential }, slot);
      return { ok: true, snapshot: joined.snapshot };
    },
    [sessionId, joinToken, virtual, slot],
  );

  const link = useLink({
    expect: "vessel",
    enabled: consented && !!sessionId,
    attach,
    onDenied: () => sessionId && vesselStore.clear(sessionId, slot),
  });

  const { send } = link;
  const actions = {
    setNickname: (nickname: string) => send({ type: "setNickname", nickname }),
    interact: (kind: string) => send({ type: "interact", kind }),
    submitPuzzle: (puzzleId: string, answer: string) => send({ type: "submitPuzzle", puzzleId, answer }),
    setPreferences: (preferences: Partial<PresentationPreferences>) => send({ type: "setPreferences", preferences }),
    setIntensity: (intensityOverride: IntensityOverride) => send({ type: "setPreferences", preferences: { intensityOverride } }),
  };

  const leave = useCallback(() => {
    if (sessionId) vesselStore.clear(sessionId, slot);
    link.close();
  }, [sessionId, slot, link]);

  return { link, actions, leave };
}
