// The main hall: basalt walls between bone-ceramic ribs, dial floor, ring luminaire, gantry, services, gallery and stair.
import * as THREE from 'three';
import { M, P, Mesher, along, extGeo, glow, hole, poly, type Mat } from './kit.ts';
import type { Ctx } from './ctx.ts';
import { hash } from '../../core/math.ts';

export const F = -60, C = -51;
const jit = (m: Mat, s: number): Mat => { const c = new THREE.Color(m.c), k = 0.86 + hash(s, 7) * 0.28; c.multiplyScalar(k); return { ...m, c: c.getHex() }; };

/** Recessed luminaire along local X with a bronze trim; registers baked light along its length. */
export function linear(m: Mesher, x: number, y: number, z: number, len: number, w: number, color = 0xffdcb0, e = 5, power = 40, n = 4, down = true) {
  m.box(M.gun, x, y + 0.045, z, len + 0.08, 0.09, w + 0.08, 0.01); m.box(glow(color, e), x, y - 0.004, z, len, 0.02, w, 0.006); if (down) for (let i = 0; i < n; i++) m.lamp(x + ((i + 0.5) / n - 0.5) * len, y - 0.1, z, 0, -1, 0, color, power / n);
}

/** One wall bay in a local frame: x along the wall, +z into the room, origin at floor level. */
export function wallBay(m: Mesher, w: number, h: number, kind: 'stone' | 'oak' | 'perf' | 'ceramic', seed: number, lights = true) {
  m.box(M.basaltDark, 0, h / 2, -0.2, w, h, 0.2, 0.01); m.box(M.gun, 0, 0.09, -0.02, w, 0.18, 0.1, 0.012); m.box(along(M.bronze, 0), 0, 0.195, -0.015, w, 0.02, 0.11, 0.004);
  const rows = [[0.23, 2.62], [2.66, 5.2], [5.24, h - 0.75]], half = w / 2;
  rows.forEach(([a, b], r) => {
    if (b - a < 0.4) return; const cy = (a + b) / 2, hh = b - a;
    if (kind === 'oak' && r === 0) { m.box(M.black, 0, cy, -0.09, w - 0.04, hh, 0.03, 0.004); const n = Math.floor((w - 0.08) / 0.125); for (let i = 0; i < n; i++) m.box(jit(along(M.oak, 1), seed * 91 + i), (i - (n - 1) / 2) * 0.125, cy, -0.035, 0.088, hh, 0.062, 0.007); }
    else if (kind === 'perf' && r === 1) { m.box(M.gun, 0, cy, -0.08, w - 0.03, hh, 0.05, 0.01); for (let i = 0; i < 3; i++) { const pw = (w - 0.12) / 3; m.box(M.perf, (i - 1) * pw, cy, -0.04, pw - 0.03, hh - 0.08, 0.03, 0.006); for (const sx of [-1, 1]) for (const sy of [-1, 1]) m.bolt(M.bronze, (i - 1) * pw + sx * (pw / 2 - 0.05), cy + sy * (hh / 2 - 0.08), -0.02, 0.012, 'z'); } }
    else { const n = kind === 'ceramic' ? 3 : r === 1 ? 1 : 2; for (let i = 0; i < n; i++) { const pw = w / n; m.box(jit(kind === 'ceramic' && r < 2 ? M.ceramicGrey : M.basalt, seed * 17 + r * 5 + i), (i + 0.5) * pw - half, cy, -0.05, pw - 0.03, hh, 0.12, 0.016); } }
  });
  m.box(M.gun, 0, h - 0.38, -0.03, w, 0.7, 0.14, 0.012); for (let i = 0; i < 9; i++) m.box(M.black, 0, h - 0.64 + i * 0.062, 0.045, w - 0.3, 0.03, 0.03, 0.006, 0.5);
  if (lights) for (const s of [-1, 1]) { // slots washing the stone beside each rib
    m.box(M.black, s * (half - 0.05), 4.4, 0.0, 0.1, 7.2, 0.05, 0.006); m.box(glow(0xffd2a0, 2.6), s * (half - 0.05), 4.4, 0.022, 0.028, 7.0, 0.02, 0.004); for (const y of [1.6, 4.4, 7]) m.lamp(s * (half - 0.05), y, 0.12, 0, 0, 1, 0xffcf98, 1.5);
  }
}
const at = (m: Mesher, side: 'n' | 's' | 'e' | 'w', u: number, fn: () => void) => side === 'n' ? m.at(u, F, -18, 0, fn) : side === 's' ? m.at(-u, F, 18, Math.PI, fn) : side === 'w' ? m.at(-18, F, -u, Math.PI / 2, fn) : m.at(18, F, u, -Math.PI / 2, fn);

/** Portal rib: a lightened bone-ceramic I-section that springs from the wall and crosses the ceiling. */
function rib(m: Mesher, z: number, inner: number) {
  const outer = 17.98, H = C - F, d = 0.44, R = 1.5, holes: THREE.Path[] = [];
  for (let y = 0.9; y < H - 2.6; y += 0.62) holes.push(hole(outer - 0.24, y, 0.11)); for (let x = outer - 2.8; x > inner + 0.6; x -= 0.62) holes.push(hole(x, H - 0.25, 0.11));
  for (const a of [0.35, 0.78, 1.21]) holes.push(hole(outer - 0.24 - 0.0 - (R + 0.2) * (1 - Math.cos(a)) , H - 0.25 - (R + 0.2) * (1 - Math.sin(a)), 0.13));
  const s = new THREE.Shape(); s.moveTo(outer, 0); s.lineTo(outer, H); s.lineTo(inner, H); s.lineTo(inner, H - d); s.lineTo(outer - d - R, H - d); s.absarc(outer - d - R, H - d - R, R, Math.PI / 2, 0, true); s.lineTo(outer - d, 0); s.closePath(); s.holes.push(...holes);
  const web = extGeo(s, 0.2, 0.018, 7);
  const e = new THREE.Shape(), k = 0.05; e.moveTo(outer - d, 0); e.lineTo(outer - d, H - d - R); e.absarc(outer - d - R, H - d - R, R, 0, Math.PI / 2, false); e.lineTo(inner, H - d); e.lineTo(inner, H - d - k); e.lineTo(outer - d - R, H - d - k); e.absarc(outer - d - R, H - d - R, R - k, Math.PI / 2, 0, true); e.lineTo(outer - d - k, 0); e.closePath();
  const fl = extGeo(e, 0.34, 0.01, 7);
  for (const sx of [1, -1]) {
    const ry = sx > 0 ? 0 : Math.PI; m.add(web, M.ceramic, 0, F, z, 0, ry); m.add(fl, along(M.bronze, 1), 0, F, z, 0, ry); m.box(M.gun, sx * (outer - 0.26), F + 0.16, z, 0.62, 0.32, 0.42, 0.02); for (const dz of [-0.13, 0.13]) m.bolt(M.bronze, sx * (outer - 0.54), F + 0.33, z + dz, 0.022);
    if (inner < 1) m.box(M.bronze, 0, C - 0.27, z, 0.5, 0.46, 0.24, 0.02); m.solid(sx * 17.76, F + 4, z, 0.5, 8, 0.36, 'metal', false);
  }
}

function ceiling(m: Mesher) {
  m.solid(0, C + 0.75, 0, 37, 1.5, 37, 'concrete'); const Z = [-18, -16.5, -11.5, -6.5, -1.5, 1.5, 6.5, 11.5, 16.5, 18];
  for (let k = 0; k + 1 < Z.length; k++) {
    const a = Z[k], b = Z[k + 1], zc = (a + b) / 2, w = b - a - 0.22; if (w < 2) { m.box(M.gun, 0, C + 0.03, zc, 35.8, 0.1, w, 0.01); if (Math.abs(zc) > 2) continue; }
    if (Math.abs(zc) < 5.5) { // the ring luminaire interrupts these bays
      const r = 5.32, x0 = Math.sqrt(Math.max(0, r * r - Math.min(a * a, b * b))); for (const s of [-1, 1]) { const len = 17.6 - x0; for (let i = 0; i < 4; i++) m.box(jit(M.ceramicGrey, k * 9 + i), s * (x0 + ((i + 0.5) * len) / 4), C + 0.05, zc, len / 4 - 0.03, 0.12, w, 0.014); } continue;
    }
    for (let i = 0; i < 8; i++) for (const s of [-1, 1]) m.box(i % 3 === 1 ? M.perf : jit(M.ceramicGrey, k * 31 + i), (i - 3.5) * 4.45, C + 0.05, zc + s * (w / 4 + 0.12), 4.42, 0.12, w / 2 - 0.27, 0.014);
    linear(m, 0, C - 0.02, zc, 33, 0.24, 0xfff0d8, 6, 90, 9);
  }
  m.ext(M.gun, poly([[-18.1, -18.1], [18.1, -18.1], [18.1, 18.1], [-18.1, 18.1]], [hole(0, 0, 4.95)]), 0.06, 0, C + 0.16, 0, Math.PI / 2, 0, 0, 0.004, 48); m.ext(M.ceramicGrey, poly([[-5.0, -6.36], [5.0, -6.36], [5.0, 6.36], [-5.0, 6.36]], [hole(0, 0, 5.36)]), 0.06, 0, C + 0.06, 0, Math.PI / 2, 0, 0, 0.006, 48);
  // ring luminaire: recess, fins like a balance wheel, soft disc in the middle
  m.lathe(M.ceramic, 0, C, 0, [[4.86, 0.9], [4.86, -0.36], [5.0, -0.46], [5.26, -0.46], [5.42, -0.3], [5.42, 0.2]], 96, 0.02); m.ring(M.bronzeLathe, 0, C - 0.47, 0, 5.02, 5.24, 0.03, 96); m.lathe(M.gun, 0, C, 0, [[4.9, 0.86], [0, 0.86]], 64, 0);
  m.ring(glow(0xfff0dc, 7), 0, C + 0.3, 0, 4.42, 4.8, 0.03, 96); m.ring(M.bronze, 0, C + 0.29, 0, 4.34, 4.42, 0.12, 96); m.ring(M.bronzeLathe, 0, C + 0.05, 0, 1.76, 1.9, 0.34, 64); m.cyl(glow(0xfff4e4, 5.5), 0, C + 0.0, 0, 1.74, 0.04, 64); m.ring(M.gun, 0, C - 0.03, 0, 0.5, 0.56, 0.03, 48); m.ring(M.gun, 0, C - 0.03, 0, 1.1, 1.15, 0.03, 48);
  const fin = poly([[1.85, -0.14], [4.4, -0.04], [4.4, 0.22], [1.85, 0.16]], [hole(2.4, 0.02, 0.07), hole(2.85, 0.03, 0.065), hole(3.25, 0.05, 0.06), hole(3.6, 0.07, 0.05)]), g = extGeo(fin, 0.05, 0.01, 6);
  for (let i = 0; i < 24; i++) m.add(g, i % 4 ? M.steelDark : M.bronze, 0, C + 0.12, 0, 0, (i / 24) * Math.PI * 2, 0);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; m.lamp(Math.sin(a) * 4.6, C - 0.6, Math.cos(a) * 4.6, 0, -1, 0, 0xffecd2, 13); m.lamp(Math.sin(a) * 1.1, C - 0.6, Math.cos(a) * 1.1, 0, -1, 0, 0xfff2e2, 8); }
}

/** Overhead gantry around the platform: carries the two inverted arms and the photographic lights. */
function gantry(m: Mesher) {
  const y = -55.2;
  m.lathe(M.ceramic, 0, y, 0, [[2.98, -0.15], [3.42, -0.15], [3.48, -0.05], [3.48, 0.12], [3.36, 0.2], [3.04, 0.2], [2.98, 0.12]], 96, 0.015, true); m.ring(M.bronzeLathe, 0, y - 0.165, 0, 3.1, 3.3, 0.03, 96); m.ring(glow(0xffe0b8, 5, P.STAGE), 0, y - 0.155, 0, 3.02, 3.05, 0.02, 96); m.ring(M.steelDark, 0, y + 0.03, 0, 3.475, 3.5, 0.08, 96);
  for (let i = 0; i < 48; i++) { const a = (i / 48) * Math.PI * 2; m.bolt(M.steel, Math.sin(a) * 3.2, y + 0.205, Math.cos(a) * 3.2, 0.018); }
  for (let i = 0; i < 6; i++) { const a = ((i + 0.5) / 6) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a); m.pipe(M.steel, [[s * 3.2, y + 0.2, c * 3.2], [s * 4.95, C - 0.35, c * 4.95]], 0.038, 0.1, 10); m.sph(M.bronze, s * 3.2, y + 0.22, c * 3.2, 0.075, 16); m.sph(M.bronze, s * 4.95, C - 0.42, c * 4.95, 0.075, 16); m.pipe(M.black, [[s * 3.3, y + 0.2, c * 3.3], [s * 3.6, y + 1.2, c * 3.6], [s * 5.05, C - 0.4, c * 5.05]], 0.016, 0.5, 6); }
  for (const s of [-1, 1]) { // radial beams for the trolleys of the inverted arms (along Z)
    for (const dx of [-0.17, 0.17]) { m.box(along(M.steel, 2), dx, y + 0.06, s * 2.2, 0.07, 0.16, 2.0, 0.01); m.box(along(M.chrome, 2), dx, y - 0.035, s * 2.2, 0.03, 0.03, 1.9, 0.006); }
    m.box(M.gun, 0, y + 0.06, s * 1.24, 0.5, 0.2, 0.12, 0.02); m.box(M.gun, 0, y + 0.17, s * 2.2, 0.24, 0.05, 1.8, 0.01); for (let i = 0; i < 9; i++) m.box(M.black, 0, y + 0.205, s * (1.45 + i * 0.19), 0.2, 0.03, 0.12, 0.01);
  }
  m.lathe(M.gun, 0, y + 0.06, 0, [[1.06, -0.09], [1.26, -0.09], [1.26, 0.09], [1.06, 0.09]], 64, 0.02, true); m.ring(glow(0xffe0b8, 5, P.STAGE), 0, y - 0.04, 0, 1.12, 1.2, 0.02, 64);
}
/** Soft boxes at the engine's light positions so highlights have a visible source. */
export function softbox(m: Mesher, p: THREE.Vector3, look: THREE.Vector3, w: number, h: number, color: number, e: number) {
  const o = new THREE.Object3D(); o.position.copy(p); o.lookAt(look); o.updateMatrix(); const keep = m.m.clone(); m.m.multiply(o.matrix);
  m.box(M.gun, 0, 0, -0.09, w + 0.1, h + 0.1, 0.12, 0.03); m.box(M.black, 0, 0, -0.02, w + 0.1, h + 0.1, 0.05, 0.012); m.box(glow(color, e), 0, 0, 0.0, w, h, 0.03, 0.01); if (w > 0.5) { const nx = Math.round(w / 0.11), ny = Math.round(h / 0.11); for (let i = 0; i <= nx; i++) m.box(M.black, (i / nx - 0.5) * w, 0, 0.045, 0.006, h, 0.06, 0.001); for (let i = 0; i <= ny; i++) m.box(M.black, 0, (i / ny - 0.5) * h, 0.045, w, 0.006, 0.06, 0.001); m.box(along(M.bronze, 0), 0, h / 2 + 0.05, 0.03, w + 0.12, 0.012, 0.1, 0.003); m.box(along(M.bronze, 0), 0, -h / 2 - 0.05, 0.03, w + 0.12, 0.012, 0.1, 0.003); } m.box(M.bronze, 0, 0, -0.19, 0.24, 0.16, 0.12, 0.02); for (let i = -2; i <= 2; i++) m.box(M.gun, i * w * 0.18, 0, -0.17, 0.02, h * 0.8, 0.06, 0.006);
  const back = new THREE.Vector3(0, 0, -0.22).applyMatrix4(o.matrix); m.m.copy(keep); m.pipe(M.steelDark, [[back.x, back.y, back.z], [back.x, C, back.z]], 0.024, 0.1, 10); m.sph(M.bronze, back.x, back.y, back.z, 0.05, 12);
}

function floor(m: Mesher, near: Mesher) {
  const s = poly([[-18.1, -18.1], [18.1, -18.1], [18.1, 18.1], [-18.1, 18.1]], [hole(0, 0, 2.48)]), g = new THREE.ShapeGeometry(s, 96), p = g.attributes.position, n = p.count, pp: number[] = [], nn: number[] = [];
  for (let i = 0; i < n; i++) { pp.push(p.getX(i), 0, -p.getY(i)); nn.push(0, 1, 0); } m.add({ p: pp, n: nn, i: Array.from(g.index!.array) }, M.floor, 0, F, 0);
  m.solid(0, F - 0.5, 0, 38, 1, 38, 'concrete');
  near.lathe(M.latheDark, 0, F, 0, [[2.5, -0.06], [2.5, 0.004], [2.44, 0.01], [2.24, 0.01], [2.24, -0.004], [2.2, -0.004], [2.2, 0.01], [1.98, 0.01], [1.95, 0], [1.95, -1.2]], 128, 0.004); near.ring(glow(0xffc88a, 4, P.STAGE), 0, F - 0.002, 0, 2.205, 2.235, 0.008, 128);
  for (let i = 0; i < 36; i++) { const a = ((i + 0.5) / 36) * Math.PI * 2; near.bolt(M.bronze, Math.sin(a) * 2.37, F + 0.006, Math.cos(a) * 2.37, 0.013); } near.cyl(M.gun, 0, F - 1.15, 0, 1.95, 0.1, 48);
}

/** Observation gallery along the south and east walls with a straight stair. */
function gallery({ A, B, G }: Ctx) {
  const y = -56, z0 = 14.6, x1 = 14.6, x0 = -6; void B;
  const deck = (a: number, b: number, c: number, d: number) => { A.solid((a + c) / 2, y - 0.16, (b + d) / 2, c - a, 0.32, d - b, 'metal'); };
  deck(x0, z0, 18, 18); deck(x1, 3, 18, z0);
  // oak decking boards, soffit, fascia
  for (let i = 0; i < 24; i++) A.box(jit(along(M.oak, 0), i + 300), (x0 + 18) / 2, y - 0.015, z0 + 0.1 + i * 0.1417, 18 - x0, 0.03, 0.135, 0.003);
  for (let i = 0; i < 24; i++) A.box(jit(along(M.oak, 2), i + 400), x1 + 0.1 + i * 0.1417, y - 0.015, (3 + z0) / 2, 0.135, 0.03, z0 - 3, 0.003);
  A.bb(M.gun, x0, y - 0.26, z0 + 0.02, 18, y - 0.032, 18, 0.01); A.bb(M.gun, x1 + 0.02, y - 0.26, 3, 18, y - 0.032, z0 + 0.02, 0.01); for (let i = 0; i < 12; i++) A.bb(M.ceramicGrey, x0 + i * 2 + 0.015, y - 0.31, z0 + 0.06, x0 + i * 2 + 1.985, y - 0.26, 17.9, 0.01); for (let i = 0; i < 6; i++) A.bb(M.ceramicGrey, x1 + 0.06, y - 0.31, 3.05 + i * 1.92, 17.9, y - 0.26, 3.05 + i * 1.92 + 1.89, 0.01);
  const fas = (len: number) => { A.box(M.ceramic, 0, -0.15, 0, len, 0.3, 0.09, 0.02); A.box(along(M.bronze, 0), 0, -0.31, 0, len, 0.025, 0.12, 0.005); A.box(along(M.bronze, 0), 0, 0.012, 0, len, 0.025, 0.12, 0.005); };
  A.at((x0 + x1) / 2, y, z0, 0, () => fas(x1 - x0)); A.at(x1, y, (3 + z0) / 2, Math.PI / 2, () => fas(z0 - 3)); A.at((x1 + 18) / 2, y, 3, 0, () => fas(18 - x1));
  for (let x = x0 + 2; x < 17; x += 4) linear(A, x, y - 0.32, 16.3, 2.6, 0.09, 0xffcf96, 5, 13, 2); for (const z of [4.8, 8.4, 12]) A.at(16.1, y - 0.32, z, Math.PI / 2, () => linear(A, 0, 0, 0, 2.6, 0.09, 0xffcf96, 5, 13, 2));
  // columns: slender turned steel with bronze capitals
  const col = (x: number, z: number) => { A.lathe(M.ceramicGrey, x, F, z, [[0, 0], [0.15, 0], [0.15, 0.05], [0.075, 0.12], [0.06, 1.9], [0.075, 3.5], [0.16, 3.68], [0, 3.68]], 24, 0.008); A.ring(M.bronzeLathe, x, F + 0.16, z, 0.05, 0.085, 0.03, 24); A.ring(M.bronzeLathe, x, F + 3.46, z, 0.05, 0.09, 0.03, 24); A.post(x, F + 1.85, z, 0.09, 3.7); };
  for (const x of [x0 + 0.15, 0.9, 7.8]) col(x, z0 + 0.12); col(x1 + 0.12, z0 + 0.12); col(x1 + 0.12, 8.8); col(x1 + 0.12, 3.12);
  // railing: bronze posts, glass infill, oak rail
  const rail = (len: number, n: number) => { const s = len / n; for (let i = 0; i <= n; i++) { const x = i * s - len / 2; A.box(along(M.bronze, 1), x, 0.52, 0, 0.022, 1.0, 0.06, 0.005); A.box(M.bronze, x, 0.03, 0, 0.07, 0.03, 0.1, 0.006); if (i < n) G.box(M.white, x + s / 2, 0.5, 0, s - 0.06, 0.82, 0.012, 0.003); } A.box(along(M.oak, 0), 0, 1.05, 0, len + 0.04, 0.05, 0.085, 0.018); A.box(along(M.bronze, 0), 0, 1.015, 0, len, 0.02, 0.03, 0.004); A.solid(0, 0.55, 0, len, 1.1, 0.08, 'metal', false); };
  A.at((x0 + x1) / 2, y, z0 + 0.06, 0, () => { G.at((x0 + x1) / 2, y, z0 + 0.06, 0, () => rail(x1 - x0, 16)); }); A.at(x1 + 0.06, y, (3 + z0) / 2, Math.PI / 2, () => { G.at(x1 + 0.06, y, (3 + z0) / 2, Math.PI / 2, () => rail(z0 - 3, 9)); }); A.at((x1 + 18) / 2, y, 3.06, 0, () => { G.at((x1 + 18) / 2, y, 3.06, 0, () => rail(18 - x1, 3)); });
  // stair: 22 risers, rises east along the south wall from x = -12.2 to the deck
  const N = 22, rise = 4 / N, run = 0.285, sx = x0 - N * run, zs = 16.6, w = 1.7;
  for (let i = 0; i < N; i++) { const x = sx + (i + 0.5) * run, yy = F + (i + 1) * rise; if (i < N - 1) { A.box(jit(along(M.oak, 2), 500 + i), x + 0.01, yy - 0.025, zs, run + 0.03, 0.05, w, 0.008); A.box(M.bronze, x - run / 2, yy - 0.012, zs, 0.02, 0.028, w, 0.004); A.box(glow(0xffcf96, 2.4), x - run / 2 + 0.035, yy - 0.056, zs, 0.012, 0.01, w - 0.2, 0.002); } A.solid(x, yy - 0.3, zs, run, 0.6, w, 'wood', i % 3 === 0); }
  for (const s of [-1, 1]) {
    const L = Math.hypot(N * run, 4), a = Math.atan2(4, N * run); A.box(M.ceramic, sx + (N * run) / 2, F + 2 - 0.12, zs + s * (w / 2 + 0.03), L, 0.32, 0.05, 0.012, 0, 0, a); A.box(along(M.bronze, 0), sx + (N * run) / 2, F + 2 + 0.05, zs + s * (w / 2 + 0.03), L, 0.02, 0.07, 0.004, 0, 0, a);
    for (let i = 0; i <= 8; i++) { const x = sx + 0.15 + (i / 8) * (N * run - 0.3), yy = F + ((x - sx) / (N * run)) * 4; A.box(along(M.bronze, 1), x, yy + 0.55, zs + s * (w / 2 + 0.03), 0.02, 1.0, 0.045, 0.005); }
    for (const h of [0.3, 0.5, 0.7]) A.pipe(M.steel, [[sx + 0.15, F + h + 0.1, zs + s * (w / 2 + 0.03)], [x0 - 0.15, F + 4 + h - 0.1, zs + s * (w / 2 + 0.03)]], 0.005, 0.1, 6);
    A.box(along(M.oak, 0), sx + (N * run) / 2, F + 2 + 1.06, zs + s * (w / 2 + 0.03), L, 0.05, 0.075, 0.018, 0, 0, a);
    for (let i = 0; i < 6; i++) A.solid(sx + ((i + 0.5) / 6) * N * run, F + ((i + 0.5) / 6) * 4 + 0.6, zs + s * (w / 2 + 0.03), (N * run) / 6 + 0.1, 1.9, 0.06, 'metal', false);
  }
  A.at(x0 + 0.06, y, 15.17, Math.PI / 2, () => { G.at(x0 + 0.06, y, 15.17, Math.PI / 2, () => rail(1.1, 1)); });
}

function services(m: Mesher) {
  for (const s of [-1, 1]) {
    const x = s * 15.2, y = C - 0.92; m.cyl(M.steel, x, y, 0, 0.3, 35.6, 28, 'z', 0.01); for (let z = -17; z <= 17; z += 2.5) { m.ring(M.steelDark, x, y, z, 0.29, 0.335, 0.05, 28, 'z'); if (Math.abs((z + 17) % 5) < 0.1) { m.box(M.gun, x, y + 0.02, z + 0.4, 0.04, 0.7, 0.05, 0.006); for (const dx of [-0.36, 0.36]) m.box(M.gun, x + dx, y + 0.45, z + 0.4, 0.025, 0.95, 0.03, 0.004); m.box(M.gun, x, y - 0.34, z + 0.4, 0.78, 0.03, 0.05, 0.004); } }
    for (const z of [-9, -4, 1, 6]) m.lathe(M.steelDark, x, y - 0.28, z, [[0.12, 0], [0.14, -0.16], [0.26, -0.24], [0.25, -0.25], [0.12, -0.17]], 24, 0.004);
    const tx = s * 12.6, ty = C - 0.72; for (const dx of [-0.24, 0.24]) m.box(along(M.steel, 2), tx + dx, ty, 0, 0.02, 0.09, 35.6, 0.004); for (let z = -17.6; z < 17.7; z += 0.44) m.box(M.steelDark, tx, ty - 0.03, z, 0.48, 0.02, 0.04, 0.003); for (let z = -15; z < 16; z += 5) for (const dx of [-0.26, 0.26]) m.box(M.gun, tx + dx, ty + 0.36, z, 0.02, 0.66, 0.03, 0.004);
    const cc = [M.rubber, M.rubber, M.enamel, M.rubber, M.copper, M.rubber, M.leather]; for (let i = 0; i < 7; i++) m.pipe(cc[i], Array.from({ length: 19 }, (_, k) => [tx - 0.18 + i * 0.058 + (hash(i, k) - 0.5) * 0.03, ty + 0.005 + hash(i, k, 3) * 0.014, -17.7 + k * 1.966]), 0.02 - (i % 3) * 0.004, 0.4, 6);
    for (let i = 0; i < 3; i++) { const px = s * (16.4 + i * 0.13); m.pipe([M.copper, M.enamel, M.steelDark][i], [[px, y + 0.35, -17.7], [px, y + 0.35, 17.7]], 0.035 - i * 0.005, 0.1, 10); }
  }
}

/** Static part of the skeleton regulator clock over the blast doors (its wheels and hands move, see lab.ts). */
export const CLOCK = new THREE.Vector3(0, -53.35, -17.72);
function clock(m: Mesher) {
  const { x, y, z } = CLOCK, R = 1.62;
  m.ring(M.basalt, x, y, z - 0.16, 0.0001, R + 0.14, 0.1, 72, 'z', 0.02); m.ring(M.bronzeLathe, x, y, z, R - 0.02, R + 0.1, 0.16, 96, 'z', 0.015); m.ring(M.ceramic, x, y, z + 0.0, R - 0.36, R - 0.03, 0.05, 96, 'z', 0.006); m.ring(glow(0xffdcae, 3), x, y, z - 0.09, R - 0.4, R - 0.37, 0.02, 96, 'z');
  for (let i = 0; i < 60; i++) { const a = (i / 60) * Math.PI * 2, h = i % 5 === 0, r = R - (h ? 0.17 : 0.09); m.box(h ? M.bronze : M.black, x + Math.sin(a) * r, y + Math.cos(a) * r, z + 0.032, h ? 0.03 : 0.012, h ? 0.24 : 0.07, 0.02, 0.003, 0, 0, -a); }
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + 0.5; m.box(M.steelDark, x + Math.sin(a) * 0.62, y + Math.cos(a) * 0.62, z - 0.05, 0.11, 1.26, 0.04, 0.01, 0, 0, -a); m.sph(M.red, x + Math.sin(a) * 0.95, y + Math.cos(a) * 0.95, z - 0.02, 0.03, 12); }
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; m.lamp(x + Math.sin(a) * 1.7, y + Math.cos(a) * 1.7, z + 0.2, 0, 0, 1, 0xffdcae, 0.5); }
}

export function buildHall(c: Ctx) {
  const { A, B, D } = c;
  // enclosing blockers
  A.solid(-19, F + 5, 0, 2, 12, 40, 'concrete'); A.solid(0, F + 5, 19, 40, 12, 2, 'concrete'); A.solid(-11.6, F + 5, -18.85, 16.8, 12, 1.7, 'concrete'); A.solid(11.6, F + 5, -18.85, 16.8, 12, 1.7, 'concrete'); A.solid(0, F + 7.3, -18.85, 6.4, 5.8, 1.7, 'concrete');
  A.solid(18.9, F + 5, 7.65, 1.8, 12, 20.7, 'concrete'); A.solid(18.9, F + 5, -11.65, 1.8, 12, 12.7, 'concrete'); A.solid(18.9, F + 7.4, -4, 1.8, 9.4 - 0.4, 2.6, 'concrete');
  // dark lining behind every wall so no joint is open
  A.bb(M.basaltDark, -18.42, F - 0.1, -18.5, -18.31, C + 0.4, 18.5, 0.004); A.bb(M.basaltDark, -18.5, F - 0.1, 18.31, 18.5, C + 0.4, 18.42, 0.004); for (const [z0, z1, y0] of [[-18.5, -5.35, 0], [-2.65, 18.5, 0], [-5.35, -2.65, 3]]) A.bb(M.basaltDark, 18.31, F - 0.1 + y0, z0, 18.42, C + 0.4, z1, 0.004); for (const [x0, x1, y0] of [[-18.5, -3.3, 0], [3.3, 18.5, 0], [-3.3, 3.3, 4.6]]) A.bb(M.basaltDark, x0, F - 0.1 + y0, -18.42, x1, C + 0.4, -18.31, 0.004);
  A.bb(M.basaltDark, -18.42, F - 0.2, -18, 18.42, F - 0.06, 18.42, 0.004);
  floor(D, B); ceiling(A); gantry(B); services(A); clock(A);
  for (const z of [-16.5, -11.5, -6.5, 6.5, 11.5, 16.5]) rib(A, z, 0.01); for (const z of [-1.5, 1.5]) rib(A, z, 5.2);
  const kinds: ('stone' | 'oak' | 'perf' | 'ceramic')[] = ['stone', 'perf', 'oak', 'stone'];
  [-14, -9, 9, 14].forEach((z, i) => { at(A, 'w', -z, () => wallBay(A, 4.62, 9, kinds[(i + 1) % 4], 10 + i)); at(A, 'e', z, () => wallBay(A, 4.62, 9, z > 0 ? 'oak' : kinds[i % 4], 20 + i)); });
  for (const z of [-4, 4]) { at(A, 'w', -z, () => wallBay(A, 4.62, 9, 'perf', 30 + z)); if (z > 0) at(A, 'e', z, () => wallBay(A, 4.62, 9, 'oak', 40)); }
  at(A, 'w', 0, () => wallBay(A, 2.62, 9, 'stone', 50)); at(A, 'e', 0, () => wallBay(A, 2.62, 9, 'stone', 51)); for (const z of [-17.3, 17.3]) { at(A, 'w', -z, () => wallBay(A, 1.3, 9, 'stone', 52, false)); at(A, 'e', z, () => wallBay(A, 1.3, 9, 'stone', 53, false)); }
  // north and south walls: flat pilasters
  const pil = (side: 'n' | 's', x: number) => at(A, side, x, () => { A.box(M.ceramic, 0, 4.4, 0.06, 0.42, 8.8, 0.26, 0.03); A.box(along(M.bronze, 1), 0, 4.4, 0.2, 0.05, 8.6, 0.03, 0.006); A.box(M.gun, 0, 0.16, 0.08, 0.5, 0.32, 0.34, 0.02); A.solid(0, 4, 0.05, 0.42, 8, 0.28, 'metal', false); });
  for (const x of [-15.6, -10.6, -5.6, 5.6, 10.6, 15.6]) { pil('n', x); pil('s', x); } pil('s', 0); for (const x of [-4.68, 4.68]) at(A, 'n', x, () => wallBay(A, 1.42, 9, 'stone', 95 + x, false));
  [-13.1, -8.1, 8.1, 13.1].forEach((x, i) => { at(A, 'n', x, () => wallBay(A, 4.54, 9, (['ceramic', 'stone', 'stone', 'ceramic'] as const)[i], 60 + i)); at(A, 's', x, () => wallBay(A, 4.54, 9, 'oak', 70 + i)); }); at(A, 's', -2.8, () => wallBay(A, 5.1, 9, 'oak', 80)); at(A, 's', 2.8, () => wallBay(A, 5.1, 9, 'oak', 81));
  for (const x of [-16.9, 16.9]) { at(A, 'n', x, () => wallBay(A, 2.1, 9, 'stone', 90, false)); at(A, 's', x, () => wallBay(A, 2.1, 9, 'stone', 91, false)); }
  // lift surround on the east wall
  at(A, 'e', -4, () => {
    A.box(M.basaltDark, 0, 5.95, -0.2, 4.62, 6.1, 0.2, 0.01); for (const s of [-1, 1]) A.box(M.basalt, s * 1.86, 4.1, -0.05, 0.92, 7.7, 0.12, 0.016); A.box(M.basalt, 0, 5.7, -0.05, 2.76, 4.5, 0.12, 0.016); A.box(M.gun, 0, 8.6, -0.03, 4.62, 0.7, 0.14, 0.012);
    for (const s of [-1, 1]) { A.box(M.ceramic, s * 1.36, 1.55, 0.05, 0.16, 3.1, 0.2, 0.03); A.box(along(M.bronze, 1), s * 1.265, 1.4, 0.03, 0.04, 2.8, 0.2, 0.006); } A.box(M.ceramic, 0, 3.02, 0.05, 2.88, 0.2, 0.2, 0.03); A.box(along(M.bronze, 0), 0, 2.86, 0.03, 2.56, 0.05, 0.2, 0.006); linear(A, 0, 2.83, 0.0, 2.2, 0.07, 0xffcf96, 6, 6, 2);
  });
  // blast door surround
  for (const s of [-1, 1]) { A.box(M.ceramic, s * 3.62, F + 2.55, -17.9, 0.7, 5.1, 0.5, 0.05); A.box(M.hazard, s * 3.3, F + 2.2, -17.86, 0.12, 4.4, 0.42, 0.01); A.box(glow(0xffb45e, 4, P.ACCENT), s * 3.62, F + 2.5, -17.636, 0.05, 3.6, 0.02, 0.006); for (let y = 0.4; y < 4.8; y += 0.55) A.bolt(M.bronze, s * 3.86, F + y, -17.645, 0.024, 'z'); A.lamp(s * 3.6, F + 2.5, -17.4, 0, 0, 1, 0xffb45e, 2); A.solid(s * 3.62, F + 2.5, -17.95, 0.7, 5, 0.6, 'metal', false); }
  A.box(M.ceramic, 0, F + 4.76, -17.9, 7.94, 0.7, 0.5, 0.05); A.box(along(M.bronze, 0), 0, F + 4.42, -17.86, 6.5, 0.05, 0.44, 0.008); A.box(M.basaltDark, 0, F + 7, -18.1, 11, 4.2, 0.1, 0.01); for (const s of [-1, 1]) A.box(M.basalt, s * 3.65, F + 7, -18.0, 3.4, 4, 0.1, 0.016); A.box(M.basalt, 0, F + 7, -18.02, 3.84, 4, 0.1, 0.016);
  gallery(c);
}
