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

function audio(): { ctx: AudioContext; out: GainNode } | null {
  if (!enabled) return null;
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = 0.7;
    master.connect(ctx.destination);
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
  }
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
