/**
 * PREVIEW ONLY — local animation driver for reviewing migration and resurrection visuals.
 * Not the Soul Engine. Real sessions will be driven by server snapshots instead.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { staticBurst, whoosh } from "../audio/sound.ts";
import { usePrefs } from "../prefs/PrefsContext.tsx";
import { launchSpiritTrail } from "../spirit/spiritTrail.ts";
import { SPIRIT_TIMING, type GhostMood, type Presence } from "../spirit/view.ts";

export type PreviewPhase = "idle" | "migrating" | "seeking" | "paused";

interface Options {
  vessels: string[];
  initial: string | null;
  mood?: GhostMood;
}

export function usePreviewHaunting({ vessels, initial, mood: initialMood = "curious" }: Options) {
  const { reducedMotion, intensity } = usePrefs();
  const [ghostAt, setGhostAt] = useState<string | null>(initial);
  const [presence, setPresence] = useState<Record<string, Presence>>(() =>
    Object.fromEntries(vessels.map((v) => [v, v === initial ? "present" : "absent"])),
  );
  const [severed, setSevered] = useState<string[]>([]);
  const [phase, setPhase] = useState<PreviewPhase>("idle");
  const [line, setLine] = useState<string | undefined>();
  const [mood, setMood] = useState<GhostMood>(initialMood);
  const [log, setLog] = useState<string[]>([]);

  const els = useRef(new Map<string, Element>());
  const timers = useRef<number[]>([]);
  const busy = useRef(false);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const later = (ms: number, fn: () => void) => {
    timers.current.push(window.setTimeout(fn, reducedMotion ? Math.min(ms, 350) : ms));
  };
  const note = (msg: string) => setLog((l) => [msg, ...l].slice(0, 12));
  const setP = (id: string, p: Presence) => setPresence((s) => ({ ...s, [id]: p }));

  const register = useCallback(
    (id: string) => (el: Element | null) => {
      if (el) els.current.set(id, el);
      else els.current.delete(id);
    },
    [],
  );

  const migrate = useCallback(
    (to: string, arrivalLine?: string) => {
      const from = ghostAt;
      if (busy.current || from === to || severed.includes(to)) return;
      busy.current = true;
      setPhase("migrating");
      setLine(undefined);
      note(`Spirit leaves ${from ?? "the void"} for ${to}`);
      if (from) setP(from, "leaving");
      whoosh();
      later(SPIRIT_TIMING.leave * 0.55, () => {
        const a = from ? els.current.get(from) : undefined;
        const b = els.current.get(to);
        if (a && b) void launchSpiritTrail(a, b, { reducedMotion, tone: intensity === "friendly" ? "241 196 120" : undefined });
      });
      later(SPIRIT_TIMING.leave, () => from && setP(from, "absent"));
      later(SPIRIT_TIMING.leave * 0.55 + SPIRIT_TIMING.travel * 0.8, () => {
        setP(to, "arriving");
        whoosh(true);
      });
      later(SPIRIT_TIMING.leave * 0.55 + SPIRIT_TIMING.travel * 0.8 + SPIRIT_TIMING.arrive, () => {
        setP(to, "present");
        setGhostAt(to);
        setLine(arrivalLine);
        setPhase("idle");
        busy.current = false;
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ghostAt, severed, reducedMotion, intensity],
  );

  const sever = useCallback(
    (id: string, recoveryLine?: string) => {
      if (busy.current || severed.includes(id)) return;
      staticBurst();
      const nextSevered = [...severed, id];
      setSevered(nextSevered);
      note(`Vessel ${id} went dark`);
      if (ghostAt !== id) return;
      busy.current = true;
      setP(id, "absent");
      setLine(undefined);
      setPhase("seeking");
      const fallback = vessels.find((v) => !nextSevered.includes(v));
      later(1400, () => {
        if (!fallback) {
          setPhase("paused");
          setGhostAt(null);
          note("No vessel left: the haunting waits");
          busy.current = false;
          return;
        }
        note(`Spirit resurrected in ${fallback}`);
        setP(fallback, "recovering");
        later(SPIRIT_TIMING.recover, () => {
          setP(fallback, "present");
          setGhostAt(fallback);
          setLine(recoveryLine);
          setPhase("idle");
          busy.current = false;
        });
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ghostAt, severed, vessels],
  );

  const restore = useCallback((id: string) => {
    setSevered((s) => s.filter((v) => v !== id));
    note(`Vessel ${id} reconnected`);
  }, []);

  const reset = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    busy.current = false;
    setSevered([]);
    setGhostAt(initial);
    setPresence(Object.fromEntries(vessels.map((v) => [v, v === initial ? "present" : "absent"])));
    setLine(undefined);
    setPhase("idle");
    setLog([]);
  }, [initial, vessels]);

  return { ghostAt, presence, severed, phase, line, setLine, mood, setMood, log, register, migrate, sever, restore, reset };
}
