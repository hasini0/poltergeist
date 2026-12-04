/**
 * LIVE vessel page: what a phone/tablet/laptop shows after scanning the QR (/join/:sessionId?t=…).
 * Everything shown comes from the latest authoritative VesselView; this screen only sends commands.
 * Built-in and Architect-made stories are handled identically: no client-side story data is used.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import type { ActivePuzzleView, DomainEvent, VesselView } from "@poltergeist/shared";
import { PrefsControls } from "../design/SiteHeader.tsx";
import { StateScreen } from "../design/StateScreen.tsx";
import { usePrefs } from "../prefs/PrefsContext.tsx";
import { Ghost } from "../spirit/Ghost.tsx";
import { VesselHaunt } from "../horror/VesselHaunt.tsx";
import { ClueList } from "../vessels/ClueList.tsx";
import { Finale } from "../vessels/Finale.tsx";
import { HauntedPortrait } from "../vessels/HauntedPortrait.tsx";
import { PuzzleCard } from "../vessels/PuzzleCard.tsx";
import { SpiritDetector } from "../vessels/SpiritDetector.tsx";
import { SpiritRadio, type RadioBand } from "../vessels/SpiritRadio.tsx";
import { SuspenseVeil } from "../vessels/SuspenseVeil.tsx";
import { VesselSevered } from "../vessels/VesselSevered.tsx";
import { vesselStore } from "./credentials.ts";
import { FOLKLORE } from "./story.ts";
import { useSpiritPresence } from "./useSpiritPresence.ts";
import { spokenLine } from "./useSpokenLine.ts";
import { useEngineAvailable } from "./useEngineAvailable.ts";
import { useVesselSession } from "./useVesselSession.ts";
import "./vessel-screen.css";

/** Interactions every vessel UI supports for any story (the Architect only uses these). */
const RITUAL = { knocks: 3, windowMs: 4000, kind: "ritual" } as const;

/** Optional ambient descriptions, shown only when the captions preference is on. Never essential. */
const AMBIENT: Partial<Record<DomainEvent["type"], string>> = {
  spiritMigrated: "[a rush of cold air]",
  vesselLost: "[somewhere, a screen goes dark]",
  spiritRecovered: "[the air shivers]",
  puzzleFailed: "[a low, unhappy murmur]",
  puzzleSolved: "[a bell rings faintly]",
  folkloreUnlocked: "[pages turning]",
};

export function VesselScreen() {
  const { sessionId = null } = useParams();
  const [params] = useSearchParams();
  const joinToken = params.get("t");
  const hasSaved = !!(sessionId && vesselStore.load(sessionId));
  const [consented, setConsented] = useState(hasSaved);
  const [nickname, setNickname] = useState("");

  const engine = useEngineAvailable();
  const { link, actions } = useVesselSession({ sessionId, joinToken, consented: consented && engine !== false });
  const view = link.view;

  // After attaching: send nickname and this device's presentation choice; keep the choice in sync.
  const { intensity: localLook } = usePrefs();
  const sentIntro = useRef(false);
  useEffect(() => {
    if (link.status !== "live") return;
    if (!sentIntro.current) {
      sentIntro.current = true;
      if (nickname.trim()) void actions.setNickname(nickname.trim());
    }
    void actions.setIntensity(localLook);
  }, [link.status, localLook]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!sessionId || (!joinToken && !hasSaved)) return <StateScreen kind="denied" title="This invitation is incomplete" text="Ask the host to show the QR code again." />;

  if (!consented)
    return (
      <div className="vs-join container">
        <div className="vs-join__ghost">
          <Ghost presence="present" mood="curious" followPointer />
        </div>
        <p className="eyebrow">You are invited to become a vessel</p>
        <h1 className="display vs-join__title">A haunting nearby</h1>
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

  if (engine === false)
    return <StateScreen kind="lost" title="The engine is silent" text="This server isn't running the live haunting engine right now, so this device can't join. Try again later." action={<button className="btn" onClick={() => window.location.reload()}>Try again</button>} />;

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

  return <LiveVessel view={view} link={link} actions={actions} />;
}

/** Frequencies written in discovered clues ("…at 93.1 on the dial") become audible stations. Public text only. */
function stationsFrom(view: VesselView): RadioBand[] {
  return view.clues.flatMap((c) =>
    [...(c.body ?? "").matchAll(/\b(8[89]|9\d|10[0-7])\.(\d)\b/g)].map((m) => ({ frequency: Number(`${m[1]}.${m[2]}`), message: c.title })),
  );
}

/** Puzzles this vessel should show: its own role, plus any whose role has no live vessel (after recovery). */
function puzzlesFor(view: VesselView): ActivePuzzleView[] {
  const liveRoles = new Set(view.vessels.filter((v) => v.connected && !v.severed && v.role).map((v) => v.role));
  return view.activePuzzles.filter((p) => p.role === view.role || !liveRoles.has(p.role));
}

export function LiveVessel({
  view,
  link,
  actions,
  embedded = false,
}: {
  view: VesselView;
  link: ReturnType<typeof useVesselSession>["link"];
  actions: ReturnType<typeof useVesselSession>["actions"];
  /** Inside a device frame (virtual demo): no header, footer or clue list. */
  embedded?: boolean;
}) {
  const self = view.selfVesselId;
  const look = view.effectiveIntensity;
  const { presence, suspense, mood } = useSpiritPresence(self, view.spirit, link.onEvent);
  const line = spokenLine(view, look);
  const here = view.spirit.activeVesselId === self;
  const [freq, setFreq] = useState(90.0);
  const [ambient, setAmbient] = useState<string | undefined>();

  useEffect(
    () =>
      link.onEvent((e) => {
        if (view.preferences.captions && AMBIENT[e.type]) setAmbient(AMBIENT[e.type]);
      }),
    [link, view.preferences.captions],
  );

  // When the story asks the spirit to move to a role nobody has, the engine keeps it where it is
  // (migrationSkipped). The line it speaks may still say "I'm on the radio!", so say what really happened.
  const [stayed, setStayed] = useState<{ role: string; revision: number } | null>(null);
  useEffect(
    () =>
      link.onEvent((e) => {
        if (e.type === "migrationSkipped") setStayed({ role: e.role, revision: e.revision });
        else if (e.type === "spiritMigrated" || e.type === "spiritRecovered" || e.type === "sessionStarted") setStayed(null);
        else if (e.type === "said") setStayed((s) => (s && e.revision > s.revision ? null : s));
      }),
    [link],
  );

  const puzzles = useMemo(() => puzzlesFor(view), [view]);
  // Inside a small device frame, bring a newly opened question into view so its answer box is never hidden.
  const rootRef = useRef<HTMLDivElement>(null);
  const openIds = puzzles.filter((p) => p.status === "available").map((p) => p.id).join("|");
  useEffect(() => {
    if (!embedded || !openIds) return;
    const t = window.setTimeout(() => {
      const box = rootRef.current?.querySelector<HTMLElement>(".puzzle-card input, .puzzle-card button, .vs__lock button");
      const screen = rootRef.current?.closest<HTMLElement>(".device__screen");
      if (!box || !screen || screen.scrollHeight <= screen.clientHeight) return;
      const r = box.getBoundingClientRect();
      const mid = r.top + r.height / 2 - screen.getBoundingClientRect().top + screen.scrollTop;
      screen.scrollTo({ top: Math.max(0, mid - screen.clientHeight / 2), behavior: "smooth" });
    }, 600);
    return () => clearTimeout(t);
  }, [embedded, openIds]);
  const stations = useMemo(() => stationsFrom(view), [view]);
  const dialPuzzle = view.role === "radio" ? puzzles.find((p) => p.interaction === "dial" && p.status === "available") : undefined;

  // Three quick knocks = the ritual interaction (a generic portrait gesture any story may use).
  const knocks = useRef<number[]>([]);
  const [knockCount, setKnockCount] = useState(0);
  const onKnock = () => {
    void actions.interact("knock");
    const now = Date.now();
    knocks.current = [...knocks.current.filter((t) => now - t < RITUAL.windowMs), now];
    setKnockCount(knocks.current.length);
    window.setTimeout(() => setKnockCount(knocks.current.filter((t) => Date.now() - t < RITUAL.windowMs).length), RITUAL.windowMs + 100);
    if (knocks.current.length >= RITUAL.knocks) {
      knocks.current = [];
      void actions.interact(RITUAL.kind);
      window.setTimeout(() => setKnockCount(0), 900);
    }
  };

  // Puzzles this device just answered: only these trigger the spirit's reaction on this screen.
  const mine = useRef(new Set<string>());
  const submit = (puzzleId: string) => async (answer: string) => {
    mine.current.add(puzzleId);
    window.setTimeout(() => mine.current.delete(puzzleId), 6000);
    const verdict = new Promise<"solved" | "wrong">((resolve) => {
      const off = link.onEvent((e) => {
        if ((e.type === "puzzleSolved" || e.type === "puzzleFailed") && e.puzzleId === puzzleId) {
          off();
          resolve(e.type === "puzzleSolved" ? "solved" : "wrong");
        }
      });
      window.setTimeout(() => {
        off();
        resolve("wrong");
      }, 5000);
    });
    const ack = await actions.submitPuzzle(puzzleId, answer);
    return ack.ok ? verdict : "error";
  };

  const [radioVerdict, setRadioVerdict] = useState<string | undefined>();
  const lockFrequency = async () => {
    const value = freq.toFixed(1);
    if (dialPuzzle) {
      const r = await submit(dialPuzzle.id)(value);
      setRadioVerdict(r === "solved" ? `${value} MHz: the voice is clear.` : r === "wrong" ? `${value} MHz: only static. Try another frequency.` : "The signal didn't reach the spirit.");
    } else {
      void actions.interact("tuned");
      setRadioVerdict(`Tuned to ${value} MHz.`);
    }
  };

  if (view.phase === "ended") {
    const pages = FOLKLORE.filter((f) => view.spirit.unlockedFolkloreIds.includes(f.id));
    return <Finale spiritName={view.spirit.name} line={line} pages={pages} intensity={look} />;
  }

  const portraitIdle = view.role === "portrait" && here && view.phase === "running" && !puzzles.some((p) => p.status === "available" && p.role === "portrait");

  return (
    <div ref={rootRef} className={`vs ${embedded ? "vs--embedded" : ""}`} data-intensity={look}>
      <VesselHaunt view={view} onEvent={link.onEvent} live={link.status === "live"} embedded={embedded} mine={mine} ownAmbient={!embedded} />
      {!embedded && (
        <header className="vs__bar">
          <span className="vs__title">{view.title}</span>
          <span className={`pill ${link.status === "live" ? "pill--live" : "pill--dread"}`}>{link.status === "live" ? "Connected" : "Reconnecting…"}</span>
        </header>
      )}

      {view.role === null && (
        <div className="vs__lobby">
          <div className="vs__lobby-ghost">
            <Ghost presence="present" mood="dormant" intensity={look} />
          </div>
          <p className="whisper">You are a vessel now. The host will choose what this device becomes.</p>
        </div>
      )}

      {view.phase === "lobby" && view.role !== null && <p className="vs__paused">Waiting for the host to begin the haunting.</p>}
      {view.phase === "paused" && (
        <p className="vs__paused" role="status">
          {view.pauseReason === "noCompatibleVessel" ? "The spirit has nowhere to go. The haunting waits for a device to return." : "The host has paused the haunting."}
        </p>
      )}

      <div className="vs__stage" data-suspense={suspense || undefined} data-here={here || undefined}>
        {view.role === "portrait" && (
          <HauntedPortrait
            presence={presence}
            mood={mood}
            intensity={look}
            spiritName={view.spirit.name}
            whisper={here ? line : undefined}
            onKnock={onKnock}
            knockProgress={knockCount > 1 ? { count: Math.min(knockCount, RITUAL.knocks), needed: RITUAL.knocks } : undefined}
          />
        )}
        {portraitIdle && (
          <p className="vs__hint">
            {look === "haunted" ? "It is listening. Knock on the painting. Three quick knocks wake old rituals." : "Tap the painting to knock. Three quick knocks start a ritual."}
          </p>
        )}
        {view.role === "detector" && (
          <SpiritDetector compact presence={presence} mood={mood} intensity={look} spiritName={view.spirit.name} signal={here ? 1 : 0.3} whisper={here ? line : undefined} />
        )}
        {view.role === "radio" && (
          <>
            <SpiritRadio presence={presence} mood={mood} intensity={look} spiritName={view.spirit.name} frequency={freq} onTune={setFreq} bands={stations} />
            <div className="vs__lock">
              <button type="button" className="btn btn--primary" onClick={lockFrequency} disabled={view.phase !== "running"}>
                Lock {freq.toFixed(1)} MHz
              </button>
              {dialPuzzle && <p className="vs__lock-prompt">{dialPuzzle.prompt}</p>}
              <p className="vs__lock-verdict" aria-live="polite">
                {radioVerdict}
              </p>
            </div>
          </>
        )}
        <SuspenseVeil active={suspense} intensity={look} />
      </div>

      {/* Essential text: the current line is always visible here, wherever the spirit is. */}
      {line && !here && <p className="whisper vs__line">“{line}”</p>}
      {line && here && view.role === "radio" && <p className="whisper vs__line">“{line}”</p>}
      {here && stayed && <p className="puzzle-card__elsewhere vs__stayed">No {stayed.role} is connected, so the spirit stays here.</p>}
      <p className="ambient-caption" aria-live="polite">
        {ambient}
      </p>

      {puzzles
        .filter((p) => !(p.interaction === "dial" && view.role === "radio"))
        .map((p) =>
          p.status === "solved" ? (
            <p key={p.id} className="vs__solved">
              ✓ Solved: {p.prompt}
            </p>
          ) : (
            <PuzzleCard
              key={p.id}
              prompt={p.prompt}
              interaction={p.interaction}
              choices={p.choices}
              hint={p.hint}
              elsewhere={p.role !== view.role ? p.role : undefined}
              onSubmit={submit(p.id)}
              disabled={view.phase !== "running"}
            />
          ),
        )}

      {!embedded && (
        <section className="vs__clues" aria-labelledby={`clues-${self}`}>
          <h2 id={`clues-${self}`} className="field__label">
            Clues
          </h2>
          <ClueList clues={view.clues} />
        </section>
      )}

      {!embedded && (
        <footer className="vs__foot">
          <PrefsControls />
          <Link to="/" className="vs__leave">
            Leave
          </Link>
        </footer>
      )}
    </div>
  );
}
