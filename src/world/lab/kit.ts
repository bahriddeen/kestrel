// Geometry kit for the laboratory. Every part is pushed into a Mesher, which becomes one draw call: colour, metalness,
// roughness, emission and the procedural pattern are per-vertex attributes read by the lab material (material.ts).
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { addBox, addCylinder } from '../../core/physics.ts';

/** Procedural surface patterns (see material.ts). Values from LIGHT on are emissive channels. */
export const P = {
  PAINT: 0, BRUSH: 1, BASALT: 2, OAK: 3, RUBBER: 4, CERAMIC: 5, PERF: 6, FLOOR: 7, LATHE: 8, HAZARD: 9, CONCRETE: 10, GRATE: 11, KNURL: 12, DIAL: 13,
  LIGHT: 20, ACCENT: 21, CHASE: 22, WARN: 23, CHARGE: 24, STAGE: 25, FIRE: 26, TOOL: 27,
} as const;

export interface Mat { c: number; m: number; r: number; p: number; e: number; a: number }
const mat = (c: number, m: number, r: number, p: number, a = 1, e = 0): Mat => ({ c, m, r, p, e, a });
/** Same material, brushed or grained along another axis (0 x, 1 y, 2 z). */
export const along = (m: Mat, a: number): Mat => ({ ...m, a });
export const tint = (m: Mat, c: number): Mat => ({ ...m, c });
export const glow = (c: number, e: number, p: number = P.LIGHT): Mat => mat(c, 0, 0.5, p, 1, e);

export const M = {
  basalt: mat(0x313b38, 0, 0.36, P.BASALT), basaltDark: mat(0x1b2120, 0, 0.5, P.BASALT),
  concrete: mat(0x5a5f5a, 0, 0.8, P.CONCRETE), concreteDark: mat(0x3a403d, 0, 0.82, P.CONCRETE),
  floor: mat(0x2a332f, 0, 0.17, P.FLOOR), floorPlain: mat(0x353c39, 0, 0.36, P.CONCRETE),
  steel: mat(0xaab0ad, 1, 0.34, P.BRUSH), steelDark: mat(0x5c6463, 1, 0.42, P.BRUSH), gun: mat(0x343b3b, 0.85, 0.44, P.PAINT),
  chrome: mat(0xd0d4d2, 1, 0.12, P.PAINT), lathe: mat(0xa4aaa7, 1, 0.3, P.LATHE), latheDark: mat(0x4c5553, 1, 0.38, P.LATHE),
  bronze: mat(0x9b754d, 1, 0.32, P.BRUSH), bronzeLathe: mat(0xa57f54, 1, 0.28, P.LATHE), brass: mat(0xc79e58, 1, 0.24, P.BRUSH), copper: mat(0xbd6e45, 1, 0.3, P.BRUSH),
  oak: mat(0x9a6a40, 0, 0.46, P.OAK), oakDark: mat(0x6b4629, 0, 0.5, P.OAK),
  ceramic: mat(0xd9d0be, 0, 0.27, P.CERAMIC), ceramicGrey: mat(0x9b9a90, 0, 0.36, P.CERAMIC), enamel: mat(0x27483f, 0.05, 0.3, P.PAINT), enamelDark: mat(0x18302a, 0.05, 0.36, P.PAINT),
  black: mat(0x15191a, 0.1, 0.5, P.PAINT), rubber: mat(0x1a1d1d, 0, 0.82, P.RUBBER), leather: mat(0x5a3823, 0, 0.6, P.RUBBER), white: mat(0xe8e4da, 0, 0.6, P.PAINT), red: mat(0x8c2f22, 0.05, 0.4, P.PAINT),
  perf: mat(0x6c7472, 0.9, 0.45, P.PERF), perfDark: mat(0x39403e, 0.7, 0.5, P.PERF), grate: mat(0x59615f, 0.9, 0.48, P.GRATE), knurl: mat(0x8e9592, 1, 0.38, P.KNURL), hazard: mat(0xc58a2c, 0.05, 0.5, P.HAZARD),
  warm: glow(0xffdcb0, 5), amber: glow(0xffa548, 5, P.ACCENT), mint: glow(0xbdf5dc, 4), mintAccent: glow(0x9df0cf, 3, P.ACCENT),
};

export interface Geo { p: number[]; n: number[]; i: number[] }

/** Flips triangles whose winding disagrees with their vertex normals. */
function orient(g: Geo): Geo {
  const { p, n, i } = g;
  for (let t = 0; t < i.length; t += 3) {
    const a = i[t] * 3, b = i[t + 1] * 3, c = i[t + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const d = (uy * vz - uz * vy) * (n[a] + n[b] + n[c]) + (uz * vx - ux * vz) * (n[a + 1] + n[b + 1] + n[c + 1]) + (ux * vy - uy * vx) * (n[a + 2] + n[b + 2] + n[c + 2]);
    if (d < 0) { const k = i[t + 1]; i[t + 1] = i[t + 2]; i[t + 2] = k; }
  }
  return g;
}

/** 44-triangle chamfered box. Faces keep flat normals and the chamfers blend between them, so edges read as machined radii. */
export function boxGeo(w: number, h: number, d: number, c: number): Geo {
  const H = [w / 2, h / 2, d / 2]; c = Math.min(c, w * 0.45, h * 0.45, d * 0.45);
  const g: Geo = { p: [], n: [], i: [] }, id = (ax: number, s: number, u: number, v: number) => (ax * 2 + (s > 0 ? 1 : 0)) * 4 + (u > 0 ? 1 : 0) + (v > 0 ? 2 : 0);
  for (let ax = 0; ax < 3; ax++) for (const s of [-1, 1]) for (const v of [-1, 1]) for (const u of [-1, 1]) {
    const q = [0, 0, 0], U = (ax + 1) % 3, V = (ax + 2) % 3, N = [0, 0, 0]; N[ax] = s; q[ax] = s * H[ax]; q[U] = u * (H[U] - c); q[V] = v * (H[V] - c); g.p.push(...q); g.n.push(...N);
  }
  for (let ax = 0; ax < 3; ax++) for (const s of [-1, 1]) { const a = id(ax, s, -1, -1); g.i.push(a, a + 1, a + 3, a, a + 3, a + 2); }
  for (let ax = 0; ax < 3; ax++) { // edges parallel to ax join face U (sign s) with face V (sign t)
    const U = (ax + 1) % 3, V = (ax + 2) % 3;
    for (const s of [-1, 1]) for (const t of [-1, 1]) {
      const a0 = id(U, s, t, -1), a1 = id(U, s, t, 1), b0 = id(V, t, -1, s), b1 = id(V, t, 1, s); g.i.push(a0, a1, b1, a0, b1, b0);
    }
  }
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) g.i.push(id(0, x, y, z), id(1, y, z, x), id(2, z, x, y));
  return orient(g);
}

/** Revolves a counter-clockwise (r, y) profile around Y. Sharp corners get a bevel with blended normals; shallow ones are smoothed. */
export function latheGeo(pts: [number, number][], seg: number, bevel = 0.006, closed = false, from = 0, arc = Math.PI * 2): Geo {
  const st: number[][] = [], S: { a: [number, number]; b: [number, number]; n: [number, number]; l: number }[] = [];
  const L = closed ? [...pts, pts[0]] : pts;
  for (let k = 0; k + 1 < L.length; k++) { const a = L[k], b = L[k + 1], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); if (l > 1e-6) S.push({ a, b, n: [dy / l, -dx / l], l }); }
  const join = (k: number) => { const o = S[(k + 1) % S.length], s = S[k]; if (!closed && k === S.length - 1) return null; const dot = s.n[0] * o.n[0] + s.n[1] * o.n[1]; return dot > 0.8 ? [s.n[0] + o.n[0], s.n[1] + o.n[1]] : false; };
  S.forEach((s, k) => {
    const j0 = k > 0 ? join(k - 1) : closed ? join(S.length - 1) : null, j1 = join(k), t = Math.min(bevel / s.l, 0.4), ux = s.b[0] - s.a[0], uy = s.b[1] - s.a[1];
    const nrm = (v: number[]) => { const q = Math.hypot(v[0], v[1]) || 1; return [v[0] / q, v[1] / q]; };
    if (j0) { const n = nrm(j0); st.push([s.a[0], s.a[1], n[0], n[1]]); } else { const q = j0 === false ? t : 0; st.push([s.a[0] + ux * q, s.a[1] + uy * q, ...s.n]); }
    if (j1) { const n = nrm(j1); st.push([s.b[0], s.b[1], n[0], n[1]]); } else { const q = j1 === false ? t : 0; st.push([s.b[0] - ux * q, s.b[1] - uy * q, ...s.n]); }
  });
  if (closed) st.push(st[0]);
  const g: Geo = { p: [], n: [], i: [] }, W = seg + 1;
  for (const [r, y, nr, ny] of st) for (let k = 0; k < W; k++) { const a = from + (k / seg) * arc, s = Math.sin(a), c = Math.cos(a); g.p.push(s * r, y, c * r); g.n.push(s * nr, ny, c * nr); }
  for (let j = 0; j + 1 < st.length; j++) {
    const p = st[j], q = st[j + 1]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6) continue;
    for (let k = 0; k < seg; k++) { const a = j * W + k, b = a + 1, c = a + W, d = c + 1; if (p[0] > 1e-6) g.i.push(a, b, d); if (q[0] > 1e-6) g.i.push(a, d, c); }
  }
  return orient(g);
}

/** Round tube along a polyline whose corners are filleted with radius `bend`. */
export function pipeGeo(pts: number[][], r: number, rad = 8, bend = 0.12, cap = true): Geo {
  const V = pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])), path: THREE.Vector3[] = [V[0]];
  for (let k = 1; k + 1 < V.length; k++) {
    const a = V[k].clone().sub(V[k - 1]), b = V[k + 1].clone().sub(V[k]), t = Math.min(bend, a.length() * 0.49, b.length() * 0.49), p0 = V[k].clone().addScaledVector(a.normalize(), -t), p1 = V[k].clone().addScaledVector(b.normalize(), t);
    const n = a.angleTo(b) < 0.12 ? 1 : 5; for (let s = 0; s <= n; s++) { const u = s / n; path.push(p0.clone().multiplyScalar((1 - u) ** 2).addScaledVector(V[k], 2 * u * (1 - u)).addScaledVector(p1, u * u)); }
  }
  path.push(V[V.length - 1]);
  const g: Geo = { p: [], n: [], i: [] }, T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3();
  T.subVectors(path[1], path[0]).normalize(); N.set(Math.abs(T.y) > 0.9 ? 1 : 0, Math.abs(T.y) > 0.9 ? 0 : 1, 0).cross(T).normalize();
  path.forEach((p, k) => {
    T.subVectors(path[Math.min(k + 1, path.length - 1)], path[Math.max(k - 1, 0)]).normalize(); N.addScaledVector(T, -N.dot(T)).normalize(); B.crossVectors(T, N);
    for (let j = 0; j <= rad; j++) { const a = (j / rad) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), x = N.x * c + B.x * s, y = N.y * c + B.y * s, z = N.z * c + B.z * s; g.p.push(p.x + x * r, p.y + y * r, p.z + z * r); g.n.push(x, y, z); }
    if (k) for (let j = 0; j < rad; j++) { const a = (k - 1) * (rad + 1) + j, b = a + rad + 1; g.i.push(a, a + 1, b + 1, a, b + 1, b); }
  });
  if (cap) for (const e of [0, path.length - 1]) { // flat end caps
    const o = g.p.length / 3, q = path[e], d = e ? path[e].clone().sub(path[e - 1]) : path[0].clone().sub(path[1]); d.normalize(); g.p.push(q.x, q.y, q.z); g.n.push(d.x, d.y, d.z);
    for (let j = 0; j <= rad; j++) { const s = (e * (rad + 1) + j) * 3; g.p.push(g.p[s], g.p[s + 1], g.p[s + 2]); g.n.push(d.x, d.y, d.z); if (j) g.i.push(o, o + j, o + j + 1); }
  }
  return orient(g);
}

/** Bevelled extrusion of a 2D shape (XY plane, extruded along +Z and centred on z = 0). */
export function extGeo(shape: THREE.Shape, depth: number, bevel = 0.006, curve = 8): Geo {
  const e = new THREE.ExtrudeGeometry(shape, { depth: Math.max(depth - bevel * 2, 1e-4), bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 1, curveSegments: curve }).translate(0, 0, -depth / 2 + bevel);
  const c = toCreasedNormals(e, 0.55), n = c.attributes.position.count;
  return { p: Array.from(c.attributes.position.array), n: Array.from(c.attributes.normal.array), i: Array.from({ length: n }, (_, k) => k) };
}
export function sphereGeo(r: number, seg = 16, half = false): Geo {
  const n = half ? seg >> 2 : seg >> 1, pts: [number, number][] = []; for (let k = 0; k <= n; k++) { const a = (half ? 0 : -Math.PI / 2) + (k / n) * (half ? Math.PI / 2 : Math.PI); pts.push([Math.max(0, Math.cos(a) * r), Math.sin(a) * r]); }
  return latheGeo(pts, seg);
}
export function poly(pts: number[][], holes: THREE.Path[] = []) { const s = new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], p[1]))); s.holes.push(...holes); return s; }
export const hole = (x: number, y: number, r: number) => new THREE.Path().absarc(x, y, r, 0, Math.PI * 2, true);
export function rrect(w: number, h: number, r: number, x = 0, y = 0) {
  const s = new THREE.Shape(), a = x - w / 2, b = y - h / 2; s.moveTo(a + r, b); s.lineTo(a + w - r, b); s.absarc(a + w - r, b + r, r, -Math.PI / 2, 0, false); s.lineTo(a + w, b + h - r); s.absarc(a + w - r, b + h - r, r, 0, Math.PI / 2, false); s.lineTo(a + r, b + h); s.absarc(a + r, b + h - r, r, Math.PI / 2, Math.PI, false); s.lineTo(a, b + r); s.absarc(a + r, b + r, r, Math.PI, Math.PI * 1.5, false); return s;
}

/** Static axis-aligned blockers, used by the light bake for visibility. [x0,y0,z0,x1,y1,z1] */
export const blockers: number[][] = [];
/** Area emitters for the light bake: position, facing (0 = omni), linear colour times power. */
export const emitters: { p: THREE.Vector3; n: THREE.Vector3; c: THREE.Color; k: number }[] = [];
const tmpV = new THREE.Vector3(), tmpN = new THREE.Vector3(), tmpM = new THREE.Matrix4(), tmpE = new THREE.Euler();
const cache = new Map<string, Geo>();
/** Small parts never need more sides than their radius can show. */
const fine = (seg: number, r: number) => Math.min(seg, Math.round(9 + r * 140));

export class Mesher {
  p: number[] = []; n: number[] = []; c: number[] = []; q: number[] = []; i: number[] = [];
  m = new THREE.Matrix4(); yaw = 0;
  /** Runs fn with a local frame at (x, y, z) turned by yaw. */
  at(x: number, y: number, z: number, yaw: number, fn: () => void) {
    const o = this.m.clone(), w = this.yaw; this.m.multiply(tmpM.makeRotationY(yaw).setPosition(x, y, z)); this.yaw += yaw; fn(); this.m.copy(o); this.yaw = w;
  }
  add(g: Geo, m: Mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, isBox = false) {
    const T = new THREE.Matrix4().makeRotationFromEuler(tmpE.set(rx, ry, rz)).setPosition(x, y, z).premultiply(this.m), o = this.p.length / 3, col = new THREE.Color(m.c);
    const C = [col.r, col.g, col.b].map((v) => Math.round(Math.sqrt(v) * 255)), Q = [m.m * 255, m.r * 255, Math.sqrt(m.e / 32) * 255, m.a + (isBox ? 4 : 0)].map((v) => Math.round(v));
    for (let k = 0; k < g.p.length; k += 3) {
      tmpV.set(g.p[k], g.p[k + 1], g.p[k + 2]).applyMatrix4(T); tmpN.set(g.n[k], g.n[k + 1], g.n[k + 2]).transformDirection(T);
      this.p.push(tmpV.x, tmpV.y, tmpV.z); this.n.push(tmpN.x, tmpN.y, tmpN.z); this.c.push(C[0], C[1], C[2], m.p); this.q.push(Q[0], Q[1], Q[2], Q[3]);
    }
    for (const k of g.i) this.i.push(o + k);
    return this;
  }
  private get(key: string, f: () => Geo) { let g = cache.get(key); if (!g) cache.set(key, (g = f())); return g; }
  box(m: Mat, x: number, y: number, z: number, w: number, h: number, d: number, c = 0.008, rx = 0, ry = 0, rz = 0) { return this.add(this.get(`b${w},${h},${d},${c}`, () => boxGeo(w, h, d, c)), m, x, y, z, rx, ry, rz, true); }
  /** Box from corner to corner. */
  bb(m: Mat, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c = 0.008) { return this.box(m, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), c); }
  cyl(m: Mat, x: number, y: number, z: number, r: number, h: number, seg = 20, ax: 'x' | 'y' | 'z' = 'y', c = 0.006, r1 = r) {
    seg = fine(seg, Math.max(r, r1)); return this.add(this.get(`c${r},${h},${seg},${c},${r1}`, () => latheGeo([[0, -h / 2], [r, -h / 2], [r1, h / 2], [0, h / 2]], seg, c)), m, x, y, z, ax === 'z' ? Math.PI / 2 : 0, 0, ax === 'x' ? -Math.PI / 2 : 0);
  }
  /** Flat ring / washer / pipe: inner radius ri, outer ro. */
  ring(m: Mat, x: number, y: number, z: number, ri: number, ro: number, h: number, seg = 48, ax: 'x' | 'y' | 'z' = 'y', c = 0.006) {
    seg = fine(seg, ro); return this.add(this.get(`r${ri},${ro},${h},${seg},${c}`, () => latheGeo([[ri, -h / 2], [ro, -h / 2], [ro, h / 2], [ri, h / 2]], seg, c, true)), m, x, y, z, ax === 'z' ? Math.PI / 2 : 0, 0, ax === 'x' ? -Math.PI / 2 : 0);
  }
  lathe(m: Mat, x: number, y: number, z: number, pts: [number, number][], seg = 32, bevel = 0.006, closed = false, from = 0, arc = Math.PI * 2, ax: 'x' | 'y' | 'z' = 'y') { return this.add(latheGeo(pts, seg, bevel, closed, from, arc), m, x, y, z, ax === 'z' ? Math.PI / 2 : 0, 0, ax === 'x' ? -Math.PI / 2 : 0); }
  pipe(m: Mat, pts: number[][], r: number, bend = 0.12, rad = 8) { return this.add(pipeGeo(pts, r, rad, bend), m); }
  ext(m: Mat, s: THREE.Shape, depth: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, bevel = 0.006, curve = 8) { return this.add(extGeo(s, depth, bevel, curve), m, x, y, z, rx, ry, rz); }
  sph(m: Mat, x: number, y: number, z: number, r: number, seg = 16) { return this.add(this.get(`s${r},${seg}`, () => sphereGeo(r, seg)), m, x, y, z); }
  /** Hex-socket cap screw standing on a surface, axis ax. */
  bolt(m: Mat, x: number, y: number, z: number, r = 0.014, ax: 'x' | 'y' | 'z' = 'y') {
    return this.add(this.get(`k${r}`, () => latheGeo([[0, -r * 0.6], [r, -r * 0.6], [r, r * 0.6], [r * 0.55, r * 0.6], [r * 0.5, r * 0.1], [0, r * 0.1]], 8, r * 0.18)), m, x, y, z, ax === 'z' ? Math.PI / 2 : 0, 0, ax === 'x' ? -Math.PI / 2 : 0);
  }
  /** Box collider (follows the local frame's yaw) that also blocks baked light. */
  solid(x: number, y: number, z: number, w: number, h: number, d: number, tag = 'metal', block = true) {
    tmpV.set(x, y, z).applyMatrix4(this.m); const c = addBox(tmpV.x, tmpV.y, tmpV.z, w, h, d, { yaw: this.yaw, tag });
    if (block) { const s = Math.abs(Math.sin(this.yaw)), k = Math.abs(Math.cos(this.yaw)), W = (w * k + d * s) / 2, D = (w * s + d * k) / 2; blockers.push([tmpV.x - W, tmpV.y - h / 2, tmpV.z - D, tmpV.x + W, tmpV.y + h / 2, tmpV.z + D]); }
    return c;
  }
  post(x: number, y: number, z: number, r: number, h: number, tag = 'metal') { tmpV.set(x, y, z).applyMatrix4(this.m); return addCylinder(tmpV.x, tmpV.y, tmpV.z, r, h, { tag }); }
  /** Registers a baked area light at a local position. */
  lamp(x: number, y: number, z: number, nx: number, ny: number, nz: number, color: number, power: number) {
    emitters.push({ p: new THREE.Vector3(x, y, z).applyMatrix4(this.m), n: nx || ny || nz ? new THREE.Vector3(nx, ny, nz).transformDirection(this.m) : new THREE.Vector3(), c: new THREE.Color(color), k: power });
  }
  geometry() {
    const g = new THREE.BufferGeometry(), nn = new Int8Array((this.n.length / 3) * 4);
    for (let k = 0, j = 0; k < this.n.length; k += 3, j += 4) for (let a = 0; a < 3; a++) nn[j + a] = Math.round(this.n[k + a] * 127);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p), 3)); g.setAttribute('normal', new THREE.BufferAttribute(nn, 4, true));
    g.setAttribute('aC', new THREE.BufferAttribute(new Uint8Array(this.c), 4, true)); g.setAttribute('aP', new THREE.BufferAttribute(new Uint8Array(this.q), 4, true));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(this.i), 1)); g.computeBoundingSphere(); g.computeBoundingBox();
    this.p = []; this.n = []; this.c = []; this.q = []; this.i = [];
    return g;
  }
  mesh(m: THREE.Material, cast = false) { const o = new THREE.Mesh(this.geometry(), m); o.castShadow = cast; o.receiveShadow = true; return o; }
  instanced(m: THREE.Material, count: number, cast = true) { const o = new THREE.InstancedMesh(this.geometry(), m, count); o.castShadow = cast; o.receiveShadow = true; o.frustumCulled = false; return o; }
}
