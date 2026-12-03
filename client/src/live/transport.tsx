/**
 * Where a link's socket comes from. The default is the real Socket.IO server (the primary mode).
 * Only the one-laptop demo can switch to the in-browser Local Fallback (no network), and only by
 * wrapping its page in <LocalTransport>; every other page always uses the network.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { LocalHaunt } from "./local/localHaunt.ts";
import { openSocket, type HauntSocket } from "./socket.ts";

export interface Transport {
  kind: "network" | "local";
  open: () => HauntSocket;
}

const NETWORK: Transport = { kind: "network", open: openSocket };
const TransportContext = createContext<Transport>(NETWORK);

export const useTransport = (): Transport => useContext(TransportContext);

/** Runs Kiro's shared engine in this tab. All sessions and timers end when it unmounts. */
export function LocalTransport({ children }: { children: ReactNode }) {
  const [transport] = useState<Transport & { engine: LocalHaunt }>(() => {
    const engine = new LocalHaunt();
    // LocalSocket implements the part of the Socket.IO client API that useLink and useHostSession call.
    return { kind: "local", engine, open: () => engine.openSocket() as unknown as HauntSocket };
  });
  useEffect(() => () => transport.engine.dispose(), [transport]);
  return <TransportContext.Provider value={transport}>{children}</TransportContext.Provider>;
}
