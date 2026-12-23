// Blast doors, corridor, launch bay, vertical shaft and the petal shutter at street level.
import * as THREE from 'three';
import { Vector3 } from 'three';
import { M, P, Mesher, along, extGeo, glow, hole, poly } from './kit.ts';
import type { Ctx } from './ctx.ts';
import { RAPIER, G_STATIC, tags, world } from '../../core/physics.ts';
import { WORLD, emit } from '../../core/state.ts';
import { clamp, smooth } from '../../core/math.ts';
import { SlideDoor, leaf } from './movers.ts';
import { linear } from './hall.ts';

const F = -60, Z0 = WORLD.shaft.z, R = WORLD.shaftRadius, TAU = Math.PI * 2;

export function buildBlastDoors(c: Ctx): SlideDoor {
  const mk = (s: number) => {
    const m = new Mesher(), e = 0.16; // s = +1 right leaf (x > 0). Meeting edge is stepped so the leaves interlock.
    const edge = s > 0 ? [[-e, 0], [-e, 1.5], [e, 1.5], [e, 3.0], [-e, 3.0], [-e, 4.6]] : [[-e, 0], [-e, 1.5], [e, 1.5], [e, 3.0], [-e, 3.0], [-e, 4.6]]; const out = s * 3.42;
    m.ext(M.gun, poly(s > 0 ? [...edge, [out, 4.6], [out, 0]].reverse() : [...edge, [out, 4.6], [out, 0]]), 0.3, 0, 0, 0, 0, 0, 0, 0.025);
    for (const f of [-1, 1]) {
      const z = f * 0.165; for (const [y, h] of [[0.72, 1.16], [2.25, 1.34], [3.75, 1.16]]) { m.box(M.ceramic, s * 1.95, y, z, 2.5, h, 0.07, 0.03); m.box(M.gun, s * 1.95, y, f * 0.205, 2.1, h - 0.5, 0.02, 0.008); for (let i = 0; i < 5; i++) m.box(along(M.steel, 0), s * 1.95, y + (i - 2) * 0.1, f * 0.222, 2.0, 0.03, 0.02, 0.006); for (const dx of [-1.16, 1.16]) for (const dy of [-1, 1]) m.bolt(M.bronze, s * 1.95 + dx, y + dy * (h / 2 - 0.09), f * 0.204, 0.022, 'z'); }
      m.box(along(M.bronze, 0), s * 1.95, 1.43, z, 2.7, 0.06, 0.06, 0.01); m.box(along(M.bronze, 0), s * 1.95, 3.04, z, 2.7, 0.06, 0.06, 0.01); m.box(M.hazard, s * 0.4, 0.72, z, 0.26, 1.3, 0.02, 0.004); m.box(M.hazard, s * 0.4, 3.75, z, 0.26, 1.3, 0.02, 0.004); m.box(glow(0xffb45e, 6, P.ACCENT), s * 0.6, 2.25, f * 0.17, 0.035, 1.1, 0.03, 0.006);
      m.ring(M.bronzeLathe, s * 1.95, 2.25, f * 0.23, 0.26, 0.36, 0.05, 48, 'z'); m.cyl(M.latheDark, s * 1.95, 2.25, f * 0.235, 0.2, 0.05, 40, 'z'); for (let i = 0; i < 3; i++) m.box(M.steel, s * 1.95, 2.25, f * 0.25, 0.5, 0.05, 0.03, 0.01, 0, 0, (i / 3) * Math.PI);
    }
    const o = m.mesh(c.mat); o.position.set(0, F, -18.8); c.group.add(o); return leaf(o, new Vector3(s * 3.42, 0, 0), [3.4, 4.5, 0.34], new Vector3(s * 1.7, 2.25, 0));
  };
  const f = new Mesher(); // threshold, jambs and head: seen from both sides, so never hidden with either half
  for (const s of [-1, 1]) { f.bb(M.gun, s * 3.2, F, -18.98, s * 3.5, F + 4.7, -19.7, 0.01); f.bb(M.gun, s * 3.2, F, -18.05, s * 3.5, F + 4.7, -18.55, 0.01); } f.bb(M.gun, -3.5, F + 4.55, -19.7, 3.5, F + 4.9, -18.05, 0.01); f.bb(M.gun, -4, F - 0.12, -19.9, 4, F - 0.055, -18, 0.004); c.group.add(f.mesh(c.mat));
  return new SlideDoor([mk(1), mk(-1)], new Vector3(0, F, -18.8), 5.2, 1.5);
}

function corridor(m: Mesher, c: Ctx) {
  const z0 = -19.7, z1 = -33.0, W = 3.2, H = 4.7; m.solid(0, F - 0.5, -38, 28, 1, 38, 'concrete');
  m.bb(M.floorPlain, -2.3, F - 0.05, z1, 2.3, F, z0 + 0.9, 0.004); m.bb(M.gun, -4, F - 0.12, z1, 4, F - 0.055, -19.9, 0.004); m.bb(along(M.brass, 2), -0.03, F - 0.02, z1, 0.03, F + 0.002, z0 + 0.8, 0.001);
  for (const s of [-1, 1]) {
    m.solid(s * (W + 0.6), F + 3, (z0 + z1) / 2, 1.2, 7, z0 - z1, 'concrete'); m.bb(M.grate, s * 2.34, F - 0.03, z1, s * 3.1, F, z0 + 0.8, 0.003); m.bb(glow(0xffb060, 3, P.ACCENT), s * 3.1, F + 0.02, z1 + 0.2, s * 3.13, F + 0.05, z0, 0.004);
    m.bb(M.concreteDark, s * (W + 0.02), F, z1, s * (W + 0.3), F + H, z0, 0.01);
    for (let i = 0; i < 5; i++) { const za = z0 - 0.3 - i * 2.62, zb = za - 2.3, zc = (za + zb) / 2; m.bb(M.basalt, s * (W - 0.03), F + 0.12, za, s * (W + 0.05), F + 1.12, zb, 0.014); m.bb(i % 2 ? M.perf : M.basalt, s * (W - 0.03), F + 1.42, za, s * (W + 0.05), F + 2.9, zb, 0.014); m.bb(M.ceramicGrey, s * (W - 0.03), F + 2.93, za, s * (W + 0.05), F + 3.7, zb, 0.014); m.bb(M.black, s * (W + 0.0), F + 1.13, za, s * (W + 0.04), F + 1.41, zb, 0.004); m.bb(glow(0xc6f5e0, 4), s * (W - 0.01), F + 1.24, za - 0.1, s * (W + 0.03), F + 1.3, zb + 0.1, 0.004); m.lamp(s * (W - 0.15), F + 1.3, zc, -s, 0, 0, 0xc6f5e0, 3.2); }
    m.pipe(along(M.oak, 2), [[s * (W - 0.12), F + 1.02, z0 - 0.3], [s * (W - 0.12), F + 1.02, z1 + 0.5]], 0.026, 0.1, 12); for (let z = z0 - 0.8; z > z1 + 0.4; z -= 1.31) m.pipe(M.bronze, [[s * (W - 0.03), F + 0.96, z], [s * (W - 0.12), F + 0.96, z], [s * (W - 0.12), F + 1.0, z]], 0.01, 0.03, 6);
    [M.copper, M.steel, M.enamel, M.steelDark].forEach((q, i) => m.pipe(q, [[s * (2.9 - i * 0.17), F + 4.14 + i * 0.05, z0 + 0.6], [s * (2.9 - i * 0.17), F + 4.14 + i * 0.05, z1 + 0.2]], 0.055 - i * 0.007, 0.1, 12));
  }
  m.bb(M.gun, -W - 0.3, F + H - 0.02, z1, W + 0.3, F + H + 0.2, z0, 0.01); m.solid(0, F + H + 0.8, (z0 + z1) / 2, 9, 1.5, z0 - z1, 'concrete');
  const o = new THREE.Shape(), t = 0.3, k = 0.9; const ring = (w: number, h: number, q: number): number[][] => [[-w, 0], [-w, h - q], [-w + q, h], [w - q, h], [w, h - q], [w, 0]]; void o;
  const frame = extGeo(poly([...ring(W + 0.05, H, k), ...ring(W - t, H - t, k * 0.82).reverse()]), 0.3, 0.03), trim = extGeo(poly([...ring(W - t + 0.012, H - t + 0.012, k * 0.82), ...ring(W - t - 0.025, H - t - 0.025, k * 0.82).reverse()]), 0.18, 0.006);
  for (let i = 0; i <= 5; i++) { const z = z0 - 0.15 - i * 2.62; m.add(frame, M.ceramic, 0, F, z); m.add(trim, along(M.bronze, 1), 0, F, z); for (const s of [-1, 1]) { m.box(M.gun, s * 3.05, F + 0.12, z, 0.42, 0.24, 0.4, 0.02); m.bolt(M.bronze, s * 2.93, F + 0.6, z + 0.155, 0.02, 'z'); m.bolt(M.bronze, s * 2.93, F + 2.6, z + 0.155, 0.02, 'z'); } }
  for (let i = 0; i < 5; i++) m.at(0, F + H - 0.1, z0 - 1.46 - i * 2.62, Math.PI / 2, () => { linear(m, 0, 0, -0.85, 2.0, 0.12, 0xffe6c4, 7, 13, 2); linear(m, 0, 0, 0.85, 2.0, 0.12, 0xffe6c4, 7, 13, 2); });

  c.launchText.wall('LAUNCH BAY', 3.165, F + 2.2, -26.39, -Math.PI / 2, 0.22); c.launchText.wall('KESTREL WORKS  /  LEVEL 60', -3.165, F + 2.2, -23.77, Math.PI / 2, 0.095);
}

function bay(m: Mesher, c: Ctx) {
  const RB = 11, N = 16, w = 2 * RB * Math.tan(Math.PI / N), H = 10;
  const fl = new THREE.Shape(); fl.absarc(0, 0, RB + 0.5, 0, TAU, false); fl.holes.push(hole(0, 0, 2.42)); const g = new THREE.ShapeGeometry(fl, 48), pp: number[] = [], nn: number[] = [], a_ = g.attributes.position; for (let i = 0; i < a_.count; i++) { pp.push(a_.getX(i), 0, -a_.getY(i)); nn.push(0, 1, 0); } m.at(0, F, Z0, 0, () => m.add({ p: pp, n: nn, i: Array.from(g.index!.array) }, M.floorPlain, 0, -0.001, 0));
  const at = (a: number, r: number, y: number, fn: () => void) => m.at(Math.sin(a) * r, y, Z0 + Math.cos(a) * r, a + Math.PI, fn);
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU; if (i > 0) at(a, RB + 0.75, F + H / 2, () => m.solid(0, 0, 0, w + 0.4, H + 2, 1.5, 'concrete')); else at(a, RB + 0.75, F + 7.5, () => m.solid(0, 0, 0, w + 0.4, 6, 1.5, 'concrete'));
    at(a, RB, F, () => {
      if (i > 0) { m.box(M.concrete, 0, 1.6, -0.1, w - 0.1, 3.2, 0.2, 0.02); m.box(M.hazard, 0, 0.14, 0.02, w - 0.5, 0.28, 0.06, 0.01); for (const x of [-1, 0, 1]) { m.box(M.ceramicGrey, x * 1.27, 1.66, 0.03, 1.22, 2.5, 0.1, 0.025); for (const sx of [-1, 1]) for (const y of [0.52, 2.8]) m.bolt(M.steelDark, x * 1.27 + sx * 0.52, y, 0.085, 0.02, 'z'); } }
      else m.box(M.ceramicGrey, 0, 4.72, 0, w, 0.6, 0.3, 0.03);
      m.box(M.black, 0, i ? 5.75 : 6.72, -0.16, w + 0.1, i ? 5.4 : 3.46, 0.1, 0.01); m.box(M.gun, 0, 7.98, -0.02, w - 0.1, 0.4, 0.12, 0.014); for (let k = i ? 0 : 3; k < 7; k++) m.box(k % 2 ? M.perfDark : M.gun, 0, 3.75 + k * 0.62, -0.02, w - 0.42, 0.5, 0.05, 0.012, -0.32); m.box(along(M.bronze, 0), 0, i ? 3.3 : 4.38, 0.05, w - 0.36, 0.05, 0.08, 0.01); m.box(M.gun, 0, 8.4, 0, w, 0.5, 0.2, 0.02); m.box(M.concrete, 0, 9.4, -0.05, w, 1.6, 0.2, 0.02);
      m.box(glow(0xffe4c0, 6), 0, 8.4, 0.11, w - 0.5, 0.09, 0.03, 0.008); m.lamp(0, 8.3, 0.4, 0, -0.35, 0.94, 0xffe4c0, 26);
      if (i > 1 && i < N - 1) { m.box(glow(0xffb060, 3.5, P.ACCENT), 0, 0.33, 0.05, w - 0.6, 0.03, 0.03, 0.006); m.lamp(0, 0.4, 0.2, 0, 0.3, 0.95, 0xffb060, 1.8); }
    });
    at(a + Math.PI / N, RB / Math.cos(Math.PI / N), F, () => { m.box(M.ceramic, 0, H / 2, 0.1, 0.36, H, 0.46, 0.05); m.box(along(M.bronze, 1), 0, H / 2, 0.335, 0.05, H - 0.4, 0.02, 0.006); m.box(M.gun, 0, 0.2, 0.12, 0.5, 0.4, 0.56, 0.03); m.box(M.ceramic, 0, H - 0.34, 2.3, 0.3, 0.42, 4.4, 0.04); m.box(M.bronze, 0, H - 0.57, 2.3, 0.2, 0.03, 4.3, 0.006); for (let k = 0; k < 8; k++) m.bolt(M.steel, 0.1, 0.9 + k * 1.1, 0.335, 0.018, 'z'); });
    at(a, 8.95, F + H + 0.75, () => m.solid(0, 0, 0, 4.4, 1.5, 4.7, 'concrete')); at(a, 8.9, F + H, () => { m.box(M.concreteDark, 0, 0.05, 0, 4.3, 0.12, 4.4, 0.01); m.box(M.perf, 0, -0.03, -0.3, 2.5, 0.05, 2.6, 0.01); });
  }
  // shaft mouth ring with its lamps
  m.at(0, F + H, Z0, 0, () => { m.lathe(M.ceramic, 0, 0, 0, [[R, -0.55], [R + 0.7, -0.55], [R + 0.85, -0.4], [R + 0.85, 0.1], [R, 0.1]], 96, 0.03, true); m.ring(M.hazard, 0, -0.56, 0, R + 0.1, R + 0.34, 0.03, 96); m.ring(glow(0xfff0d8, 8), 0, -0.565, 0, R + 0.42, R + 0.6, 0.03, 96); m.ring(M.bronzeLathe, 0, -0.3, 0, R + 0.8, R + 0.9, 0.12, 96); });
  for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; m.lamp(Math.sin(a) * 7, F + H - 0.7, Z0 + Math.cos(a) * 7, 0, -1, 0, 0xffeed6, 14); } for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; m.lamp(Math.sin(a) * 4, F + H + 1, Z0 + Math.cos(a) * 4, 0, -1, 0, 0xccf5e2, 14); }
  // pad: two low steps, turned deck, open grating over the flame deflector
  m.at(0, F, Z0, 0, () => {
    m.lathe(M.gun, 0, 0, 0, [[4.7, 0], [4.7, 0.16], [4.3, 0.16], [4.3, 0.32], [4.1, 0.32]].reverse().reverse() as [number, number][], 96, 0.02); m.ring(M.bronzeLathe, 0, 0.165, 0, 4.6, 4.68, 0.014, 96); m.lathe(M.latheDark, 0, 0, 0, [[4.12, 0.2], [4.12, 0.32], [3.2, 0.32], [3.2, 0.2]], 96, 0.006); m.ring(M.hazard, 0, 0.3, 0, 2.86, 3.18, 0.04, 96, 'y', 0.004); m.ring(glow(0xffb45e, 7, P.ACCENT), 0, 0.312, 0, 2.76, 2.84, 0.02, 96, 'y', 0.004); m.lathe(M.steelDark, 0, 0, 0, [[2.76, 0.1], [2.76, 0.325], [2.4, 0.325], [2.4, -1.2]], 96, 0.012);
    for (let i = -18; i <= 18; i++) { const x = i * 0.13, l = 2 * Math.sqrt(2.4 * 2.4 - x * x); m.box(along(M.steelDark, 2), x, 0.29, 0, 0.026, 0.07, l, 0.005); } for (let i = -4; i <= 4; i++) { const z = i * 0.52, l = 2 * Math.sqrt(2.4 * 2.4 - z * z); m.box(M.steelDark, 0, 0.265, z, l, 0.05, 0.03, 0.005); } m.lathe(M.lathe, 0, 0, 0, [[2.38, -1.15], [1.5, -1.0], [0.7, -0.62], [0.16, 0.05], [0, 0.12]], 64, 0); m.ring(glow(0xff9a48, 3, P.ACCENT), 0, -0.9, 0, 2.3, 2.38, 0.04, 64);
    m.post(0, 0.08, 0, 4.7, 0.16); m.post(0, 0.16, 0, 4.3, 0.32); for (let i = 0; i < 48; i++) { const a = (i / 48) * TAU; m.bolt(M.steel, Math.sin(a) * 3.98, 0.32, Math.cos(a) * 3.98, 0.02); }
    for (const s of [-1, 1]) { m.box(M.white, s * 0.2, 0.327, 0, 0.16, 0.006, 0.38, 0.002); }
  });
  // deflector plates around the pad (gaps toward the corridor and opposite)
  for (let i = 0; i < 12; i++) { const a = ((i + 0.5) / 12) * TAU; if (Math.abs(Math.sin(a)) < 0.4) continue; at(a, 6.6, F, () => { m.box(M.steelDark, 0, 0.62, -0.1, 2.7, 1.3, 0.09, 0.02, -0.62); for (const x of [-0.95, 0.95]) m.ext(M.enamel, poly([[0, 0], [0.8, 0], [0.62, 0.12], [0.1, 0.95], [0, 0.95]], [hole(0.24, 0.26, 0.11)]), 0.05, x, 0.02, 0.36, 0, Math.PI / 2, 0); m.box(M.hazard, 0, 1.17, -0.42, 2.7, 0.1, 0.06, 0.01, -0.62); m.solid(0, 0.55, -0.05, 2.6, 1.1, 0.8, 'metal'); }); }
  // tanks, umbilical mast, service cart
  for (const a of [1.96, 2.36, -1.96]) { const x = Math.sin(a) * 9.6, z = Z0 + Math.cos(a) * 9.6; m.lathe(M.ceramic, x, F, z, [[0, 0.35], [0.5, 0.42], [0.62, 0.7], [0.62, 2.6], [0.5, 2.95], [0.1, 3.05], [0, 3.05]], 36, 0.01); for (const y of [0.8, 1.6, 2.5]) m.ring(M.bronze, x, F + y, z, 0.6, 0.64, 0.05, 36); m.lathe(M.gun, x, F, z, [[0, 0], [0.66, 0], [0.6, 0.4], [0, 0.4]], 24, 0.02); m.cyl(M.steelDark, x, F + 3.12, z, 0.08, 0.2, 16); m.pipe(M.steel, [[x, F + 3.2, z], [x, F + 3.7, z], [Math.sin(a) * 10.7, F + 3.7, Z0 + Math.cos(a) * 10.7], [Math.sin(a) * 10.7, F + 7, Z0 + Math.cos(a) * 10.7]], 0.05, 0.2, 12); m.post(x, F + 1.5, z, 0.66, 3); }
  // guide rails up into the shaft
  for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + (i / 4) * TAU; at(a, 5.95, F, () => { m.box(along(M.steel, 1), 0, 6, 0, 0.1, 12, 0.22, 0.012); m.box(along(M.chrome, 1), 0, 6, 0.13, 0.2, 12, 0.05, 0.012); m.box(M.gun, 0, 0.3, 0, 0.6, 0.6, 0.6, 0.05); m.box(M.hazard, 0, 1.2, 0.0, 0.26, 0.8, 0.27, 0.02); m.solid(0, 5, 0, 0.3, 10, 0.4, 'metal', false); }); }
  // control pedestal for the shutter
  m.at(3.7, F, -36.6, -2.45, () => { m.lathe(M.ceramic, 0, 0, 0, [[0, 0], [0.26, 0], [0.26, 0.05], [0.15, 0.14], [0.12, 0.8], [0.17, 0.94], [0, 0.94]], 28, 0.01); m.box(M.gun, 0, 1.02, 0, 0.62, 0.1, 0.46, 0.03, 0.42); m.box(along(M.bronze, 0), 0, 0.965, 0.03, 0.64, 0.02, 0.48, 0.006, 0.42); m.cyl(M.red, 0.2, 1.03, 0.16, 0.045, 0.05, 24); m.cyl(M.bronze, 0.2, 1.01, 0.165, 0.06, 0.03, 24); m.ring(glow(0xffb45e, 5, P.WARN), 0.2, 1.03, 0.165, 0.062, 0.072, 0.012, 32); for (let i = 0; i < 3; i++) m.cyl(M.chrome, -0.2 + i * 0.09, 1.02, 0.17, 0.018, 0.05, 14); m.ring(glow(0xffb45e, 5, P.ACCENT), 0, 0.88, 0, 0.158, 0.166, 0.012, 32); m.lamp(0, 1.1, 0.2, 0, 0, 0, 0xffc98a, 1.2); m.solid(0, 0.55, 0, 0.55, 1.1, 0.5, 'metal'); });
  c.launchText.wall('60', 0, F + 6.0, Z0 - RB + 0.12, 0, 1.5, '#d9b074', { weight: 700, track: 0.02 }); for (const s of [-1, 1]) c.launchText.floor('STAND CLEAR', s * 5.0, F + 0.004, Z0 + 2.4 * 0 + 0, -s * Math.PI / 2, 0.2, '#d5a24c');
}

function shaft(m: Mesher, c: Ctx) {
  const at = (a: number, r: number, y: number, fn: () => void) => m.at(Math.sin(a) * r, y, Z0 + Math.cos(a) * r, a + Math.PI, fn), y0 = -50, y1 = -0.7;
  m.at(0, 0, Z0, 0, () => {
    m.lathe(M.concrete, 0, 0, 0, [[R, -7.2], [R, y0]], 72, 0); m.lathe(M.steelDark, 0, 0, 0, [[R + 0.42, y1], [R + 0.42, -7.2], [R, -7.2]], 72, 0.02);
    for (let y = -45; y < -7; y += 5) { m.lathe(M.ceramicGrey, 0, y, 0, [[R - 0.32, -0.14], [R + 0.05, -0.2], [R + 0.05, 0.2], [R - 0.32, 0.14]], 72, 0.02, true); m.ring(along(M.bronze, 1), 0, y, 0, R - 0.345, R - 0.31, 0.1, 72); m.ring(glow(0xdcffec, 3.6, P.CHASE), 0, y - 0.17, 0, R - 0.24, R - 0.12, 0.05, 72); m.ring(glow(0xdcffec, 2.4, P.CHASE), 0, y + 0.17, 0, R - 0.2, R - 0.14, 0.03, 72); }
    for (const y of [-7.4, -12.4]) m.lathe(M.hazard, 0, y, 0, [[R - 0.02, 0.3], [R - 0.02, -0.3]], 72, 0); m.ring(glow(0xff7a38, 7, P.WARN), 0, -7.1, 0, R + 0.05, R + 0.2, 0.05, 72);
  });
  for (let i = 0; i < 20; i++) at((i / 20) * TAU, R + 0.5, -25.2, () => m.solid(0, 0, 0, 2.3, 49.6, 1, 'concrete', false));
  for (let i = 0; i < 12; i++) at(((i + 0.5) / 12) * TAU, R - 0.06, 0, () => { m.box(M.concreteDark, 0, -28.7, 0, 0.34, 42.4, 0.2, 0.03); m.box(along(M.steelDark, 1), 0, -28.7, 0.11, 0.12, 42.4, 0.03, 0.008); });
  for (let i = 0; i < 4; i++) at(Math.PI / 4 + (i / 4) * TAU, 5.95, 0, () => { m.box(along(M.steel, 1), 0, -28.2, 0, 0.1, 40, 0.22, 0.012); m.box(along(M.chrome, 1), 0, -28.2, 0.13, 0.2, 40, 0.05, 0.012); for (let y = -45; y < -8; y += 5) m.box(M.gun, 0, y, -0.2, 0.3, 0.3, 0.35, 0.02); });
  at(2.75, R - 0.2, 0, () => { for (const x of [-0.24, 0.24]) m.box(M.bronze, x, -28.5, 0.05, 0.04, 41, 0.06, 0.006); for (let y = -48.8; y < -8.2; y += 0.3) m.cyl(M.steel, 0, y, 0.05, 0.014, 0.48, 6, 'x', 0.002); for (let y = -46.5; y < -8.5; y += 1.6) m.lathe(M.steelDark, 0, y, 0.1, [[0.36, -0.03], [0.375, -0.03], [0.375, 0.03], [0.36, 0.03]], 14, 0.003, true, -Math.PI / 2, Math.PI); for (const a of [-0.9, -0.3, 0.3, 0.9]) m.box(M.steelDark, Math.sin(a) * 0.37, -27.5, 0.1 + Math.cos(a) * 0.37, 0.03, 38, 0.012, 0.003); });
  [[-2.5, 0.13, M.steel], [-2.44, 0.09, M.copper], [-2.39, 0.07, M.enamel], [0.32, 0.16, M.steelDark], [0.4, 0.06, M.copper], [0.44, 0.06, M.rubber]].forEach(([a, r, q]) => at(a as number, R - 0.2, 0, () => { m.pipe(q as typeof M.steel, [[0, -50.4, 0], [0, -7.6, 0]], r as number, 0.1, 14); for (let y = -47.5; y < -8; y += 5) m.ring(M.gun, 0, y, 0, (r as number) - 0.005, (r as number) + 0.02, 0.07, 16); }));
  for (let y = -45; y < -5; y += 5) { c.launchText.wall(`${y}`, Math.sin(0) * 0, y + 1.0, Z0 - R + 0.04, 0, 0.55, '#d9b074', { weight: 700, track: 0.02 }); c.launchText.wall(`${y}`, 0, y + 1.0, Z0 + R - 0.04, Math.PI, 0.55, '#d9b074', { weight: 700, track: 0.02 }); }
}

export const PETALS = 12;
/** Street-level shutter: twelve petals hinged on the rim fold down along the shaft wall. Colliders turn with them. */
export class Shutter {
  open = 0; target = 0; mesh: THREE.InstancedMesh; private cols: RAPIER.Collider[] = []; private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(0, 0, 0, 'YXZ'); private p = new Vector3(); private one = new Vector3(1, 1, 1);
  constructor(c: Ctx) {
    const O = c.O, h = R - 0.12, tan = Math.tan(Math.PI / PETALS), pm = new Mesher(), g = 0.012;
    // petal in local space: hinge at the origin, tip toward -Z, top face at y = 0
    const tri = (r0: number, r1: number, off: number): number[][] => { const w0 = (h - r0) * tan - off, w1 = (h - r1) * tan - off; return [[-w0, r0], [w0, r0], [w1, r1], [-w1, r1]]; };
    const flat = (pts: number[][], d: number, y: number, mat: typeof M.gun, b = 0.012) => pm.add(extGeo(poly(pts), d, b), mat, 0, y, 0, -Math.PI / 2);
    flat(tri(0, h - 0.06, g), 0.09, -0.045, M.steelDark, 0.016); flat(tri(0.35, 2.5, 0.16), 0.03, 0.0, M.enamelDark); flat(tri(2.62, h - 0.9, 0.16), 0.03, 0.0, M.ceramicGrey); flat(tri(h - 0.8, h - 0.12, 0.03), 0.03, 0.0, M.bronze, 0.006); flat(tri(0.12, 0.26, 0.05), 0.03, 0.002, M.hazard, 0.004);
    for (const s of [-1, 1]) { const L = h / Math.cos(Math.PI / PETALS) - 0.5; pm.box(M.gun, s * (h * tan * 0.5 - 0.05), -0.15, -h / 2 + 0.05, 0.07, 0.16, L, 0.015, 0, s * (Math.PI / PETALS), 0); } for (let i = 0; i < 4; i++) { const z = 0.8 + i * 1.25; pm.box(M.steelDark, 0, -0.14, -z, 2 * ((h - z) * tan - 0.08), 0.13, 0.08, 0.014); } pm.box(glow(0xffb45e, 5, P.WARN), 0, -0.215, -0.8, 1.6, 0.012, 0.03, 0.003);
    for (const x of [-1.1, 1.1]) { pm.cyl(M.bronze, x, -0.06, 0.02, 0.075, 0.3, 20, 'x'); pm.pipe(M.chrome, [[x * 0.6, -0.2, -1.6], [x * 0.6, -0.36, -0.1]], 0.03, 0.1, 10); }
    this.mesh = pm.instanced(c.matOut, PETALS); c.surface.add(this.mesh);
    const v: number[] = []; for (const y of [0, -0.2]) for (const [x, r] of tri(0, h - 0.05, 0.01)) v.push(x, y, -r); const hull = new Float32Array(v);
    for (let i = 0; i < PETALS; i++) { const d = RAPIER.ColliderDesc.convexHull(hull)!; d.setCollisionGroups(G_STATIC).setFriction(0.8); const k = world.createCollider(d); tags.set(k.handle, 'metal'); this.cols.push(k); }
    // rim: kerb with a light line and a machined cap, inner hinge ring
    O.at(0, 0, Z0, 0, () => { O.lathe(M.concrete, 0, 0, 0, [[R + 0.02, -0.7], [R + 1.0, -0.7], [R + 1.0, 0.34], [R + 0.86, 0.46], [R + 0.02, 0.46]], 120, 0.03, true); O.lathe(M.ceramic, 0, 0, 0, [[R - 0.01, 0.4], [R + 0.8, 0.44], [R + 0.8, 0.5], [R - 0.01, 0.5]], 120, 0.02, true); O.ring(along(M.bronze, 1), 0, 0.42, 0, R + 0.8, R + 0.86, 0.05, 120); O.ring(glow(0xffb45e, 6, P.ACCENT), 0, 0.3, 0, R + 0.99, R + 1.015, 0.035, 120); O.ring(glow(0xffb45e, 6, P.WARN), 0, 0.2, 0, R - 0.02, R + 0.03, 0.05, 120); O.lathe(M.gun, 0, 0, 0, [[R - 0.06, -0.45], [R + 0.1, -0.5], [R + 0.1, 0.12], [R - 0.06, 0.08]], 120, 0.02, true); for (let i = 0; i < 36; i++) { const a = (i / 36) * TAU; O.bolt(M.bronze, Math.sin(a) * (R + 0.4), 0.51, Math.cos(a) * (R + 0.4), 0.03); } });
    for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU; O.at(Math.sin(a) * (R + 0.52), -0.1, Z0 + Math.cos(a) * (R + 0.52), a, () => O.solid(0, 0, 0, 2.05, 1.2, 1.0, 'concrete', false)); }
    c.outText.wall('KESTREL WORKS', 0, 0.12, Z0 + R + 1.012, 0, 0.13, '#e8dcc2');
    this.pose();
  }
  private pose() {
    for (let i = 0; i < PETALS; i++) {
      const a = (i / PETALS) * TAU, k = smooth(0, 1, clamp(this.open * 1.25 - (i % 2 ? 0.25 : 0))), r = R - 0.12; this.e.set(-k * 1.59, a, 0); this.q.setFromEuler(this.e); this.p.set(Math.sin(a) * r, -0.12, Z0 + Math.cos(a) * r);
      this.mesh.setMatrixAt(i, this.m.compose(this.p, this.q, this.one)); this.cols[i].setTranslation(this.p); this.cols[i].setRotation(this.q);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  /** Returns true while moving. */
  update(dt: number) { if (this.open === this.target) return false; if (this.open === 0 || this.open === 1) emit('sound', { name: 'platform', pos: new Vector3(0, 0, Z0) }); const d = this.target - this.open, s = dt / 3.2; this.open = Math.abs(d) <= s ? this.target : this.open + Math.sign(d) * s; this.pose(); return true; }
}

export function buildLaunch(c: Ctx) { corridor(c.L, c); bay(c.L, c); shaft(c.H, c); }
