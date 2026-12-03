import { useMemo, useState } from "react";
import { DeviceShell } from "../design/DeviceShell.tsx";
import { usePrefs, type Intensity } from "../prefs/PrefsContext.tsx";
import { GHOST_MOODS, type GhostMood } from "../spirit/view.ts";
import { HauntedPortrait } from "../vessels/HauntedPortrait.tsx";
import { SpiritDetector } from "../vessels/SpiritDetector.tsx";
import { SpiritRadio } from "../vessels/SpiritRadio.tsx";
import { VesselSevered } from "../vessels/VesselSevered.tsx";
// PREVIEW ONLY: animation driver for the visual Vessel lab. The real one-laptop mode is /demo (VirtualDemo.tsx).
import { usePreviewHaunting } from "../preview/usePreviewHaunting.ts";
import { PREVIEW_LINES, PREVIEW_RADIO_BANDS, PREVIEW_SPIRIT } from "../preview/previewData.ts";
import "./lab.css";

const NAMES: Record<string, string> = { portrait: "Portrait", detector: "Detector", radio: "Radio" };

export function Lab() {
  const { intensity: deviceDefault } = usePrefs();
  const ids = useMemo(() => ["portrait", "detector", "radio"], []);
  const h = usePreviewHaunting({ vessels: ids, initial: "portrait" });
  const [freq, setFreq] = useState(91.2);
  // Each virtual device keeps its own participant presentation, like separate real devices would.
  const [looks, setLooks] = useState<Record<string, Intensity>>({ radio: "friendly" });
  const lookOf = (id: string): Intensity => looks[id] ?? deviceDefault;
  const signalFor = (id: string) => (h.ghostAt === id ? 1 : h.ghostAt ? 0.35 : 0.1);

  // PREVIEW: the same story beat, phrased for each viewer's presentation. Real variants come from experience content.
  const lineFor = (id: string): string | undefined => {
    if (h.ghostAt !== id) return undefined;
    if (h.line === PREVIEW_LINES.recover && lookOf(id) === "friendly") return PREVIEW_LINES.recoverFriendly;
    return h.line;
  };

  const LookSwitch = ({ id }: { id: string }) => (
    <span className="look-switch" role="radiogroup" aria-label={`Presentation for the virtual ${NAMES[id]}`}>
      {(["friendly", "haunted"] as const).map((v) => (
        <button key={v} type="button" role="radio" aria-checked={lookOf(id) === v} className={lookOf(id) === v ? "is-on" : ""} onClick={() => setLooks((l) => ({ ...l, [id]: v }))}>
          {v === "friendly" ? "Friendly" : "Haunted"}
        </button>
      ))}
    </span>
  );

  return (
    <div className="container lab">
      <header className="page-head">
        <p className="eyebrow">Vessel lab</p>
        <h1 className="display page-head__title">Three vessels, one screen</h1>
        <div className="page-head__row">
          <span className="pill pill--preview">Visual preview · virtual devices · no engine connected</span>
        </div>
        <p className="muted lab__lede">
          Move the spirit between vessels, change its mood, or cut a vessel off and watch it come back somewhere else. Each device picks Friendly or Haunted for
          itself: the spirit, its mood and the clues stay the same, only how they look changes.
        </p>
      </header>

      <div className="lab__controls panel" role="group" aria-label="Spirit controls">
        <div className="lab__group">
          <span className="field__label">Move the spirit</span>
          <div className="seg">
            {ids.map((id) => (
              <button key={id} type="button" className={h.ghostAt === id ? "is-on" : ""} aria-pressed={h.ghostAt === id} disabled={h.phase !== "idle" || h.severed.includes(id)} onClick={() => h.migrate(id, id === "detector" ? PREVIEW_LINES.possessPhone : undefined)}>
                {NAMES[id]}
              </button>
            ))}
          </div>
        </div>
        <label className="lab__group">
          <span className="field__label">Shared mood</span>
          <select className="input" value={h.mood} onChange={(e) => h.setMood(e.target.value as GhostMood)}>
            {GHOST_MOODS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <div className="lab__group">
          <span className="field__label">Resurrection</span>
          <div className="lab__row">
            <button type="button" className="btn btn--small btn--dread" disabled={h.phase !== "idle" || !h.ghostAt} onClick={() => h.ghostAt && h.sever(h.ghostAt, PREVIEW_LINES.recover)}>
              Sever the possessed vessel
            </button>
            <button type="button" className="btn btn--small btn--quiet" onClick={h.reset}>
              Reset
            </button>
          </div>
        </div>
        <p className="lab__status" role="status">
          {h.phase === "migrating" && "Migrating…"}
          {h.phase === "seeking" && "Vessel lost. Seeking a new one…"}
          {h.phase === "paused" && "No vessels left. Haunting paused."}
          {h.phase === "idle" && h.ghostAt && `Possessing the ${NAMES[h.ghostAt]}`}
        </p>
      </div>

      <div className="lab__stage">
        <DeviceShell kind="laptop" ref={h.register("portrait")} label="Virtual laptop" status={<LookSwitch id="portrait" />} className="lab__laptop">
          <HauntedPortrait
            compact
            intensity={lookOf("portrait")}
            presence={h.presence.portrait ?? "absent"}
            mood={h.mood}
            spiritName={PREVIEW_SPIRIT.name}
            whisper={h.ghostAt === "portrait" ? (lineFor("portrait") ?? PREVIEW_LINES.awaken) : undefined}
          />
          <VesselSevered active={h.severed.includes("portrait")} intensity={lookOf("portrait")} />
        </DeviceShell>
        <DeviceShell kind="phone" ref={h.register("detector")} label="Virtual phone" status={<LookSwitch id="detector" />} className="lab__phone">
          <SpiritDetector
            compact
            intensity={lookOf("detector")}
            signal={signalFor("detector")}
            presence={h.presence.detector ?? "absent"}
            mood={h.mood}
            spiritName={PREVIEW_SPIRIT.name}
            reading={h.ghostAt === "detector" ? PREVIEW_LINES.detectorReading : undefined}
            whisper={lineFor("detector")}
          />
          <VesselSevered active={h.severed.includes("detector")} intensity={lookOf("detector")} />
        </DeviceShell>
        <DeviceShell kind="tablet" ref={h.register("radio")} label="Virtual tablet" status={<LookSwitch id="radio" />} className="lab__tablet">
          <SpiritRadio
            intensity={lookOf("radio")}
            frequency={freq}
            onTune={setFreq}
            bands={PREVIEW_RADIO_BANDS}
            presence={h.presence.radio ?? "absent"}
            mood={h.mood}
            spiritName={PREVIEW_SPIRIT.name}
          />
          <VesselSevered active={h.severed.includes("radio")} intensity={lookOf("radio")} />
        </DeviceShell>
      </div>

      {h.log.length > 0 && (
        <ol className="lab__log" aria-label="Recent events">
          {h.log.slice(0, 5).map((l, i) => (
            <li key={`${l}-${i}`}>{l}</li>
          ))}
        </ol>
      )}
    </div>
  );
}
