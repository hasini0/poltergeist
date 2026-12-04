/**
 * All POLTERGEIST sounds are synthesised live with the Web Audio API.
 * No recorded audio files are used, so there are no licensing questions.
 * Every sound is decorative: anything a player needs is also shown as text.
 */

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let enabled = false;
let drone: { stop: () => void } | null = null;
let radio: { gain: GainNode; stop: () => void } | null = null;
let volume = 0.6;
let heartbeat: { stop: () => void } | null = null;
let heartbeatUsers = 0;

function audio(): { ctx: AudioContext; out: GainNode } | null {
  if (!enabled) return null;
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = volume;
    // A limiter on everything: no sound can spike, however many play at once.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.25;
    master.connect(limiter).connect(ctx.destination);
  }
  if (ctx.state === "suspended") void ctx.resume();
  return { ctx, out: master! };
}

export function setSoundEnabled(value: boolean) {
  enabled = value;
  if (value) startDrone();
  else {
    drone?.stop();
    drone = null;
    stopRadioStatic();
    heartbeat?.stop();
    heartbeat = null;
  }
}

/** Master volume 0…1 (the limiter still caps peaks). */
export function setVolume(value: number) {
  volume = Math.max(0, Math.min(1, value));
  if (ctx && master) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.05);
}

export function isSoundEnabled() {
  return enabled;
}

function noiseBuffer(c: AudioContext, seconds = 2) {
  const buf = c.createBuffer(1, c.sampleRate * seconds, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

function envelope(c: AudioContext, g: GainNode, peak: number, attack: number, release: number) {
  const t = c.currentTime;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + release);
}

/** Low, slowly beating room tone. */
function startDrone() {
  const a = audio();
  if (!a || drone) return;
  const { ctx: c, out } = a;
  const g = c.createGain();
  g.gain.value = 0;
  g.gain.linearRampToValueAtTime(0.05, c.currentTime + 3);
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 220;
  const o1 = c.createOscillator();
  const o2 = c.createOscillator();
  o1.type = "sawtooth";
  o2.type = "sine";
  o1.frequency.value = 55;
  o2.frequency.value = 55.6;
  const lfo = c.createOscillator();
  const lfoGain = c.createGain();
  lfo.frequency.value = 0.07;
  lfoGain.gain.value = 90;
  lfo.connect(lfoGain).connect(lp.frequency);
  o1.connect(lp);
  o2.connect(lp);
  lp.connect(g).connect(out);
  [o1, o2, lfo].forEach((o) => o.start());
  drone = {
    stop: () => {
      g.gain.linearRampToValueAtTime(0, c.currentTime + 0.6);
      setTimeout(() => [o1, o2, lfo].forEach((o) => o.stop()), 700);
    },
  };
}

/** Three dull knocks on wood. */
export function knock() {
  const a = audio();
  if (!a) return;
  const { ctx: c, out } = a;
  [0, 0.17, 0.34].forEach((delay, i) => {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "triangle";
    o.frequency.setValueAtTime(140 - i * 8, c.currentTime + delay);
    o.frequency.exponentialRampToValueAtTime(60, c.currentTime + delay + 0.12);
    g.gain.setValueAtTime(0.0001, c.currentTime + delay);
    g.gain.exponentialRampToValueAtTime(0.5, c.currentTime + delay + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + delay + 0.16);
    o.connect(g).connect(out);
    o.start(c.currentTime + delay);
    o.stop(c.currentTime + delay + 0.2);
  });
}

/** Filtered rush of air: the spirit leaving or arriving. */
export function whoosh(reverse = false) {
  const a = audio();
  if (!a) return;
  const { ctx: c, out } = a;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c, 2);
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.Q.value = 2.5;
  const t = c.currentTime;
  bp.frequency.setValueAtTime(reverse ? 2400 : 300, t);
  bp.frequency.exponentialRampToValueAtTime(reverse ? 300 : 2400, t + 1.1);
  const g = c.createGain();
  envelope(c, g, 0.35, 0.5, 0.9);
  src.connect(bp).connect(g).connect(out);
  src.start();
  src.stop(t + 1.6);
}

/** Glassy bell: clue found, ritual complete. */
export function chime(friendly = false) {
  const a = audio();
  if (!a) return;
  const { ctx: c, out } = a;
  const notes = friendly ? [523.25, 659.25, 783.99] : [440, 523.25, 622.25];
  notes.forEach((f, i) => {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "sine";
    o.frequency.value = f;
    const t = c.currentTime + i * 0.12;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 2.3);
  });
}

/** Short burst of electrical noise: a vessel dying. */
export function staticBurst() {
  const a = audio();
  if (!a) return;
  const { ctx: c, out } = a;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c, 1);
  const hp = c.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 900;
  const g = c.createGain();
  envelope(c, g, 0.3, 0.01, 0.8);
  src.connect(hp).connect(g).connect(out);
  src.start();
}

/** Continuous radio hiss; level 0 (clear) … 1 (all static). */
export function setRadioStatic(level: number) {
  const a = audio();
  if (!a) return;
  const { ctx: c, out } = a;
  if (!radio) {
    const src = c.createBufferSource();
    src.buffer = noiseBuffer(c, 3);
    src.loop = true;
    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1800;
    bp.Q.value = 0.6;
    const gain = c.createGain();
    gain.gain.value = 0;
    src.connect(bp).connect(gain).connect(out);
    src.start();
    radio = { gain, stop: () => src.stop() };
  }
  radio.gain.gain.setTargetAtTime(Math.max(0, Math.min(1, level)) * 0.12, c.currentTime, 0.08);
}

export function stopRadioStatic() {
  radio?.stop();
  radio = null;
}

/* ------------------------------------------------------------------ */
/* Horror palette. All synthesised; every peak goes through the limiter. */

/** Knocks behind a wall: lower, muffled, slightly uneven. */
export function distantKnock(count = 3) {
  const a = audio();
  if (!a) return;
  const { ctx: c, out } = a;
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 380;
  lp.connect(out);
  for (let i = 0; i < count; i++) {
    const delay = i * (0.42 + Math.random() * 0.12);
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(95, c.currentTime + delay);
    o.frequency.exponentialRampToValueAtTime(45, c.currentTime + delay + 0.14);
    g.gain.setValueAtTime(0.0001, c.currentTime + delay);
    g.gain.exponentialRampToValueAtTime(0.32, c.currentTime + delay + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + delay + 0.25);
    o.connect(g).connect(lp);
    o.start(c.currentTime + delay);
    o.stop(c.currentTime + delay + 0.3);
  }
}

/** A breathy, voice-like hiss whose formants slide: a whisper with no words. */
export function whisper(duration = 1.8) {
  const a = audio();
  if (!a) return;
  const { ctx: c, out } = a;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c, duration + 0.2);
  const t = c.currentTime;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.16, t + 0.25);
  g.gain.setValueAtTime(0.16, t + duration * 0.6);
  g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  const pan = c.createStereoPanner?.();
  [700, 1200, 2600].forEach((f, i) => {
    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 9;
    bp.frequency.setValueAtTime(f, t);
    // Syllable-like wobble.
    for (let k = 0; k < 6; k++) bp.frequency.linearRampToValueAtTime(f * (0.75 + Math.random() * 0.6), t + (duration / 6) * (k + 1));
    const fg = c.createGain();
    fg.gain.value = [1, 0.7, 0.35][i]!;
    src.connect(bp).connect(fg).connect(g);
  });
  if (pan) {
    pan.pan.setValueAtTime(Math.random() < 0.5 ? -0.8 : 0.8, t);
    pan.pan.linearRampToValueAtTime(0, t + duration);
    g.connect(pan).connect(out);
  } else g.connect(out);
  src.start();
  src.stop(t + duration + 0.1);
}

/** One slow, close breath in and out. */
export function breath() {
  const a = audio();
  if (!a) return;
  const { ctx: c, out } = a;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c, 3);
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.Q.value = 1.2;
  const t = c.currentTime;
  bp.frequency.setValueAtTime(500, t);
  bp.frequency.linearRampToValueAtTime(900, t + 1.1);
  bp.frequency.linearRampToValueAtTime(380, t + 2.6);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.12, t + 1);
  g.gain.exponentialRampToValueAtTime(0.02, t + 1.3);
  g.gain.exponentialRampToValueAtTime(0.1, t + 1.8);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 2.8);
  src.connect(bp).connect(g).connect(out);
  src.start();
  src.stop(t + 2.9);
}

/** Low double-thump heartbeat while the spirit is lost. Reference-counted: several screens may ask for it. */
export function startHeartbeat() {
  heartbeatUsers++;
  const a = audio();
  if (!a || heartbeat) return;
  const { ctx: c, out } = a;
  const g = c.createGain();
  g.gain.value = 0.55;
  g.connect(out);
  let stopped = false;
  let next = c.currentTime + 0.1;
  const beat = (at: number, peak: number) => {
    const o = c.createOscillator();
    const eg = c.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(62, at);
    o.frequency.exponentialRampToValueAtTime(38, at + 0.16);
    eg.gain.setValueAtTime(0.0001, at);
    eg.gain.exponentialRampToValueAtTime(peak, at + 0.012);
    eg.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
    o.connect(eg).connect(g);
    o.start(at);
    o.stop(at + 0.25);
  };
  let period = 1.05;
  const schedule = () => {
    if (stopped) return;
    while (next < c.currentTime + 0.4) {
      beat(next, 0.5);
      beat(next + 0.26, 0.32);
      next += period;
      period = Math.max(0.72, period - 0.02); // slowly quickens while it searches
    }
    timer = window.setTimeout(schedule, 150);
  };
  let timer = window.setTimeout(schedule, 0);
  heartbeat = {
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      g.gain.setTargetAtTime(0, c.currentTime, 0.15);
    },
  };
}

export function stopHeartbeat() {
  heartbeatUsers = Math.max(0, heartbeatUsers - 1);
  if (heartbeatUsers > 0) return;
  heartbeat?.stop();
  heartbeat = null;
}

/** Rising tension: a detuned cluster and noise that swell for `seconds`. */
export function riser(seconds = 1.6) {
  const a = audio();
  if (!a) return;
  const { ctx: c, out } = a;
  const t = c.currentTime;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.14, t + seconds);
  g.gain.exponentialRampToValueAtTime(0.0001, t + seconds + 0.12);
  g.connect(out);
  [110, 116.5, 164.8].forEach((f) => {
    const o = c.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * 1.9, t + seconds);
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(300, t);
    lp.frequency.exponentialRampToValueAtTime(2400, t + seconds);
    o.connect(lp).connect(g);
    o.start(t);
    o.stop(t + seconds + 0.15);
  });
}

/** The scare hit: a dissonant brass-like stab with a noise burst, then a long tail. Capped by the limiter. */
export function sting() {
  const a = audio();
  if (!a) return;
  const { ctx: c, out } = a;
  const t = c.currentTime;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.42, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.08, t + 0.4);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
  g.connect(out);
  [146.8, 155.6, 207.7, 311.1, 466.2].forEach((f, i) => {
    const o = c.createOscillator();
    o.type = i % 2 ? "square" : "sawtooth";
    o.frequency.setValueAtTime(f * 1.03, t);
    o.frequency.exponentialRampToValueAtTime(f * 0.92, t + 2);
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(3200, t);
    lp.frequency.exponentialRampToValueAtTime(400, t + 1.5);
    const og = c.createGain();
    og.gain.value = 0.22;
    o.connect(lp).connect(og).connect(g);
    o.start(t);
    o.stop(t + 2.3);
  });
  const n = c.createBufferSource();
  n.buffer = noiseBuffer(c, 0.5);
  const ng = c.createGain();
  envelope(c, ng, 0.25, 0.005, 0.35);
  n.connect(ng).connect(out);
  n.start(t);
}

/** Crackling radio interference: chopped, band-limited noise. */
export function interference(seconds = 0.9) {
  const a = audio();
  if (!a) return;
  const { ctx: c, out } = a;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c, seconds + 0.1);
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 2200;
  bp.Q.value = 1.5;
  const g = c.createGain();
  const t = c.currentTime;
  g.gain.setValueAtTime(0.0001, t);
  for (let k = 0; k < 10; k++) g.gain.setValueAtTime(Math.random() < 0.5 ? 0.0001 : 0.18, t + (seconds / 10) * k);
  g.gain.setValueAtTime(0.0001, t + seconds);
  src.connect(bp).connect(g).connect(out);
  src.start();
  src.stop(t + seconds + 0.1);
}

/** Warm, magical shimmer for Friendly mode manifestations. */
export function shimmer() {
  const a = audio();
  if (!a) return;
  const { ctx: c, out } = a;
  [784, 988, 1175, 1568].forEach((f, i) => {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "sine";
    o.frequency.value = f;
    const t = c.currentTime + i * 0.07;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.08, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 1.3);
  });
}
