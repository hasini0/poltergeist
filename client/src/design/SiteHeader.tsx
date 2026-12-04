import { Link, NavLink } from "react-router-dom";
import { Volume2, VolumeX, Wind, Pause, Skull } from "lucide-react";
import { useHorror } from "../horror/HorrorProvider.tsx";
import { usePrefs } from "../prefs/PrefsContext.tsx";
import "./header.css";

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="site-header__inner">
        <Link to="/" className="site-header__logo" aria-label="POLTERGEIST home">
          <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true">
            <path d="M16 3c-5.5 0-9 4-9 9.5V29l3-2.2 3 2.2 3-2.2 3 2.2 3-2.2 3 2.2V12.5C25 7 21.5 3 16 3z" fill="var(--ivory)" />
            <ellipse cx="12.5" cy="13" rx="2" ry="2.6" fill="var(--obsidian)" />
            <ellipse cx="19.5" cy="13" rx="2" ry="2.6" fill="var(--obsidian)" />
          </svg>
          <span>Poltergeist</span>
        </Link>
        <nav className="site-header__nav" aria-label="Main">
          <NavLink to="/demo">Play</NavLink>
          <NavLink to="/architect">Create</NavLink>
          <NavLink to="/control">Control room</NavLink>
          <NavLink to="/lab">Vessel lab</NavLink>
        </nav>
        <PrefsControls />
      </div>
    </header>
  );
}

export function PrefsControls() {
  const { sound, reducedMotion, intensity, scares, scaresOn, volume, update } = usePrefs();
  const { askConsent } = useHorror();
  const toggleScares = () => {
    if (scaresOn) update({ scares: false });
    else if (scares) update({ intensity: "haunted" });
    else void askConsent();
  };
  return (
    <div className="prefs" role="group" aria-label="Experience settings">
      <div className="prefs__seg" role="radiogroup" aria-label="Intensity">
        {(["friendly", "haunted"] as const).map((v) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={intensity === v}
            className={intensity === v ? "is-on" : ""}
            onClick={() => (v === "haunted" && !scares && intensity !== "haunted" ? void askConsent().then((ok) => ok || update({ intensity: "haunted" })) : update({ intensity: v }))}
          >
            {v === "friendly" ? "Friendly" : "Haunted"}
          </button>
        ))}
      </div>
      <button
        type="button"
        className={`prefs__icon prefs__scares ${scaresOn ? "is-armed" : ""}`}
        aria-pressed={scaresOn}
        aria-label={scaresOn ? "Turn sudden scares off" : "Turn sudden scares on"}
        title={scaresOn ? "Sudden scares on (click to turn off)" : "Sudden scares off"}
        onClick={toggleScares}
      >
        <Skull size={18} />
      </button>
      <button
        type="button"
        className="prefs__icon"
        aria-pressed={sound}
        aria-label={sound ? "Turn sound off" : "Turn sound on"}
        title={sound ? "Sound on" : "Sound off"}
        onClick={() => update({ sound: !sound })}
      >
        {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
      </button>
      {sound && (
        <input
          className="prefs__volume"
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={volume}
          aria-label="Volume"
          onChange={(e) => update({ volume: Number(e.target.value) })}
        />
      )}
      <button
        type="button"
        className="prefs__icon"
        aria-pressed={reducedMotion}
        aria-label={reducedMotion ? "Allow full motion" : "Reduce motion"}
        title={reducedMotion ? "Reduced motion" : "Full motion"}
        onClick={() => update({ motion: reducedMotion ? "full" : "reduced" })}
      >
        {reducedMotion ? <Pause size={18} /> : <Wind size={18} />}
      </button>
    </div>
  );
}
