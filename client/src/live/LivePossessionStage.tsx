/**
 * LIVE "Possess my phone" for desktop. This laptop is two identities on two sockets:
 *   1. the HOST (creates the session, assigns roles, starts, migrates), and
 *   2. a VESSEL with the Portrait role (shows the ghost, sends knocks).
 * A real phone joins from the QR code. The ghost moves only when the server's snapshot says so.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Copy, Sparkles } from "lucide-react";
import { DeviceShell } from "../design/DeviceShell.tsx";
import { usePrefs } from "../prefs/PrefsContext.tsx";
import { launchSpiritTrail } from "../spirit/spiritTrail.ts";
import { VesselHaunt } from "../horror/VesselHaunt.tsx";
import { HauntedPortrait } from "../vessels/HauntedPortrait.tsx";
import { SpiritDetector } from "../vessels/SpiritDetector.tsx";
import { SuspenseVeil } from "../vessels/SuspenseVeil.tsx";
import { VesselSevered } from "../vessels/VesselSevered.tsx";
import { copyText } from "./copyText.ts";
import { hostStore, isLoopbackUrl, joinUrl } from "./credentials.ts";
import { BUILT_INS } from "./story.ts";
import { useHostSession } from "./useHostSession.ts";
import { useSpiritPresence } from "./useSpiritPresence.ts";
import { spokenLine } from "./useSpokenLine.ts";
import { useVesselSession } from "./useVesselSession.ts";

const STORY = BUILT_INS["hollow-lantern"]!; // validated with the shared ExperienceSchema at load

export function LivePossessionStage({ onUnavailable }: { onUnavailable: () => void }) {
  const { intensity, reducedMotion } = usePrefs();
  const host = useHostSession(hostStore.last("stage"), "stage");
  const hv = host.link.view;

  // The laptop's own Portrait vessel joins with the same invitation the phone will use.
  const laptop = useVesselSession({ sessionId: host.creds?.sessionId ?? null, joinToken: host.creds?.joinToken ?? null, slot: "laptop", consented: !!host.creds });
  const lv = laptop.link.view;
  const laptopId = lv?.selfVesselId ?? null;
  const noAnswers = useRef(new Set<string>()); // the laptop portrait never answers puzzles here

  const phone = hv?.vessels.find((v) => v.vesselId !== laptopId && !v.virtual) ?? null;
  const portrait = useSpiritPresence(laptopId, hv?.spirit ?? null, host.link.onEvent);
  const phoneMirror = useSpiritPresence(phone?.vesselId ?? null, hv?.spirit ?? null, host.link.onEvent);
  const line = spokenLine(hv, intensity);

  // Choreography the host performs through ordinary admin commands (all validated by the server).
  useEffect(() => {
    if (!hv || !laptopId) return;
    const mine = hv.vessels.find((v) => v.vesselId === laptopId);
    if (mine && mine.role === null) void host.admin.assignRole(laptopId, "portrait");
    if (phone && phone.role === null) void host.admin.assignRole(phone.vesselId, "detector");
    if (hv.phase === "lobby" && mine?.role === "portrait") void host.admin.start();
  }, [hv?.revision]); // eslint-disable-line react-hooks/exhaustive-deps

  // Spirit trail across this screen when the server reports a migration between the two shown devices.
  const laptopEl = useRef<HTMLDivElement>(null);
  const phoneEl = useRef<HTMLDivElement>(null);
  useEffect(
    () =>
      host.link.onEvent((e) => {
        if (e.type !== "spiritMigrated" && e.type !== "spiritRecovered") return;
        const map: Record<string, HTMLElement | null> = {};
        if (laptopId) map[laptopId] = laptopEl.current;
        if (phone) map[phone.vesselId] = phoneEl.current;
        const a = e.fromVesselId ? map[e.fromVesselId] : null;
        const b = map[e.toVesselId];
        if (a && b) void launchSpiritTrail(a, b, { reducedMotion, tone: intensity === "friendly" ? "241 196 120" : undefined });
      }),
    [host.link, laptopId, phone, reducedMotion, intensity],
  );

  // If the engine can't be reached, hand back to the labelled preview.
  useEffect(() => {
    if (host.link.status === "offline" || host.createError) onUnavailable();
  }, [host.link.status, host.createError, onUnavailable]);

  const qrUrl = useMemo(() => (host.creds ? joinUrl(host.creds.joinPath) : ""), [host.creds]);
  const [copied, setCopied] = useState(false);


  // The server no longer knows this session (it restarted, slept or expired): say so and offer a new one.
  const [endedNote, setEndedNote] = useState(false);
  useEffect(() => {
    if (host.link.status !== "denied" && host.link.status !== "expired") return;
    setEndedNote(true);
    host.end();
  }, [host.link.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const summon = () => {
    setEndedNote(false);
    void host.create({ experience: STORY, intensity });
  };

  const possess = () => {
    if (!phone || !hv) return;
    if (hv.spirit.activeVesselId === phone.vesselId && laptopId) void host.admin.migrate(laptopId);
    else void host.admin.migrate(phone.vesselId);
  };

  const ghostOnPhone = !!phone && hv?.spirit.activeVesselId === phone.vesselId;
  const ready = !!phone?.connected && hv?.phase === "running";

  return (
    <div className="live-stage">
      <div className="hero__stage" aria-label="Possession stage">
        <div className="hero__laptop">
          <DeviceShell kind="laptop" ref={laptopEl} label="This laptop · Haunted Portrait">
            <HauntedPortrait
              compact
              presence={portrait.presence}
              mood={portrait.mood}
              spiritName={hv?.spirit.name ?? STORY.spiritName}
              whisper={hv?.spirit.activeVesselId === laptopId ? line : undefined}
              onKnock={() => void laptop.actions.interact("knock")}
            />
            <SuspenseVeil active={portrait.suspense && hv?.spirit.activeVesselId !== null} />
            {lv && <VesselHaunt view={lv} onEvent={laptop.link.onEvent} live={laptop.link.status === "live"} embedded mine={noAnswers} ownAmbient={false} />}
          </DeviceShell>
        </div>
        <div className="hero__phone">
          <DeviceShell kind="phone" ref={phoneEl} label={phone ? (phone.connected ? "Your phone · connected" : "Your phone · lost") : "Your phone"}>
            {phone ? (
              <>
                <SpiritDetector compact presence={phoneMirror.presence} mood={phoneMirror.mood} signal={ghostOnPhone ? 1 : 0.25} spiritName={hv?.spirit.name} />
                <VesselSevered active={!phone.connected || phone.severed} />
              </>
            ) : (
              <div className="hero__qr">
                {host.creds ? (
                  <>
                    <p className="hero__qr-title">Scan with your phone</p>
                    {isLoopbackUrl(qrUrl) && <p className="hero__qr-warn">This code points to “localhost”, which a phone can't open. Open this page using your computer's network address instead.</p>}
                    <div className="hero__qr-code">
                      <QRCodeSVG value={qrUrl} size={132} bgColor="transparent" fgColor="#e7e0d4" level="M" />
                    </div>
                    <button
                      type="button"
                      className="btn btn--small btn--quiet"
                      onClick={() => {
                        void copyText(qrUrl).then(setCopied);
                      }}
                    >
                      <Copy size={13} aria-hidden="true" /> {copied ? "Link copied" : "Copy invite link"}
                    </button>
                  </>
                ) : (
                  <p className="hero__qr-hint">Summon the spirit to get a pairing code.</p>
                )}
              </div>
            )}
          </DeviceShell>
        </div>
      </div>

      <div className="hero__ctas">
        {!host.creds ? (
          <button type="button" className="btn btn--primary hero__possess" onClick={summon} disabled={host.creating}>
            <Sparkles size={18} aria-hidden="true" /> {host.creating ? "Summoning…" : "Possess my phone"}
          </button>
        ) : (
          <button type="button" className="btn btn--primary hero__possess" onClick={possess} disabled={!ready}>
            <Sparkles size={18} aria-hidden="true" /> {!phone ? "Waiting for your phone…" : ghostOnPhone ? "Call it back" : "Send it to my phone"}
          </button>
        )}
        {host.creds && (
          <button type="button" className="btn btn--quiet" onClick={host.end}>
            End this haunting
          </button>
        )}
      </div>
      <p className="hero__note" role="status">
        <span className="pill pill--live">Live engine</span>
        {endedNote && !host.creds ? "The last haunting ended: the server restarted or it expired. Possess your phone again to start a new one." : statusText(host.link.status, !!phone, ghostOnPhone)}
      </p>
    </div>
  );
}

function statusText(status: string, phone: boolean, onPhone: boolean) {
  if (status === "connecting") return "Waking the engine…";
  if (status === "reconnecting") return "Lost the engine for a moment, reconnecting…";
  if (status === "expired") return "This haunting expired. Summon a new one.";
  if (!phone) return "Scan the code with your phone. Then knock on the portrait, or press the button.";
  return onPhone ? "The spirit is on your phone. Lock it or close the tab and watch it come back." : "Your phone is a vessel. Knock on the portrait, or send the spirit over.";
}
