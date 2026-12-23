import { Vector3 } from 'three';
export const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Frame-rate independent exponential approach. rate = 1/s */
export const damp = (a: number, b: number, rate: number, dt: number) => lerp(b, a, Math.exp(-rate * dt));
export const dampV = (a: Vector3, b: Vector3, rate: number, dt: number) => a.lerp(b, 1 - Math.exp(-rate * dt));
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Deterministic hash -> [0,1). Same inputs always give the same city. */
export const hash = (x: number, y = 0, z = 0) => {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(z | 0, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
};
/** Seeded generator (mulberry32). */
export const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
