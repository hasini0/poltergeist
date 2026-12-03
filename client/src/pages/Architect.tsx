import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { VesselRole } from "@poltergeist/shared";
import { Check, ChevronLeft, ChevronRight, ScrollText } from "lucide-react";
import { Ornament } from "../design/Ornament.tsx";
import { Ghost } from "../spirit/Ghost.tsx";
import type { GhostMood } from "../spirit/view.ts";
// Options come from content/templates/library.json (the same library the builder uses).
import { DIFFICULTIES, DURATIONS, PUZZLES, TEMPERAMENTS, THEMES, VESSEL_TYPES } from "../architect/catalog.ts";
import { StoryGraph } from "../architect/StoryGraph.tsx";
import { buildExperience } from "../live/architect/buildExperience.ts";
import { toGraph } from "../live/architect/toGraph.ts";
import { useEngineAvailable } from "../live/useEngineAvailable.ts";
import { useHostSession } from "../live/useHostSession.ts";
import "./architect.css";

const STEPS = [
  { id: "concept", numeral: "I", name: "Concept" },
  { id: "spirit", numeral: "II", name: "Spirit" },
  { id: "vessels", numeral: "III", name: "Vessels" },
  { id: "ritual", numeral: "IV", name: "Ritual" },
  { id: "inspect", numeral: "V", name: "Inspect" },
] as const;

/** Local form state for the UI only. It will be turned into experience JSON by the template builder. */
interface Draft {
  title: string;
  theme: string;
  duration: number;
  spiritName: string;
  temperament: string;
  vessels: VesselRole[];
  difficulty: "Gentle" | "Tricky" | "Fiendish";
  intensity: "friendly" | "haunted";
  puzzles: string[];
}

const INITIAL: Draft = {
  title: "",
  theme: "lantern",
  duration: 10,
  spiritName: "",
  temperament: "melancholy",
  vessels: ["portrait", "detector", "radio"],
  difficulty: "Tricky",
  intensity: "haunted",
  puzzles: ["lantern-riddle", "frequency", "knock"],
};

export function Architect() {
  const [step, setStep] = useState(0);
  const [d, setD] = useState<Draft>(INITIAL);
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const toggle = (key: "vessels" | "puzzles", id: string) =>
    setD((x) => {
      const list = x[key] as string[];
      return { ...x, [key]: list.includes(id) ? list.filter((v) => v !== id) : [...list, id] };
    });

  // The real build: a complete Experience validated by the shared ExperienceSchema.
  const [suffix] = useState(() => Math.random().toString(36).slice(2, 8));
  const result = useMemo(
    () => buildExperience({ title: d.title, theme: d.theme, minutes: d.duration, spiritName: d.spiritName, temperament: d.temperament, vessels: d.vessels, difficulty: d.difficulty, puzzles: d.puzzles }, suffix),
    [d, suffix],
  );
  const engine = useEngineAvailable();
  const host = useHostSession(null);
  const navigate = useNavigate();
  const summon = async () => {
    if (!result.ok) return;
    const c = await host.create({ experience: result.experience, intensity: d.intensity });
    if (c) navigate(`/host/${c.sessionId}`);
  };

  const mood: GhostMood = TEMPERAMENTS.find((t) => t.id === d.temperament)?.mood ?? "curious";
  const theme = THEMES.find((t) => t.id === d.theme);
  const current = STEPS[step]!;

  return (
    <div className="container architect">
      <header className="page-head">
        <p className="eyebrow">The Haunt Architect</p>
        <h1 className="display page-head__title">Design a haunting</h1>
        <div className="page-head__row">
          <span className="pill">Built from templates</span>
          <span className="pill">Checked by the engine validator</span>
        </div>
      </header>

      <div className="architect__layout">
        <nav className="architect__rail" aria-label="Steps">
          <ol>
            {STEPS.map((s, i) => (
              <li key={s.id}>
                <button type="button" className={`architect__railstep ${i === step ? "is-current" : ""} ${i < step ? "is-done" : ""}`} aria-current={i === step ? "step" : undefined} onClick={() => setStep(i)}>
                  <span className="architect__numeral">{i < step ? <Check size={14} /> : s.numeral}</span>
                  <span>{s.name}</span>
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <section className="architect__page panel" aria-labelledby="step-title">
          <h2 id="step-title" className="architect__steptitle">
            <span className="architect__numeral architect__numeral--big">{current.numeral}</span>
            {current.name}
          </h2>

          {current.id === "concept" && (
            <div className="architect__fields">
              <label className="field">
                <span className="field__label">Title of the haunting</span>
                <input className="input" value={d.title} placeholder="The Curse of the Hollow Lantern" onChange={(e) => set({ title: e.target.value })} />
              </label>
              <fieldset className="field architect__fieldset">
                <legend className="field__label">Theme</legend>
                <div className="choice-grid">
                  {THEMES.map((t) => (
                    <label key={t.id} className={`choice ${d.theme === t.id ? "is-on" : ""}`}>
                      <input type="radio" name="theme" value={t.id} checked={d.theme === t.id} onChange={() => set({ theme: t.id })} className="sr-only" />
                      <strong>{t.name}</strong>
                      <span>{t.blurb}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset className="field architect__fieldset">
                <legend className="field__label">Length</legend>
                <div className="seg">
                  {DURATIONS.map((m) => (
                    <button key={m} type="button" aria-pressed={d.duration === m} className={d.duration === m ? "is-on" : ""} onClick={() => set({ duration: m })}>
                      {m} min
                    </button>
                  ))}
                </div>
              </fieldset>
            </div>
          )}

          {current.id === "spirit" && (
            <div className="architect__spirit">
              <div className="architect__fields">
                <label className="field">
                  <span className="field__label">The spirit's name</span>
                  <input className="input" value={d.spiritName} placeholder="Eleanor Hollow" onChange={(e) => set({ spiritName: e.target.value })} />
                </label>
                <fieldset className="field architect__fieldset">
                  <legend className="field__label">Temperament</legend>
                  <div className="seg seg--wrap">
                    {TEMPERAMENTS.map((t) => (
                      <button key={t.id} type="button" aria-pressed={d.temperament === t.id} className={d.temperament === t.id ? "is-on" : ""} onClick={() => set({ temperament: t.id })}>
                        {t.name}
                      </button>
                    ))}
                  </div>
                  <span className="field__hint">Sets how the spirit starts. Its mood still changes with what players do, and it remembers their names.</span>
                </fieldset>
              </div>
              <div className="architect__spirit-preview">
                <Ghost presence="present" mood={mood} followPointer />
                <p className="whisper">{d.spiritName || "Unnamed spirit"}</p>
              </div>
            </div>
          )}

          {current.id === "vessels" && (
            <div className="architect__fields">
              <p className="muted architect__intro">Choose which screens you have. Each vessel needs one browser: phones, tablets, laptops and smart TVs all work.</p>
              <div className="choice-grid choice-grid--3">
                {VESSEL_TYPES.map((v) => (
                  <label key={v.id} className={`choice ${d.vessels.includes(v.id) ? "is-on" : ""}`}>
                    <input type="checkbox" checked={d.vessels.includes(v.id)} onChange={() => toggle("vessels", v.id)} className="sr-only" />
                    <strong>{v.name}</strong>
                    <em>{v.device}</em>
                    <span>{v.note}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {current.id === "ritual" && (
            <div className="architect__fields">
              <div className="architect__pair">
                <fieldset className="field architect__fieldset">
                  <legend className="field__label">Difficulty</legend>
                  <div className="seg">
                    {DIFFICULTIES.map((x) => (
                      <button key={x} type="button" aria-pressed={d.difficulty === x} className={d.difficulty === x ? "is-on" : ""} onClick={() => set({ difficulty: x as Draft["difficulty"] })}>
                        {x}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <fieldset className="field architect__fieldset">
                  <legend className="field__label">Default intensity</legend>
                  <div className="seg">
                    {(["friendly", "haunted"] as const).map((x) => (
                      <button key={x} type="button" aria-pressed={d.intensity === x} className={d.intensity === x ? "is-on" : ""} onClick={() => set({ intensity: x })}>
                        {x === "friendly" ? "Friendly" : "Haunted"}
                      </button>
                    ))}
                  </div>
                  <span className="field__hint">Each player can still switch on their own device.</span>
                </fieldset>
              </div>
              <fieldset className="field architect__fieldset">
                <legend className="field__label">Puzzles</legend>
                <ul className="puzzle-list">
                  {PUZZLES.map((p) => {
                    const missing = p.needs.filter((n) => !(d.vessels as string[]).includes(n));
                    return (
                      <li key={p.id}>
                        <label className={`puzzle ${d.puzzles.includes(p.id) ? "is-on" : ""}`}>
                          <input type="checkbox" checked={d.puzzles.includes(p.id)} onChange={() => toggle("puzzles", p.id)} />
                          <span className="puzzle__body">
                            <strong>{p.name}</strong>
                            <span className="muted">{p.blurb}</span>
                            <span className="puzzle__tags">
                              {p.needs.map((n) => (
                                <span key={n} className={`pill ${missing.includes(n) ? "pill--dread" : ""}`}>
                                  needs {n}
                                </span>
                              ))}
                              {p.kinds.map((k) => (
                                <span key={k} className="pill">
                                  {k}
                                </span>
                              ))}
                              {p.folklore && <span className="pill">unlocks a Grimoire page</span>}
                            </span>
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
            </div>
          )}

          {current.id === "inspect" && (
            <div className="inspect">
              <div className="inspect__report">
                <div className="inspect__seal" aria-hidden="true">
                  <ScrollText size={28} />
                </div>
                <h3>{result.ok ? "Your ritual is stable" : "The ritual will not hold"}</h3>
                <p className="muted">
                  Built from templates (not AI) and checked by the engine's own validator: required fields, puzzle types and placement, every reference and the path to the ending. The graph shows the
                  path from awakening to release.
                </p>
                {[...result.notes, ...(result.ok ? result.warnings : [])].map((n) => (
                  <p key={n} className="inspect__note">
                    {n}
                  </p>
                ))}
                {result.ok ? (
                  <div className="inspect__rows" aria-label="Inspection results">
                    <div className="inspect__row">
                      <span>Story steps</span>
                      <span>{result.experience.nodes.length}</span>
                    </div>
                    <div className="inspect__row">
                      <span>Puzzles</span>
                      <span>{result.experience.puzzles.map((p) => `${p.interaction} on ${p.role}`).join(", ") || "none"}</span>
                    </div>
                    <div className="inspect__row">
                      <span>Clues</span>
                      <span>{result.experience.clues.length}</span>
                    </div>
                    <div className="inspect__row">
                      <span>Grimoire pages</span>
                      <span>{result.experience.folklore.map((f) => f.title).join(", ")}</span>
                    </div>
                    <div className="inspect__row">
                      <span>Lines (each in Friendly and Haunted)</span>
                      <span>{result.experience.dialogues.length}</span>
                    </div>
                  </div>
                ) : (
                  <ul className="inspect__issues">
                    {result.issues.slice(0, 6).map((i) => (
                      <li key={i}>{i}</li>
                    ))}
                  </ul>
                )}
                <div className="inspect__actions">
                  <button type="button" className="btn btn--primary" disabled={!result.ok || result.experience.nodes.length < 2 || engine !== true || host.creating} onClick={summon}>
                    {host.creating ? "Summoning…" : "Summon"}
                  </button>
                </div>
                <p className="inspect__note" role="status">
                  {engine === false && "The live engine isn't running here yet, so this haunting can't be summoned. The document above is real and complete."}
                  {engine === null && "Checking for the live engine…"}
                  {host.createError && `The engine refused it: ${host.createError.message}`}
                </p>
              </div>
              <figure className="inspect__graph">
                {result.ok ? <StoryGraph {...toGraph(result.experience)} /> : <GraphSilhouette />}
                <figcaption className="muted">{result.ok ? `${result.experience.title}: ${result.experience.synopsis ?? ""}` : "Fix the issues to see the story graph."}</figcaption>
              </figure>
            </div>
          )}

          <div className="architect__nav">
            <button type="button" className="btn btn--quiet" disabled={step === 0} onClick={() => setStep((s) => s - 1)}>
              <ChevronLeft size={16} aria-hidden="true" /> Back
            </button>
            {step < STEPS.length - 1 && (
              <button type="button" className="btn" onClick={() => setStep((s) => s + 1)}>
                Next <ChevronRight size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        </section>

        <aside className="architect__summary panel" aria-label="Summary">
          <h2 className="panel__title">Your haunting</h2>
          <dl>
            <dt>Title</dt>
            <dd className="serif">{d.title || "Untitled haunting"}</dd>
            <dt>Theme</dt>
            <dd>{theme?.name}</dd>
            <dt>Spirit</dt>
            <dd>
              {d.spiritName || "Unnamed"} · {TEMPERAMENTS.find((t) => t.id === d.temperament)?.name}
            </dd>
            <dt>Vessels</dt>
            <dd>{d.vessels.length ? d.vessels.join(", ") : "none chosen"}</dd>
            <dt>Ritual</dt>
            <dd>
              {d.difficulty} · {d.intensity} · {d.duration} min
            </dd>
            <dt>Puzzles</dt>
            <dd>{d.puzzles.length}</dd>
          </dl>
          <Ornament />
        </aside>
      </div>
    </div>
  );
}

/** Decorative graph outline, shown only until the story builds; then the real StoryGraph replaces it. */
function GraphSilhouette() {
  const nodes = [
    [40, 110], [140, 60], [140, 160], [250, 110], [360, 60], [360, 160], [470, 110],
  ] as const;
  const edges = [[0, 1], [0, 2], [1, 3], [2, 3], [3, 4], [3, 5], [4, 6], [5, 6]] as const;
  return (
    <svg viewBox="0 0 510 220" className="inspect__svg" aria-hidden="true">
      {edges.map(([a, b], i) => (
        <path key={i} d={`M${nodes[a][0]} ${nodes[a][1]} C ${(nodes[a][0] + nodes[b][0]) / 2} ${nodes[a][1]}, ${(nodes[a][0] + nodes[b][0]) / 2} ${nodes[b][1]}, ${nodes[b][0]} ${nodes[b][1]}`} />
      ))}
      {nodes.map(([x, y], i) => (
        <g key={i}>
          <circle cx={x} cy={y} r={i === 0 || i === 6 ? 16 : 12} />
          <circle cx={x} cy={y} r={4} className="dot" />
        </g>
      ))}
    </svg>
  );
}
