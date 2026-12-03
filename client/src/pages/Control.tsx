import { useMemo } from "react";
import { Link } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { Laptop, Pause, Play, Power, RotateCcw, Smartphone, Square, Tablet } from "lucide-react";
import { Ghost } from "../spirit/Ghost.tsx";
// PREVIEW ONLY: layout data. The real control room reads the authoritative snapshot from the server.
import { usePreviewHaunting } from "../preview/usePreviewHaunting.ts";
import { PREVIEW_ACTS, PREVIEW_CLUES, PREVIEW_LINES, PREVIEW_MEMORY, PREVIEW_SPIRIT, PREVIEW_VESSELS } from "../preview/previewData.ts";
import "./control.css";

const DEVICE_ICON = { laptop: Laptop, phone: Smartphone, tablet: Tablet } as const;

export function Control() {
  const ids = useMemo(() => PREVIEW_VESSELS.map((v) => v.id), []);
  const h = usePreviewHaunting({ vessels: ids, initial: "portrait", mood: "suspicious" });
  const actIndex = 2;
  const joinUrl = typeof window !== "undefined" ? `${window.location.origin}/join` : "/join";

  return (
    <div className="container control">
      <header className="page-head control__head">
        <div>
          <p className="eyebrow">Haunt Control</p>
          <h1 className="display page-head__title">The Curse of the Hollow Lantern</h1>
          <div className="page-head__row">
            <span className="pill pill--preview">Sample tour · not a live session</span>
            <span className="pill">
              Act {actIndex + 1} of {PREVIEW_ACTS.length}: {PREVIEW_ACTS[actIndex]}
            </span>
          </div>
          <p className="control__tour-note">
            This page shows the layout with sample data. A real Control room opens when you summon a haunting:{" "}
            <Link to="/architect">Create a haunting → Summon</Link>.
          </p>
        </div>
        <div className="control__buttons" role="group" aria-label="Session controls (sample, disabled)">
          <button type="button" className="btn btn--small" disabled>
            <Play size={14} aria-hidden="true" /> Start
          </button>
          <button type="button" className="btn btn--small" disabled>
            <Pause size={14} aria-hidden="true" /> Pause
          </button>
          <button type="button" className="btn btn--small" onClick={h.reset}>
            <RotateCcw size={14} aria-hidden="true" /> Reset
          </button>
          <button type="button" className="btn btn--small btn--dread" disabled>
            <Square size={14} aria-hidden="true" /> End
          </button>
        </div>
      </header>

      <ol className="acts" aria-label="Story progress">
        {PREVIEW_ACTS.map((a, i) => (
          <li key={a} className={i < actIndex ? "is-done" : i === actIndex ? "is-current" : ""} aria-current={i === actIndex ? "step" : undefined}>
            <span className="acts__mark" />
            <span className="acts__name">{a}</span>
          </li>
        ))}
      </ol>

      <div className="control__grid">
        <section className="panel control__vessels" aria-labelledby="vessels-h">
          <h2 id="vessels-h" className="panel__title">
            Vessels <span className="pill">{PREVIEW_VESSELS.length - h.severed.length} connected</span>
          </h2>
          <ul className="vessel-rows">
            {PREVIEW_VESSELS.map((v) => {
              const Icon = DEVICE_ICON[v.device];
              const online = !h.severed.includes(v.id);
              const haunted = h.ghostAt === v.id;
              return (
                <li key={v.id} className={`vessel-row ${haunted ? "is-haunted" : ""} ${online ? "" : "is-offline"}`}>
                  <span className="vessel-row__icon" aria-hidden="true">
                    <Icon size={20} />
                  </span>
                  <div className="vessel-row__info">
                    <strong>{v.holder}</strong>
                    <span className="vessel-row__meta">
                      <span className={`dot ${online ? "dot--on" : "dot--off"}`} aria-hidden="true" />
                      {online ? "Online" : "Disconnected"} · {v.intensity}
                    </span>
                  </div>
                  <label className="vessel-row__role">
                    <span className="sr-only">Role for {v.holder}</span>
                    <select className="input" defaultValue={v.role}>
                      <option>Portrait</option>
                      <option>Detector</option>
                      <option>Radio</option>
                    </select>
                  </label>
                  <div className="vessel-row__actions">
                    {haunted && <span className="pill pill--dread">spirit here</span>}
                    {online ? (
                      <>
                        <button type="button" className="btn btn--small btn--quiet" disabled={haunted || h.phase !== "idle"} onClick={() => h.migrate(v.id, PREVIEW_LINES.possessPhone)}>
                          Move spirit here
                        </button>
                        <button type="button" className="btn btn--small btn--dread" disabled={h.phase !== "idle"} onClick={() => h.sever(v.id, PREVIEW_LINES.recover)} title="Cut this device's connection to show recovery">
                          <Power size={13} aria-hidden="true" /> Sever
                        </button>
                      </>
                    ) : (
                      <button type="button" className="btn btn--small" onClick={() => h.restore(v.id)}>
                        Reconnect
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="control__invite">
            <div className="control__qr">
              <QRCodeSVG value={joinUrl} size={96} bgColor="transparent" fgColor="#e7e0d4" />
            </div>
            <div>
              <strong className="serif">Invite another vessel</strong>
              <p className="muted">Scan with any phone or tablet. Each device chooses Friendly or Haunted for itself.</p>
            </div>
          </div>
        </section>

        <section className="panel control__spirit" aria-labelledby="spirit-h">
          <h2 id="spirit-h" className="panel__title">The spirit</h2>
          <div className="spirit-card">
            <div className="spirit-card__portrait">
              <Ghost presence={h.ghostAt ? "present" : "absent"} mood={h.mood} />
            </div>
            <div className="spirit-card__facts">
              <p className="spirit-card__name serif">{PREVIEW_SPIRIT.name}</p>
              <dl>
                <dt>State</dt>
                <dd>{h.phase === "seeking" ? "Recovering" : h.phase === "paused" ? "Waiting" : h.phase === "migrating" ? "Migrating" : "Possessing"}</dd>
                <dt>Vessel</dt>
                <dd>{PREVIEW_VESSELS.find((v) => v.id === h.ghostAt)?.holder ?? "none"}</dd>
                <dt>Mood</dt>
                <dd className="spirit-card__mood">{h.mood}</dd>
              </dl>
              <Meter label="Energy" value={0.72} />
              <Meter label="Trust" value={0.35} />
            </div>
          </div>
          <h3 className="control__sub">Memory</h3>
          <ol className="memory">
            {PREVIEW_MEMORY.map((m) => (
              <li key={m.text}>
                <time>{m.when}</time>
                <span>{m.text}</span>
              </li>
            ))}
          </ol>
          <h3 className="control__sub">Clues found</h3>
          <ul className="chips">
            {PREVIEW_CLUES.map((c) => (
              <li key={c} className="pill">
                {c}
              </li>
            ))}
          </ul>
        </section>

        <section className="panel control__log" aria-labelledby="log-h">
          <h2 id="log-h" className="panel__title">Event ledger</h2>
          <ol className="ledger" aria-live="polite">
            {h.log.length === 0 && <li className="muted">Sever a vessel or move the spirit to see events here.</li>}
            {h.log.map((l, i) => (
              <li key={`${l}-${i}`} className={/dark|resurrect|waits/.test(l) ? "is-recovery" : ""}>
                {l}
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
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
