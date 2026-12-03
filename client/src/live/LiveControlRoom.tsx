/**
 * LIVE Haunt Control (/host/:sessionId). Everything shown is the host projection from the server.
 * Buttons send admin commands; the screen changes only when the next snapshot arrives.
 */
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { Copy, Pause, Play, Power, RotateCcw, Square } from "lucide-react";
import type { DomainEvent } from "@poltergeist/shared";
import { StateScreen } from "../design/StateScreen.tsx";
import { Ghost } from "../spirit/Ghost.tsx";
import { ClueList } from "../vessels/ClueList.tsx";
import { copyText } from "./copyText.ts";
import { hostStore, isLoopbackUrl, joinUrl } from "./credentials.ts";
import { ghostMoodOf } from "./useSpiritPresence.ts";
import { useHostSession } from "./useHostSession.ts";
import "../pages/control.css";

export function LiveControlRoom() {
  const { sessionId = "" } = useParams();
  const saved = hostStore.load(sessionId);
  const host = useHostSession(saved);
  const hv = host.link.view;
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const invite = useMemo(() => (saved ? joinUrl(saved.joinPath) : ""), [saved]);

  const summon = (
    <Link to="/architect" className="btn">
      Summon a new haunting
    </Link>
  );
  if (!saved) return <StateScreen kind="denied" title="No host key here" text="Only the browser tab that summoned this haunting can control it." action={summon} />;
  if (host.link.status === "denied" || host.link.status === "expired") return <StateScreen kind="ended" title="This haunting has ended" text="The session closed or expired." action={summon} />;
  if (host.link.status === "offline") return <StateScreen kind="lost" title="The engine is silent" text="We can't reach the server right now." action={<button className="btn" onClick={host.link.retry}>Try again</button>} />;
  if (!hv) return <StateScreen kind="waking" title="Opening the control room…" home={false} />;

  const run = async (p: Promise<{ ok: boolean; error?: { message: string } }>) => {
    const r = await p;
    setNotice(r.ok ? null : (r.error?.message ?? "The engine refused that."));
  };

  return (
    <div className="container control">
      <header className="page-head control__head">
        <div>
          <p className="eyebrow">Haunt Control</p>
          <h1 className="display page-head__title">{hv.title}</h1>
          <div className="page-head__row">
            <span className={`pill ${host.link.status === "live" ? "pill--live" : "pill--dread"}`}>{host.link.status === "live" ? "Live" : "Reconnecting…"}</span>
            <span className="pill">Phase: {hv.phase}{hv.pauseReason === "noCompatibleVessel" ? " (no vessel available)" : ""}</span>
            <span className="pill">Revision {hv.revision}</span>
          </div>
        </div>
        <div className="control__buttons" role="group" aria-label="Session controls">
          <button type="button" className="btn btn--small" disabled={hv.phase !== "lobby"} onClick={() => run(host.admin.start())}>
            <Play size={14} aria-hidden="true" /> Start
          </button>
          {hv.phase === "paused" ? (
            <button type="button" className="btn btn--small" onClick={() => run(host.admin.resume())}>
              <Play size={14} aria-hidden="true" /> Resume
            </button>
          ) : (
            <button type="button" className="btn btn--small" disabled={hv.phase !== "running"} onClick={() => run(host.admin.pause())}>
              <Pause size={14} aria-hidden="true" /> Pause
            </button>
          )}
          <button type="button" className="btn btn--small" onClick={() => run(host.admin.reset())}>
            <RotateCcw size={14} aria-hidden="true" /> Reset
          </button>
          <button type="button" className="btn btn--small btn--dread" onClick={host.end}>
            <Square size={14} aria-hidden="true" /> Close
          </button>
        </div>
      </header>
      {(() => {
        // A role that was in play but has no live device can block a story step (e.g. the knock ritual).
        const assigned = new Set(hv.vessels.filter((v) => v.role).map((v) => v.role));
        const live = new Set(hv.vessels.filter((v) => v.role && v.connected && !v.severed).map((v) => v.role));
        const missing = [...assigned].filter((r) => !live.has(r));
        return missing.length > 0 && hv.phase !== "ended" ? (
          <p className="control__warning" role="alert">
            No live {missing.join(" or ")}. If the story needs it, give that role to another device below (the role menu on each row).
          </p>
        ) : null;
      })()}
      {notice && (
        <p className="pill pill--dread" role="alert">
          {notice}
        </p>
      )}

      <div className="control__grid">
        <section className="panel control__vessels" aria-labelledby="v-h">
          <h2 id="v-h" className="panel__title">
            Vessels <span className="pill">{hv.vessels.filter((v) => v.connected).length} connected</span>
          </h2>
          <ul className="vessel-rows">
            {hv.vessels.length === 0 && <li className="vessel-row muted">No vessels yet. Share the invitation below.</li>}
            {hv.vessels.map((v) => {
              const haunted = hv.spirit.activeVesselId === v.vesselId;
              const nick = hv.spirit.memory.nicknames[v.vesselId];
              return (
                <li key={v.vesselId} className={`vessel-row ${haunted ? "is-haunted" : ""} ${v.connected ? "" : "is-offline"}`}>
                  <span className="vessel-row__icon" aria-hidden="true">
                    {v.role ? v.role[0]!.toUpperCase() : "?"}
                  </span>
                  <div className="vessel-row__info">
                    <strong>{nick ?? (v.virtual ? "Virtual vessel" : "Device")}</strong>
                    <span className="vessel-row__meta">
                      <span className={`dot ${v.connected && !v.severed ? "dot--on" : "dot--off"}`} aria-hidden="true" />
                      {v.severed ? "Severed" : v.connected ? "Online" : "Disconnected"}
                    </span>
                  </div>
                  <label className="vessel-row__role">
                    <span className="sr-only">Role</span>
                    <select className="input" value={v.role ?? ""} onChange={(e) => run(host.admin.assignRole(v.vesselId, e.target.value as "portrait" | "detector" | "radio"))}>
                      <option value="" disabled>
                        Choose role
                      </option>
                      <option value="portrait">Portrait</option>
                      <option value="detector">Detector</option>
                      <option value="radio">Radio</option>
                    </select>
                  </label>
                  <div className="vessel-row__actions">
                    {haunted && <span className="pill pill--dread">spirit here</span>}
                    {!v.severed ? (
                      <>
                        <button type="button" className="btn btn--small btn--quiet" disabled={haunted || !v.connected || hv.phase !== "running"} onClick={() => run(host.admin.migrate(v.vesselId))}>
                          Move spirit here
                        </button>
                        <button type="button" className="btn btn--small btn--dread" disabled={!v.connected} onClick={() => run(host.admin.sever(v.vesselId))} title="Really disconnects this device">
                          <Power size={13} aria-hidden="true" /> Sever
                        </button>
                      </>
                    ) : (
                      <button type="button" className="btn btn--small" onClick={() => run(host.admin.restore(v.vesselId))}>
                        Restore
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="control__invite">
            <div className="control__qr">
              <QRCodeSVG value={invite} size={96} bgColor="transparent" fgColor="#e7e0d4" />
            </div>
            <div>
              <strong className="serif">Invite another vessel</strong>
              <p className="muted">Each device picks Friendly or Haunted for itself.</p>
              {isLoopbackUrl(invite) && <p className="control__warning">This link uses “localhost”, which phones can't open. Open the site via your computer's network address.</p>}
              <input className="input control__link" readOnly value={invite} aria-label="Invitation link" onFocus={(e) => e.currentTarget.select()} />
              <button type="button" className="btn btn--small btn--quiet" onClick={() => void copyText(invite).then(setCopied)}>
                <Copy size={13} aria-hidden="true" /> {copied ? "Copied" : "Copy link"}
              </button>
            </div>
          </div>
          <label className="control__default">
            <span className="field__label">Default intensity for everyone</span>
            <select className="input" onChange={(e) => run(host.admin.setIntensity(e.target.value as "friendly" | "haunted"))} defaultValue="">
              <option value="" disabled>
                Choose…
              </option>
              <option value="friendly">Friendly</option>
              <option value="haunted">Haunted</option>
            </select>
          </label>
        </section>

        <section className="panel control__spirit" aria-labelledby="s-h">
          <h2 id="s-h" className="panel__title">The spirit</h2>
          <div className="spirit-card">
            <div className="spirit-card__portrait">
              <Ghost presence={hv.spirit.activeVesselId ? "present" : "absent"} mood={ghostMoodOf(hv.spirit)} />
            </div>
            <div className="spirit-card__facts">
              <p className="spirit-card__name serif">{hv.spirit.name}</p>
              <dl>
                <dt>State</dt>
                <dd>{hv.spirit.lifecycle}</dd>
                <dt>Mood</dt>
                <dd className="spirit-card__mood">{hv.spirit.mood}</dd>
              </dl>
              <Meter label="Energy" value={hv.spirit.energy / 100} />
              <Meter label="Trust" value={hv.spirit.trust / 100} />
            </div>
          </div>
          <h3 className="control__sub">Memory</h3>
          <ol className="memory">
            {hv.spirit.memory.entries.slice(-8).reverse().map((m, i) => (
              <li key={`${m.at}-${i}`}>
                <time>{new Date(m.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
                <span>{describeMemory(m, hv.spirit.memory.nicknames)}</span>
              </li>
            ))}
          </ol>
          <h3 className="control__sub">Clues</h3>
          <div style={{ padding: "0 1.1rem 1.1rem" }}>
            <ClueList clues={hv.clues} showLocked />
          </div>
        </section>

        <section className="panel control__log" aria-labelledby="l-h">
          <h2 id="l-h" className="panel__title">Event ledger</h2>
          <ol className="ledger">
            {[...hv.eventLog].reverse().map((e, i) => (
              <li key={`${e.revision}-${i}`} className={/vesselLost|spiritRecovered|sessionPaused|vesselSevered/.test(e.type) ? "is-recovery" : ""}>
                <span className="muted">#{e.revision}</span> {describeEvent(e)}
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}

function describeEvent(e: DomainEvent): string {
  switch (e.type) {
    case "sessionStarted":
      return "The haunting began";
    case "spiritMigrated":
      return "The spirit moved to another vessel";
    case "migrationSkipped":
      return `The spirit stayed put (no other ${e.role} to move to)`;
    case "vesselLost":
      return "A vessel went dark";
    case "spiritRecovered":
      return e.fromVesselId === e.toVesselId ? "The vessel came back in time" : "The spirit was resurrected in another vessel";
    case "sessionPaused":
      return e.reason === "noCompatibleVessel" ? "Paused: no vessel can hold the spirit" : "Paused by the host";
    case "sessionResumed":
      return "Resumed";
    case "clueDiscovered":
      return "A clue was discovered";
    case "folkloreUnlocked":
      return "A Grimoire page unlocked";
    case "puzzleSolved":
      return "A puzzle was solved";
    case "puzzleFailed":
      return "A wrong answer";
    case "moodChanged":
      return `Mood became ${e.mood}`;
    case "said":
      return "The spirit spoke";
    case "vesselSevered":
      return "The host severed a vessel";
    case "vesselRestored":
      return "A vessel was restored";
    case "experienceEnded":
      return "The spirit was released";
    default: {
      const never: never = e;
      return String(never);
    }
  }
}

function describeMemory(m: { kind: string; vesselId: string | null; data: Record<string, string | number | boolean> }, nicknames: Record<string, string>) {
  const who = (m.vesselId && nicknames[m.vesselId]) || "Someone";
  const act = String(m.data.interaction ?? "");
  switch (m.kind) {
    case "nickname":
      return `Learned a name: ${String(m.data.nickname ?? who)}`;
    case "interaction":
      return `${who} ${act === "knock" ? "knocked" : act === "ritual" ? "performed the ritual" : act === "tuned" ? "tuned the radio" : "reached out"}`;
    case "puzzleSolved":
      return `${who} solved a puzzle`;
    case "puzzleFailed":
      return `${who} answered wrong`;
    case "clueDiscovered":
      return "A clue was found";
    case "moodChanged":
      return `Felt ${String(m.data.to ?? "different")}`;
    case "migration":
      return "Moved between vessels";
    case "recovery":
      return "Survived a lost vessel";
    default:
      return m.kind;
  }
}

function Meter({ label, value }: { label: string; value: number }) {
  return (
    <div className="meter">
      <span>{label}</span>
      <div className="meter__track" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}>
        <div className="meter__fill" style={{ width: `${value * 100}%` }} />
      </div>
    </div>
  );
}
