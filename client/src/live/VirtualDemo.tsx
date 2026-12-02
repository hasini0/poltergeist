/**
 * LIVE one-laptop demo (/demo). Three virtual vessels + a host on ONE page, each a separate real
 * Socket.IO connection to the live server (`virtual: true`). Same protocol, same engine as real phones.
 * If the server is unreachable this page says so; the in-browser Local Fallback is blocked on an exported
 * initial-state factory (docs/integration-requests.md #7).
 */
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Power, RotateCcw, Sparkles } from "lucide-react";
import type { VesselRole } from "@poltergeist/shared";
import { DeviceShell, type DeviceKind } from "../design/DeviceShell.tsx";
import { usePrefs } from "../prefs/PrefsContext.tsx";
import { launchSpiritTrail } from "../spirit/spiritTrail.ts";
import { VesselSevered } from "../vessels/VesselSevered.tsx";
import { BUILT_INS } from "./story.ts";
import { useEngineAvailable } from "./useEngineAvailable.ts";
import { useHostSession } from "./useHostSession.ts";
import { useVesselSession } from "./useVesselSession.ts";
import { LiveVessel } from "./VesselScreen.tsx";
import "../pages/lab.css";

const SLOTS: { slot: string; role: VesselRole; device: DeviceKind; label: string }[] = [
  { slot: "v-portrait", role: "portrait", device: "laptop", label: "Virtual laptop" },
  { slot: "v-detector", role: "detector", device: "phone", label: "Virtual phone" },
  { slot: "v-radio", role: "radio", device: "tablet", label: "Virtual tablet" },
];

export function VirtualDemo() {
  const { intensity, reducedMotion } = usePrefs();
  const [storyId, setStoryId] = useState<string>("hollow-lantern");
  const story = BUILT_INS[storyId]!;
  const host = useHostSession(null);
  const hv = host.link.view;
  const creds = host.creds;

  const vessels = SLOTS.map((s) =>
    // eslint-disable-next-line react-hooks/rules-of-hooks -- fixed-length list, stable order
    useVesselSession({ sessionId: creds?.sessionId ?? null, joinToken: creds?.joinToken ?? null, virtual: true, slot: `${s.slot}-${creds?.sessionId ?? ""}`, consented: !!creds }),
  );
  const ids = vessels.map((v) => v.link.view?.selfVesselId ?? null);

  // Host choreography through ordinary admin commands: give each virtual device its role, then start.
  useEffect(() => {
    if (!hv) return;
    SLOTS.forEach((s, i) => {
      const id = ids[i];
      const v = id ? hv.vessels.find((x) => x.vesselId === id) : null;
      if (v && v.role === null) void host.admin.assignRole(v.vesselId, s.role);
    });
    if (hv.phase === "lobby" && hv.vessels.filter((v) => v.role).length === SLOTS.length) void host.admin.start();
  }, [hv?.revision, ids.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps

  // Spirit trail across the page when the server reports a move.
  const frames = useRef<(HTMLDivElement | null)[]>([]);
  useEffect(
    () =>
      host.link.onEvent((e) => {
        if (e.type !== "spiritMigrated" && e.type !== "spiritRecovered") return;
        const a = e.fromVesselId ? frames.current[ids.indexOf(e.fromVesselId)] : null;
        const b = frames.current[ids.indexOf(e.toVesselId)];
        if (a && b && a !== b) void launchSpiritTrail(a, b, { reducedMotion, tone: intensity === "friendly" ? "241 196 120" : undefined });
      }),
    [host.link, ids.join("|"), reducedMotion, intensity], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const begin = () => host.create({ experience: story, intensity });
  const engine = useEngineAvailable();
  const unreachable = engine === false || host.link.status === "offline" || !!host.createError;

  return (
    <div className="container lab">
      <header className="page-head">
        <p className="eyebrow">One-laptop demo</p>
        <h1 className="display page-head__title">Three virtual devices, one live haunting</h1>
        <div className="page-head__row">
          <span className="pill pill--live">Live engine · virtual devices</span>
        </div>
        <p className="muted lab__lede">
          Each frame below is a separate connection to the real server, exactly like a separate phone. Knock, tune and answer inside the frames; sever one to see
          the spirit come back somewhere else.
        </p>
      </header>

      {!creds && (
        <div className="lab__controls panel">
          <label className="lab__group">
            <span className="field__label">Story</span>
            <select className="input" value={storyId} onChange={(e) => setStoryId(e.target.value)}>
              {Object.entries(BUILT_INS).map(([id, s]) => (
                <option key={id} value={id}>
                  {s.title}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="btn btn--primary" onClick={begin} disabled={host.creating || engine !== true}>
            <Sparkles size={16} aria-hidden="true" /> {host.creating ? "Summoning…" : "Begin the haunting"}
          </button>
          {unreachable && (
            <p className="lab__status" role="alert">
              The live engine isn't running here, so the demo can't start. You can still try the <Link to="/lab">visual preview</Link> (animation only, no engine).
            </p>
          )}
        </div>
      )}

      {creds && (
        <div className="lab__controls panel" role="group" aria-label="Host controls">
          <span className="lab__status">{hv ? `${hv.title} · ${hv.phase}` : "Connecting…"}</span>
          {SLOTS.map((s, i) => {
            const v = ids[i] ? hv?.vessels.find((x) => x.vesselId === ids[i]) : undefined;
            if (!v) return null;
            return v.severed ? (
              <button key={s.slot} type="button" className="btn btn--small" onClick={async () => {
                await host.admin.restore(v.vesselId);
                vessels[i]!.link.retry();
              }}>
                Restore {s.label.toLowerCase()}
              </button>
            ) : (
              <button key={s.slot} type="button" className="btn btn--small btn--dread" disabled={!v.connected} onClick={() => void host.admin.sever(v.vesselId)}>
                <Power size={13} aria-hidden="true" /> Sever {s.label.toLowerCase()}
              </button>
            );
          })}
          <button type="button" className="btn btn--small btn--quiet" onClick={() => void host.admin.reset()}>
            <RotateCcw size={13} aria-hidden="true" /> Reset story
          </button>
        </div>
      )}

      {creds && (
        <div className="lab__stage">
          {SLOTS.map((s, i) => {
            const vs = vessels[i]!;
            const view = vs.link.view;
            return (
              <DeviceShell key={s.slot} kind={s.device} label={s.label} ref={(el) => (frames.current[i] = el)} className={`lab__${s.role === "portrait" ? "laptop" : s.role === "detector" ? "phone" : "tablet"}`}>
                {view ? (
                  <LiveVessel view={view} link={vs.link} actions={vs.actions} embedded />
                ) : (
                  <p className="whisper">Connecting…</p>
                )}
                <VesselSevered active={vs.link.status === "severed"} detail="Severed by the host" />
              </DeviceShell>
            );
          })}
        </div>
      )}
    </div>
  );
}
