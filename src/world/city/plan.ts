// Meridian: the complete deterministic layout. Pure data plus analytic queries; no three.js, no physics.
import { clamp, hash, lerp, rng, smooth } from '../../core/math.ts';
import { WORLD, type Landmark } from '../../core/state.ts';
import { Vector3 } from 'three';

export const HALF = WORLD.half, ROAD_Y = -0.15, BED = -14;
/** Centre lines of north-south (x) and east-west (z) arterials. */
export const AX = [-3620, -3120, -2640, -2190, -1790, -1420, -1070, -740, -420, -81, 81, 400, 720, 1060, 1460, 1880, 2330, 2800, 3260, 3700];
export const AZ = [-3680, -3200, -2740, -2300, -1890, -1500, -1150, -820, -480, -125, 37, 400, 1000, 1360, 1760, 2220, 2680, 3130, 3600];
export const ART_W = 22, LOC_W = 12;

/** Facade styles understood by the facade shader. */
export const ST = { glass: 0, fins: 1, grid: 2, brick: 3, stone: 4, ribbon: 5, resi: 6, shop: 7, metal: 8, house: 9, plain: 10, park: 11, roof: 20, tile: 21, heli: 22, green: 23, seam: 24 } as const;
/** Ground kinds understood by the ground shader. */
export const G = { local: 0, art: 1, junction: 2, block: 3, yard: 4, park: 5, lot: 6, field: 7, runway: 8, apron: 9, river: 10, kerb: 11, dirt: 12, plaza: 13, deck: 14, wall: 15, drive: 16, tunnel: 17 } as const;
export const ROOF = { flat: 0, gableX: 1, gableZ: 2, shed: 3, none: 4 } as const;

/** Vertical prism with a convex footprint. The unit of buildings, collision, height queries and the map. */
export interface Prism {
  p: number[]; cx: number; cz: number; r: number; y0: number; y1: number; top: number; // top = footprint scale at y1
  st: number; gl: number; col: number; fh: number; bw: number; sd: number; shop: number; para: number; roof: number; rh: number; rc: number; det: boolean; solid: boolean;
}
export type BlockType = 'tower' | 'office' | 'comm' | 'resi' | 'brick' | 'house' | 'ind' | 'park' | 'plaza' | 'site' | 'square';
export interface Rect { x0: number; z0: number; x1: number; z1: number }
export interface Block extends Rect { id: number; type: BlockType; d: number; sd: number; prisms: Prism[]; drives: Rect[]; name?: string; pond?: { x: number; z: number; rx: number; rz: number } }
export interface Edge { id: number; ns: boolean; c: number; a: number; b: number; w: number; na: number; nb: number; prof: 0 | 1 | 2; art: boolean; cross: number }
export interface Node extends Rect { id: number; edges: number[]; sig: boolean; sd: number }
interface Cut { a: number; b: number; node: number }
interface Road { ns: boolean; c: number; a: number; b: number; w: number; art: boolean; prof: 0 | 1 | 2; cuts: Cut[]; ca: Cut | null; cb: Cut | null; na: number; nb: number }
export interface Bridge { x: number; kind: 'cable' | 'arch' | 'truss' | 'girder'; name: string }
export interface Crane { x: number; z: number; h: number; jib: number; sd: number }

export const RIDGE = { x0: 1477, z0: -1483, nx: 70, nz: 103, dx: 12, dz: 13, zt: -820, h: 118 };
export const AIR = { x0: -3609, x1: -1801, z0: 1771, z1: 3119, rwZ: 2790, rw0: -3560, rw1: -1850, twZ: 2620 };
export const BRIDGES: Bridge[] = [
  { x: -1790, kind: 'truss', name: 'Tannery Bridge' }, { x: -740, kind: 'arch', name: 'Corrin Arch' }, { x: 81, kind: 'cable', name: 'Lantern Bridge' },
  { x: 1060, kind: 'arch', name: 'Two Rivers Arch' }, { x: 2330, kind: 'girder', name: 'Fennmoor Viaduct' },
];
const RZ0 = 411, RZ1 = 989; // land limits of the river corridor

// ---------------------------------------------------------------- river, ridge, bridges
export const riverZ = (x: number) => 700 + 70 * Math.sin(x / 820 + 0.6) + 36 * Math.sin(x / 310 + 2);
export const riverHW = (x: number) => 90 + 8 * Math.sin(x / 500);
export const deckY = (z: number) => ROAD_Y + 13.2 * smooth(RZ0 + 8, RZ0 + 150, z) * (1 - smooth(RZ1 - 150, RZ1 - 8, z));

const vn = (x: number, z: number, s = 0) => { const i = Math.floor(x), j = Math.floor(z), f = smooth(0, 1, x - i), g = smooth(0, 1, z - j); return lerp(lerp(hash(i, j, s), hash(i + 1, j, s), f), lerp(hash(i, j + 1, s), hash(i + 1, j + 1, s), f), g); };
export const fbm = (x: number, z: number, o = 4, s = 0) => { let a = 0.5, v = 0; for (let i = 0; i < o; i++) { v += a * vn(x, z, s + i); x = x * 2.03 + 7.1; z = z * 2.03 + 3.7; a *= 0.5; } return v; };

const RX1 = RIDGE.x0 + RIDGE.nx * RIDGE.dx, RZE = RIDGE.z0 + RIDGE.nz * RIDGE.dz;
const ridgeF = (x: number, z: number) => {
  const sx = smooth(RIDGE.x0, RIDGE.x0 + 270, x) * smooth(RX1, RX1 - 250, x), sz = smooth(RIDGE.z0, RIDGE.z0 + 330, z) * smooth(RZE, RZE - 360, z);
  const h = RIDGE.h * sx * sz * (0.62 + 0.62 * fbm(x / 210, z / 210, 4, 91)) + sx * sz * 7 * (fbm(x / 37, z / 37, 3, 17) - 0.5);
  const lk = smooth(46, 20, Math.hypot(x - LOOKOUT.x, z - LOOKOUT.z)); return Math.max(0, lerp(h, LOOKOUT.y, lk));
};
export const LOOKOUT = { x: 1909, z: -560, y: 86 };
/** Regular grid sampled exactly like its triangle mesh, so queries, rendering and collision agree. */
const ridgeH = new Float32Array((RIDGE.nx + 1) * (RIDGE.nz + 1));
for (let j = 0, k = 0; j <= RIDGE.nz; j++) for (let i = 0; i <= RIDGE.nx; i++) ridgeH[k++] = i === 0 || j === 0 || i === RIDGE.nx || j === RIDGE.nz ? 0 : ridgeF(RIDGE.x0 + i * RIDGE.dx, RIDGE.z0 + j * RIDGE.dz);
export const ridgeAt = (i: number, j: number) => ridgeH[j * (RIDGE.nx + 1) + i];
/** Tunnel portals: grid columns between which the hill is at least 10.5 m high over the bore. */
export const TUNNEL = (() => { const j = Math.round((RIDGE.zt - RIDGE.dz - RIDGE.z0) / RIDGE.dz); let a = 1, b = RIDGE.nx - 1; const lo = (i: number) => Math.min(ridgeAt(i, j), ridgeAt(i, j + 1), ridgeAt(i, j + 2)); while (lo(a) < 10.5) a++; while (lo(b) < 10.5) b--; return { j, i0: a, i1: b, x0: RIDGE.x0 + a * RIDGE.dx, x1: RIDGE.x0 + b * RIDGE.dx }; })();
const inRidge = (x: number, z: number) => x > RIDGE.x0 && x < RX1 && z > RIDGE.z0 && z < RZE;
function ridgeY(x: number, z: number) {
  const u = (x - RIDGE.x0) / RIDGE.dx, v = (z - RIDGE.z0) / RIDGE.dz, i = Math.min(RIDGE.nx - 1, u | 0), j = Math.min(RIDGE.nz - 1, v | 0), f = u - i, g = v - j;
  const a = ridgeAt(i, j), b = ridgeAt(i + 1, j), c = ridgeAt(i, j + 1), d = ridgeAt(i + 1, j + 1);
  return f + g < 1 ? a + (b - a) * f + (c - a) * g : d + (c - d) * (1 - f) + (b - d) * (1 - g);
}

// ---------------------------------------------------------------- the land outside the city: polar grid from the city square to 16 km
export const TERR = { na: 720, nr: 72, R: 16500 };
const sq = (a: number) => (HALF - 0) / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
const rad = (a: number, t: number) => lerp(sq(a), TERR.R, t);
const ringT = (j: number) => Math.pow(j / TERR.nr, 1.7);
export const farRiver = (x: number) => riverZ(x) + smooth(4200, 9000, Math.abs(x)) * 700 * Math.sin(x / 2600);
export const farRiverHW = (x: number) => riverHW(x) + smooth(4500, 9000, Math.abs(x)) * 60;
function terrF(x: number, z: number) {
  const r = Math.hypot(x, z), e = Math.max(Math.abs(x), Math.abs(z)) - HALF;
  const low = smooth(0, 900, e) * (26 * fbm(x / 900, z / 900, 3, 5) + 5);
  const n = fbm(x / 2600 + 3, z / 2600, 5, 21), rd = 1 - Math.abs(2 * fbm(x / 3100, z / 3100, 6, 40) - 1);
  const m = smooth(6400, 11500, r) * (rd * rd * 2300 * (0.35 + 0.9 * n)) + smooth(7000, 15000, r) * 260;
  const dr = Math.abs(z - farRiver(x)), v = smooth(farRiverHW(x) + 10, farRiverHW(x) + 160, dr), valley = smooth(200, 2600, dr);
  let h = low * v + m * valley * valley; if (Math.abs(x) > HALF - 1) h = lerp(-16, h, smooth(farRiverHW(x) - 60, farRiverHW(x) + 40, dr));
  return e < 1 ? Math.min(h, -0.02) : h;
}
export const terrH = new Float32Array((TERR.na + 1) * (TERR.nr + 1)), terrX = new Float32Array(terrH.length), terrZ = new Float32Array(terrH.length);
for (let j = 0, k = 0; j <= TERR.nr; j++) for (let i = 0; i <= TERR.na; i++, k++) { const a = ((i % TERR.na) / TERR.na) * Math.PI * 2 - Math.PI, r = rad(a, ringT(j)); terrX[k] = Math.cos(a) * r; terrZ[k] = Math.sin(a) * r; terrH[k] = terrF(terrX[k], terrZ[k]); }
/** Grid cell (angle, ring) of a point outside the city square. */
export function terrCell(x: number, z: number): [number, number] {
  const a = Math.atan2(z, x), i = clamp(Math.floor(((a + Math.PI) / (2 * Math.PI)) * TERR.na), 0, TERR.na - 1), t = clamp((Math.hypot(x, z) - sq(a)) / (TERR.R - sq(a)));
  return [i, clamp(Math.floor(Math.pow(t, 1 / 1.7) * TERR.nr), 0, TERR.nr - 1)];
}
function terrY(x: number, z: number) {
  const [i, j] = terrCell(x, z), W = TERR.na + 1;
  for (let q = 0; q < 6; q++) { // the right triangle is in this cell or, because chords cut arcs, a neighbour
    const jj = j + (q >> 1 === 1 ? 1 : q >> 1 === 2 ? -1 : 0); if (jj < 0 || jj >= TERR.nr) continue;
    const k = jj * W + i, A = q & 1 ? k + W + 1 : k, B = q & 1 ? k + W : k + 1, C = q & 1 ? k + 1 : k + W;
    const x0 = terrX[A], z0 = terrZ[A], ax = terrX[B] - x0, az = terrZ[B] - z0, bx = terrX[C] - x0, bz = terrZ[C] - z0, d = ax * bz - az * bx, u = ((x - x0) * bz - (z - z0) * bx) / d, v = ((z - z0) * ax - (x - x0) * az) / d;
    if (u >= -1e-3 && v >= -1e-3 && u + v <= 1.002) return terrH[A] + (terrH[B] - terrH[A]) * u + (terrH[C] - terrH[A]) * v;
  }
  return terrF(x, z);
}

// ---------------------------------------------------------------- roads and blocks
export const roads: Road[] = [], nodes: Node[] = [], edges: Edge[] = [], blocks: Block[] = [], prisms: Prism[] = [], landmarks: Landmark[] = [], cranes: Crane[] = [];
export const cityR = (a: number) => 3350 + 320 * Math.sin(a * 2 + 1) + 260 * Math.sin(a * 5 + 0.4) + 160 * Math.sin(a * 9);
const DC = { x: 0, z: -880 };
/** Urban intensity 0..1: the downtown peak plus two lesser centres. */
export const density = (x: number, z: number) => {
  const g = (a: number, b: number, s: number) => Math.exp(-((x - a) ** 2 + (z - b) ** 2) / (s * s));
  return clamp(0.95 * g(DC.x, DC.z, 760) + 0.3 * g(0, -300, 1500) + 0.34 * g(1280, 1330, 420) + 0.3 * g(-1500, -1750, 380) + 0.12 * g(0, 400, 2300));
};
const cellKind = (x: number, z: number): 'city' | 'river' | 'ridge' | 'air' | 'rural' =>
  z > 400 && z < 1000 ? 'river' : x > 1460 && x < 2330 && z > -1500 && z < -125 ? 'ridge' : x > -3620 && x < -1790 && z > 1760 && z < 3130 ? 'air' : Math.hypot(x, z) > cityR(Math.atan2(z, x)) ? 'rural' : 'city';

const mkNode = (x0: number, z0: number, x1: number, z1: number) => { const n: Node = { id: nodes.length, x0, z0, x1, z1, edges: [], sig: false, sd: hash(nodes.length, 77) }; nodes.push(n); return n.id; };
const mid = (a: number[], i: number) => (i < 0 ? a[0] - 200 : i >= a.length - 1 ? a[a.length - 1] + 200 : (a[i] + a[i + 1]) / 2);
{
  const cross = AX.map(() => AZ.map(() => -1)), W = ART_W / 2, X = AX, Z = AZ;
  const kind = (i: number, j: number) => cellKind(mid(X, i), mid(Z, j));
  const need = (i: number, j: number) => (cross[i][j] < 0 ? (cross[i][j] = mkNode(X[i] - W, Z[j] - W, X[i] + W, Z[j] + W)) : cross[i][j]);
  const link = (ns: boolean, i: number, j: number): Road | null => { // link leaving crossing (i,j) towards +z / +x
    const k1 = ns ? kind(i - 1, j) : kind(i, j - 1), k2 = ns ? kind(i, j) : kind(i, j); let prof: 0 | 1 | 2 = 0;
    if (ns && k1 === 'river') { if (!BRIDGES.some((b) => b.x === X[i])) return null; prof = 1; }
    else if (k1 === 'ridge' && k2 === 'ridge') { if (ns || Z[j] !== RIDGE.zt) return null; prof = 2; }
    else if ((k1 === 'air' && k2 === 'air') || (k1 === 'rural' && k2 === 'rural')) return null;
    const r: Road = { ns, c: ns ? X[i] : Z[j], a: (ns ? Z[j] : X[i]) + W, b: (ns ? Z[j + 1] : X[i + 1]) - W, w: ART_W, art: true, prof, cuts: [], ca: null, cb: null, na: need(i, j), nb: ns ? need(i, j + 1) : need(i + 1, j) };
    roads.push(r); return r;
  };
  const NS = X.map((_, i) => Z.map((_, j) => (j < Z.length - 1 ? link(true, i, j) : null))), EW = X.map((_, i) => Z.map((_, j) => (i < X.length - 1 ? link(false, i, j) : null)));
  const cut = (r: Road | null, c: number) => { if (!r) return null; const k = { a: c - LOC_W / 2, b: c + LOC_W / 2, node: -1 }; r.cuts.push(k); return k; };
  const leaf = (r: Rect, d: number) => blocks.push({ ...r, id: blocks.length, type: 'house', d, sd: hash(blocks.length, 5), prisms: [], drives: [] });
  const split = (r: Rect, n: Road | null, s: Road | null, w: Road | null, e: Road | null, tx: number, tz: number, seed: number) => {
    const sx = (r.x1 - r.x0) / tx, sz = (r.z1 - r.z0) / tz, h = hash(seed, 3), cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    if (Math.max(sx, sz) < 1.5) return void leaf(r, density(cx, cz));
    const ns = sx > sz, k = Math.max(2, Math.round(ns ? sx : sz)), f = ((h < 0.5 ? k >> 1 : (k + 1) >> 1) + (hash(seed, 9) - 0.5) * 0.24) / k;
    const c = Math.round(ns ? lerp(r.x0, r.x1, f) : lerp(r.z0, r.z1, f)), H = LOC_W / 2;
    const st: Road = { ns, c, a: ns ? r.z0 : r.x0, b: ns ? r.z1 : r.x1, w: LOC_W, art: false, prof: 0, cuts: [], ca: cut(ns ? n : w, c), cb: cut(ns ? s : e, c), na: -1, nb: -1 };
    roads.push(st);
    if (ns) { split({ ...r, x1: c - H }, n, s, w, st, tx, tz, seed * 2 + 1); split({ ...r, x0: c + H }, n, s, st, e, tx, tz, seed * 2 + 2); }
    else { split({ ...r, z1: c - H }, n, st, w, e, tx, tz, seed * 2 + 1); split({ ...r, z0: c + H }, st, s, w, e, tx, tz, seed * 2 + 2); }
  };
  for (let i = 0; i < X.length - 1; i++) for (let j = 0; j < Z.length - 1; j++) {
    if (kind(i, j) !== 'city') continue;
    const r = { x0: X[i] + W, x1: X[i + 1] - W, z0: Z[j] + W, z1: Z[j + 1] - W }, d = density(mid(X, i), mid(Z, j)), q = hash(i, j, 8), flip = q > 0.5;
    if ((X[i] === -81 && Z[j] === -125) || (X[i] === -420 && Z[j] === 37)) { leaf(r, d); continue; } // Kestrel Point; Aldermoor Park
    const [a, b] = d > 0.55 ? [92, 112] : d > 0.3 ? [104, 128] : d > 0.12 ? [96, 150] : [78, 205 + 40 * hash(i, j, 4)];
    split(r, EW[i][j], EW[i][j + 1], NS[i][j], NS[i + 1][j], flip ? b : a, flip ? a : b, (i * 64 + j + 7) * 5);
  }
  // T-junctions: merge overlapping cuts, make nodes, then chop every road into edges.
  for (const r of roads) {
    r.cuts.sort((p, q) => p.a - q.a);
    for (let i = 0; i < r.cuts.length;) { let b = r.cuts[i].b, k = i + 1; while (k < r.cuts.length && r.cuts[k].a < b + 14) b = Math.max(b, r.cuts[k++].b); const a = r.cuts[i].a, h = r.w / 2, id = r.ns ? mkNode(r.c - h, a, r.c + h, b) : mkNode(a, r.c - h, b, r.c + h); for (; i < k; i++) r.cuts[i].node = id; }
  }
  for (const r of roads) {
    let a = r.a, na = r.na >= 0 ? r.na : (r.ca?.node ?? -1), last = -1;
    const add = (b: number, nb: number) => { const e: Edge = { id: edges.length, ns: r.ns, c: r.c, a, b, w: r.w, na, nb, prof: r.prof, art: r.art, cross: 0 }; edges.push(e); if (na >= 0) nodes[na].edges.push(e.id); if (nb >= 0) nodes[nb].edges.push(e.id); };
    for (const c of r.cuts) { if (c.node === last) continue; last = c.node; const n = nodes[c.node]; add(r.ns ? n.z0 : n.x0, c.node); a = r.ns ? n.z1 : n.x1; na = c.node; }
    add(r.b, r.nb >= 0 ? r.nb : (r.cb?.node ?? -1));
  }
  for (const n of nodes) { let arts = 0; for (const e of n.edges) if (edges[e].art) arts++; n.sig = n.edges.length > 2 && (arts > 2 || (arts > 0 && density((n.x0 + n.x1) / 2, (n.z0 + n.z1) / 2) > 0.2)); }
  for (const e of edges) e.cross = (e.na >= 0 && nodes[e.na].edges.length > 2 ? 1 : 0) | (e.nb >= 0 && nodes[e.nb].edges.length > 2 ? 2 : 0);
}
/** Traffic signal state, shared with the lamp shader: 0 red, 1 amber, 2 green. `ns` = the north-south approach. Pedestrians on that axis walk with it. */
export const CYCLE = 44;
export const signal = (sd: number, ns: boolean, t: number) => { const p = (((t / CYCLE + sd + (ns ? 0 : 0.5)) % 1) + 1) % 1; return p < 0.4 ? 2 : p < 0.465 ? 1 : 0; };

// ---------------------------------------------------------------- buildings
const CONC = [0xb8b4aa, 0xa7a49c, 0xc9c3b5, 0x96958f, 0xd6d0c4, 0xb7a999], BRK = [0x8a5a4a, 0x986a57, 0x744a3f, 0xa67e68, 0x665048, 0xb09c84], STO = [0xcdc2a4, 0xd8cdb4, 0xbfb59c, 0xa89f8c, 0xd2c6b6], WHT = [0xe6e4de, 0xdedcd5, 0xd4d8da], MET = [0x6d7478, 0x4a5156, 0x8d9498, 0x6b5a47, 0x3b4046, 0xa7adb0];
const HSE = [0xe3dccb, 0xd3c6ad, 0xa8735a, 0x92614f, 0xdfd8d2, 0x9fb0b3, 0xc9b79a, 0xe8e2d6, 0x8c9a86, 0xcdbfb0], TIL = [0x7c4a3a, 0x59504a, 0x3f4447, 0x8a5a43, 0x6a3f35, 0x4d5558], RFC = [0x8d8a84, 0x6f6e6b, 0xa8a59d, 0x5b5d5e, 0x9a958a, 0xb9b7b0];
export const rect = (x0: number, z0: number, x1: number, z1: number) => [x0, z0, x1, z0, x1, z1, x0, z1];
const cham = (x0: number, z0: number, x1: number, z1: number, c: number) => [x0 + c, z0, x1 - c, z0, x1, z0 + c, x1, z1 - c, x1 - c, z1, x0 + c, z1, x0, z1 - c, x0, z0 + c];
export const ell = (cx: number, cz: number, rx: number, rz: number, n: number, e = 2, ph = 0) => { const o: number[] = []; for (let i = 0; i < n; i++) { const a = -Math.PI + (i / n) * Math.PI * 2 + ph, c = Math.cos(a), s = Math.sin(a); o.push(cx + rx * Math.sign(c) * Math.abs(c) ** (2 / e), cz + rz * Math.sign(s) * Math.abs(s) ** (2 / e)); } return o; };
let out: Prism[] = prisms;
export function P(p: number[], y0: number, y1: number, o: Partial<Prism> = {}): Prism {
  let cx = 0, cz = 0, r = 0; const n = p.length / 2; for (let i = 0; i < n; i++) { cx += p[2 * i] / n; cz += p[2 * i + 1] / n; }
  for (let i = 0; i < n; i++) r = Math.max(r, Math.hypot(p[2 * i] - cx, p[2 * i + 1] - cz));
  const q: Prism = { p, cx, cz, r, y0, y1, top: 1, st: ST.plain, gl: 0, col: CONC[0], fh: 3.6, bw: 3, sd: hash(cx * 10, cz * 10, y0), shop: 0, para: 1, roof: ROOF.flat, rh: 0, rc: RFC[(hash(cx * 7, cz * 3) * 6) | 0], det: y1 - y0 > 6, solid: true, ...o };
  out.push(q); return q;
}
const pick = <T,>(a: readonly T[], r: () => number) => a[(r() * a.length) | 0];
/** Rooftop machinery: louvred boxes and a stair core that also collide. */
function plant(q: Prism, r: () => number, k = 1) {
  if (q.r < 7) return; const y = q.y1, s = q.r * 0.5 * q.top;
  P(rect(q.cx - s * (0.3 + r() * 0.3), q.cz - s * (0.3 + r() * 0.25), q.cx + s * (0.3 + r() * 0.3), q.cz + s * (0.25 + r() * 0.3)), y, y + 3.2 + r() * 2.5 * k, { col: pick(MET, r), para: 0.3, det: false, st: ST.metal, fh: 40 });
  if (q.r > 16) { const a = r() < 0.5 ? 1 : -1; P(rect(q.cx + a * s * 0.72 - 2.4, q.cz - s * 0.7, q.cx + a * s * 0.72 + 2.4, q.cz - s * 0.7 + 5), y, y + 2.8, { col: q.col, para: 0.2, det: false }); }
}
const helipad = (cx: number, cz: number, y: number, r = 10.5) => P(ell(cx, cz, r, r, 20), y, y + 1.4, { st: ST.plain, col: 0x9a9b9a, para: 0, rc: 0x50565a, roof: ROOF.flat, det: false, gl: 22 });

type Skin = Partial<Prism>;
const skin = (r: () => number, tall: boolean): Skin => {
  const k = r(); const gl = pick([0, 1, 1, 2, 3, 4, 5, 5], r), bw = tall ? pick([1.5, 1.5, 3, 3.2], r) : pick([2.8, 3.2, 3.6, 4.2], r), fh = tall ? pick([3.9, 4.0, 4.2], r) : pick([3.3, 3.5, 3.8], r);
  if (tall ? k < 0.42 : k < 0.12) return { st: ST.glass, gl, bw, fh, col: pick(MET, r) };
  if (tall ? k < 0.66 : k < 0.24) return { st: ST.fins, gl, bw: tall ? 1.5 : 3, fh, col: pick([...WHT, ...MET, 0x9b7d5a], r) };
  if (tall ? k < 0.78 : k < 0.42) return { st: ST.grid, gl, bw: 3.2, fh, col: pick([...CONC, ...WHT], r) };
  if (tall ? k < 0.9 : k < 0.56) return { st: ST.stone, gl: 4, bw: 2.9, fh, col: pick(STO, r) };
  if (tall ? k < 1 : k < 0.74) return { st: ST.ribbon, gl, bw: 3.2, fh, col: pick([...WHT, ...CONC], r) };
  return { st: ST.brick, gl: 0, bw: 2.9, fh: 3.4, col: pick(BRK, r) };
};
const inset = (l: Rect, a: number, b = a): Rect => ({ x0: l.x0 + a, z0: l.z0 + b, x1: l.x1 - a, z1: l.z1 - b });
const RR = (l: Rect) => rect(l.x0, l.z0, l.x1, l.z1);

function tower(l: Rect, h: number, r: () => number, arch = (r() * 11) | 0, sk = skin(r, true)): Prism[] {
  const at = out.length, w = l.x1 - l.x0, d = l.z1 - l.z0, cx = (l.x0 + l.x1) / 2, cz = (l.z0 + l.z1) / 2, m = Math.min(w, d), shop = 6; let top: Prism;
  switch (arch) {
    case 0: { // stepped setbacks
      const s1 = m * 0.1, s2 = m * 0.2, o = { ...sk, shop };
      P(RR(l), 0, h * 0.28, o); P(RR(inset(l, s1)), h * 0.28, h * 0.63, sk); P(RR(inset(l, s2)), h * 0.63, h * 0.9, sk); top = P(RR(inset(l, m * 0.31)), h * 0.9, h, sk); break; }
    case 1: { const c = m * 0.16; P(RR(inset(l, -1)), 0, 9, { ...sk, st: ST.shop, fh: 9, para: 0.4 }); top = P(cham(l.x0, l.z0, l.x1, l.z1, c), 9, h, { ...sk, st: r() < 0.7 ? ST.glass : ST.fins, top: 0.62 + r() * 0.16, bw: 3 }); break; } // tapered, chamfered
    case 2: { P(ell(cx, cz, w / 2, d / 2, 32, 2.6), 0, h, { ...sk, st: ST.glass, bw: 1.6, shop }); top = P(ell(cx, cz, w * 0.4, d * 0.4, 32, 2.6), h, h + 7, { ...sk, st: ST.fins, fh: 7, bw: 1.6 }); break; } // curved plan
    case 3: { // twins with a skybridge
      const g = w * 0.18, a = { ...l, x1: cx - g / 2 }, b = { ...l, x0: cx + g / 2 }; P(RR(a), 0, h, { ...sk, shop }); top = P(RR(b), 0, h * 0.9, { ...sk, shop });
      P(rect(cx - g / 2 - 0.5, cz - 4, cx + g / 2 + 0.5, cz + 4), h * 0.6, h * 0.6 + 8, { ...sk, st: ST.glass, bw: 3, fh: 4 }); plant(out[at], r); break; }
    case 4: { // slab with a solid core
      const t = Math.min(d, Math.max(18, w * 0.36)), z0 = cz - t / 2; top = P(rect(l.x0, z0, l.x1 - 7, z0 + t), 0, h, { ...sk, shop }); P(rect(l.x1 - 7, z0 + t * 0.2, l.x1, z0 + t * 0.8), 0, h + 6, { col: pick(CONC, r) }); break; }
    case 5: { const ph = 16 + r() * 12; P(RR(l), 0, ph, { ...skin(r, false), shop, roof: ROOF.flat, rc: 0x5f7046, gl: 23 }); top = P(RR(inset(l, w * 0.19, d * 0.19)), ph, h, sk); break; } // podium with roof garden + tower
    case 6: { const R = m / 2; P(ell(cx, cz, R, R, 28), 0, h, { ...sk, st: ST.fins, bw: 1.8, shop }); P(ell(cx, cz, R * 0.86, R * 0.86, 28), h, h + 9, { ...sk, st: ST.glass, fh: 9 }); top = P(ell(cx, cz, R * 0.6, R * 0.6, 20), h + 9, h + 15, { col: 0xb4b7b8 }); break; } // drum
    case 7: { // stacked offset volumes
      const o = m * 0.12, f = [0.3, 0.62, 1]; let y = 0; top = null!; f.forEach((k, i) => { const dx = i === 1 ? o : -o * 0.5, dz = i === 1 ? -o * 0.6 : o * 0.6; top = P(rect(l.x0 + o + dx, l.z0 + o + dz, l.x1 - o + dx, l.z1 - o + dz), y, h * k, { ...sk, shop: i ? 0 : shop }); y = h * k; }); break; }
    case 8: { P(RR(l), 0, h * 0.86, { ...sk, shop, para: 0 }); top = P(RR(l), h * 0.86, h * 0.86 + 0.6, { ...sk, roof: ROOF.shed, rh: h * 0.14, rc: 0x7e878c, para: 0 }); break; } // wedge crown
    case 9: { const c = m * 0.29; P(cham(l.x0, l.z0, l.x1, l.z1, c), 0, h * 0.8, { ...sk, shop }); P(cham(l.x0 + 5, l.z0 + 5, l.x1 - 5, l.z1 - 5, c), h * 0.8, h * 0.94, sk); top = P(ell(cx, cz, m * 0.26, m * 0.26, 8, 2, Math.PI / 8), h * 0.94, h, { ...sk, st: ST.fins, bw: 1.5 }); break; } // octagon
    default: { const k = 0.52 + r() * 0.1; P(rect(l.x0, l.z0, cx + w * 0.08, l.z1), 0, h, { ...sk, shop }); top = P(rect(cx + w * 0.08, l.z0 + d * 0.1, l.x1, l.z1 - d * 0.1), 0, h * k + h * 0.2, { ...sk, shop, st: sk.st === ST.glass ? ST.fins : sk.st }); plant(out[at], r); } // interlocked slabs
  }
  if (arch !== 8 && arch !== 2 && arch !== 6) plant(top, r, 1.6);
  return out.slice(at);
}

function midrise(l: Rect, h: number, r: () => number, resi: number) {
  const w = l.x1 - l.x0, d = l.z1 - l.z0, cx = (l.x0 + l.x1) / 2, cz = (l.z0 + l.z1) / 2, sk = skin(r, false), shop = r() < 0.75 ? 4.6 : 0, k = r() < resi ? 5 + ((r() * 4) | 0) : (r() * 6) | 0;
  const RS: Skin = { st: ST.resi, bw: pick([3.4, 3.8, 4.4], r), fh: 3.1, gl: 0, col: pick([...WHT, ...CONC, ...STO, 0x9c6a50], r) };
  switch (k) {
    case 0: { const t = Math.min(16, d * 0.42), u = Math.min(17, w * 0.42); plant(P(rect(l.x0, l.z0, l.x1, l.z0 + t), 0, h, { ...sk, shop }), r); P(rect(l.x0, l.z0 + t, l.x0 + u, l.z1), 0, h * 0.82, { ...sk, shop }); break; } // L-shaped
    case 1: plant(P(RR(l), 0, h, { ...sk, shop }), r); break;
    case 2: { // open-deck car park
      const y = Math.min(h, 19); if (w > 26 && d > 26) { P(RR(l), 0, y, { st: ST.park, col: pick(CONC, r), fh: 3.1, bw: 5, rc: 0x5a5c5e, shop: 0 }); P(rect(l.x0 + 1, l.z0 + 1, l.x0 + 7, l.z0 + 7), y, y + 3.4, { col: CONC[1] }); } else plant(P(RR(l), 0, h, { ...sk, shop }), r); break; }
    case 3: { P(RR(l), 0, h * 0.55, { ...sk, shop, gl: sk.gl }); plant(P(RR(inset(l, w * 0.12, d * 0.12)), h * 0.55, h, sk), r); break; }
    case 4: { P(RR(l), 0, h, { st: ST.brick, col: pick(BRK, r), bw: 2.9, fh: 3.5, shop: 4.4, para: 1.4 }); if (w > 14) P(ell(cx + w * 0.2, cz, 1.9, 1.9, 12), h + 2.6, h + 6.4, { col: 0x6b5140, para: 0, det: false }); break; } // brick with rooftop tank
    case 5: { const t = Math.min(d, 17), a = d > 44 ? 2 : 1; for (let i = 0; i < a; i++) { const z = i ? l.z1 - t : l.z0; plant(P(rect(l.x0, z, l.x1, z + t), 0, h * (i ? 0.86 : 1), { ...RS, shop: i ? 0 : shop }), r, 0.6); } break; } // balcony slabs
    case 6: { const t = 13.5; if (w < 40 || d < 40) { plant(P(RR(l), 0, h, { ...RS, shop }), r, 0.6); break; } const b: Skin = r() < 0.5 ? RS : { st: ST.brick, col: pick(BRK, r), bw: 2.9, fh: 3.3 }; // courtyard block
      P(rect(l.x0, l.z0, l.x1, l.z0 + t), 0, h, { ...b, shop }); P(rect(l.x0, l.z1 - t, l.x1, l.z1), 0, h, { ...b, shop }); P(rect(l.x0, l.z0 + t, l.x0 + t, l.z1 - t), 0, h, { ...b, shop }); P(rect(l.x1 - t, l.z0 + t, l.x1, l.z1 - t), 0, h * 0.7, { ...b, shop }); break; }
    case 7: { for (let i = 0; i < 4; i++) { const y0 = (h * i) / 4, s = (d * 0.6 * i) / 4; P(rect(l.x0, l.z0, l.x1, l.z1 - s), y0, (h * (i + 1)) / 4, { ...RS, shop: i ? 0 : shop, gl: 23, rc: 0x71804f }); } break; } // stepped terraces
    default: { const c = Math.min(w, d) / 2; if (w > 26 && d > 26) { P(RR(l), 0, 8, { ...sk, shop: 4.6 }); plant(P(cham(cx - c * 0.72, cz - c * 0.72, cx + c * 0.72, cz + c * 0.72, c * 0.2), 8, h * 1.35, RS), r, 0.6); } else plant(P(RR(l), 0, h, { ...RS, shop }), r, 0.6); } // point block
  }
}
/** Splits a rectangle into building lots of roughly the target size. */
function lots(l: Rect, tw: number, td: number, r: () => number, f: (l: Rect) => void) {
  const w = l.x1 - l.x0, d = l.z1 - l.z0;
  if (w > tw * 1.55 && w / tw >= d / td) { const c = l.x0 + w * (0.4 + r() * 0.2); lots({ ...l, x1: c }, tw, td, r, f); lots({ ...l, x0: c }, tw, td, r, f); }
  else if (d > td * 1.55) { const c = l.z0 + d * (0.4 + r() * 0.2); lots({ ...l, z1: c }, tw, td, r, f); lots({ ...l, z0: c }, tw, td, r, f); }
  else f(l);
}
function house(x: number, z: number, face: number, ns: boolean, r: () => number, b: Block, row: boolean) { // face = +1/-1 along the street normal
  const w = row ? 7.6 : 9 + r() * 4, d = 8.5 + r() * 2.5, two = r() < 0.6, h = two ? 5.6 : 3.1, col = pick(HSE, r), rc = pick(TIL, r), R = (a: number, c: number, e: number, g: number) => (ns ? rect(x + Math.min(c * face, g * face), z + a, x + Math.max(c * face, g * face), z + e) : rect(x + a, z + Math.min(c * face, g * face), x + e, z + Math.max(c * face, g * face)));
  const along = r() < 0.62 || row; const o: Partial<Prism> = { st: r() < 0.3 ? ST.brick : ST.house, col, rc, fh: 2.8, bw: 3, para: 0, rh: 2.6 + r() * 1.4, roof: along === ns ? ROOF.gableZ : ROOF.gableX, det: true, gl: 0 };
  P(R(-w / 2, -d / 2, w / 2, d / 2), 0, h, o);
  if (!row && r() < 0.65) { const s = r() < 0.5 ? 1 : -1, a = (s * w) / 2, e = a + s * 4.2; P(R(Math.min(a, e), -2, Math.max(a, e), d / 2 - 1), 0, 2.8, { ...o, roof: ROOF.flat, st: ST.plain, rc: RFC[1], para: 0.15 }); const p = R(Math.min(a, e) + 0.6, d / 2 - 1, Math.max(a, e) - 0.6, d / 2 + 7.5); b.drives.push({ x0: Math.min(p[0], p[2]), z0: Math.min(p[1], p[5]), x1: Math.max(p[0], p[2]), z1: Math.max(p[1], p[5]) }); }
}
function fill(b: Block) {
  const r = rng((b.id + 11) * 7919), sw = b.d > 0.25 ? 4.8 : 3.6, l = inset(b, sw), w = l.x1 - l.x0, d = l.z1 - l.z0, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, D = b.d, dist = Math.hypot(cx - DC.x, cz - DC.z);
  const H = () => Math.min(318, Math.max(9, (330 * Math.exp(-((dist / 560) ** 2)) + 95 * D + 6) * (0.38 + 0.75 * r() ** 1.3))); out = b.prisms;
  switch (b.type) {
    case 'tower': lots(inset(l, 1), 62, 62, r, (q) => { const h = H(), g = inset(q, 2.5 + r() * 3), W = Math.min(g.x1 - g.x0, 62), T = Math.min(g.z1 - g.z0, 62), mx = (g.x0 + g.x1) / 2, mz = (g.z0 + g.z1) / 2, t = { x0: mx - W / 2, x1: mx + W / 2, z0: mz - T / 2, z1: mz + T / 2 }; const s = Math.min(W, T) / 2; const v = h > 60 ? t : g; h > 48 && s > 12 ? tower(v, h, r) : midrise(g, h, r, 0.2); }); break;
    case 'office': case 'comm': lots(l, 40, 44, r, (q) => { const g = inset(q, 0.8 + r() * 2), h = clamp(H(), 11, 72); r() < 0.06 ? 0 : midrise(g, h, r, 0.25); }); break;
    case 'resi': lots(l, 52, 48, r, (q) => { if (r() < 0.08) return; midrise(inset(q, 2.5 + r() * 2), 12 + r() * 16 + D * 60 * r(), r, 0.85); }); break;
    case 'brick': { const n = Math.max(2, Math.round(w / 13)); for (let s = 0; s < 2; s++) for (let i = 0; i < n; i++) { const t = Math.min(15, d * 0.36) + r() * 2, x0 = l.x0 + (w * i) / n, z0 = s ? l.z1 - t : l.z0; P(rect(x0, z0, x0 + w / n - (r() < 0.2 ? 0.8 : 0), z0 + t), 0, 7.4 + 3.4 * ((r() * 3.6) | 0), { st: r() < 0.66 ? ST.brick : r() < 0.5 ? ST.stone : ST.house, col: r() < 0.66 ? pick(BRK, r) : pick([...STO, ...HSE], r), bw: 2.4 + r(), fh: 3.4, shop: r() < 0.7 ? 4 : 0, para: 1 + r() * 0.6, gl: 0 }); } break; } // terraces of shops
    case 'ind': lots(l, 70, 60, r, (q) => { const g = inset(q, 5 + r() * 4), W = g.x1 - g.x0, T = g.z1 - g.z0, h = 7 + r() * 5, col = pick([...MET, 0xb9bdbd, 0x93a0a4, 0xc7c0ae, 0x7d8f86], r); const n = r() < 0.4 ? Math.max(2, Math.round(W / 16)) : 1; // sheds, some saw-toothed
      for (let i = 0; i < n; i++) P(rect(g.x0 + (W * i) / n, g.z0, g.x0 + (W * (i + 1)) / n, g.z1), 0, h, { st: ST.metal, col, fh: h, bw: 6, para: 0, roof: n > 1 ? ROOF.shed : W > T ? ROOF.gableX : ROOF.gableZ, rh: n > 1 ? 4 : 2.4, rc: pick([0x8b9194, 0x71787c, 0xa9adad], r) }); if (r() < 0.6) P(rect(g.x0, g.z1, g.x0 + W * 0.35, g.z1 + 4), 0, 4.2, { ...skin(r, false), fh: 3.8 }); }); break;
    case 'house': { const ns = d > w, L = ns ? d : w, row = D > 0.1 && r() < 0.35, fr = row ? 8 : 15 + r() * 3, n = Math.max(1, Math.floor(L / fr)); // two rows back to back facing the long streets
      for (let s = -1; s <= 1; s += 2) for (let i = 0; i < n; i++) { if (r() < 0.05) continue; const a = (ns ? l.z0 : l.x0) + (L * (i + 0.5)) / n, set = row ? 7 : 10.5 + r() * 2; ns ? house(s > 0 ? l.x1 - set : l.x0 + set, a, s, true, r, b, row) : house(a, s > 0 ? l.z1 - set : l.z0 + set, s, false, r, b, row); } break; }
    case 'park': b.pond = { x: cx + w * 0.12, z: cz - d * 0.08, rx: Math.min(w * 0.17, 42), rz: Math.min(d * 0.13, 30) }; break;
  }
  out = prisms;
}
/** Block that contains a point (blocks are few enough for a grid of 125 m cells). */
const CELL = 125, GN = Math.ceil((2 * HALF) / CELL), gi = (v: number) => clamp(Math.floor((v + HALF) / CELL), 0, GN - 1);
const grid = <T,>() => Array.from({ length: GN * GN }, () => [] as T[]);
const gBlocks = grid<Block>(), gPrisms = grid<Prism>();
const put = <T,>(g: T[][], o: T, x0: number, z0: number, x1: number, z1: number) => { for (let j = gi(z0); j <= gi(z1); j++) for (let i = gi(x0); i <= gi(x1); i++) g[j * GN + i].push(o); };
for (const b of blocks) put(gBlocks, b, b.x0, b.z0, b.x1, b.z1);
export function blockAt(x: number, z: number): Block | null { const g = gBlocks[gi(z) * GN + gi(x)]; for (let i = 0; i < g.length; i++) { const b = g[i]; if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) return b; } return null; }

const mark = (id: string, name: string, kind: Landmark['kind'], x: number, y: number, z: number) => landmarks.push({ id, name, kind, pos: new Vector3(x, y, z), height: Math.max(0, y) });
export const special: Record<string, Block> = {};
{
  // --- block types
  for (const b of blocks) {
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, h = hash(b.id, 31), D = b.d, r = Math.hypot(cx, cz), ind = hash(Math.floor(cx / 500), Math.floor(cz / 500), 12);
    b.type = D > 0.52 ? 'tower' : D > 0.33 ? (h < 0.34 ? 'tower' : 'office') : D > 0.2 ? (h < 0.35 ? 'comm' : h < 0.62 ? 'brick' : 'resi') : D > 0.1 ? (h < 0.5 ? 'resi' : h < 0.78 ? 'brick' : 'house') : ind < 0.13 && r > 1500 ? 'ind' : h < 0.05 ? 'resi' : h < 0.09 ? 'comm' : 'house';
    if (hash(b.id, 57) < (D > 0.3 ? 0.035 : 0.05)) b.type = D > 0.4 ? 'square' : 'park';
  }
  const at = (key: string, x: number, z: number, type: BlockType) => { const b = blockAt(x, z) ?? blockAt(x + 14, z + 14) ?? blockAt(x - 14, z + 14)!; b.type = type; special[key] = b; b.name = key; return b; };
  at('plaza', 0, -44, 'plaza'); const pk = at('park', -250, 220, 'park');
  const sp = ['halden', 'exchange', 'twins', 'northgate', 'hospital', 'quay', 'civic', 'cobalt', 'siteA', 'siteB', 'east', 'drum'] as const;
  const where: [number, number][] = [[0, -905], [-250, -660], [250, -1000], [-560, -1330], [560, 210], [240, 340], [560, -300], [250, -640], [-250, -300], [890, -640], [1260, 1180], [-240, -1000]];
  sp.forEach((k, i) => at(k, where[i][0], where[i][1], k.startsWith('site') ? 'site' : 'square'));
  for (const b of blocks) if (!b.name || b.type === 'park') fill(b);
  // --- named buildings with exact rooftop landing points
  const on = (k: string, f: (b: Block, l: Rect, cx: number, cz: number) => void) => { const b = special[k]; out = b.prisms; f(b, inset(b, 6), (b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2); out = prisms; };
  const G5 = { st: ST.glass, gl: 5, bw: 3, fh: 4.2, col: 0x5c666c };
  on('halden', (_, l, cx, cz) => { // the tallest: a chamfered shaft that tapers in three lifts, four corner blades, helipad crown
    const m = 27; P(cham(cx - m - 9, cz - m - 9, cx + m + 9, cz + m + 9, 14), 0, 14, { st: ST.shop, fh: 14, bw: 4.5, col: 0x8a8276, para: 1, gl: 23, rc: 0x66744a });
    P(cham(cx - m, cz - m, cx + m, cz + m, 9), 14, 170, { ...G5, top: 0.9 }); P(cham(cx - m * 0.86, cz - m * 0.86, cx + m * 0.86, cz + m * 0.86, 8), 170, 310, { ...G5, top: 0.88 }); P(cham(cx - m * 0.7, cz - m * 0.7, cx + m * 0.7, cz + m * 0.7, 7), 310, 404, { ...G5, top: 0.88 });
    P(ell(cx, cz, 13.2, 13.2, 20), 404, 416, { st: ST.fins, gl: 5, fh: 6, bw: 1.6, col: 0xb7a27c, para: 0, det: true }); helipad(cx, cz, 416, 14); mark('halden', 'Halden Spire', 'helipad', cx, 417.4, cz); void l; });
  on('exchange', (_, l, cx, cz) => { const w = Math.min(34, (l.x1 - l.x0) / 2 - 2), d = Math.min(26, (l.z1 - l.z0) / 2 - 2); P(ell(cx, cz, w, d, 40, 2.4), 0, 262, { st: ST.glass, gl: 1, bw: 1.6, fh: 4.1, col: 0x59656d, shop: 8, para: 1.2 }); helipad(cx, cz, 262, 12); mark('exchange', 'Meridian Exchange', 'helipad', cx, 263.4, cz); });
  on('twins', (_, l, cx, cz) => { const s = { st: ST.fins, gl: 3, bw: 1.5, fh: 4, col: 0x9b7d5a, shop: 8 } as Skin, w = Math.min(24, (l.x1 - l.x0) / 2 - 13), d = Math.min(20, (l.z1 - l.z0) / 2 - 2); P(rect(cx - 12 - w, cz - d, cx - 12, cz + d), 0, 236, s); const b = P(rect(cx + 12, cz - d, cx + 12 + w, cz + d), 0, 214, s); P(rect(cx - 12.5, cz - 5, cx + 12.5, cz + 5), 140, 149, { st: ST.glass, gl: 5, fh: 4.5, bw: 3, col: MET[1] });
    helipad(cx - 12 - w / 2, cz, 236, Math.min(10, w / 2 - 1)); plant(b, rng(5)); mark('twins', 'Corrie Twins', 'helipad', cx - 12 - w / 2, 237.4, cz); });
  on('northgate', (_, l, cx, cz) => { tower({ x0: Math.max(l.x0, cx - 28), x1: Math.min(l.x1, cx + 28), z0: Math.max(l.z0, cz - 28), z1: Math.min(l.z1, cz + 28) }, 176, rng(41), 9, { st: ST.stone, gl: 4, bw: 2.9, fh: 4, col: STO[0] }); const t = out.find((p) => p.y1 === 176)!; out.splice(out.indexOf(t) + 1); helipad(cx, cz, 176, 9.5); mark('northgate', 'Northgate Tower', 'helipad', cx, 177.4, cz); });
  on('hospital', (_, l, cx, cz) => { const h = 41; P(rect(l.x0, cz - 11, l.x1, cz + 11), 0, h, { st: ST.ribbon, gl: 1, bw: 3.4, fh: 3.7, col: 0xe6e4de, shop: 5 }); P(rect(cx - 11, l.z0, cx + 11, cz - 11), 0, h - 11, { st: ST.ribbon, gl: 1, bw: 3.4, fh: 3.7, col: 0xe6e4de }); P(rect(cx - 11, cz + 11, cx + 11, l.z1), 0, 22, { st: ST.grid, gl: 1, bw: 3.4, fh: 3.7, col: 0xc9b9a0 }); helipad(cx, cz, h, 9.6); mark('hospital', 'Saint Orrin Medical Centre', 'helipad', cx, h + 1.4, cz); });
  on('quay', (_, l, cx, cz) => { const q = { x0: Math.max(l.x0, cx - 26), x1: Math.min(l.x1, cx + 26), z0: Math.max(l.z0, cz - 20), z1: Math.min(l.z1, cz + 20) }; P(RR(q), 0, 52, { st: ST.resi, bw: 4, fh: 3.25, col: 0xe0dacb, shop: 5, gl: 23, rc: 0x7a6a55 }); P(rect(q.x0 + 2, q.z0 + 2, q.x0 + 12, q.z0 + 10), 52, 55.4, { st: ST.glass, gl: 0, bw: 2.5, fh: 3.4, col: MET[1] }); mark('quay', 'Quayside House terrace', 'rooftop', cx + 6, 52, cz + 4); });
  on('civic', (_, l, cx, cz) => { const w = Math.min(38, (l.x1 - l.x0) / 2), d = Math.min(30, (l.z1 - l.z0) / 2), s: Skin = { st: ST.stone, gl: 4, bw: 4.4, fh: 7, col: 0xd8cdb4 }; P(rect(cx - w, cz - d, cx + w, cz + d), 0, 1.4, { col: 0xbfb59c, para: 0 }); P(rect(cx - w + 6, cz - d + 6, cx + w - 6, cz + d - 6), 1.4, 17, s); P(ell(cx, cz, 13, 13, 28), 17, 25, { ...s, bw: 2.8, fh: 8, para: 0.6 }); for (let i = 0; i < 6; i++) { const a = (i / 6) * 1.45, b = ((i + 1) / 6) * 1.45, R = 12; P(ell(cx, cz, R * Math.cos(a), R * Math.cos(a), 28), 25 + R * Math.sin(a), 25 + R * Math.sin(b), { top: Math.cos(b) / Math.cos(a), col: 0x6f8f80, rc: 0x6f8f80, para: 0, det: false, roof: i < 5 ? ROOF.none : ROOF.flat }); } mark('civic', 'Civic Hall forecourt', 'district', cx, 1.4, cz - d + 3); });
  on('cobalt', (_, l) => { const t = tower({ x0: l.x0 + 4, x1: Math.min(l.x1 - 4, l.x0 + 60), z0: l.z0 + 4, z1: Math.min(l.z1 - 4, l.z0 + 56) }, 198, rng(77), 5, { st: ST.glass, gl: 1, bw: 3, fh: 4.1, col: 0x3b4046 }).filter((p) => p.y1 === 198)[0]; const i = out.indexOf(t); out.splice(i + 1); t.y1 = 198; helipad(t.cx, t.cz, 198, 10.5); mark('cobalt', 'Cobalt House', 'helipad', t.cx, 199.4, t.cz); });
  on('drum', (_, l, cx, cz) => { const R = Math.min(27, (l.x1 - l.x0) / 2 - 1, (l.z1 - l.z0) / 2 - 1); P(ell(cx, cz, R, R, 32), 0, 154, { st: ST.fins, gl: 2, bw: 1.7, fh: 4, col: 0xe6e4de, shop: 7 }); P(ell(cx, cz, R * 0.42, R * 0.42, 24), 154, 159, { col: MET[2], para: 0.3 }); mark('drum', 'The Carousel roof garden', 'rooftop', cx + R * 0.7, 154, cz); out[0].gl = 2; out[0].rc = 0x6f7f4e; });
  on('east', (_, l, cx, cz) => { tower({ x0: Math.max(l.x0, cx - 25), x1: Math.min(l.x1, cx + 25), z0: Math.max(l.z0, cz - 22), z1: Math.min(l.z1, cz + 22) }, 118, rng(9), 4, { st: ST.ribbon, gl: 5, bw: 3.2, fh: 3.9, col: 0xdedcd5 }); const t = out.find((p) => p.y1 === 118)!; out.splice(out.indexOf(t) + 2); helipad(t.cx, t.cz, 118, Math.min(8.5, (t.p[5] - t.p[1]) / 2 - 0.5)); mark('east', 'Eastgate Tower', 'helipad', t.cx, 119.4, t.cz); });
  for (const [k, n, fl] of [['siteA', 'Harrow Street site', 11], ['siteB', 'Foundry Yard site', 16]] as const) on(k, (b, l, cx, cz) => { // open concrete frames: slabs collide, columns come with the detail mesh
    const w = Math.min(21, (l.x1 - l.x0) / 2 - 8), d = Math.min(17, (l.z1 - l.z0) / 2 - 6); for (let i = 1; i <= fl; i++) P(rect(cx - w, cz - d, cx + w, cz + d), i * 3.8 - 0.3, i * 3.8, { col: 0xa7a49c, para: 0, rc: 0xa39f96, det: false }); P(rect(cx - 5, cz - 4, cx + 3, cz + 4), 0, fl * 3.8 + 5, { col: 0x9b978f, para: 0, det: false }); if (k === 'siteB') P(rect(cx - w, cz - d, cx + w, cz + d), 0, 5 * 3.8, { st: ST.glass, gl: 5, bw: 3, fh: 3.8, col: MET[1], para: 0 });
    cranes.push({ x: cx + w + 5.5, z: cz - 3, h: fl * 3.8 + 30, jib: 48, sd: fl }); if (k === 'siteB') cranes.push({ x: cx - w - 5.5, z: cz + 6, h: fl * 3.8 + 17, jib: 40, sd: 3 }); mark(k, n, 'site', cx + w - 6, fl * 3.8, cz + d - 6); void b; });
  // --- airport
  out = prisms; const T0 = -2960, T1 = -2360;
  P(rect(T0, 2090, T1, 2140), 0, 15, { st: ST.glass, gl: 5, bw: 4, fh: 5, col: 0x8d9498, shop: 0, rc: 0xb9bdbd, para: 0.8 }); P(rect(T0 + 90, 2078, T1 - 90, 2090), 0, 9, { st: ST.shop, fh: 9, bw: 6, col: 0xdedcd5 });
  for (let i = 0; i < 5; i++) P(rect(T0 + 60 + i * 120, 2140, T0 + 74 + i * 120, 2196), 4.4, 9, { st: ST.ribbon, gl: 5, bw: 3.5, fh: 4.6, col: 0xdedcd5, para: 0.2 });
  P(ell(-2290, 2110, 4.6, 4.6, 12), 0, 41, { col: 0xd6d0c4, para: 0 }); P(ell(-2290, 2110, 7.4, 7.4, 12), 41, 47, { st: ST.glass, gl: 0, fh: 6, bw: 2.4, col: 0x59656d, para: 0.4 });
  for (let i = 0; i < 4; i++) P(rect(-2230 + i * 92, 2130, -2156 + i * 92, 2196), 0, 17, { st: ST.metal, col: [0xb9bdbd, 0x93a0a4, 0xc7c0ae, 0xa7adb0][i], fh: 17, bw: 9, para: 0, roof: ROOF.gableZ, rh: 6, rc: 0x8b9194 });
  // --- waterfront: sheds, apartments and piers between the embankment roads and the quays
  const wr = rng(4242);
  for (const [z0, dir] of [[RZ0, 1], [RZ1, -1]] as const) for (let x = -3300; x < 3300; x += 58 + wr() * 30) {
    if (AX.some((a) => Math.abs(a - x - 20) < 48 && BRIDGES.some((b) => b.x === a)) || wr() < 0.3 || Math.hypot(x, 700) > 3300) continue;
    const w = 34 + wr() * 18, bank = dir > 0 ? Math.min(riverZ(x) - riverHW(x), riverZ(x + w) - riverHW(x + w)) : Math.max(riverZ(x) + riverHW(x), riverZ(x + w) + riverHW(x + w)), room = (bank - z0) * dir - 30; if (room < 20) continue;
    const dd = Math.min(room, 20 + wr() * 22), za = z0 + dir * 8, l: Rect = { x0: x, x1: x + w, z0: Math.min(za, za + dir * dd), z1: Math.max(za, za + dir * dd) };
    Math.abs(x) > 1500 || wr() < 0.4 ? P(RR(l), 0, 8 + wr() * 4, { st: wr() < 0.5 ? ST.brick : ST.metal, col: pick([...BRK, ...MET], wr), fh: 4, bw: 5, para: 0, roof: w > dd ? ROOF.gableX : ROOF.gableZ, rh: 3.4, rc: pick(TIL, wr) }) : midrise(l, 16 + wr() * 34, wr, 0.8);
  }
}
export const PIERS = [-330, 240, 560, -1180].map((x, i) => { const n = i % 2 === 0; const z = n ? riverZ(x) - riverHW(x) : riverZ(x) + riverHW(x); return { x0: x - 5, x1: x + 5, z0: n ? z - 3 : z - 46, z1: n ? z + 46 : z + 3, y: 0 }; });
for (const b of blocks) for (const p of b.prisms) prisms.push(p);
for (const p of prisms) put(gPrisms, p, p.cx - p.r, p.cz - p.r, p.cx + p.r, p.cz + p.r);

// ---------------------------------------------------------------- landmarks that are not roofs
mark('plaza', 'Kestrel Point', 'district', 0, 0, -78);
{ const p = special.park; mark('park', 'Aldermoor Park', 'park', (p.x0 + p.x1) / 2 - 60, 0, (p.z0 + p.z1) / 2 + 60); }
mark('airport', 'Meridian Field apron', 'airport', -2660, 0.03, 2330);
for (const b of BRIDGES) mark('bridge' + b.x, b.name, 'bridge', b.x, deckY(700), 700);
mark('pier', 'Lantern Pier', 'waterfront', PIERS[1].x0 + 5, 0, PIERS[1].z1 - 8);
mark('ridge', 'Ashlar Ridge lookout', 'park', LOOKOUT.x, LOOKOUT.y, LOOKOUT.z);

// ---------------------------------------------------------------- analytic queries
export const isWater = (x: number, z: number) => (Math.abs(x) <= HALF ? Math.abs(z - riverZ(x)) < riverHW(x) && !PIERS.some((p) => x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1) : Math.abs(z - farRiver(x)) < farRiverHW(x) + 30 && terrY(x, z) < WORLD.water);
const onBridge = (x: number, z: number) => { if (z < RZ0 || z > RZ1) return -1; for (let i = 0; i < BRIDGES.length; i++) if (Math.abs(x - BRIDGES[i].x) < ART_W / 2 + 1.5) return i; return -1; };
export const RAMP_SOLID = 4.6; // approach ramps lower than this are earth-filled
export function groundHeight(x: number, z: number): number {
  if (Math.abs(x) > HALF || Math.abs(z) > HALF) return isWater(x, z) ? WORLD.water : terrY(x, z);
  if (z > RZ0 && z < RZ1) { if (isWater(x, z)) return WORLD.water; if (onBridge(x, z) >= 0 && deckY(z) < RAMP_SOLID) return deckY(z); return 0; }
  if (inRidge(x, z)) return Math.abs(z - RIDGE.zt) < RIDGE.dz ? (Math.abs(z - RIDGE.zt) < ART_W / 2 ? ROAD_Y : 0) : ridgeY(x, z);
  if (blockAt(x, z)) return 0;
  const g = gRoads[gi(z) * GN + gi(x)]; for (let i = 0; i < g.length; i++) { const r = g[i]; if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) return ROAD_Y; }
  return 0;
}
const gRoads = grid<Rect>();
for (const e of edges) { const h = e.w / 2, r = e.ns ? { x0: e.c - h, x1: e.c + h, z0: e.a, z1: e.b } : { x0: e.a, x1: e.b, z0: e.c - h, z1: e.c + h }; put(gRoads, r, r.x0, r.z0, r.x1, r.z1); }
for (const n of nodes) put(gRoads, n as Rect, n.x0, n.z0, n.x1, n.z1);

const inPrism = (q: Prism, x: number, z: number, s: number) => { const p = q.p, n = p.length, X = (x - q.cx) / s + q.cx, Z = (z - q.cz) / s + q.cz; for (let i = 0; i < n; i += 2) { const j = (i + 2) % n; if ((p[j] - p[i]) * (Z - p[i + 1]) - (p[j + 1] - p[i + 1]) * (X - p[i]) < -1e-6) return false; } return true; };
/** Top surface of one prism at a point, or -1e9 outside it. */
export function prismTop(q: Prism, x: number, z: number): number {
  const dx = x - q.cx, dz = z - q.cz; if (dx * dx + dz * dz > q.r * q.r * 1.001 || !inPrism(q, x, z, 1)) return -1e9;
  if (q.top !== 1 && !inPrism(q, x, z, q.top)) { let a = 0, b = 1; for (let i = 0; i < 12; i++) { const m = (a + b) / 2; inPrism(q, x, z, lerp(1, q.top, m)) ? (a = m) : (b = m); } return lerp(q.y0, q.y1, a); }
  if (q.roof === ROOF.flat || q.roof === ROOF.none) return q.y1;
  const x0 = q.p[0], z0 = q.p[1], x1 = q.p[2], z1 = q.p[5], u = (x - x0) / (x1 - x0), v = (z - z0) / (z1 - z0);
  return q.y1 + q.rh * (q.roof === ROOF.gableX ? 1 - Math.abs(2 * v - 1) : q.roof === ROOF.gableZ ? 1 - Math.abs(2 * u - 1) : u);
}
const CRANE_R = 1.4;
export function roofHeight(x: number, z: number): number {
  let h = groundHeight(x, z); if (Math.abs(x) > HALF || Math.abs(z) > HALF) return h;
  if (onBridge(x, z) >= 0) h = Math.max(h, deckY(z)); else if (inRidge(x, z) && x > TUNNEL.x0 && x < TUNNEL.x1) h = Math.max(h, ridgeY(x, z));
  const g = gPrisms[gi(z) * GN + gi(x)]; for (let i = 0; i < g.length; i++) h = Math.max(h, prismTop(g[i], x, z));
  for (const c of cranes) if (Math.abs(x - c.x) < CRANE_R && Math.abs(z - c.z) < CRANE_R) h = Math.max(h, c.h);
  return h;
}
const segD = (px: number, pz: number, ax: number, az: number, bx: number, bz: number) => { const dx = bx - ax, dz = bz - az, t = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz + 1e-9)); return Math.hypot(px - ax - dx * t, pz - az - dz * t); };
export const PYLON_H: Record<Bridge['kind'], number> = { cable: 92, arch: 46, truss: 24, girder: 15 };
export function maxHeight(ax: number, az: number, bx: number, bz: number, width: number): number {
  const w = width / 2, x0 = Math.min(ax, bx) - w, x1 = Math.max(ax, bx) + w, z0 = Math.min(az, bz) - w, z1 = Math.max(az, bz) + w; let h = 0;
  for (let j = gi(z0); j <= gi(z1); j++) for (let i = gi(x0); i <= gi(x1); i++) {
    if (segD(-HALF + (i + 0.5) * CELL, -HALF + (j + 0.5) * CELL, ax, az, bx, bz) > w + CELL) continue;
    const g = gPrisms[j * GN + i]; for (let k = 0; k < g.length; k++) { const q = g[k], t = q.y1 + q.rh + q.para; if (t > h && segD(q.cx, q.cz, ax, az, bx, bz) < w + q.r) h = t; }
  }
  for (const c of cranes) if (segD(c.x, c.z, ax, az, bx, bz) < w + c.jib) h = Math.max(h, c.h + 9);
  for (const b of BRIDGES) if (segD(b.x, clamp((az + bz) / 2, RZ0, RZ1), ax, az, bx, bz) < w + 20 && z1 > RZ0 && z0 < RZ1) h = Math.max(h, PYLON_H[b.kind]);
  const L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / 60) + 1, nx = -(bz - az) / (L || 1), nz = (bx - ax) / (L || 1);
  for (let i = 0; i <= n; i++) for (let s = -1; s <= 1; s++) { const x = lerp(ax, bx, i / n) + nx * w * s, z = lerp(az, bz, i / n) + nz * w * s; if (Math.abs(x) > HALF || Math.abs(z) > HALF) h = Math.max(h, terrY(x, z) + 12); else if (inRidge(x, z)) h = Math.max(h, ridgeY(x, z) + 14); }
  return h;
}
const NAMES: [number, number, string][] = [[0, -880, 'Halden'], [0, -44, 'Kestrel Point'], [-250, 220, 'Aldermoor'], [520, -200, 'Civic Quarter'], [-620, -250, 'Harrow'], [820, -720, 'Foundry Yard'], [-900, -900, 'West Halden'], [-1450, -1750, 'Northgate'], [300, -1700, 'Upper Terrace'], [1300, -1900, 'Larkrise'], [1280, 1330, 'Eastgate'], [200, 1300, 'Southbank'], [-900, 1350, 'Tannery'], [-1500, 150, 'Weir Side'], [-2500, -300, 'Osier Fields'], [-2700, -1700, 'Hollins'], [2800, -900, 'Ashlar Vale'], [2700, 1500, 'Fennmoor'], [600, 2400, 'Coldwell'], [-900, 2500, 'Saltmarsh Rise'], [2100, 2600, 'Pennant Hill'], [-300, -2800, 'Quarrybank'], [1500, 100, 'Merrow'], [2900, 200, 'Tidewell']];
export function districtAt(x: number, z: number): string {
  if (Math.abs(x) > HALF || Math.abs(z) > HALF) return Math.hypot(x, z) > 8000 ? 'Caldmere Range' : 'Outlands';
  switch (cellKind(x, z)) { case 'river': return isWater(x, z) ? 'River Aune' : z < 700 ? 'North Embankment' : 'South Embankment'; case 'ridge': return 'Ashlar Ridge'; case 'air': return 'Meridian Field'; }
  let best = '', d = 1e18; for (const [a, b, n] of NAMES) { const q = (a - x) ** 2 + (b - z) ** 2; if (q < d) { d = q; best = n; } } return best;
}
export const prismsAt = (x: number, z: number) => gPrisms[gi(z) * GN + gi(x)];
export { inRidge, ridgeY, terrY, CONC, BRK, MET, STO, WHT, RFC, pick, inset };
