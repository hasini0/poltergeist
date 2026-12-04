/**
 * One-laptop demo (/demo). Three virtual vessels + a host on ONE page.
 * - Live engine (primary): each frame is a separate real Socket.IO connection to the server (`virtual: true`).
 * - Local fallback (/demo?mode=local): only for when the server can't be reached. The same shared engine
 *   (validateExperience, createSessionState, registerVessel, reduce, projections) runs in this tab behind
 *   the same socket protocol (live/local/localHaunt.ts). No network, no other devices, nothing persisted.
 */
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Eye, Power, RotateCcw, Skull, Sparkles, WifiOff } from "lucide-react";
import type { VesselRole } from "@poltergeist/shared";
import { objectiveOf } from "./objective.ts";
import { CANDLE_MS, CandleHud, CandleResult, fmt, useCandle } from "./CandleGame.tsx";
import { useHorror } from "../horror/HorrorProvider.tsx";
import { pickAmbient, useAmbientTimer } from "../horror/VesselHaunt.tsx";
import { claimAmbient, hasAmbientListener, sendAmbient, type ScareKind } from "../horror/scareBus.ts";
import { RESURRECT_LINE } from "../horror/VesselHaunt.tsx";
import { DeviceShell, type DeviceKind } from "../design/DeviceShell.tsx";
import { usePrefs } from "../prefs/PrefsContext.tsx";
import { launchSpiritTrail } from "../spirit/spiritTrail.ts";
import { VesselSevered } from "../vessels/VesselSevered.tsx";
import { BUILT_INS } from "./story.ts";
import { LocalTransport, useTransport } from "./transport.tsx";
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

const PREVIEWS: { kind: ScareKind; label: string; message?: string }[] = [
  { kind: "lunge", label: "Face lunge" },
  { kind: "resurrect", label: "Resurrection", message: RESURRECT_LINE },
  { kind: "staticFace", label: "Face in the static" },
  { kind: "hand", label: "Hand on the glass" },
  { kind: "eyes", label: "Eyes in the dark" },
  { kind: "shadow", label: "Shadow crossing" },
];

export function VirtualDemo() {
  const [params, setParams] = useSearchParams();
  const local = params.get("mode") === "local";
  const setLocal = (on: boolean) => setParams(on ? { mode: "local" } : {}, { replace: true });
  return local ? (
    <LocalTransport key="local">
      <DemoStage onUseLocal={() => setLocal(true)} onUseLive={() => setLocal(false)} />
    </LocalTransport>
  ) : (
    <DemoStage key="live" onUseLocal={() => setLocal(true)} onUseLive={() => setLocal(false)} />
  );
}

function DemoStage({ onUseLocal, onUseLive }: { onUseLocal: () => void; onUseLive: () => void }) {
  const local = useTransport().kind === "local";
  const { intensity, reducedMotion, scaresOn } = usePrefs();
  const { askConsent, playScreen } = useHorror();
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


  // The server no longer knows this session (it restarted, slept or expired): say so and offer a new one.
  const [endedNote, setEndedNote] = useState(false);
  useEffect(() => {
    if (host.link.status !== "denied" && host.link.status !== "expired") return;
    setEndedNote(true);
    host.end();
  }, [host.link.status]); // eslint-disable-line react-hooks/exhaustive-deps

  // When "Begin" is pressed it disappears; keep keyboard focus on the page instead of dropping it to <body>.
  const hostPanel = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (creds && (document.activeElement === document.body || !document.activeElement)) hostPanel.current?.focus();
  }, [creds]);

  // Ambient scares for the whole demo page: one timer, one frame at a time.
  useAmbientTimer(scaresOn && hv?.phase === "running", () => {
    const live = SLOTS.map((s, i) => ({ s, id: ids[i] })).filter((x) => x.id && hasAmbientListener(x.id));
    if (!live.length) return true;
    const pick = live[Math.floor(Math.random() * live.length)]!;
    const kind = pickAmbient(pick.s.role);
    if (!claimAmbient(kind)) return false;
    sendAmbient(pick.id!, kind);
    return true;
  });

  const objective = hv ? objectiveOf(story, hv) : null;
  const game = useCandle(creds ? hv : null, host.link.onEvent);
  const preview = async (p: (typeof PREVIEWS)[number]) => {
    if (!scaresOn && !(await askConsent())) return;
    window.setTimeout(() => playScreen(p.kind, p.message), scaresOn ? 0 : 5400);
  };

  const begin = () => {
    setEndedNote(false);
    void host.create({ experience: story, intensity });
  };
  const engine = useEngineAvailable();
  const unreachable = !local && (engine === false || host.link.status === "offline" || (!!host.createError && host.createError.code === "internal"));
  const canBegin = local || engine === true;

  return (
    <div className="container lab">
      <header className="page-head">
        <p className="eyebrow">The game · one laptop</p>
        <h1 className="display page-head__title">The Last Candle</h1>
        <div className="page-head__row">
          {local ? (
            <span className="pill pill--local">
              <WifiOff size={13} aria-hidden="true" /> Local fallback · no network
            </span>
          ) : unreachable ? (
            <span className="pill pill--dread">Live engine unavailable</span>
          ) : (
            <span className="pill pill--live">Live engine · virtual devices</span>
          )}
        </div>
        {local ? (
          <p className="muted lab__lede">
            The server isn't used here. The same story engine runs inside this browser tab, and each frame is a separate simulated device. Knock, tune and
            answer inside the frames; sever one to see the spirit come back somewhere else. Phones can't join in this mode, and the haunting ends when you leave
            the page.{" "}
            <button type="button" className="linklike" onClick={onUseLive}>
              Use the live engine instead
            </button>
          </p>
        ) : (
          <p className="muted lab__lede">
            Each frame below is a separate connection to the real server, exactly like a separate phone. Knock, tune and answer inside the frames; sever one to
            see the spirit come back somewhere else.
          </p>
        )}
      </header>

      {!creds && (
        <div className="rules panel">
          <p className="rules__lead">
            A spirit is trapped across three screens. You have <strong>one candle: {fmt(CANDLE_MS)}</strong>. Free her before it burns out.
          </p>
          <ol className="rules__list">
            <li>Follow the <strong>Now</strong> bar: knock on the painting, solve the riddles, tune the radio.</li>
            <li>
              Every wrong answer feeds the dark: <strong>−20 seconds</strong>.
            </li>
            <li>Cut a device off and she will fight her way back. The candle keeps burning while she searches.</li>
            <li>
              If the candle dies, <strong>she keeps you</strong>. Finish first and you survive, with a rank.
            </li>
          </ol>
        </div>
      )}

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
          <div className="lab__group lab__mode">
            <span className="field__label">Scares</span>
            {scaresOn ? (
              <p className="lab__mode-text">
                <Skull size={14} aria-hidden="true" /> Haunted with sudden scares. Faces, shadows and stings will hit during play.
              </p>
            ) : (
              <p className="lab__mode-text">
                {intensity === "friendly" ? "Friendly: warm and gentle, no scares." : "Haunted look, but sudden scares are off."}{" "}
                <button type="button" className="linklike" onClick={() => void askConsent()}>
                  Turn on sudden scares (warning first)
                </button>
              </p>
            )}
          </div>
          <button type="button" className="btn btn--primary" onClick={begin} disabled={host.creating || !canBegin}>
            <Sparkles size={16} aria-hidden="true" /> {host.creating ? "Summoning…" : "Light the candle and begin"}
          </button>
          {!local && engine === null && <span className="lab__status">Checking for the live engine…</span>}
          {endedNote && !unreachable && (
            <p className="lab__status" role="status">
              The last haunting ended: the server restarted or the session expired. Begin a new one.
            </p>
          )}
          {unreachable && (
            <div className="lab__fallback" role="alert">
              <p>The live server can't be reached, so phones can't join right now.</p>
              <button type="button" className="btn btn--primary" onClick={onUseLocal}>
                <WifiOff size={16} aria-hidden="true" /> Play the local fallback (no network)
              </button>
              <p className="muted">
                The same story engine runs in this tab instead. Or try the <Link to="/lab">visual preview</Link> (animation only).
              </p>
            </div>
          )}
          {!local && !unreachable && (
            <button type="button" className="btn btn--small btn--quiet" onClick={onUseLocal}>
              <WifiOff size={13} aria-hidden="true" /> No network? Local fallback
            </button>
          )}
        </div>
      )}

      {creds && (
        <div ref={hostPanel} tabIndex={-1} className="lab__controls panel" role="group" aria-label="Host controls">
          <span className="lab__status">
            {hv ? `${hv.title} · ${hv.phase}` : "Connecting…"}
            {local && " · local fallback"}
          </span>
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

      {creds && hv && hv.phase !== "lobby" && !game.result && <CandleHud leftMs={game.leftMs} mistakes={game.mistakes} burn={game.burn} />}
      {creds && hv && game.result && <CandleResult result={game.result} spiritName={hv.spirit.name} onAgain={() => void host.admin.reset()} />}

      {creds && objective && (
        <div className="demo-objective" role="status" aria-live="polite" data-role={objective.role ?? undefined}>
          <Eye size={16} aria-hidden="true" />
          <span className="demo-objective__label">Now</span>
          <span className="demo-objective__text">{objective.text}</span>
        </div>
      )}

      {creds && (
        <div className="lab__stage">
          {SLOTS.map((s, i) => {
            const vs = vessels[i]!;
            const view = vs.link.view;
            return (
              <DeviceShell
                key={s.slot}
                kind={s.device}
                label={objective?.role === s.role ? `${s.label} · your move` : s.label}
                ref={(el) => (frames.current[i] = el)}
                className={`lab__${s.role === "portrait" ? "laptop" : s.role === "detector" ? "phone" : "tablet"} ${objective?.role === s.role ? "is-focus" : ""}`}
              >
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

      <details className="demo-preview panel">
        <summary>
          <Skull size={14} aria-hidden="true" /> Preview the scares
        </summary>
        <p className="muted">
          Plays one effect over this page so you can see it without playing a whole story. Decoration only: it is not a game event, and the spirit does not
          move. During play the same effects fire on their own from real engine events.
        </p>
        <div className="demo-preview__row">
          {PREVIEWS.map((p) => (
            <button key={p.kind} type="button" className="btn btn--small" onClick={() => void preview(p)}>
              {p.label}
            </button>
          ))}
        </div>
      </details>
    </div>
  );
}
