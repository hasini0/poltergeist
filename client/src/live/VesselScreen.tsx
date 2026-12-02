/**
 * LIVE vessel page: what a phone/tablet/laptop shows after scanning the QR (/join/:sessionId?t=…).
 * Everything shown comes from the latest authoritative snapshot; this screen only sends commands.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import type { DomainEvent, VesselView } from "@poltergeist/shared";
import { PrefsControls } from "../design/SiteHeader.tsx";
import { StateScreen } from "../design/StateScreen.tsx";
import { usePrefs } from "../prefs/PrefsContext.tsx";
import { Ghost } from "../spirit/Ghost.tsx";
import { ClueList } from "../vessels/ClueList.tsx";
import { Finale } from "../vessels/Finale.tsx";
import { HauntedPortrait } from "../vessels/HauntedPortrait.tsx";
import { PuzzleCard } from "../vessels/PuzzleCard.tsx";
import { SpiritDetector } from "../vessels/SpiritDetector.tsx";
import { SpiritRadio } from "../vessels/SpiritRadio.tsx";
import { SuspenseVeil } from "../vessels/SuspenseVeil.tsx";
import { VesselSevered } from "../vessels/VesselSevered.tsx";
import { vesselStore } from "./credentials.ts";
import { builtIn, FOLKLORE } from "./story.ts";
import { useSpiritPresence } from "./useSpiritPresence.ts";
import { spokenLine } from "./useSpokenLine.ts";
import { useVesselSession } from "./useVesselSession.ts";
import "./vessel-screen.css";

export function VesselScreen() {
  const { sessionId = null } = useParams();
  const [params] = useSearchParams();
  const joinToken = params.get("t");
  // Public hint added by the host page so built-in story text can be shown (integration request #3).
  const story = builtIn(params.get("exp"));
  const hasSaved = !!(sessionId && vesselStore.load(sessionId));
  const [consented, setConsented] = useState(hasSaved);
  const [nickname, setNickname] = useState("");

  const { link, actions } = useVesselSession({ sessionId, joinToken, consented });
  const view = link.view as VesselView | null;

  // After the first live snapshot: send nickname and this device's presentation choice.
  const { intensity: localLook } = usePrefs();
  const sentIntro = useRef(false);
  useEffect(() => {
    if (link.status !== "live" || sentIntro.current) return;
    sentIntro.current = true;
    if (nickname.trim()) void actions.setNickname(nickname.trim());
    void actions.setIntensity(localLook);
  }, [link.status, nickname, localLook, actions]);
  // Keep the engine told about this device's Friendly/Haunted choice when it changes.
  useEffect(() => {
    if (link.status === "live" && sentIntro.current) void actions.setIntensity(localLook);
  }, [localLook]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!sessionId || (!joinToken && !hasSaved)) return <StateScreen kind="denied" title="This invitation is incomplete" text="Ask the host to show the QR code again." />;

  if (!consented)
    return (
      <div className="vs-join container">
        <div className="vs-join__ghost">
          <Ghost presence="present" mood="curious" followPointer />
        </div>
        <p className="eyebrow">You are invited to become a vessel</p>
        <h1 className="display vs-join__title">{story?.meta.title ?? "A haunting nearby"}</h1>
        <p className="muted">
          This page joins a Halloween game running on other screens nearby. It stays inside this browser tab: no camera, microphone or personal data. Close the tab
          any time to leave.
        </p>
        <label className="field vs-join__field">
          <span className="field__label">What should the spirit call you?</span>
          <input className="input" value={nickname} maxLength={24} placeholder="A nickname (optional)" onChange={(e) => setNickname(e.target.value)} />
        </label>
        <div className="vs-join__prefs">
          <span className="field__label">How scary for you?</span>
          <PrefsControls />
        </div>
        <button type="button" className="btn btn--primary vs-join__go" onClick={() => setConsented(true)}>
          Enter the haunting
        </button>
      </div>
    );

  switch (link.status) {
    case "denied":
      return <StateScreen kind="denied" title="This invitation has faded" text="The haunting may have ended, or the link is not valid. Ask the host for a new code." />;
    case "expired":
      return <StateScreen kind="ended" title="The haunting has ended" text="This session closed. Thank you for playing." />;
    case "offline":
      return <StateScreen kind="lost" title="The engine is silent" text="We can't reach the server right now. It may be waking up." action={<button className="btn" onClick={link.retry}>Try again</button>} />;
    case "severed":
      return (
        <div className="vs-severed">
          <VesselSevered active detail="The host cut this device's link. Wait for them to restore it." />
          <button type="button" className="btn vs-severed__retry" onClick={link.retry}>
            Try to reconnect
          </button>
        </div>
      );
  }

  if (!view) return <StateScreen kind="waking" title="The spirits are waking…" text="Connecting this device to the haunting. A sleeping server can take up to a minute." home={false} />;

  return <LiveVessel view={view} story={story} link={link} actions={actions} />;
}

export function LiveVessel({
  view,
  story,
  link,
  actions,
  embedded = false,
}: {
  view: VesselView;
  story: ReturnType<typeof builtIn>;
  link: ReturnType<typeof useVesselSession>["link"];
  actions: ReturnType<typeof useVesselSession>["actions"];
  /** Inside a device frame (virtual demo): no header, footer or clue list. */
  embedded?: boolean;
}) {
  const self = view.selfVesselId;
  const look = view.effectiveIntensity;
  const { presence, suspense, mood } = useSpiritPresence(self, view.spirit, link.onEvent);
  const line = spokenLine(view, story, look, self);
  const here = view.spirit.activeVesselId === self;
  const [freq, setFreq] = useState(90.0);
  const [ambient, setAmbient] = useState<string | undefined>();

  // Optional ambient descriptions (captions preference). Essential text never depends on this.
  useEffect(
    () =>
      link.onEvent((e: DomainEvent) => {
        if (!view.preferences.captions || !story) return;
        const a = story.meta.ambient;
        const text = e.type === "spiritMigrated" ? a.migrate : e.type === "vesselLost" ? a.lost : undefined;
        if (text) setAmbient(text);
      }),
    [link, view.preferences.captions, story],
  );

  // Active puzzles come from the engine view. Placement (which vessel shows it) comes from built-in meta
  // when known; otherwise every vessel shows it, so nobody is ever stuck without the prompt.
  const puzzles = useMemo(
    () =>
      view.activePuzzles
        .map((p) => ({ ...p, meta: story?.meta.puzzles[p.id] }))
        .filter((p) => !p.meta || p.meta.role === view.role),
    [view.activePuzzles, story, view.role],
  );

  // Ritual: N knocks in a short window → one "ritual" interaction (data from meta, not hardcoded).
  const knocks = useRef<number[]>([]);
  const [knockCount, setKnockCount] = useState(0);
  const ritual = story?.meta.ritual;
  const onKnock = () => {
    void actions.interact("knock");
    if (!ritual) return;
    const now = Date.now();
    knocks.current = [...knocks.current.filter((t) => now - t < 4000), now];
    setKnockCount(knocks.current.length);
    window.setTimeout(() => setKnockCount(knocks.current.filter((t) => Date.now() - t < 4000).length), 4100);
    if (knocks.current.length >= ritual.knocks) {
      knocks.current = [];
      void actions.interact(ritual.interaction);
      window.setTimeout(() => setKnockCount(0), 900);
    }
  };

  const submit = (puzzleId: string) => async (answer: string) => {
    const verdict = new Promise<"solved" | "wrong">((resolve) => {
      const off = link.onEvent((e) => {
        if ((e.type === "puzzleSolved" || e.type === "puzzleFailed") && e.puzzleId === puzzleId) {
          off();
          resolve(e.type === "puzzleSolved" ? "solved" : "wrong");
        }
      });
      setTimeout(() => {
        off();
        resolve("wrong");
      }, 5000);
    });
    const ack = await actions.submitPuzzle(puzzleId, answer);
    return ack.ok ? verdict : "error";
  };

  if (view.phase === "ended") {
    const pages = FOLKLORE.filter((f) => view.spirit.unlockedFolkloreIds.includes(f.id));
    return <Finale spiritName={view.spirit.name} line={line} pages={pages} intensity={look} />;
  }

  const whisper = here ? line : undefined;
  const reading = view.clues.filter((c) => c.body).at(-1)?.body ?? undefined;

  return (
    <div className={`vs ${embedded ? "vs--embedded" : ""}`} data-intensity={look}>
      {!embedded && <header className="vs__bar">
        <span className="vs__title">{story?.meta.title ?? view.spirit.name}</span>
        <span className={`pill ${link.status === "live" ? "pill--live" : "pill--dread"}`}>{link.status === "live" ? "Connected" : "Reconnecting…"}</span>
      </header>}

      {view.role === null && (
        <div className="vs__lobby">
          <div className="vs__lobby-ghost">
            <Ghost presence="present" mood="dormant" intensity={look} />
          </div>
          <p className="whisper">You are a vessel now. The host will choose what this device becomes.</p>
        </div>
      )}

      {view.phase === "paused" && (
        <p className="vs__paused" role="status">
          {view.pauseReason === "noCompatibleVessel" ? "The spirit has nowhere to go. The haunting waits for a device to return." : "The host has paused the haunting."}
        </p>
      )}

      <div className="vs__stage">
        {view.role === "portrait" && (
          <HauntedPortrait
            presence={presence}
            mood={mood}
            intensity={look}
            spiritName={view.spirit.name}
            whisper={whisper}
            onKnock={onKnock}
            knockProgress={ritual && knockCount > 0 ? { count: Math.min(knockCount, ritual.knocks), needed: ritual.knocks } : undefined}
          />
        )}
        {view.role === "detector" && (
          <SpiritDetector compact presence={presence} mood={mood} intensity={look} spiritName={view.spirit.name} signal={here ? 1 : 0.3} whisper={whisper} reading={reading} />
        )}
        {view.role === "radio" && (
          <SpiritRadio
            presence={presence}
            mood={mood}
            intensity={look}
            spiritName={view.spirit.name}
            frequency={freq}
            onTune={setFreq}
            bands={story?.meta.radioBands ?? []}
            onLock={(b) => {
              const band = story?.meta.radioBands.find((x) => x.frequency === b.frequency);
              if (band) void actions.interact(band.interaction);
            }}
          />
        )}
        <SuspenseVeil active={suspense} intensity={look} />
      </div>

      {view.role === "radio" && whisper && <p className="whisper vs__radio-line">“{whisper}”</p>}
      <p className="ambient-caption" aria-live="polite">
        {ambient}
      </p>

      {puzzles.map((p) => (
        <PuzzleCard key={p.id} prompt={p.prompt} inputLabel={p.meta?.inputLabel ?? "Your answer"} onSubmit={submit(p.id)} disabled={view.phase !== "running"} />
      ))}

      {!embedded && <section className="vs__clues" aria-labelledby={`clues-${self}`}>
        <h2 id={`clues-${self}`} className="field__label">
          Clues
        </h2>
        <ClueList clues={view.clues} />
      </section>}

      {!embedded && <footer className="vs__foot">
        <PrefsControls />
        <Link to="/" className="vs__leave">
          Leave
        </Link>
      </footer>}
    </div>
  );
}
