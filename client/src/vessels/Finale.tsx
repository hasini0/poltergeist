import { useEffect } from "react";
import { chime } from "../audio/sound.ts";
import { useIntensity, type Intensity } from "../prefs/PrefsContext.tsx";
import { Ghost } from "../spirit/Ghost.tsx";
import "./finale.css";

export interface GrimoirePage {
  id: string;
  title: string;
  history: string;
  legend: string | null;
  sources: { label: string; url: string }[];
}

interface FinaleProps {
  spiritName: string;
  line?: string;
  pages: GrimoirePage[];
  intensity?: Intensity;
}

/** Shown on every vessel when the engine reports the experience ended: release + unlocked Grimoire pages. */
export function Finale({ spiritName, line, pages, intensity }: FinaleProps) {
  const look = useIntensity(intensity);
  useEffect(() => chime(look === "friendly"), [look]);
  return (
    <section className="finale" data-intensity={look} aria-labelledby="finale-title">
      <div className="finale__light" aria-hidden="true" />
      <div className="finale__ghost">
        <Ghost presence="leaving" mood="released" intensity={look} />
      </div>
      <p className="eyebrow">Released</p>
      <h2 id="finale-title" className="display finale__title">
        {spiritName} is free
      </h2>
      {line && <p className="whisper finale__line">“{line}”</p>}
      {pages.length > 0 && (
        <div className="finale__pages">
          <p className="field__label">Grimoire pages unlocked</p>
          {pages.map((p) => (
            <article key={p.id} className="finale__page">
              <h3>{p.title}</h3>
              <p>
                <strong>History. </strong>
                {p.history}
              </p>
              {p.legend && (
                <p>
                  <strong>Legend. </strong>
                  {p.legend}
                </p>
              )}
              <p className="finale__source">
                Source:{" "}
                {p.sources.map((s, i) => (
                  <span key={s.url}>
                    {i > 0 && " · "}
                    <a href={s.url} target="_blank" rel="noreferrer">
                      {s.label}
                    </a>
                  </span>
                ))}
              </p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
