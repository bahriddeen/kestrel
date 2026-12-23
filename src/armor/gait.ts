// Human walking and running as numbers: joint curves after Winter's gait measurements, the foot rolling heel to toe on the ground, hips carried by the planted leg.
import { clamp, lerp, smooth } from '../core/math.ts';

const D = Math.PI / 180, LEG = 0.445, HIP = 1.0, ANKLE = 0.11, HEEL = { z: -0.1, y: -0.11 }, BALL = { z: 0.115, y: -0.075 }; // rest geometry of the rig, m, heel and ball seen from the ankle
/** Smooth curve through evenly spaced keys, t = 0..1. */
const key = (k: number[], t: number) => { const n = k.length - 1, x = clamp(t) * n, i = Math.min(n - 1, Math.floor(x)), u = x - i, b = k[i], c = k[i + 1], a = k[i - 1] ?? 2 * b - c, d = k[i + 2] ?? 2 * c - b; return b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a))); };
const mix = (w: number[], r: number[], k: number, t: number) => lerp(key(w, t), key(r, t), k);
// degrees; first list walking, second running. Stance: heel strike -> toe-off. Swing: toe-off -> heel strike.
const KNEE_ST = [[4, 17, 13, 6, 10, 36], [17, 38, 45, 38, 25, 18]], PITCH_ST = [[-20, 0, 0, 3, 17, 57], [-6, 0, 0, 12, 36, 62]];
const THIGH_SW = [[-9, 8, 22, 29, 30, 29], [-23, -6, 24, 47, 44, 28]], KNEE_SW = [[36, 63, 64, 38, 10, 5], [18, 62, 97, 86, 46, 17]], PITCH_SW = [[57, 50, 22, -3, -17, -20], [62, 86, 74, 36, 4, -6]];

export interface Gait { run: number; duty: number; T: number; travel: number; ahead: number }
/** Cycle for a ground speed: share of time a foot is planted, cycle time, how far the ground passes under a planted foot. side = 1 when moving sideways (shorter steps). */
export function gait(sp: number, side = 0): Gait {
  const run = smooth(2.1, 3.1, sp), duty = lerp(0.61, 0.34, run) - 0.15 * clamp((sp - 3.1) / 5), v = Math.max(0.01, sp);
  const travel = Math.min(lerp(0.72 * v ** 0.42, 0.77 + 0.018 * Math.min(v, 9), run) * lerp(1, 0.5, side), v * 1.6 * duty); return { run, duty, T: travel / (duty * v), travel, ahead: lerp(0.44, 0.37, run) };
}
export interface Foot { z: number; y: number; pitch: number; toe: number; planted: boolean }
/** Planted foot: flat at first contact's end, then rolling over the ball. The point touching the ground moves exactly with the ground. */
function stance(s: number, g: Gait): Foot {
  const pitch = mix(PITCH_ST[0], PITCH_ST[1], g.run, s) * D * clamp(g.travel / 0.7), z = (g.ahead - s) * g.travel, p = pitch > 0 ? BALL : HEEL, c = Math.cos(pitch), n = Math.sin(pitch); // ankle turned about the point that touches
  return { z: z + p.z - (p.z * c + p.y * n), y: ANKLE + p.y - (p.y * c - p.z * n), pitch, toe: -Math.max(0, pitch), planted: true };
}
const limb = (thigh: number, knee: number) => ({ z: LEG * (Math.sin(thigh) + Math.sin(thigh - knee)), y: -LEG * (Math.cos(thigh) + Math.cos(thigh - knee)) });
/** Ankle and foot of one leg, f = its own cycle 0..1 from heel strike; forward walking, relative to the standing hip. */
export function foot(f: number, g: Gait): Foot {
  if (f < g.duty) return stance(f / g.duty, g);
  // swing: the measured joint curves, shifted so they leave and meet the ground exactly where the planted foot does
  const t = (f - g.duty) / (1 - g.duty), drive = 14 * clamp((0.34 - g.duty) / 0.15), at = (u: number) => { const w = Math.sin(Math.PI * clamp(u)) ** 2 * drive; return limb((mix(THIGH_SW[0], THIGH_SW[1], g.run, u) + w) * D, (mix(KNEE_SW[0], KNEE_SW[1], g.run, u) + w) * D); } /* sprinters lift the knee higher */, a = stance(1, g), b = stance(0, g), p = at(t), p0 = at(0), p1 = at(1), e = smooth(0, 1, t), k = clamp(g.travel / 0.7);
  const pitch = mix(PITCH_SW[0], PITCH_SW[1], g.run, t) * D * k, lift = lerp(1, k, 0.75), z = lerp(a.z - p0.z * k, b.z - p1.z * k, e) + p.z * k, y = lerp(a.y - p0.y * lift, b.y - p1.y * lift, e) + p.y * lift, sole = pitch > 0 ? BALL : HEEL, air = Math.sin(t * Math.PI), clear = 0.024 * air - (sole.y * Math.cos(pitch) - sole.z * Math.sin(pitch)) + (pitch > 0 ? 0.035 : 0); // lowest ankle that keeps the sole off the ground
  return { z, y: (y + clear + Math.hypot(y - clear, 0.02 * air)) / 2 /* the higher of the two, without a corner */, pitch, toe: -Math.max(0, pitch) * (1 - smooth(0, 0.35, t)), planted: false };
}
/** Hip height relative to standing. Walking vaults over the straight planted leg: highest in mid-stance, lowest between steps. Running is a spring: lowest in mid-stance, highest in the air. Never higher than the planted legs reach. */
export function hips(phase: number, g: Gait) {
  const reach = (s: number, d: number) => { const q = stance(s, g); return q.y + Math.sqrt(Math.max(0.2, d * d - q.z * q.z)) - HIP; }, over = (s: number) => reach(s, 2 * LEG * Math.cos((mix(KNEE_ST[0], KNEE_ST[1], g.run, s) * D * clamp(g.travel / 0.6, 0.4)) / 2)), f = (((phase % 1) + 1) % 1) % 0.5, wave = (x: number, m: number) => 0.5 + 0.5 * Math.cos(4 * Math.PI * (x - m));
  const both = Math.max(0, g.duty - 0.5), mid = (both + 0.5) / 2, hi = over(Math.min(0.5, mid / g.duty)); let lo = hi - 0.02; const pairs = [[0, 0], [g.duty % 0.5, 1]]; if (both > 0) pairs.push([0, 0.5 / g.duty], [both / 2, both / 2 / g.duty], [both / 2, (both / 2 + 0.5) / g.duty], [both, both / g.duty]); // moment, and how far through its stance a leg is then
  for (const [x, q] of pairs) lo = Math.min(lo, hi + (reach(q, 2 * LEG - 0.003) - hi) / Math.max(0.1, 1 - wave(x, mid)));
  const m = g.duty / 2, low = Math.min(over(0.5), over(0) - 0.02, over(1) - 0.02); let rise = 0.08; for (const s of [0, 1]) rise = Math.min(rise, Math.max(0.02, (over(s) - low) / (1 - wave(s * g.duty, m))));
  return lerp(lerp(lo, hi, wave(f, mid)), low + rise * (1 - wave(f, m)), g.run);
}
