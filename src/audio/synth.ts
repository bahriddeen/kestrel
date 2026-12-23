// Pure sample synthesis for every KESTREL sound. No Web Audio and no DOM here, so it also runs in Node.
import { clamp, lerp, rng, smooth } from '../core/math.ts';

export const SR = 48000;
type Buf = Float32Array<ArrayBuffer>;
type Rand = () => number;
type Fn = number | ((t: number) => number); // evaluated once per BLOCK samples; t is local to the layer
type Mode = 'l' | 'b' | 'h';
const TAU = Math.PI * 2, BLOCK = 16;
/** Table sine: about three times faster than Math.sin, error below -120 dB. */
const TAB = Float64Array.from({ length: 4098 }, (_, i) => Math.sin((i / 4096) * TAU));
const sin = (a: number) => { const x = a * (4096 / TAU), n = Math.floor(x), i = n & 4095; return TAB[i] + (TAB[i + 1] - TAB[i]) * (x - n); };
const val = (f: Fn, t: number) => (typeof f === 'number' ? f : f(t));

// ---------- envelopes and curves ----------
/** Attack a, then exponential decay reaching -60 dB after d. */
const perc = (a: number, d: number, g = 1) => (t: number) => g * (t < a ? t / a : Math.exp(((a - t) * 6.9) / d));
/** Soft attack a, hold h, exponential release d. */
const hold = (a: number, h: number, d: number, g = 1) => (t: number) => g * (t < a ? smooth(0, a, t) : t < a + h ? 1 : Math.exp(((a + h - t) * 6.9) / d));
const sweep = (f0: number, f1: number, d: number) => (t: number) => f0 * (f1 / f0) ** clamp(t / d);
/** Piecewise linear curve through [t, v] points. */
const line = (...p: [number, number][]) => (t: number) => {
  for (let i = 1; i < p.length; i++) if (t < p[i][0]) return lerp(p[i - 1][1], p[i][1], clamp((t - p[i - 1][0]) / (p[i][0] - p[i - 1][0])));
  return p[p.length - 1][1];
};

// ---------- layers: each adds itself to o, starting at t0 seconds ----------
/** State-variable filter over white noise (src null) or over another buffer, normalised so bandwidth hardly changes loudness. */
function filt(o: Buf, src: Buf | null, r: Rand, t0: number, dur: number, g: Fn, mode: Mode, f: Fn, q = 0.7) {
  const i0 = (t0 * SR) | 0, n = Math.min(o.length, i0 + ((dur * SR) | 0));
  let s1 = 0, s2 = 0, g0 = val(g, 0);
  for (let i = i0; i < n; ) {
    const e = Math.min(n, i + BLOCK), t = (e - i0) / SR, fc = clamp(val(f, t), 10, SR * 0.45), R = 1 / q;
    const k = Math.tan((Math.PI * fc) / SR), a1 = 1 / (1 + k * (k + R)), a2 = k * a1, a3 = k * a2;
    const norm = src ? 1 : mode === 'h' ? 1.2 : Math.min(14, Math.sqrt(SR / 2 / (mode === 'b' ? fc / q : fc)));
    const g1 = val(g, t) * norm;
    if (i === i0) g0 *= norm;
    const dg = (g1 - g0) / (e - i);
    for (; i < e; i++) {
      const x = src ? src[i - i0] ?? 0 : r() * 2 - 1, v3 = x - s2, v1 = a1 * s1 + a2 * v3, v2 = s2 + a2 * s1 + a3 * v3;
      s1 = 2 * v1 - s1; s2 = 2 * v2 - s2; g0 += dg;
      o[i] += g0 * (mode === 'l' ? v2 : mode === 'b' ? v1 * R : x - R * v1 - v2);
    }
  }
}
const noise = (o: Buf, r: Rand, t0: number, dur: number, g: Fn, mode: Mode, f: Fn, q?: number) => filt(o, null, r, t0, dur, g, mode, f, q);

/** Swept harmonic oscillator, optionally phase modulated by a sine at ratio * f. */
function tone(o: Buf, t0: number, dur: number, g: Fn, f: Fn, harm: number[] = [1], ratio = 0, index: Fn = 0) {
  const i0 = (t0 * SR) | 0, n = Math.min(o.length, i0 + ((dur * SR) | 0));
  let p = 0, g0 = val(g, 0);
  for (let i = i0; i < n; ) {
    const e = Math.min(n, i + BLOCK), t = (e - i0) / SR, w = (TAU * val(f, t)) / SR, g1 = val(g, t), dg = (g1 - g0) / (e - i), ix = val(index, t);
    for (; i < e; i++) {
      p += w; g0 += dg;
      const a = ratio ? p + ix * sin(p * ratio) : p, c2 = harm.length > 1 ? 2 * sin(a + Math.PI / 2) : 0;
      let y = 0;
      for (let h = 0, s = sin(a), sp = 0; h < harm.length; h++) { y += harm[h] * s; const sn = c2 * s - sp; sp = s; s = sn; } // sin((n+1)a) by recurrence
      o[i] += y * g0;
    }
  }
}

/** One resonance: a damped sine by recursion (d = seconds to -60 dB, Infinity = steady). With ph = 0 it starts at zero, so it never clicks. */
function ring(o: Buf, t0: number, amp: number, f: number, d: number, ph = 0) {
  if (f > SR * 0.42) return;
  const i0 = Math.max(0, (t0 * SR) | 0), n = Math.min(o.length, i0 + Math.ceil(Math.min(d * 1.15, 1e4) * SR)), w = (TAU * f) / SR;
  const k = Math.exp(-6.9 / (d * SR)), c = 2 * k * Math.cos(w), kk = k * k;
  let y1 = amp * Math.sin(ph), y2 = (amp * Math.sin(ph - w)) / k;
  for (let i = i0; i < n; i++) { o[i] += y1; const y = c * y1 - kk * y2; y2 = y1; y1 = y; }
}

const PLATE = [1, 1.51, 2.09, 2.63, 3.37, 4.22, 5.08, 6.15, 7.4, 8.9, 10.6, 12.7];
/** Struck plate: split, inharmonic modes plus the contact transient. */
function struck(o: Buf, r: Rand, t0: number, g: number, f0: number, d: number, bright = 0.6) {
  PLATE.forEach((m, i) => {
    const f = f0 * m * (1 + (r() - 0.5) * 0.07), a = g * 0.34 * bright ** (i * 0.4) * (0.5 + r() * 0.8), dd = (d * (0.6 + r() * 0.6)) / (1 + i * 0.24);
    ring(o, t0, a, f, dd);
    if (i < 5) ring(o, t0, a * 0.6, f * (1.002 + r() * 0.005), dd * 0.9);
  });
  noise(o, r, t0, 0.03, perc(0.0004, 0.014, g * 0.45 * bright), 'h', 2600);
}
/** Soft, heavy contact: falling sine plus low noise. */
function thud(o: Buf, r: Rand, t0: number, g: number, f0: number, f1: number, d: number) {
  tone(o, t0, d * 1.2, perc(0.002, d, g), sweep(f0, f1, d * 0.35), [1, 0.28, 0.1]);
  noise(o, r, t0, d * 0.6, perc(0.001, d * 0.4, g * 0.3), 'l', f0 * 4);
}
/** Small bright latch. */
const latch = (o: Buf, r: Rand, t0: number, g: number, f0 = 950) => { struck(o, r, t0, g, f0, 0.12, 0.8); struck(o, r, t0 + 0.011 + r() * 0.004, g * 0.5, f0 * 1.31, 0.09, 0.8); };
/** Random damped grains: rain, crackle, debris, bubbles. */
function grains(o: Buf, r: Rand, t0: number, dur: number, rate: Fn, g: Fn, f0: number, f1: number, d: number) {
  for (let t = 0; ; ) {
    t -= Math.log(1 - r()) / Math.max(0.5, val(rate, t));
    if (t >= dur) return;
    ring(o, t0 + t, val(g, t) * (0.15 + r() ** 3), f0 * (f1 / f0) ** r(), d * (0.5 + r()));
  }
}
/** Geared motor: mesh tone modulated by shaft run-out, commutator grit gated by the mesh, all through a housing. f = mesh frequency. */
function motor(o: Buf, r: Rand, t0: number, dur: number, g: Fn, f: Fn, grit = 0.35, teeth = 9) {
  const x = new Float32Array((dur * SR) | 0);
  let p = 0;
  for (let i = 0; i < x.length; ) {
    const e = Math.min(x.length, i + BLOCK), t = i / SR, w = (TAU * val(f, t)) / SR, ga = val(g, t);
    for (; i < e; i++) {
      p += w;
      const am = 1 + 0.3 * sin(p / teeth) + 0.16 * sin((p * 3) / teeth + 1.3), s = sin(p);
      const y = am * (s + 0.5 * sin(2.003 * p + 0.4 * am) + 0.36 * sin(3 * p) + 0.2 * sin(5.02 * p)) * 0.42 + grit * (r() * 2 - 1) * (0.35 + 0.65 * s * s);
      x[i] = Math.tanh(1.5 * y) * ga;
    }
  }
  filt(o, x, r, t0, dur, 0.5, 'l', 3600, 0.6);
  filt(o, x, r, t0, dur, 0.55, 'b', 620, 2.2);
  filt(o, x, r, t0, dur, 0.4, 'b', 1850, 3);
}
const trapezoid = (idle: number, top: number, up: number, flat: number, down: number) => line([0, idle], [up, top], [up + flat, top * 0.97], [up + flat + down, idle]);

/** Jet engine following a load curve k(t) in 0..1: combustion rumble, broadband jet, crackle and turbine whine. */
function jet(o: Buf, r: Rand, c: Rand, t0: number, dur: number, k: (t: number) => number, g = 1, whine = 420) {
  noise(o, r, t0, dur, (t) => g * 0.62 * k(t) ** 0.7 * Math.min(1, k(t) * 4), 'l', (t) => 90 + 260 * k(t), 0.8);
  noise(o, r, t0, dur, (t) => g * 0.34 * k(t), 'b', (t) => 420 + 2600 * k(t), 0.55);
  noise(o, r, t0, dur, (t) => g * 0.07 * k(t) ** 2, 'h', 5200);
  grains(o, c, t0, dur, (t) => 20 + 170 * k(t), (t) => g * 0.3 * k(t) ** 1.5, 180, 2400, 0.012);
  tone(o, t0, dur, (t) => g * 0.05 * k(t) ** 0.6 * (1 - 0.4 * k(t)), (t) => whine * (0.35 + k(t) ** 0.6), [1, 0.5, 0.35, 0, 0.2], 0.063, 0.5);
}

// Tonal identity: a D major ninth voiced on ceramic bells and slow copper-coloured swells.
const D = 146.83, A = 220, E = 329.63, FS = 369.99;
/** Ceramic bell: the voice of the interface. */
function bell(o: Buf, t0: number, g: number, f: number, d: number) {
  ring(o, t0, g, f, d); ring(o, t0, g * 0.5, f * 1.0025, d * 0.8); ring(o, t0, g * 0.28, f * 2.01, d * 0.55);
  ring(o, t0, g * 0.16, f * 3.93, d * 0.25); ring(o, t0, g * 0.1, f * 6.7, d * 0.1);
}

// ---------- one-shots ----------
export interface Spec {
  d: number; // seconds
  g: number; // mix gain
  n?: number; // variants
  st?: boolean; // stereo
  ui?: boolean; // interface bus: never ducked, never muffled
  ref?: number; // metres at which it plays at full level
  v?: number; // random pitch spread, default 0.04
  drive?: number; // saturation before normalising
  f: (o: Buf, r: Rand, c: Rand, v: number) => void; // r: noise (differs per channel), c: choices shared by both channels, v: variant
}
export const SOUNDS: Record<string, Spec> = {
  // --- workshop mechanics ---
  servo: { d: 0.62, g: 0.42, n: 5, f(o, r, c, v) {
    const top = [560, 690, 480, 820, 610][v], flat = [0.16, 0.1, 0.26, 0.08, 0.2][v];
    struck(o, r, 0, 0.12, 1300, 0.05);
    motor(o, r, 0.004, 0.1 + flat + 0.16, hold(0.018, 0.06 + flat, 0.13), trapezoid(150, top, 0.07, flat, 0.12), 0.3, 7 + v);
    struck(o, r, 0.15 + flat, 0.2, 760 + c() * 200, 0.07);
  } },
  servoLong: { d: 1.7, g: 0.42, n: 2, f(o, r, _c, v) {
    motor(o, r, 0, 1.55, hold(0.04, 1.2, 0.25), line([0, 140], [0.16, 520 + v * 90], [0.75, 470 + v * 90], [1.0, 640 + v * 60], [1.25, 600], [1.5, 130]), 0.32, 11);
    noise(o, r, 0.05, 1.3, hold(0.1, 1, 0.2, 0.06), 'b', 2600, 1.4);
    struck(o, r, 1.36, 0.3, 520, 0.12);
  } },
  clank: { d: 1.1, g: 0.6, n: 3, f(o, r, c, v) {
    struck(o, r, 0, 1, [232, 286, 198][v], 0.85, 0.68); struck(o, r, 0.055 + c() * 0.03, 0.4, [410, 365, 450][v], 0.4);
    thud(o, r, 0, 0.7, 130, 70, 0.16);
  } },
  lock: { d: 0.75, g: 0.7, n: 2, drive: 1.5, f(o, r, _c, v) {
    // seat: the magnets pull the part home
    tone(o, 0, 0.13, line([0, 0], [0.1, 0.35], [0.125, 0]), sweep(70, 190, 0.12), [1, 0.5, 0.4, 0.2]);
    thud(o, r, 0.105, 1, 150, 58, 0.2); struck(o, r, 0.105, 0.5, 178 + v * 16, 0.2, 0.5);
    // latch: collar turns and drops in
    latch(o, r, 0.245, 0.75, 900 + v * 90); thud(o, r, 0.247, 0.45, 210, 105, 0.09);
    noise(o, r, 0.25, 0.12, perc(0.002, 0.1, 0.1), 'b', 5200, 1);
    ring(o, 0.248, 0.13, E, 0.4); ring(o, 0.248, 0.08, E * 1.5, 0.3);
  } },
  unlock: { d: 0.6, g: 0.6, n: 2, f(o, r, _c, v) {
    latch(o, r, 0, 0.8, 1020 + v * 80);
    noise(o, r, 0.02, 0.13, line([0, 0], [0.09, 0.3], [0.13, 0]), 'b', sweep(900, 4200, 0.12), 3);
    tone(o, 0.12, 0.2, perc(0.004, 0.16, 0.8), sweep(62, 128, 0.1), [1, 0.3]); struck(o, r, 0.12, 0.35, 240, 0.2, 0.5);
    noise(o, r, 0.13, 0.35, perc(0.01, 0.3, 0.12), 'h', 3200);
  } },
  clamp: { d: 0.8, g: 0.62, n: 2, drive: 1.4, f(o, r, _c, v) {
    motor(o, r, 0, 0.17, hold(0.02, 0.12, 0.03, 0.5), sweep(260, 640, 0.15), 0.4, 7);
    struck(o, r, 0.16, 1, 152 + v * 22, 0.34, 0.6); thud(o, r, 0.16, 1, 118, 52, 0.22);
    grains(o, r, 0.165, 0.07, 260, 0.22, 700, 3400, 0.02);
  } },
  hydraulic: { d: 1.15, g: 0.55, n: 2, f(o, r, _c, v) {
    noise(o, r, 0, 0.72, hold(0.05, 0.42, 0.25, 0.34), 'b', sweep(3600 - v * 600, 1100, 0.6), 0.8);
    noise(o, r, 0, 0.7, hold(0.12, 0.36, 0.2, 0.3), 'l', 260);
    tone(o, 0.03, 0.62, hold(0.1, 0.4, 0.1, 0.16), sweep(92, 74, 0.6), [1, 0.6, 0.5, 0.3, 0.2], 0.51, 0.6);
    thud(o, r, 0.6, 1, 105, 44, 0.32); struck(o, r, 0.6, 0.35, 170, 0.25, 0.5);
    noise(o, r, 0.66, 0.4, perc(0.02, 0.35, 0.12), 'h', 3800);
  } },
  pneumatic: { d: 0.6, g: 0.55, n: 3, drive: 1.6, f(o, r, _c, v) {
    latch(o, r, 0, 0.3, 1500); thud(o, r, 0.006, 0.5, 190, 85, 0.07);
    noise(o, r, 0.006, 0.4, perc(0.004, 0.24 + v * 0.05, 0.7), 'h', 1900 + v * 350);
    noise(o, r, 0.006, 0.3, perc(0.003, 0.14, 0.4), 'b', sweep(2400, 700, 0.12), 0.9);
  } },
  screw: { d: 0.95, g: 0.5, n: 3, drive: 1.4, f(o, r, _c, v) {
    const run = 0.42 + v * 0.07, f = line([0, 200], [0.06, 1050 + v * 70], [run - 0.05, 980], [run, 420], [run + 0.22, 330], [run + 0.3, 90]);
    motor(o, r, 0, run + 0.3, hold(0.02, run + 0.2, 0.08, 0.8), f, 0.45, 13);
    for (let i = 0; i < 6; i++) { const t = run + i * 0.036; struck(o, r, t, 1, 640 + r() * 60, 0.07, 0.75); thud(o, r, t, 0.5, 200, 110, 0.04); } // torque clutch
  } },
  ratchet: { d: 0.7, g: 0.55, n: 2, drive: 3, f(o, r, c, v) {
    for (let i = 0, t = 0; i < 7 + v * 2; i++) { struck(o, r, t, 0.55 + r() * 0.3, 1180 + (i % 2) * 90, 0.055, 0.85); ring(o, t, 0.3, 410, 0.05); t += 0.05 + c() * 0.008 + i * 0.002; }
  } },
  magnet: { d: 0.75, g: 0.55, n: 2, drive: 1.3, f(o, r) {
    tone(o, 0, 0.4, line([0, 0], [0.33, 0.5], [0.385, 0]), sweep(52, 118, 0.36), [1, 0.7, 0.55, 0.3, 0.25, 0.1], 0.23, 1.2);
    struck(o, r, 0.37, 0.8, 310, 0.18, 0.6); thud(o, r, 0.37, 0.9, 165, 70, 0.14);
  } },
  scrape: { d: 0.9, g: 0.42, n: 3, f(o, r, c, v) {
    const stick = 46 + v * 17, e = hold(0.05, 0.5, 0.2), g = (t: number) => e(t) * (0.3 + 0.7 * Math.abs(Math.sin(t * stick * (1 + 0.3 * Math.sin(t * 9))))) * 0.4;
    for (const f of [720, 1930, 3150]) noise(o, r, 0, 0.85, g, 'b', (t) => f * (1 + 0.07 * Math.sin(t * 7 + v)), 7);
    grains(o, c, 0, 0.65, 190, 0.25, 900, 5200, 0.014); noise(o, r, 0, 0.85, (t) => e(t) * 0.1, 'l', 380);
  } },
  slide: { d: 0.95, g: 0.45, n: 2, f(o, r, _c, v) {
    noise(o, r, 0, 0.75, hold(0.14, 0.35, 0.2, 0.3), 'b', line([0, 520], [0.35, 1500 + v * 250], [0.7, 560]), 1.1);
    noise(o, r, 0, 0.72, hold(0.1, 0.45, 0.15, 0.25), 'l', 240);
    for (let t = 0.06; t < 0.62; t += 0.048) ring(o, t, 0.1 + r() * 0.05, 1500 + r() * 300, 0.03);
    struck(o, r, 0.68, 0.55, 260, 0.2, 0.55); thud(o, r, 0.68, 0.6, 140, 66, 0.14);
  } },
  arm: { d: 1.15, g: 0.4, n: 4, f(o, r, c, v) {
    const a = 300 + v * 45, b = 520 - v * 30, s = 0.15 + c() * 0.2;
    motor(o, r, 0, 0.95, hold(0.06, 0.66, 0.2, 0.7), line([0, 90], [0.2, a], [0.6, a * 1.12], [0.9, 80]), 0.22, 15);
    motor(o, r, s, 0.6, hold(0.04, 0.4, 0.14, 0.45), line([0, 160], [0.12, b], [0.4, b * 0.86], [0.58, 150]), 0.3, 8);
    struck(o, r, 0.93, 0.22, 430, 0.12, 0.6); noise(o, r, 0.93, 0.15, perc(0.004, 0.12, 0.08), 'h', 3500);
  } },
  platform: { d: 2.4, g: 0.5, f(o, r) {
    struck(o, r, 0, 0.35, 130, 0.3, 0.5); thud(o, r, 0, 0.6, 90, 48, 0.25);
    motor(o, r, 0.05, 2.1, hold(0.3, 1.35, 0.4, 0.7), line([0, 60], [0.45, 205], [1.6, 205], [2.1, 60]), 0.25, 17);
    noise(o, r, 0.05, 2.1, hold(0.3, 1.35, 0.35, 0.35), 'l', 170); noise(o, r, 0.1, 2, hold(0.4, 1.1, 0.4, 0.07), 'b', 1300, 1);
    struck(o, r, 2.02, 0.45, 145, 0.3, 0.5); thud(o, r, 2.02, 0.8, 95, 45, 0.25);
  } },
  shutter: { d: 0.24, g: 0.55, v: 0.02, drive: 3, f(o, r) {
    struck(o, r, 0, 0.6, 1250, 0.035, 0.85); thud(o, r, 0.001, 0.35, 260, 150, 0.03);
    noise(o, r, 0.012, 0.055, hold(0.008, 0.03, 0.02, 0.24), 'b', sweep(2600, 4600, 0.05), 1.2);
    struck(o, r, 0.072, 0.8, 1520, 0.04, 0.85); struck(o, r, 0.088, 0.35, 1100, 0.04, 0.8); thud(o, r, 0.072, 0.3, 230, 140, 0.035);
  } },

  // --- helmet and suit systems ---
  helmetOpen: { d: 1.25, g: 0.62, v: 0.015, drive: 1.4, f(o, r) {
    latch(o, r, 0, 0.6, 980); latch(o, r, 0.075, 0.5, 1120);
    noise(o, r, 0.09, 0.4, perc(0.012, 0.34, 0.34), 'b', sweep(3800, 1300, 0.3), 0.8); tone(o, 0.09, 0.2, perc(0.006, 0.15, 0.4), sweep(70, 120, 0.1), [1, 0.3]);
    motor(o, r, 0.13, 0.72, hold(0.05, 0.5, 0.15, 0.62), line([0, 200], [0.12, 430], [0.55, 700], [0.7, 260]), 0.24, 9);
    struck(o, r, 0.84, 0.5, 300, 0.24, 0.5); thud(o, r, 0.84, 0.55, 150, 78, 0.12); latch(o, r, 0.93, 0.25, 1400);
  } },
  helmetClose: { d: 1.25, g: 0.6, v: 0.015, drive: 1.3, f(o, r) {
    motor(o, r, 0, 0.66, hold(0.05, 0.46, 0.14, 0.6), line([0, 240], [0.1, 720], [0.5, 450], [0.64, 200]), 0.24, 9);
    noise(o, r, 0.2, 0.42, line([0, 0], [0.36, 0.2], [0.41, 0]), 'b', sweep(700, 1900, 0.4), 1);
    struck(o, r, 0.6, 0.8, 164, 0.32, 0.55); thud(o, r, 0.6, 1, 135, 55, 0.2);
    latch(o, r, 0.72, 0.55, 920); latch(o, r, 0.79, 0.6, 1060); thud(o, r, 0.79, 0.3, 200, 110, 0.07);
  } },
  visorSeal: { d: 1.35, g: 0.5, v: 0.01, f(o, r) {
    latch(o, r, 0, 0.35, 1300);
    noise(o, r, 0.02, 1.1, hold(0.03, 0.12, 0.8, 0.5), 'b', sweep(5600, 420, 0.95), 1.3);
    tone(o, 0.05, 0.75, hold(0.08, 0.1, 0.5, 0.6), sweep(74, 34, 0.6), [1, 0.35, 0.12]);
    noise(o, r, 0.1, 0.8, hold(0.15, 0.1, 0.5, 0.25), 'l', sweep(600, 110, 0.6));
    ring(o, 0.98, 0.16, A * 4, 0.24); ring(o, 1.08, 0.14, E * 4, 0.24);
  } },
  boot: { d: 4.6, g: 0.75, st: true, v: 0, f(o, r) {
    [[D / 2, 0, 0.36], [A / 2, 0.25, 0.34], [D, 0.55, 0.3], [A, 0.9, 0.24], [E, 1.25, 0.19], [FS, 1.6, 0.16], [A * 2, 1.9, 0.09]].forEach(([f, t, g]) => {
      for (let k = 0; k < 2; k++) tone(o, t, 4.5 - t, (x) => g * smooth(0, 1.7, x) * (1 - 0.35 * smooth(2.4 - t, 2.9 - t, x)) * (1 - smooth(2.7 - t, 4.4 - t, x)), f * (1 + (r() - 0.5) * 0.005), [0.6, 0.25, 0.1, 0.05], 1, (x) => 0.15 + 0.7 * smooth(0, 2.2, x));
    });
    noise(o, r, 0.2, 2.5, (t) => 0.1 * smooth(0, 2.15, t) ** 2 * (1 - smooth(2.15, 2.45, t)), 'b', sweep(260, 5200, 2.2), 1.6); // rising breath
    thud(o, r, 2.4, 0.6, 96, 37, 0.8);
    bell(o, 2.4, 0.34, D * 4, 1.9); bell(o, 2.4, 0.24, A * 4, 1.7); bell(o, 2.52, 0.19, E * 4, 1.5); bell(o, 2.68, 0.15, FS * 4, 1.4);
  } },
  bootStep: { d: 0.4, g: 0.3, ui: true, v: 0.01, n: 3, f(o, r, _c, v) {
    noise(o, r, 0, 0.02, perc(0.0006, 0.012, 0.25), 'b', 3200, 1); bell(o, 0.002, 0.6, [A * 2, D * 4, E * 2][v], 0.32); ring(o, 0, 0.4, 170, 0.06);
  } },
  charge: { d: 2.4, g: 0.42, v: 0.01, f(o, r) {
    tone(o, 0, 2.3, (t) => 0.5 * smooth(0, 1.6, t) * (1 - smooth(1.95, 2.25, t)), sweep(D / 2, D * 2, 1.9), [1, 0.5, 0.35, 0.2, 0.14, 0.08], 1.004, 0.9);
    tone(o, 0, 2.3, (t) => 0.16 * smooth(0.3, 1.8, t) * (1 - smooth(1.95, 2.3, t)) * (0.7 + 0.3 * Math.sin(t * t * 34)), sweep(A * 2, A * 8, 1.9), [1, 0.3]);
    grains(o, r, 0.1, 1.9, (t) => 6 + 26 * t, 0.2, 1800, 7000, 0.01); bell(o, 1.98, 0.3, D * 4, 0.4);
  } },
  powerDown: { d: 2.9, g: 0.68, st: true, v: 0.01, f(o, r) {
    for (const [f, g] of [[D, 0.4], [A, 0.3], [FS, 0.22], [D / 2, 0.45]]) tone(o, 0, 2.8, hold(0.02, 0.35, 2.1, g), (t) => f * (1 + (r() - 0.5) * 0.002) * (1 - 0.62 * smooth(0.25, 2.5, t)), [0.8, 0.35, 0.18, 0.08], 1, sweep(0.9, 0.1, 2));
    motor(o, r, 0.1, 2.2, hold(0.05, 0.3, 1.7, 0.2), sweep(900, 60, 2), 0.15, 21);
    noise(o, r, 0, 2.2, hold(0.05, 0.2, 1.6, 0.1), 'b', sweep(2600, 180, 1.8), 1); latch(o, r, 0.02, 0.35, 700); thud(o, r, 2.05, 0.45, 80, 40, 0.4);
  } },

  // --- interface ---
  diagTick: { d: 0.12, g: 0.2, ui: true, v: 0.02, n: 2, f(o, r, _c, v) { noise(o, r, 0, 0.012, perc(0.0005, 0.008, 0.2), 'h', 4000); bell(o, 0, 0.5, A * 6 + v * 220, 0.09); } },
  diagOk: { d: 0.75, g: 0.32, ui: true, v: 0, f(o) { bell(o, 0, 0.5, A * 4, 0.4); bell(o, 0.1, 0.6, E * 4, 0.6); ring(o, 0.1, 0.18, E, 0.3); } },
  diagFail: { d: 0.75, g: 0.27, ui: true, v: 0, f(o) {
    tone(o, 0, 0.24, hold(0.008, 0.11, 0.12, 0.5), 392, [0.8, 0.3, 0.3, 0.1, 0.12], 0.5, 0.5); tone(o, 0.2, 0.5, hold(0.008, 0.18, 0.28, 0.55), 277.2, [0.8, 0.3, 0.3, 0.1, 0.12], 0.5, 0.7);
  } },
  uiHover: { d: 0.07, g: 0.1, ui: true, v: 0.02, f(o, r) { ring(o, 0, 0.5, 1980, 0.045); noise(o, r, 0, 0.01, perc(0.001, 0.008, 0.12), 'b', 5000, 1); } },
  uiClick: { d: 0.12, g: 0.24, ui: true, v: 0.02, f(o, r) { ring(o, 0, 0.6, 1320, 0.05); ring(o, 0, 0.35, 2790, 0.03); ring(o, 0, 0.5, 220, 0.05); noise(o, r, 0, 0.01, perc(0.0004, 0.007, 0.3), 'h', 3000); } },
  uiConfirm: { d: 0.5, g: 0.28, ui: true, v: 0, f(o, r) { noise(o, r, 0, 0.01, perc(0.0004, 0.007, 0.2), 'h', 3000); bell(o, 0, 0.5, D * 4, 0.28); bell(o, 0.075, 0.55, A * 4, 0.4); } },
  uiError: { d: 0.4, g: 0.3, ui: true, v: 0, f(o) { for (const t of [0, 0.13]) { tone(o, t, 0.2, hold(0.005, 0.06, 0.09, 0.6), 185, [0.8, 0.4, 0.35, 0.2, 0.15], 1.5, 0.8); ring(o, t, 0.3, 740, 0.06); } } },
  chimeListen: { d: 0.8, g: 0.3, ui: true, v: 0, st: true, f(o, r) {
    noise(o, r, 0, 0.3, line([0, 0], [0.12, 0.05], [0.28, 0]), 'b', sweep(1200, 4200, 0.26), 2);
    bell(o, 0.02, 0.4, D * 4, 0.5); bell(o, 0.13, 0.5, A * 4 * (1 + (r() - 0.5) * 0.002), 0.65);
  } },
  chimeReply: { d: 0.95, g: 0.3, ui: true, v: 0, st: true, f(o, r) {
    bell(o, 0, 0.4, A * 4, 0.45); bell(o, 0.1, 0.4, FS * 4 * (1 + (r() - 0.5) * 0.002), 0.6); bell(o, 0.1, 0.3, D * 4, 0.8); ring(o, 0.1, 0.12, D, 0.5);
  } },
  warn: { d: 0.95, g: 0.3, ui: true, v: 0, f(o) {
    for (const [t, f] of [[0, 587.33], [0.2, 783.99]]) { tone(o, t, 0.65, hold(0.012, 0.09, 0.45, 0.5), f, [1, 0.12, 0.22, 0, 0.06], 0.5, 0.35); ring(o, t, 0.2, f * 2.76, 0.18); }
  } },
  alarm: { d: 1.25, g: 0.32, ui: true, v: 0, drive: 1.3, f(o) {
    for (let i = 0; i < 4; i++) { const t = i * 0.24; tone(o, t, 0.23, hold(0.008, 0.13, 0.07, 0.55), i % 2 ? 622.25 : 830.6, [1, 0.35, 0.3, 0.12, 0.1], 0.25, 0.8); tone(o, t, 0.22, hold(0.01, 0.12, 0.07, 0.2), i % 2 ? 155.6 : 207.6, [1, 0.5]); }
  } },

  // --- propulsion ---
  thrusterStart: { d: 1.9, g: 0.72, ref: 5, st: true, drive: 1.4, f(o, r, c) {
    for (const t of [0, 0.055, 0.11]) grains(o, c, t, 0.018, 420, 0.5, 2200, 8000, 0.006); // igniter
    noise(o, r, 0.14, 0.75, perc(0.03, 0.6, 1), 'l', line([0, 160], [0.07, 1500], [0.5, 220]), 0.9); thud(o, r, 0.14, 0.9, 120, 40, 0.4);
    jet(o, r, c, 0.16, 1.7, line([0, 0.05], [0.12, 0.85], [0.7, 0.55], [1.65, 0]), 0.8);
    tone(o, 0.05, 1.8, line([0, 0], [0.8, 0.09], [1.7, 0]), sweep(190, 1150, 1.3), [1, 0.4, 0.3], 0.07, 0.7);
  } },
  thrusterStop: { d: 2.2, g: 0.6, ref: 5, st: true, drive: 2, f(o, r, c) {
    jet(o, r, c, 0, 0.9, line([0, 0], [0.02, 0.75], [0.12, 0.55], [0.85, 0]), 0.9); thud(o, r, 0.08, 0.55, 88, 42, 0.22);
    tone(o, 0, 2, hold(0.03, 0.1, 1.8, 0.13), sweep(1050, 110, 1.9), [1, 0.4, 0.3], 0.07, 0.6);
    noise(o, r, 0.1, 1.5, hold(0.1, 0.1, 1.2, 0.12), 'b', sweep(2800, 700, 1.3), 0.8);
    for (let t = 0.8; t < 2; t += 0.09 + c() * 0.22) ring(o, t, 0.05 + c() * 0.05, 2300 + c() * 2600, 0.05); // cooling metal
  } },
  thrusterPop: { d: 0.55, g: 0.6, n: 3, ref: 5, drive: 1.8, f(o, r, _c, v) {
    noise(o, r, 0, 0.3, perc(0.0015, 0.13, 1), 'l', sweep(2600, 260, 0.1), 0.8); thud(o, r, 0, 1, 170 - v * 22, 55, 0.16);
    noise(o, r, 0.03, 0.45, perc(0.02, 0.35, 0.25), 'b', 900 + v * 250, 0.7);
  } },
  boostKick: { d: 2.1, g: 0.85, ref: 7, st: true, drive: 2, f(o, r, c) {
    tone(o, 0, 0.12, line([0, 0], [0.09, 0.3], [0.11, 0]), sweep(240, 900, 0.1), [1, 0.4]);
    thud(o, r, 0.09, 1.3, 125, 31, 0.75); noise(o, r, 0.09, 0.12, perc(0.0008, 0.06, 0.9), 'h', 1300);
    jet(o, r, c, 0.09, 2, line([0, 0.3], [0.03, 1], [0.5, 0.8], [1.95, 0]), 1.1, 620);
  } },
  sonic: { d: 3.2, g: 0.9, ref: 12, st: true, v: 0.02, drive: 2.4, f(o, r, c) {
    for (const [t, g] of [[0, 1], [0.105, 0.85]]) { // bow and tail shock
      tone(o, t, 0.5, perc(0.0012, 0.34, 1.3 * g), sweep(76, 26, 0.12), [1, 0.4, 0.2]); noise(o, r, t, 0.16, perc(0.0006, 0.07, 0.8 * g), 'l', sweep(7000, 500, 0.07), 0.6);
    }
    noise(o, r, 0.12, 3, (t) => 0.55 * Math.exp(-t * 2.1) * (0.75 + 0.25 * Math.sin(t * 13 + 2 * Math.sin(t * 5))), 'l', sweep(420, 80, 2.2), 0.7);
    for (let i = 0; i < 5; i++) noise(o, r, 0.32 + i * 0.21 + c() * 0.1, 0.4, perc(0.012, 0.3, 0.3 / (1 + i * 0.6)), 'l', 700 - i * 90);
  } },
  teststand: { d: 6.3, g: 0.72, ref: 6, st: true, v: 0.01, drive: 1.3, f(o, r, c) {
    for (const t of [0.1, 0.17, 0.24]) grains(o, c, t, 0.02, 420, 0.4, 2200, 8000, 0.006);
    thud(o, r, 0.3, 0.8, 115, 40, 0.4);
    jet(o, r, c, 0.28, 5.9, line([0, 0.05], [0.12, 0.5], [0.5, 0.28], [1.4, 0.3], [1.8, 0.6], [2.7, 0.62], [3.1, 1], [4.5, 1], [4.75, 0.3], [5.7, 0]), 1);
    tone(o, 4.6, 1.6, hold(0.05, 0.05, 1.4, 0.09), sweep(900, 120, 1.5), [1, 0.4, 0.3], 0.07, 0.6);
    for (let t = 5.1; t < 6.15; t += 0.1 + c() * 0.16) ring(o, t, 0.05, 2300 + c() * 2600, 0.05);
  } },

  // --- contact ---
  impactLight: { d: 0.75, g: 0.62, n: 3, ref: 3, drive: 1.6, f(o, r, _c, v) { struck(o, r, 0, 0.8, 215 + v * 34, 0.38, 0.6); thud(o, r, 0, 1, 140, 62, 0.18); grains(o, r, 0.02, 0.18, 70, 0.14, 1200, 5000, 0.02); } },
  impactHeavy: { d: 1.9, g: 0.9, n: 2, ref: 6, drive: 2.2, f(o, r, c, v) {
    thud(o, r, 0, 1.6, 112, 29, 0.6); noise(o, r, 0, 0.3, perc(0.001, 0.16, 1), 'l', sweep(4200, 300, 0.14), 0.7);
    for (let i = 0; i < 5; i++) struck(o, r, i ? c() * 0.16 : 0, 0.8 - i * 0.12, 105 + c() * 190 + v * 15, 0.7, 0.62); // plates folding
    noise(o, r, 0.05, 0.4, hold(0.03, 0.12, 0.2, 0.35), 'b', sweep(1700, 600, 0.3), 2);
    grains(o, r, 0.12, 1.4, (t) => 90 * Math.exp(-t * 2.4), (t) => 0.3 * Math.exp(-t * 1.6), 700, 5200, 0.025); // debris
  } },
  landing: { d: 1.6, g: 0.8, n: 2, ref: 5, drive: 1.8, f(o, r, _c, v) {
    thud(o, r, 0, 1.3, 104, 33, 0.45); struck(o, r, 0, 0.6, 132 + v * 14, 0.4, 0.5); thud(o, r, 0.055, 0.9, 118, 40, 0.35); struck(o, r, 0.055, 0.5, 171, 0.32, 0.5);
    motor(o, r, 0.06, 0.55, hold(0.02, 0.3, 0.2, 0.35), line([0, 620], [0.3, 260], [0.5, 180]), 0.3, 9);
    noise(o, r, 0.1, 0.9, hold(0.05, 0.12, 0.6, 0.22), 'b', sweep(3000, 1100, 0.6), 0.8); grains(o, r, 0.05, 0.9, (t) => 70 * Math.exp(-t * 3), 0.12, 900, 4200, 0.02);
  } },
  footSuit: { d: 0.55, g: 0.5, n: 4, ref: 3, drive: 1.4, f(o, r, c, v) {
    const toe = 0.075 + c() * 0.02;
    thud(o, r, 0, 1, 112 - v * 5, 44, 0.19); struck(o, r, 0, 0.42, 236 + v * 19, 0.15, 0.55);
    thud(o, r, toe, 0.5, 150, 72, 0.1); struck(o, r, toe, 0.26, 340 + v * 22, 0.11, 0.6);
    motor(o, r, toe + 0.05, 0.26, hold(0.03, 0.12, 0.1, 0.16), line([0, 260], [0.1, 520 + v * 30], [0.25, 200]), 0.3, 7);
  } },
  footShoe: { d: 0.26, g: 0.32, n: 5, ref: 2, v: 0.06, f(o, r, c, v) {
    const toe = 0.06 + c() * 0.02;
    noise(o, r, 0, 0.09, perc(0.0015, 0.06, 0.7), 'l', 820 + v * 70, 0.8); ring(o, 0, 0.7, 128 + v * 6, 0.07); ring(o, 0, 0.12, 1050 + v * 60, 0.025);
    noise(o, r, toe, 0.11, perc(0.012, 0.08, 0.3), 'b', 1500 + v * 130, 0.8); ring(o, toe, 0.25, 165, 0.05);
  } },
  footGlass: { d: 0.5, g: 0.4, n: 3, ref: 3, f(o, r, _c, v) {
    thud(o, r, 0, 0.7, 130, 60, 0.12);
    [[418, 0.5, 0.2], [1130, 0.3, 0.3], [2140, 0.2, 0.26], [3480, 0.12, 0.2], [5120, 0.07, 0.14]].forEach(([f, a, d]) => { ring(o, 0, a, f * (1 + v * 0.045), d); ring(o, 0, a * 0.6, f * (1.004 + v * 0.045), d); });
    grains(o, r, 0.03, 0.12, 60, 0.07, 3000, 8000, 0.02);
  } },
  splash: { d: 2.1, g: 0.75, ref: 6, st: true, f(o, r, c) {
    thud(o, r, 0, 0.9, 98, 38, 0.35); noise(o, r, 0, 1.3, hold(0.012, 0.1, 0.95, 0.75), 'b', sweep(1700, 480, 0.8), 0.6); noise(o, r, 0.02, 0.9, perc(0.03, 0.7, 0.3), 'h', 3200);
    for (let i = 0; i < 16; i++) { const f = 260 + c() * 600; tone(o, 0.15 + c() * 1.1, 0.07, perc(0.008, 0.06, 0.13), sweep(f, f * 1.7, 0.06)); }
    grains(o, r, 0.35, 1.5, (t) => 130 * Math.exp(-t * 1.9), 0.14, 1300, 5200, 0.012);
  } },

  // --- building ---
  door: { d: 1.5, g: 0.5, ref: 3, f(o, r) {
    latch(o, r, 0, 0.5, 620); thud(o, r, 0.004, 0.6, 130, 64, 0.12);
    motor(o, r, 0.08, 1.05, hold(0.1, 0.7, 0.2, 0.4), line([0, 90], [0.2, 262], [0.8, 250], [1.0, 90]), 0.2, 12);
    noise(o, r, 0.08, 1.05, hold(0.15, 0.6, 0.25, 0.22), 'b', line([0, 500], [0.4, 1150], [1, 480]), 0.9); noise(o, r, 0.08, 1, hold(0.1, 0.7, 0.15, 0.25), 'l', 190);
    thud(o, r, 1.08, 0.9, 112, 50, 0.22); struck(o, r, 1.08, 0.4, 205, 0.25, 0.5); noise(o, r, 1.1, 0.3, perc(0.01, 0.26, 0.1), 'h', 3300);
  } },
  liftStart: { d: 1.8, g: 0.5, ref: 4, f(o, r) {
    thud(o, r, 0, 1, 105, 50, 0.2); struck(o, r, 0, 0.4, 190, 0.22, 0.5);
    motor(o, r, 0.12, 1.65, (t) => 0.6 * smooth(0, 0.5, t) * (1 - smooth(1.05, 1.6, t)), line([0, 45], [1.1, 235], [1.6, 240]), 0.18, 14);
    noise(o, r, 0.12, 1.6, (t) => 0.4 * smooth(0, 0.6, t) * (1 - smooth(1.05, 1.55, t)), 'l', 210);
  } },
  liftStop: { d: 1.6, g: 0.5, ref: 4, f(o, r) {
    motor(o, r, 0, 1.15, (t) => 0.6 * smooth(0, 0.15, t) * (1 - smooth(0.85, 1.12, t)), line([0, 240], [1.05, 46]), 0.18, 14); noise(o, r, 0, 1.1, (t) => 0.4 * smooth(0, 0.2, t) * (1 - smooth(0.7, 1.05, t)), 'l', 200);
    thud(o, r, 1.06, 1, 98, 46, 0.24); struck(o, r, 1.06, 0.45, 176, 0.25, 0.5); noise(o, r, 1.12, 0.35, perc(0.015, 0.3, 0.1), 'h', 3000);
  } },
  liftDing: { d: 1.6, g: 0.34, ref: 4, v: 0, f(o) { bell(o, 0, 0.6, E * 2, 1.3); bell(o, 0.17, 0.5, A * 2, 1.35); } },

  // --- sky ---
  thunder: { d: 6, g: 1, n: 2, st: true, ref: 30, v: 0.08, drive: 2.4, f(o, r, c, v) {
    for (let i = 0, t = 0; i < 7 + v * 3; i++) { // stepped leader tearing past
      noise(o, r, t, 0.35, perc(0.0008, 0.09 + c() * 0.16, 1.1 / (1 + i * 0.22)), 'h', 500 + c() * 1300); noise(o, r, t, 0.5, perc(0.002, 0.4, 1 / (1 + i * 0.2)), 'l', 900 + c() * 900);
      t += 0.02 + c() * 0.11;
    }
    thud(o, r, 0.12, 1.5, 84, 25, 1.1); rumble(o, r, c, 0.2, 5.7, 1.1, 340);
  } },
  thunderFar: { d: 7.5, g: 0.85, n: 2, st: true, ref: 30, v: 0.08, drive: 1.3, f(o, r, c) { rumble(o, r, c, 0, 7.3, 1, 150); } },
};
function rumble(o: Buf, r: Rand, c: Rand, t0: number, dur: number, g: number, f: number) {
  // echoes from cloud and terrain arrive as overlapping swells over one long decay
  noise(o, r, t0, dur, (t) => g * 0.34 * smooth(0, 0.2, t) * Math.exp(-t * 0.75) * (1 - smooth(dur * 0.7, dur, t)), 'l', sweep(f, f * 0.4, dur), 0.8);
  for (let i = 0; i < 9; i++) {
    const t = (c() ** 1.4) * dur * 0.6, a = 0.08 + c() * 0.35, d = Math.min(dur - t, 1 + c() * 2.4);
    noise(o, r, t0 + t, d, (x) => (g * (0.35 + c() * 0.03) * smooth(0, a, x) * (1 - smooth(a, d, x)) ** 1.6) / (1 + t * 0.35), 'l', f * (0.45 + c() * 0.8), 0.8);
  }
}

// Far-off life for the ambience scheduler; not part of the public list but playable the same way.
export const EXTRAS: Record<string, Spec> = {
  horn: { d: 1.1, g: 0.3, n: 3, ref: 20, f(o, r, c, v) {
    const f = [311, 392, 233][v], len = 0.25 + c() * 0.4, x = new Float32Array(o.length);
    for (const k of [1, 1.26]) tone(x, 0, len + 0.12, hold(0.03, len, 0.09, 0.4), f * k, [1, 0.8, 0.6, 0.4, 0.3, 0.2]);
    filt(o, x, r, 0, 1, 1, 'l', 750); filt(o, x, r, 0.21, 0.8, 0.3, 'l', 450);
  } },
  siren: { d: 7, g: 0.22, ref: 20, v: 0.02, f(o, r) {
    const x = new Float32Array(o.length);
    tone(x, 0, 6.8, (t) => 0.5 * smooth(0, 2.4, t) * (1 - smooth(3.4, 6.7, t)), (t) => 520 + 190 * Math.sin(t * 2.6) - 14 * t, [1, 0.5, 0.3, 0.12]);
    filt(o, x, r, 0, 7, 1, 'l', 900); filt(o, x, r, 0.27, 6.7, 0.35, 'l', 600);
  } },
  bird: { d: 0.9, g: 0.22, n: 6, ref: 8, v: 0.08, f(o, _r, c, v) {
    const base = 2300 + c() * 2100, n = 2 + ((c() * 4) | 0);
    for (let i = 0, t = 0; i < n; i++) {
      const d = 0.05 + c() * 0.1, f0 = base * (0.85 + c() * 0.4), f1 = base * (0.8 + c() * 0.6);
      tone(o, t, d, (x) => 0.5 * Math.sin((Math.PI * x) / d) ** 2, v % 2 ? (x) => lerp(f0, f1, x / d) + 160 * Math.sin(x * 210) : sweep(f0, f1, d), [1, 0.12]);
      t += d + 0.03 + c() * 0.09;
    }
  } },
};

/** Remove DC, saturate, fade the ends, normalise the peak (common to both channels). */
function finish(chs: Buf[], drive: number) {
  let peak = 1e-6;
  for (const o of chs) {
    const n = o.length, tail = Math.min(n >> 2, 960);
    for (let i = 0, x1 = 0, y1 = 0; i < n; i++) { const x = o[i], y = x - x1 + 0.9978 * y1; x1 = x; y1 = y; o[i] = drive > 1 ? Math.tanh(y * drive) : y; }
    for (let i = 0; i < 24; i++) o[i] *= i / 24;
    for (let i = 0; i < tail; i++) o[n - 1 - i] *= i / tail;
    for (let i = 0; i < n; i++) { const a = Math.abs(o[i]); if (a > peak) peak = a; }
  }
  for (const o of chs) for (let i = 0; i < o.length; i++) o[i] *= 0.89 / peak;
  return chs;
}
const seedOf = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h; };
function channels(name: string, v: number, st: boolean | undefined, n: number, f: Spec['f']): Buf[] {
  const make = (ch: number) => { const o = new Float32Array(n); f(o, rng(seedOf(name) + v * 977 + ch * 31337), rng(seedOf(name) + v * 131), v); return o; };
  const a = make(0);
  if (!st) return [a];
  const b = make(1);
  for (let i = 0; i < n; i++) { const l = a[i], r = b[i]; a[i] = l + r * 0.4; b[i] = r + l * 0.4; }
  return [a, b];
}
export const spec = (name: string): Spec | undefined => (Object.hasOwn(SOUNDS, name) ? SOUNDS[name] : Object.hasOwn(EXTRAS, name) ? EXTRAS[name] : undefined);
export function render(name: string, variant = 0): Buf[] {
  const s = spec(name)!;
  return finish(channels(name, variant, s.st, Math.ceil(s.d * SR), s.f), s.drive ?? 1);
}

// ---------- seamless loops for the continuous beds ----------
interface Loop { d: number; st?: boolean; x: number; f: Spec['f'] } // x: crossfade seconds, 0 for tone sets that repeat exactly
/** Steady tones at scattered phases: aligned ones would pulse once per loop. */
const partials = (o: Buf, r: Rand, list: number[][]) => list.forEach(([f, a]) => ring(o, 0, a, f, Infinity, r() * TAU));
export const LOOPS: Record<string, Loop> = {
  white: { d: 3, x: 0, f(o, r) { for (let i = 0; i < o.length; i++) o[i] = r() * 2 - 1; } },
  pink: { d: 5, st: true, x: 0.25, f(o, r) {
    let a = 0, b = 0, c = 0;
    for (let i = 0; i < o.length; i++) { const w = r() * 2 - 1; a = 0.99765 * a + w * 0.099046; b = 0.963 * b + w * 0.2965164; c = 0.57 * c + w * 1.0526913; o[i] = a + b + c + w * 0.1848; }
  } },
  brown: { d: 6, st: true, x: 0.5, f(o, r) { for (let i = 0, y = 0; i < o.length; i++) o[i] = y = y * 0.9965 + (r() * 2 - 1) * 0.05; } },
  combustion: { d: 4, x: 0.2, f(o, r) { // uneven flame-front pressure pulses
    grains(o, r, 0, 4.2, 95, 0.55, 42, 190, 0.06); noise(o, r, 0, 4.2, (t) => 0.3 + 0.12 * Math.sin(t * 23 + 3 * Math.sin(t * 7)), 'l', 260); grains(o, r, 0, 4.2, 70, 0.3, 350, 2600, 0.01); noise(o, r, 0, 4.2, 0.09, 'b', 1100, 0.6);
  } },
  boost: { d: 4, x: 0.2, f(o, r) { // rough, tearing overload roar
    const x = new Float32Array(o.length); let p = 0;
    for (let i = 0; i < x.length; i++) { p += (34 + 9 * Math.sin(i / 5300) + 5 * Math.sin(i / 1710)) / SR; x[i] = (r() * 2 - 1) * (0.25 + (1 - (p % 1)) ** 2); }
    filt(o, x, r, 0, 4.2, 1.3, 'l', 620, 0.9); filt(o, x, r, 0, 4.2, 0.9, 'b', 1900, 0.7); noise(o, r, 0, 4.2, 0.1, 'b', (t) => 1330 + 60 * Math.sin(t * 11), 9);
    grains(o, r, 0, 4.2, 120, 0.5, 260, 1900, 0.012); for (let i = 0; i < o.length; i++) o[i] = Math.tanh(o[i] * 1.6);
  } },
  turbine: { d: 2, x: 0, f(o, r) { partials(o, r, [[500, 0.5], [437.5, 0.13], [562.5, 0.16], [750.5, 0.1], [1000, 0.34], [1003.5, 0.2], [1062.5, 0.07], [1500, 0.2], [2001, 0.15], [2500.5, 0.1], [3250, 0.11], [3256, 0.07], [4130.5, 0.05]]); } },
  core: { d: 4, x: 0, f(o, r) { partials(o, r, [[55, 0.5], [55.5, 0.3], [82.5, 0.16], [110, 0.34], [110.75, 0.2], [165, 0.14], [220.25, 0.1], [330.5, 0.05], [441, 0.03]]); } },
  heart: { d: 1.25, x: 0, f(o, r) { thud(o, r, 0.03, 1, 72, 42, 0.26); thud(o, r, 0.25, 0.6, 64, 38, 0.3); ring(o, 0.03, 0.06, D * 2, 0.7); ring(o, 0.25, 0.04, A * 2, 0.6); } },
  chargeLoop: { d: 2, x: 0, f(o, r) { for (const [f, a] of [[110, 0.4], [220, 0.3], [277.5, 0.16], [330, 0.2], [440.5, 0.14], [660, 0.1], [880.5, 0.07], [1320, 0.05]]) partials(o, r, [[f, a], [f + 4, a * 0.35], [f - 4, a * 0.35]]); } },
  mains: { d: 2, x: 0, f(o, r) { partials(o, r, [[50, 0.25], [100, 0.5], [100.5, 0.16], [150, 0.12], [200, 0.2], [300, 0.12], [400, 0.05], [600, 0.04], [700, 0.02]]); } },
  rainGround: { d: 5, st: true, x: 0.2, f(o, r) {
    noise(o, r, 0, 5.2, 0.1, 'h', 1700); noise(o, r, 0, 5.2, 0.07, 'b', 700, 0.6); grains(o, r, 0, 5.2, 420, 0.2, 1500, 8500, 0.007); grains(o, r, 0, 5.2, 16, 0.16, 480, 1500, 0.03);
  } },
  rainHelmet: { d: 5, st: true, x: 0.1, f(o, r) { // drops drumming on a ceramic shell
    grains(o, r, 0, 5.1, 120, 0.4, 900, 3400, 0.018); grains(o, r, 0, 5.1, 55, 0.6, 240, 620, 0.032); noise(o, r, 0, 5.1, 0.05, 'b', 2300, 0.7); noise(o, r, 0, 5.1, 0.06, 'l', 320);
  } },
  traffic: { d: 11, st: true, x: 1, f(o, r, c) {
    noise(o, r, 0, 12, 0.3, 'l', 210); noise(o, r, 0, 12, 0.1, 'b', 620, 0.6);
    for (let i = 0; i < 14; i++) { const t = c() * 9.5, d = 1.6 + c() * 1.6, side = 0.4 + r() * 0.8; noise(o, r, t, d, (x) => 0.2 * side * Math.sin((Math.PI * x) / d) ** 2, 'b', sweep(760 + c() * 500, 480, d), 0.7); }
  } },
  river: { d: 5, st: true, x: 0.4, f(o, r) {
    noise(o, r, 0, 5.4, (t) => 0.3 + 0.08 * Math.sin(t * 5 + Math.sin(t * 11)), 'b', 420, 0.6); noise(o, r, 0, 5.4, 0.1, 'b', 1700, 0.6); grains(o, r, 0, 5.4, 46, 0.16, 320, 1300, 0.035);
  } },
};
export function renderLoop(name: string): Buf[] {
  const { d, st, x, f } = LOOPS[name], n = Math.round(d * SR), m = Math.round(x * SR);
  const chs = channels(name, 0, st, n + m, f).map((o) => {
    for (let i = 0; i < m; i++) { const k = ((i / m) * Math.PI) / 2; o[i] = o[i] * Math.sin(k) + o[n + i] * Math.cos(k); } // equal-power wrap
    return o.slice(0, n);
  });
  let sum = 0, mean = 0, peak = 0;
  for (const o of chs) { let s = 0; for (let i = 0; i < n; i++) s += o[i]; mean = s / n; for (let i = 0; i < n; i++) { o[i] -= mean; sum += o[i] * o[i]; peak = Math.max(peak, Math.abs(o[i])); } }
  const g = Math.min(0.2 / Math.sqrt(sum / (n * chs.length)), 0.98 / peak); // equal loudness: -14 dBFS RMS
  for (const o of chs) for (let i = 0; i < n; i++) o[i] *= g;
  return chs;
}
/** Concrete hall: early slaps, then three bands that die at different speeds. */
export function impulse(): Buf[] {
  return [0, 1].map((ch) => {
    const o = new Float32Array(2.6 * SR), r = rng(501 + ch);
    for (const t of [0.011, 0.019, 0.027, 0.041, 0.058, 0.079]) noise(o, r, t + r() * 0.006, 0.02, perc(0.0004, 0.012, 0.5 - t * 3), 'b', 1800, 0.5);
    noise(o, r, 0.02, 2.5, perc(0.03, 2.6, 0.2), 'l', 340); noise(o, r, 0.02, 2.2, perc(0.02, 1.9, 0.2), 'b', 1200, 0.6); noise(o, r, 0.02, 1.2, perc(0.01, 0.9, 0.1), 'h', 3600);
    return o;
  });
}
