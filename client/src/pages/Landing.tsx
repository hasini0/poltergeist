import { useState } from "react";
import { Link } from "react-router-dom";
import { Skull, Captions, Castle, Eye, Ear, KeyRound, MonitorSmartphone, PartyPopper, ShieldCheck, Sparkles, Users } from "lucide-react";
import { Candle } from "../design/Candle.tsx";
import { DeviceShell } from "../design/DeviceShell.tsx";
import { Ornament } from "../design/Ornament.tsx";
import { usePrefs } from "../prefs/PrefsContext.tsx";
import { useHorror } from "../horror/HorrorProvider.tsx";
import { Ghost } from "../spirit/Ghost.tsx";
import { HauntedPortrait } from "../vessels/HauntedPortrait.tsx";
import { SpiritDetector } from "../vessels/SpiritDetector.tsx";
import { SpiritRadio } from "../vessels/SpiritRadio.tsx";
import { VesselSevered } from "../vessels/VesselSevered.tsx";
// PREVIEW ONLY: drives the hero animation when the live engine is unreachable, and the illustrative sections
// below. When the engine responds, the hero uses LivePossessionStage (real session + snapshots) instead.
import { usePreviewHaunting } from "../preview/usePreviewHaunting.ts";
import { PREVIEW_LINES, PREVIEW_RADIO_BANDS, PREVIEW_SPIRIT } from "../preview/previewData.ts";
import { useIsPhone } from "../design/useIsPhone.ts";
import { PhoneJoinPanel } from "./PhoneJoinPanel.tsx";
import { LivePossessionStage } from "../live/LivePossessionStage.tsx";
import { useEngineAvailable } from "../live/useEngineAvailable.ts";
import "./landing.css";

const STAGE = ["portrait", "phone"];
const RITE = ["I", "II", "III"];

export function Landing() {
  return (
    <>
      <Hero />
      <HowItWorks />
      <WhoItsFor />
      <Vessels />
      <Resurrection />
      <Folklore />
      <EveryoneCanPlay />
      <FinalCall />
      <Footer />
    </>
  );
}

/* ------------------------------------------------------------------ */

function Hero() {
  const isPhone = useIsPhone();
  const engine = useEngineAvailable();
  const [livePossible, setLivePossible] = useState(true);
  const live = engine === true && livePossible && !isPhone;
  const [phonePanel, setPhonePanel] = useState(false);
  const h = usePreviewHaunting({ vessels: STAGE, initial: "portrait" });
  const [offered, setOffered] = useState(false);
  const onPhone = h.ghostAt === "phone" || h.presence.phone === "arriving";

  const possess = () => {
    // A phone can't scan its own screen: offer the join flow instead.
    if (isPhone) return setPhonePanel(true);
    setOffered(true);
    if (onPhone) h.migrate("portrait", PREVIEW_LINES.awaken);
    else h.migrate("phone", PREVIEW_LINES.possessPhone);
  };

  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero__inner container">
        <div className="hero__copy">
          <p className="eyebrow">The Haunt Engine</p>
          <h1 id="hero-title" className="display hero__title">
            The dead don't need hardware.
            <span>They need a vessel.</span>
          </h1>
          <p className="hero__lede">
            A reusable engine for screen-based Halloween experiences. Build a haunting, or start from a built-in story, and run it on the phones, laptops
            and tablets already in the room. Guests join by QR code, with no app or account. One ghost moves between the screens, remembers names, and comes
            back when a device goes dark.
          </p>
          <div className="hero__ctas">
            {!live && (
              <button type="button" className="btn btn--primary hero__possess" onClick={possess} disabled={h.phase !== "idle"}>
                <Sparkles size={18} aria-hidden="true" />
                {isPhone ? "Possess my phone" : onPhone ? "Release my phone" : "Possess my phone"}
              </button>
            )}
            <Link to="/architect" className="btn">
              Create a haunting
            </Link>
            <Link to="/demo" className="btn btn--primary hero__play">
              Play: The Last Candle
            </Link>
          </div>
          <Threshold />
          {phonePanel && <PhoneJoinPanel onClose={() => setPhonePanel(false)} />}
          {!live && !isPhone && (
            <p className="hero__note">
              {engine === null ? (
                "Checking for the live engine…"
              ) : (
                <>
                  <span className="pill pill--preview">Preview</span>
                  The live engine isn't running here, so this is an animation on one page. With the engine, your real phone joins by QR code.
                </>
              )}
            </p>
          )}
        </div>

        {live ? (
          <LivePossessionStage onUnavailable={() => setLivePossible(false)} />
        ) : (
        <div className="hero__stage" aria-label="Possession stage (preview)">
          <div className="hero__laptop">
            <DeviceShell kind="laptop" ref={h.register("portrait")} label="Laptop · Haunted Portrait">
              <HauntedPortrait
                compact
                presence={h.presence.portrait ?? "absent"}
                mood={h.mood}
                spiritName={PREVIEW_SPIRIT.name}
                whisper={h.ghostAt === "portrait" ? (h.line ?? PREVIEW_LINES.awaken) : undefined}
                onKnock={() => h.setLine("Again. Knock again.")}
              />
            </DeviceShell>
          </div>
          <div className="hero__phone">
            <DeviceShell kind="phone" ref={h.register("phone")} label="Your phone">
              <SpiritDetector
                compact
                signal={h.ghostAt === "portrait" ? 0.18 : 0.6}
                presence={h.presence.phone ?? "absent"}
                mood="angry"
                spiritName={PREVIEW_SPIRIT.name}
                whisper={h.ghostAt === "phone" ? h.line : undefined}
              />
              {!offered && !isPhone && (
                <div className="hero__qr">
                  <p className="hero__qr-title">Your phone</p>
                  <p className="hero__qr-hint">Press “Possess my phone” to watch the spirit jump here.</p>
                </div>
              )}
            </DeviceShell>
          </div>
          <div className="hero__candles" aria-hidden="true">
            <Candle height={70} flicker={2.1} />
            <Candle height={52} flicker={3.1} />
            <Candle height={86} flicker={2.6} />
          </div>
        </div>
        )}
      </div>
      <a href="#how" className="hero__scroll">
        Descend
      </a>
    </section>
  );
}

/** Choose how the house treats you. Sudden scares only after an explicit warning. */
function Threshold() {
  const { scaresOn, intensity, update } = usePrefs();
  const { askConsent } = useHorror();
  return (
    <div className="threshold" role="group" aria-label="Choose your experience">
      {scaresOn ? (
        <p className="threshold__state">
          <Skull size={15} aria-hidden="true" /> <strong>Haunted.</strong> Sudden scares are on.{" "}
          <button type="button" className="linklike" onClick={() => update({ scares: false })}>
            Turn them off
          </button>
        </p>
      ) : (
        <>
          <button type="button" className="threshold__door threshold__door--haunted" onClick={() => void askConsent()}>
            <span className="threshold__name">Enter Haunted mode</span>
            <span className="threshold__warn">Warning: sudden scares, faces and sharp sounds</span>
          </button>
          <button
            type="button"
            className={`threshold__door threshold__door--friendly ${intensity === "friendly" ? "is-on" : ""}`}
            aria-pressed={intensity === "friendly"}
            onClick={() => update({ intensity: "friendly", scares: false })}
          >
            <span className="threshold__name">Friendly mode</span>
            <span className="threshold__warn">Warm and gentle. For kids and the faint of heart</span>
          </button>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function HowItWorks() {
  const steps = [
    { title: "Summon", text: "Pick a story, a spirit, the screens you have and how scary it should be. The Haunt Compiler checks every story can actually be finished before it runs." },
    { title: "Possess", text: "Every device scans a code and becomes a vessel: a portrait, a detector, a radio. No apps, no accounts, no special hardware." },
    { title: "Unleash", text: "One ghost lives across all of them. It moves between screens, remembers names and mistakes, and if a device dies, it simply comes back somewhere else." },
  ];
  return (
    <section id="how" className="section container" aria-labelledby="how-title">
      <header className="section__head">
        <p className="eyebrow">The rite</p>
        <h2 id="how-title" className="display section__title">
          Three steps to a haunted room
        </h2>
        <Ornament />
      </header>
      <ol className="rite">
        {steps.map((s, i) => (
          <li key={s.title} className="rite__step">
            <span className="rite__numeral" aria-hidden="true">
              {RITE[i]}
            </span>
            <h3>{s.title}</h3>
            <p>{s.text}</p>
          </li>
        ))}
      </ol>
      <p className="section__aside whisper">Old phones in a drawer, a laptop, the family tablet: that's a haunted house.</p>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function Vessels() {
  const [freq, setFreq] = useState(90.4);
  return (
    <section className="section container" aria-labelledby="vessels-title">
      <header className="section__head">
        <p className="eyebrow">The vessels</p>
        <h2 id="vessels-title" className="display section__title">
          Every screen becomes a prop
        </h2>
        <Ornament />
        <p className="section__lede muted">These are the real vessel screens. Try them: knock on the portrait, turn the radio dial.</p>
      </header>
      <div className="vessel-grid">
        <article className="vessel-card">
          <div className="vessel-card__stage">
            <HauntedPortrait compact presence="present" mood="curious" spiritName={PREVIEW_SPIRIT.name} followPointer />
          </div>
          <h3>Haunted Portrait</h3>
          <p className="muted">For a laptop or TV. The spirit is first seen here, and it notices when you knock.</p>
        </article>
        <article className="vessel-card">
          <div className="vessel-card__stage">
            <SpiritDetector signal={0.55} presence="absent" reading={PREVIEW_LINES.detectorReading} />
          </div>
          <h3>Spirit Detector</h3>
          <p className="muted">For any phone. A field instrument that reacts as the spirit comes closer and decodes what it leaves behind.</p>
        </article>
        <article className="vessel-card">
          <div className="vessel-card__stage">
            <SpiritRadio frequency={freq} onTune={setFreq} bands={PREVIEW_RADIO_BANDS} presence="absent" />
          </div>
          <h3>Spirit Radio</h3>
          <p className="muted">For a tablet. Turn the dial until a voice breaks through. Every transmission is also written out.</p>
        </article>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

const TRIO = ["first", "second", "third"];

function Resurrection() {
  const { intensity } = usePrefs();
  const h = usePreviewHaunting({ vessels: TRIO, initial: "first" });
  const line = intensity === "friendly" ? PREVIEW_LINES.recoverFriendly : PREVIEW_LINES.recover;
  return (
    <section className="section container resurrect" aria-labelledby="res-title">
      <div className="resurrect__copy">
        <p className="eyebrow">The resurrection</p>
        <h2 id="res-title" className="display section__title">
          Switch it off. It comes back.
        </h2>
        <p className="muted">
          Phones die, tabs get closed, someone walks away. When the device holding the spirit disconnects, the engine waits a moment, then moves the spirit,
          its memory and any clue only it was showing to another vessel. The story keeps going.
        </p>
        <div className="resurrect__actions">
          <button type="button" className="btn btn--dread" disabled={h.phase !== "idle" || !h.ghostAt} onClick={() => h.ghostAt && h.sever(h.ghostAt, line)}>
            Switch off the possessed vessel
          </button>
          <button type="button" className="btn btn--quiet" onClick={h.reset}>
            Reconnect all
          </button>
        </div>
        <p className="resurrect__status" role="status">
          {h.phase === "seeking" && "The spirit is looking for a new vessel…"}
          {h.phase === "paused" && "No vessels left. The haunting waits for a device to return."}
          {h.phase === "idle" && h.line && <span className="whisper">“{h.line}”</span>}
        </p>
      </div>
      <div className="resurrect__trio">
        {TRIO.map((id, i) => (
          <DeviceShell key={id} kind="phone" ref={h.register(id)} label={`Vessel ${RITE[i]}`} className="resurrect__device">
            <div className="resurrect__screen">
              <Ghost presence={h.presence[id] ?? "absent"} mood="suspicious" />
            </div>
            <VesselSevered active={h.severed.includes(id)} />
          </DeviceShell>
        ))}
      </div>
      <p className="resurrect__note">
        <span className="pill pill--preview">Preview</span> In a live haunting this happens on real devices; the host can also cut a device's connection on purpose to show it.
      </p>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function Folklore() {
  const qs = [
    { q: "Why do we carve faces into lanterns?", t: "Lanterns" },
    { q: "Where did dressing up in disguise come from?", t: "Costumes" },
    { q: "What was the festival that came before Halloween?", t: "Origins" },
  ];
  return (
    <section className="section container" aria-labelledby="folk-title">
      <header className="section__head">
        <p className="eyebrow">The Grimoire</p>
        <h2 id="folk-title" className="display section__title">
          Real Halloween, inside the puzzles
        </h2>
        <Ornament />
        <p className="section__lede muted">
          Each story is built on actual Halloween traditions. Solve the puzzle and its Grimoire page unlocks, with sources, and a clear line between history and legend.
        </p>
      </header>
      <ul className="folk">
        {qs.map((f) => (
          <li key={f.t} className="folk__page">
            <span className="folk__tag">{f.t}</span>
            <p className="folk__q">{f.q}</p>
            <span className="folk__lock">Unlocked by playing</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function WhoItsFor() {
  const items = [
    {
      icon: <PartyPopper size={20} />,
      title: "Event organisers",
      text: "Halloween parties, school, library and office events. Build a 6 to 10 minute haunting, invite each device by QR and run it from the Control room.",
    },
    {
      icon: <Castle size={20} />,
      title: "Haunted attractions",
      text: "Put the portrait on a TV and let visitors' phones become detectors. The host can move the spirit, give devices roles, and cut off or restore any screen live.",
    },
    {
      icon: <KeyRound size={20} />,
      title: "Escape-room designers",
      text: "Puzzles are split across devices by role and checked by the engine, and every custom story is proved finishable before it runs.",
    },
    {
      icon: <Users size={20} />,
      title: "Families and friends",
      text: "Two ready-made stories and a one-laptop demo. Each person picks Friendly or Haunted for their own screen.",
    },
  ];
  return (
    <section className="section container" aria-labelledby="who-title">
      <header className="section__head">
        <p className="eyebrow">Who runs a haunting</p>
        <h2 id="who-title" className="display section__title">
          One engine, any story, any room
        </h2>
        <Ornament />
      </header>
      <ul className="tenets">
        {items.map((it) => (
          <li key={it.title} className="tenets__item">
            <span className="tenets__icon" aria-hidden="true">
              {it.icon}
            </span>
            <div>
              <h3>{it.title}</h3>
              <p className="muted">{it.text}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="section__aside whisper">
        Stories are data, not code: up to 16 devices per haunting. Puzzle answers are checked by the engine but are not hidden from someone who inspects the
        page, so it suits play rather than prizes.
      </p>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function EveryoneCanPlay() {
  const items = [
    { icon: <Eye size={20} />, title: "Friendly or Haunted", text: "Each person picks their own intensity. Both see every clue and play the same story together." },
    { icon: <Captions size={20} />, title: "Nothing is sound-only", text: "Every whisper and transmission is written on screen. Sound is off until you turn it on." },
    { icon: <Ear size={20} />, title: "Calm motion", text: "Follows your device's reduced-motion setting, with no rapid flashing anywhere." },
    { icon: <ShieldCheck size={20} />, title: "Nothing is really possessed", text: "No camera, microphone or personal data needed. It lives in a browser tab you can close." },
    { icon: <MonitorSmartphone size={20} />, title: "Use what you have", text: "Any phone, tablet, laptop or smart TV with a browser. Give an old device a second life." },
  ];
  return (
    <section className="section container" aria-labelledby="all-title">
      <header className="section__head">
        <p className="eyebrow">For everyone</p>
        <h2 id="all-title" className="display section__title">
          Scary is a setting, not a requirement
        </h2>
        <Ornament />
      </header>
      <ul className="tenets">
        {items.map((it) => (
          <li key={it.title} className="tenets__item">
            <span className="tenets__icon" aria-hidden="true">
              {it.icon}
            </span>
            <div>
              <h3>{it.title}</h3>
              <p className="muted">{it.text}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function FinalCall() {
  return (
    <section className="final container" aria-labelledby="final-title">
      <Ornament />
      <h2 id="final-title" className="display final__title">
        Don't build a haunted house.
        <span>Possess one.</span>
      </h2>
      <div className="hero__ctas final__ctas">
        <Link to="/architect" className="btn btn--primary">
          Create a haunting
        </Link>
        <Link to="/demo" className="btn">
          Play the one-laptop demo
        </Link>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="footer">
      <div className="container footer__inner">
        <span className="footer__brand">Poltergeist · The Haunt Engine</span>
        <nav aria-label="Footer">
          <Link to="/lab">Vessel lab</Link>
        </nav>
        <p className="footer__fine">
          Made for Kiroween 2026 with Kiro and Claude Code. Not an official Kiro product. All artwork and sound are original. A fictional haunting: no device is
          actually controlled outside this web page.
        </p>
      </div>
    </footer>
  );
}
