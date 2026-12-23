// Vegetation, street furniture, vehicle and people prototypes, and their deterministic placement.
import * as THREE from 'three';
import { hash, lerp, rng } from '../../core/math.ts';
import { Geo } from './mesh.ts';
import { cityMat, kitMat } from './mats.ts';
import { AIR, BRIDGES, HALF, LOOKOUT, RIDGE, TUNNEL, blocks, cityR, edges, fbm, groundHeight, prismsAt, prismTop, ridgeY, riverHW, riverZ, type Block, type Edge, type Node } from './plan.ts';

export const TILE = 250, TN = (2 * HALF) / TILE;
export const tileOf = (x: number, z: number) => Math.min(TN - 1, Math.max(0, Math.floor((z + HALF) / TILE))) * TN + Math.min(TN - 1, Math.max(0, Math.floor((x + HALF) / TILE)));

// ---------------------------------------------------------------- foliage
function leafAtlas() {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d')!, r = rng(12);
  g.clearRect(0, 0, 512, 256); g.fillStyle = 'rgba(70,90,40,0.02)'; g.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 150; i++) { const a = r() * 6.28, d = Math.sqrt(r()) * 100, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d, s = 9 + r() * 9, l = 0.45 + 0.55 * (i / 150); g.save(); g.translate(x, y); g.rotate(a + (r() - 0.5) * 2); g.fillStyle = `rgb(${105 * l + r() * 26},${142 * l + r() * 20},${50 * l + r() * 12})`; g.beginPath(); g.moveTo(-s, 0); g.quadraticCurveTo(0, -s * 0.62, s, 0); g.quadraticCurveTo(0, s * 0.62, -s, 0); g.fill(); g.strokeStyle = `rgba(190,205,120,${0.25 * l})`; g.lineWidth = 1; g.beginPath(); g.moveTo(-s, 0); g.lineTo(s, 0); g.stroke(); g.restore(); }
  for (let y = 0; y < 256; y += 2) for (let x = 256; x < 512; x += 3) { const v = 60 + 46 * hash(x, y >> 4) + 22 * r(); g.fillStyle = `rgb(${v},${v * 0.86},${v * 0.7})`; g.fillRect(x, y, 3, 2); }
  g.lineCap = 'round'; const L = (x0: number, y0: number, x1: number, y1: number, w: number, k: number) => { g.strokeStyle = `rgb(${52 * k},${82 * k},${44 * k})`; g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }; // lower half: needle spray, trunk end at the bottom
  for (let i = 0; i < 26; i++) for (const s of [-1, 1]) { const y = 500 - i * 8.6, l = (26 + 84 * Math.sin(Math.min(1, (i + 3) / 16) * 1.57)) * (1 - i / 27) + 10, x1 = 128 + s * l, y1 = y - l * 0.62; for (let q = 0; q < l; q += 3.2) { const f = q / l, x = 128 + s * l * f, Y = y - l * 0.62 * f, k = 0.62 + 0.55 * f + r() * 0.3; L(x, Y, x + s * (3 + 7 * r()), Y - 11 - 5 * r(), 1.8, k); L(x, Y, x + s * 11, Y + 3 - 4 * r(), 1.8, k * 0.85); } L(128, y, x1, y1, 1.6, 0.6); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
type Tri = { p: number[]; n: number[]; uv: number[]; k: number[]; i: number[] };
const push = (t: Tri, p: number[], n: number[], u: number, v: number, k: number) => { t.p.push(p[0], p[1], p[2]); t.n.push(n[0], n[1], n[2]); t.uv.push(u, v < 0 ? -v / 2 : 0.5 + v / 2); t.k.push(k); return t.k.length - 1; };
const toGeo = (t: Tri) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(t.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(t.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(t.uv, 2)); g.setAttribute('aK', new THREE.Float32BufferAttribute(t.k, 1)); g.setIndex(t.i); g.computeBoundingSphere(); return g; };
function limb(t: Tri, a: number[], b: number[], r0: number, r1: number, n: number) { const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(), u = new THREE.Vector3(1, 0, 0).cross(d).normalize(), v = d.clone().cross(u), at = t.k.length; for (let i = 0; i <= n; i++) { const q = (i / n) * 6.2832, c = Math.cos(q), s = Math.sin(q), N = [u.x * c + v.x * s, u.y * c + v.y * s, u.z * c + v.z * s]; push(t, a.map((x, j) => x + N[j] * r0), N, 0.55 + (i / n) * 0.4, 0.05, 0); push(t, b.map((x, j) => x + N[j] * r1), N, 0.55 + (i / n) * 0.4, 0.95, 0); } for (let i = 0; i < n; i++) { const k = at + i * 2; t.i.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); } }
/** Broadleaf about 8 m tall: branching trunk and leaf-cluster cards with canopy-shaped normals. */
function broadleaf(): THREE.BufferGeometry {
  const t: Tri = { p: [], n: [], uv: [], k: [], i: [] }, r = rng(5), lumps: number[][] = [[0, 6.3, 0, 1.9]]; limb(t, [0, -0.2, 0], [0.1, 2.7, 0.05], 0.2, 0.14, 7);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.28 + r(), R = 1.35 + r() * 0.5, y = 4.1 + r() * 1.7; lumps.push([Math.cos(a) * R, y, Math.sin(a) * R, 1.3 + r() * 0.4]); limb(t, [0.1, 2.4 + r() * 0.3, 0.05], [Math.cos(a) * R * 0.8, y - 0.3, Math.sin(a) * R * 0.8], 0.085, 0.03, 4); }
  for (const [x, y, z, R] of lumps) for (let i = 0; i < 15; i++) { const u = r() * 2 - 1, a = r() * 6.28, q = Math.sqrt(1 - u * u), n = new THREE.Vector3(Math.cos(a) * q, u * 0.9 + 0.12, Math.sin(a) * q), c = new THREE.Vector3(x, y, z).addScaledVector(n, R * (0.55 + 0.4 * r())), s = 0.62 + r() * 0.38;
    const f = n.clone().add(new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(1.3)).normalize(), U = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).cross(f).normalize().multiplyScalar(s), V = f.clone().cross(U).normalize().multiplyScalar(s), N = c.clone().sub(new THREE.Vector3(0, 4.4, 0)).normalize().multiplyScalar(0.8).addScaledVector(f, 0.25).normalize().toArray(), k = 0.35 + 0.65 * Math.min(1, c.clone().sub(new THREE.Vector3(0, 4.6, 0)).length() / 3), at = t.k.length;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) push(t, c.clone().addScaledVector(U, sx).addScaledVector(V, sy).toArray(), N, 0.25 + sx * 0.23, 0.5 + sy * 0.46, k); t.i.push(at, at + 1, at + 2, at, at + 2, at + 3); }
  return toGeo(t);
}
function conifer(): THREE.BufferGeometry { const t: Tri = { p: [], n: [], uv: [], k: [], i: [] }, r = rng(8); limb(t, [0, -0.2, 0], [0, 9.6, 0], 0.17, 0.03, 6);
  for (let l = 0; l < 13; l++) { const y = 1.35 + l * 0.65, R = 2.3 * (1 - l / 13.6), m = l < 8 ? 8 : 6; for (let i = 0; i < m; i++) { const a = (i / m) * 6.28 + l * 0.7 + r() * 0.3, d = [Math.cos(a), Math.sin(a)], w = R * 0.44 + 0.08, N = new THREE.Vector3(d[0], 0.75, d[1]).normalize().toArray(), at = t.k.length; push(t, [-d[1] * w * 0.7, y + 0.35, d[0] * w * 0.4], N, 0.02, -0.03, 0.35); push(t, [d[1] * w * 0.7, y + 0.35, -d[0] * w * 0.4], N, 0.48, -0.03, 0.35); push(t, [d[0] * R + d[1] * w, y - R * 0.32, d[1] * R - d[0] * w], N, 0.48, -0.97, 0.95); push(t, [d[0] * R - d[1] * w, y - R * 0.32, d[1] * R + d[0] * w], N, 0.02, -0.97, 0.95); t.i.push(at, at + 1, at + 2, at, at + 2, at + 3); } }
  return toGeo(t); }
/** Far silhouettes: displaced lumps, a trunk stub and a dark disc standing in for the contact shadow. */
function blob(con: boolean): THREE.BufferGeometry { const t: Tri = { p: [], n: [], uv: [], k: [], i: [] }, L = con ? [[0, 3.4, 0, 1.7, 2.4], [0, 6.6, 0, 1, 2.6]] : [[0.3, 4.4, 0.2, 2.5, 1.7], [-0.4, 5.9, -0.3, 1.9, 1.6]];
  for (const [x, y, z, R, H] of L) { const g = new THREE.IcosahedronGeometry(1, 0), p = g.getAttribute('position'); for (let i = 0; i < p.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(p, i), k = 0.82 + 0.36 * hash(Math.round(v.x * 9), Math.round(v.y * 9), Math.round(v.z * 9)); const n = v.clone().normalize(); t.i.push(push(t, [x + v.x * R * k, y + v.y * H * k, z + v.z * R * k], n.toArray(), 0.25, 0.5, 0.55 + 0.4 * (v.y * 0.5 + 0.5))); } }
  const at = t.k.length; for (let i = 0; i < 6; i++) push(t, [Math.cos(i * 1.047) * 2.3, 0.08, Math.sin(i * 1.047) * 2.3], [0, 1, 0], 0.7, 0.5, -1); for (let i = 1; i < 5; i++) t.i.push(at, at + i + 1, at + i); return toGeo(t); }

const TREE_V = /* glsl */ `attribute float aK; varying float vK; varying vec3 vT; float hs(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }`;
const sway = `{ vec3 o_ = instanceMatrix[3].xyz; float ph = o_.x * .13 + o_.z * .17, wl = length(uWind), s_ = .012 * wl * (sin(uTime * 1.3 + ph) + .5 * sin(uTime * 2.9 + ph * 2.)) ; float hh = max(position.y - 1.5, 0.); transformed.xz += normalize(uWind + 1e-3) * s_ * hh * .32; transformed += normal * sin(uTime * 4.1 + position.x * 3. + position.z * 2. + ph) * .012 * wl * step(.01, aK) * .3; `;
const treeColor = /* glsl */ `{ float h = vT.x; if (vK < -.5) { diffuseColor = vec4(vec3(.012,.016,.008), 1.); } else if (vK > .01) { diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(.4,.5,.1))), diffuseColor.rgb, .72) * mix(vec3(.52,.62,.42), vec3(.9,.8,.42), h); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.7,.95,.5), step(.9, vT.y)); diffuseColor.rgb *= mix(.4, 1.12, vK); TREEFAR diffuseColor.rgb *= 1. - .25 * uWet; } }`;
const treeEm = `if (vK > .01) { vec3 v_ = normalize(vW - cameraPosition); totalEmissiveRadiance += diffuseColor.rgb * uSunColor * pow(max(dot(v_, uSunDir), 0.), 3.) * .22 * vK; } totalEmissiveRadiance += diffuseColor.rgb * street(vW) * 1.2;`;
const vEnd = `vK = aK; { vec2 o_ = instanceMatrix[3].xz; vT = vec3(hs(o_), hs(o_ + 3.7), 0.); }`;
let leafT: THREE.Texture;
export let treeNear: THREE.Material, treeFar: THREE.Material, treeGeo: THREE.BufferGeometry[], blobGeo: THREE.BufferGeometry[];
export function initTrees() {
  leafT = leafAtlas(); treeGeo = [broadleaf(), conifer()]; blobGeo = [blob(false), blob(true)];
  treeNear = cityMat(new THREE.MeshStandardMaterial({ map: leafT, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.8 }), { key: 'treeN', vHead: TREE_V, vertex: `${sway} if (distance(o_.xz, uEye.xz) > uFar.x) transformed *= 0.; }`, vEnd, fHead: 'varying float vK; varying vec3 vT;', color: treeColor.replace('TREEFAR', ''), emissive: treeEm, normal: 'normal = normalize(vNormal);' });
  treeFar = cityMat(new THREE.MeshStandardMaterial({ roughness: 0.9 }), { key: 'treeF', vHead: TREE_V, vertex: `${sway} float d_ = distance(o_.xz, uEye.xz); transformed *= step(uFar.x, d_) * smoothstep(uFar.y, uFar.y * .86, d_); }`, vEnd, fHead: 'varying float vK; varying vec3 vT;', color: treeColor.replace('TREEFAR', 'diffuseColor.rgb = vec3(.115,.155,.042) * mix(vec3(.62,.8,.5), vec3(1.05,1.,.55), h) * mix(.3, 1.1, vK) * (.45 + 1.1 * fbm(vW.xz * 1.1 + vW.y * 1.3));'), emissive: treeEm, normal: `normal = normalize(normal + mat3(viewMatrix) * (vec3(vnoise3(vW * 1.6), vnoise3(vW * 1.6 + 9.), vnoise3(vW * 1.6 + 21.)) - .5) * 1.3);` });
}
/** x, y, z, scale, height ratio, yaw, species for every tree in the city, bucketed by tile. */
export const trees: number[][] = Array.from({ length: TN * TN }, () => []);
const T = (x: number, z: number, s: number, h: number, sp = 0, y = 0) => { if (Math.abs(x) < HALF && Math.abs(z) < HALF) trees[tileOf(x, z)].push(x, y, z, s, h, hash(x * 100, z * 100) * 6.28, sp); };
const free = (x: number, z: number, m = 1.5) => { const g = prismsAt(x, z); for (let i = 0; i < g.length; i++) { const q = g[i]; if (Math.hypot(x - q.cx, z - q.cz) < q.r + m && (prismTop(q, x, z) > 0 || prismTop(q, x + m, z) > 0 || prismTop(q, x - m, z) > 0 || prismTop(q, x, z + m) > 0 || prismTop(q, x, z - m) > 0)) return false; } return true; };
export function plantTrees() {
  for (const b of blocks) {
    const r = rng(b.id * 131 + 5), w = b.x1 - b.x0, d = b.z1 - b.z0, den = b.type === 'ind' ? 0.25 : b.type === 'tower' ? 0.6 : 0.82, off = b.type === 'house' ? 1.7 : 1.5, base = b.type === 'tower' ? 0.74 : 0.86;
    if (b.type !== 'plaza') for (let s = 0; s < 4; s++) { const L = s < 2 ? w : d, sp = 11 + (b.id % 4); for (let a = 8; a < L - 7; a += sp) { if (r() > den) continue; const g = (s < 2 ? b.x0 : b.z0) + a, m = (((g - (s === 0 || s === 2 ? 0 : 15)) % 30) + 30) % 30; if (m < 2.4 || m > 27.6) continue; const k = base * (0.8 + r() * 0.42); s === 0 ? T(g, b.z0 + off, k, 1 + r() * 0.25) : s === 1 ? T(g, b.z1 - off, k, 1 + r() * 0.25) : s === 2 ? T(b.x0 + off, g, k, 1 + r() * 0.25) : T(b.x1 - off, g, k, 1 + r() * 0.25); } }
    if (b.type === 'house' || b.type === 'resi') { const n = (w * d) / (b.type === 'house' ? 330 : 420); for (let i = 0; i < n; i++) { const x = lerp(b.x0 + 6, b.x1 - 6, r()), z = lerp(b.z0 + 6, b.z1 - 6, r()); if (free(x, z, 2.6) && !b.drives.some((q) => x > q.x0 - 1.5 && x < q.x1 + 1.5 && z > q.z0 - 1.5 && z < q.z1 + 1.5)) T(x, z, 0.55 + r() * 0.6, 0.9 + r() * 0.35, r() < 0.12 ? 1 : 0); } }
    if (b.type === 'park') { const n = (w * d) / 105, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, hx = w / 2, hz = d / 2; for (let i = 0; i < n; i++) { const x = lerp(b.x0 + 6, b.x1 - 6, r()), z = lerp(b.z0 + 6, b.z1 - 6, r()), qx = (x - cx) / hx, qz = (z - cz) / hz, rr = Math.hypot(qx, qz), wv = 0.06 * Math.sin(Math.atan2(qz, qx) * 5 + b.sd * 9), m = Math.min(Math.abs(rr - 0.66 - wv) * Math.min(hx, hz), Math.abs(qx - 0.12 * Math.sin(qz * 4)) * hx, Math.abs(qz - 0.16 * Math.sin(qx * 3)) * hz); if (m < 3.4 || fbm(x / 38, z / 38, 3, 3) < 0.41 || (b.pond && ((x - b.pond.x) / (b.pond.rx + 4)) ** 2 + ((z - b.pond.z) / (b.pond.rz + 4)) ** 2 < 1)) continue; if (Math.hypot(x - (cx - 60), z - (cz + 60)) < 13) continue; T(x, z, 0.85 + r() * 0.7, 0.95 + r() * 0.3, r() < 0.14 ? 1 : 0); } }
    if (b.type === 'plaza') for (let i = 0; i < 16; i++) { const a = ((i + 0.5) / 16) * Math.PI * 2, R = i % 2 ? 54 : 40, x = Math.sin(a) * R, z = -44 - Math.cos(a) * R; if (Math.hypot(x - 21, z + 4) < 9) continue; for (const s of [-3, 0, 3]) T(x + Math.cos(a) * s, z + Math.sin(a) * s, 0.5 + r() * 0.14, 1.05, 0, 0.45); }
  }
  const r = rng(99); // ridge woods, riverside rows, open country
  for (let i = 0; i < 5200; i++) { const x = RIDGE.x0 + 10 + r() * (RIDGE.nx * RIDGE.dx - 20), z = RIDGE.z0 + 10 + r() * (RIDGE.nz * RIDGE.dz - 20), y = ridgeY(x, z); if (fbm(x / 80, z / 80, 3, 7) < 0.44 || Math.hypot(x - LOOKOUT.x, z - LOOKOUT.z) < 28 || (Math.abs(z - RIDGE.zt) < 17 && (x < TUNNEL.x0 + 3 || x > TUNNEL.x1 - 3))) continue; T(x, z, 0.8 + r() * 0.7, 1 + r() * 0.3, y > 45 || r() < 0.35 ? 1 : 0, y - 0.2); }
  for (let x = -3950; x < 3950; x += 13) for (const s of [-1, 1]) { const e = riverZ(x) + s * (riverHW(x) + 13.5); if (BRIDGES.some((b) => Math.abs(b.x - x) < 17)) continue; if (r() < 0.75 && free(x, e, 3)) T(x, e, 0.8 + r() * 0.4, 1 + r() * 0.2); for (let k = 0; k < 11; k++) { const d = 24 + r() * 230, X = x + r() * 13, z = riverZ(X) + s * (riverHW(X) + d), lim = s < 0 ? 418 : 982, mod = (((X + d * 0.6) % 120) + 120) % 120; if ((s < 0 ? z > lim : z < lim) && Math.abs(d - 19 - 4 * Math.sin(X * 0.03)) > 3.5 && Math.abs(d - 64 - 14 * Math.sin(X * 0.011)) > 4 && Math.abs(mod - 60) > 4 && !BRIDGES.some((b) => Math.abs(b.x - X) < 17) && fbm(X / 55, z / 55, 2, 4) > 0.37 && free(X, z, 4)) T(X, z, 0.8 + r() * 0.75, 1 + r() * 0.3, r() < 0.12 ? 1 : 0); } }
  for (let i = 0; i < 26000; i++) { const x = (r() * 2 - 1) * 3990, z = (r() * 2 - 1) * 3990; if (Math.hypot(x, z) < cityR(Math.atan2(z, x)) + 40 || (z > 400 && z < 1000) || (x > AIR.x0 - 60 && x < AIR.x1 + 20 && z > AIR.z0 - 20 && z < AIR.z1 + 60)) continue; const g = [Math.abs((((x / 210) % 1) + 1) % 1 - 0.5), Math.abs((((z / 150) % 1) + 1) % 1 - 0.5)]; if (fbm(x / 260, z / 260, 3, 13) < 0.53 && Math.max(g[0], g[1]) < 0.46) continue; if (groundHeight(x, z) !== 0 || !free(x, z, 3)) continue; T(x, z, 0.9 + r() * 0.7, 1 + r() * 0.3, fbm(x / 400, z / 400, 2, 3) > 0.5 ? 1 : 0); }
}
export const compose = (x: number, y: number, z: number, yaw: number, sx: number, sy: number, out: Float32Array | number[], at: number) => { const c = Math.cos(yaw), s = Math.sin(yaw); out[at] = c * sx; out[at + 1] = 0; out[at + 2] = -s * sx; out[at + 3] = 0; out[at + 4] = 0; out[at + 5] = sy; out[at + 6] = 0; out[at + 7] = 0; out[at + 8] = s * sx; out[at + 9] = 0; out[at + 10] = c * sx; out[at + 11] = 0; out[at + 12] = x; out[at + 13] = y; out[at + 14] = z; out[at + 15] = 1; };
/** Instanced trees for a set of tiles; `lod` 0 near, 1 far. */
export function treeMeshes(tiles: number[], lod: 0 | 1, thin = 1): THREE.InstancedMesh[] {
  const out: THREE.InstancedMesh[] = [];
  for (let sp = 0; sp < 2; sp++) { const a: number[] = []; let n = 0; for (const t of tiles) { const q = trees[t]; for (let i = 0; i < q.length; i += 7) if (q[i + 6] === sp && (thin >= 1 || hash(i, t, 3) < thin)) compose(q[i], q[i + 1], q[i + 2], q[i + 5], q[i + 3], q[i + 3] * q[i + 4], a, 16 * n++); } if (!n) continue;
    const m = new THREE.InstancedMesh(lod ? blobGeo[sp] : treeGeo[sp], lod ? treeFar : treeNear, 0); m.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(a), 16); m.count = n; m.computeBoundingSphere(); m.castShadow = !lod; m.receiveShadow = true; out.push(m); }
  return out;
}

// ---------------------------------------------------------------- street furniture prototypes
const g = new Geo('kit', 1 << 12);
const PR = (f: () => void) => () => { g.reset(); f(); return g.finish()!; };
const lampArm = (h: number, a: number) => { g.mat(0x3a4146, 0.45, 0.7); g.cyl(0, 0, 0, 0.13, 0.12, 0.9, 6, false); g.cyl(0, 0.9, 0, 0.09, 0.06, h - 1, 5, false); g.beam(0, h - 0.3, 0, 0, h + 0.15, a * 0.75, 0.09); g.beam(0, h + 0.15, a * 0.75, 0, h + 0.1, a, 0.08); g.box(0, h + 0.06, a + 0.25, 0.34, 0.12, 0.85); g.mat(0xffd2a0, 0.4, 0, 1, 2); g.box(0, h - 0.015, a + 0.25, 0.26, 0.03, 0.72); };
export const PROTO = {
  lampA: PR(() => { lampArm(9, 2.2); }), lampL: PR(() => { lampArm(6.6, 1.2); }),
  signal: PR(() => { // pole at the kerb; the arm reaches over the lanes towards -X (the driver's left), heads face +Z
    g.mat(0x34393c, 0.5, 0.6); g.cyl(0, 0, 0, 0.14, 0.11, 6.1, 8); g.beam(0, 5.8, 0, -6.6, 6, 0, 0.13); for (const [x, y] of [[-6.2, 5.55], [-3, 5.5], [-0.32, 3]]) { g.mat(0x15181a, 0.6, 0.3); g.box(x, y, 0.05, 0.36, 1.08, 0.24); g.box(x, y, -0.06, 0.62, 1.36, 0.03); [0xff2a18, 0xffa41c, 0x2dff7a].forEach((c, i) => { g.mat(c, 0.4, 0, 0.9, 10 + i); const yy = y + 0.33 - i * 0.33; g.quad(x - 0.11, yy - 0.11, 0.176, x + 0.11, yy - 0.11, 0.176, x + 0.11, yy + 0.11, 0.176, x - 0.11, yy + 0.11, 0.176); g.mat(0x15181a, 0.6); g.quad(x - 0.13, yy + 0.13, 0.36, x + 0.13, yy + 0.13, 0.36, x + 0.13, yy + 0.15, 0.17, x - 0.13, yy + 0.15, 0.17); }); }
    g.mat(0x15181a, 0.6); g.box(-0.02, 2.5, -0.2, 0.3, 0.34, 0.18); g.mat(0xf2f2ff, 0.4, 0, 0.35, 13); g.quad(0.1, 2.36, -0.3, -0.14, 2.36, -0.3, -0.14, 2.62, -0.3, 0.1, 2.62, -0.3); }),
  hydrant: PR(() => { g.mat(0xa8452c, 0.5, 0.2); g.cyl(0, 0, 0, 0.17, 0.15, 0.08, 10); g.cyl(0, 0.08, 0, 0.11, 0.11, 0.5, 10); g.cyl(0, 0.58, 0, 0.14, 0.04, 0.16, 10); g.beam(-0.2, 0.42, 0, 0.2, 0.42, 0, 0.1, 8); }),
  bench: PR(() => { g.mat(0x8a6240, 0.7); for (let i = 0; i < 4; i++) g.box(0, 0.45, -0.18 + i * 0.12, 1.7, 0.04, 0.09); for (let i = 0; i < 3; i++) g.box(0, 0.62 + i * 0.13, -0.27 - i * 0.03, 1.7, 0.09, 0.03); g.mat(0x2c3032, 0.5, 0.7); for (const x of [-0.7, 0.7]) { g.box(x, 0.22, 0, 0.06, 0.44, 0.44); g.box(x, 0.66, -0.3, 0.06, 0.5, 0.05); } }),
  bin: PR(() => { g.mat(0x2f3b38, 0.5, 0.4); g.cyl(0, 0, 0, 0.24, 0.27, 0.85, 10); g.mat(0x151817, 0.7); g.cyl(0, 0.85, 0, 0.29, 0.2, 0.14, 10); }),
  bollard: PR(() => { g.mat(0x3a3f42, 0.45, 0.6); g.cyl(0, 0, 0, 0.075, 0.07, 0.85, 8); g.mat(0xd8dad8, 0.4); g.cyl(0, 0.7, 0, 0.078, 0.076, 0.07, 8, false); }),
  bus: PR(() => { g.mat(0x3c4347, 0.4, 0.7); for (const x of [-1.9, 1.9]) for (const z of [-0.65, 0.6]) g.box(x, 1.2, z, 0.07, 2.4, 0.07); g.box(0, 2.45, 0, 4.2, 0.1, 1.6); g.mat(0xa9bcbc, 0.07, 0, 0, 8); g.box(0, 1.25, -0.66, 3.7, 2, 0.03); g.box(-1.9, 1.25, 0, 0.03, 2, 1.1); g.mat(0x8a6240, 0.7); g.box(0, 0.48, -0.42, 2.8, 0.06, 0.36); g.mat(0xf4f0e2, 0.4, 0, 0.13, 2); g.box(1.9, 1.3, 0, 0.09, 1.7, 1.15); g.mat(0xfff2dc, 0.4, 0, 0.5, 2); g.box(0, 2.385, 0, 3.4, 0.03, 0.12); g.mat(0x2f6f66, 0.5); g.box(2.5, 1.4, 0.4, 0.06, 2.8, 0.06); g.box(2.5, 2.6, 0.4, 0.04, 0.5, 0.42); }),
  sign: PR(() => { g.mat(0x8b9093, 0.4, 0.7); g.cyl(0, 0, 0, 0.035, 0.035, 2.9, 6); g.mat(0x27544f, 0.5); g.box(0, 2.72, 0.05, 0.95, 0.24, 0.03); g.mat(0xe8e8e4, 0.5); g.box(0, 2.3, 0.05, 0.42, 0.5, 0.03); g.mat(0xa33a2a, 0.5); g.box(0, 2.35, 0.07, 0.3, 0.12, 0.01); }),
  cafe: PR(() => { g.mat(0xb9a98a, 0.6); g.cyl(0, 0.7, 0, 0.42, 0.42, 0.04, 12); g.mat(0x2c3032, 0.5, 0.6); g.cyl(0, 0, 0, 0.04, 0.04, 2.3, 6); g.cyl(0, 0, 0, 0.25, 0.22, 0.05, 10); for (let i = 0; i < 3; i++) { const a = i * 2.1; g.mat(0x59452f, 0.7); g.box(Math.cos(a) * 0.75, 0.44, Math.sin(a) * 0.75, 0.38, 0.04, 0.38, a); g.box(Math.cos(a) * 0.93, 0.66, Math.sin(a) * 0.93, 0.05, 0.42, 0.36, -a); g.box(Math.cos(a) * 0.75, 0.22, Math.sin(a) * 0.75, 0.3, 0.42, 0.04, a); } g.mat(0xffffff, 0.9, 0, 0, 1); g.cyl(0, 2.05, 0, 1.45, 0.06, 0.5, 8, false); g.mat(0x9a9a92, 0.9); for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.2832, b = ((i + 1) / 8) * 6.2832; g.tri(g.v(Math.cos(a) * 1.44, 2.04, Math.sin(a) * 1.44, 0, -1, 0), g.v(Math.cos(b) * 1.44, 2.04, Math.sin(b) * 1.44, 0, -1, 0), g.v(0, 2.5, 0, 0, -1, 0)); } }),
  planter: PR(() => {
    const r = rng(41); g.mat(0x8f8a80, 0.7); for (const k of [-1, 1]) { g.box(0, 0.28, k * 0.27, 1.5, 0.56, 0.06); g.box(k * 0.72, 0.28, 0, 0.06, 0.56, 0.48); } g.mat(0x2a2019, 0.95); g.box(0, 0.24, 0, 1.4, 0.48, 0.5);
    // one petal or leaf: a blade folded along its middle, lit from both sides
    const blade = (x: number, y: number, z: number, a: number, up: number, l: number, w: number) => { const c = Math.cos(a), s = Math.sin(a), h = Math.cos(up) * l, e = Math.sin(up) * l, tx = x + c * h, ty = y + e, tz = z + s * h, mx = x + c * h * 0.5, my = y + e * 0.62, mz = z + s * h * 0.5, nx = c * 0.35, ny = 0.86, nz = s * 0.35; for (const k of [1, -1]) { const p = g.v(x, y, z, nx, ny, nz), q = g.v(mx - s * w * k, my + w * 0.35, mz + c * w * k, nx - s * k * 0.3, ny, nz + c * k * 0.3), t = g.v(tx, ty, tz, nx, ny, nz); g.tri(p, q, t); g.tri(p, t, q); } };
    for (let i = 0; i < 150; i++) { const x = (r() - 0.5) * 1.3, z = (r() - 0.5) * 0.4, k = r(); g.mat([0x35561f, 0x47702b, 0x2a4a1c, 0x587f36][(k * 4) | 0], 0.75); blade(x, 0.48 + r() * 0.3 * (1 - Math.abs(x)), z, r() * 6.28, 0.1 + r() * 1.2, 0.13 + r() * 0.1, 0.022 + r() * 0.016); }
    for (let i = 0; i < 17; i++) { const x = (r() - 0.5) * 1.25, z = (r() - 0.5) * 0.42, y = 0.72 + r() * 0.2, k = r(); g.mat(0x47702b, 0.8); g.beam(x, 0.48, z, x, y, z, 0.007, 3); g.mat(k < 0.4 ? 0xd9a3b4 : k < 0.75 ? 0xe9e2d8 : 0xb14a63, 0.8); for (let p = 0; p < 6; p++) blade(x, y, z, p * 1.047 + k * 6, 0.25, 0.048, 0.017); g.mat(0xd8a93a, 0.8); g.cyl(x, y, z, 0.011, 0.007, 0.012, 5); }
  }),
};
export type ProtoKey = keyof typeof PROTO;

const INST_V = 'varying vec3 vI;', INST_E = '\n#ifdef USE_INSTANCING_COLOR\n vI = instanceColor;\n#else\n vI = vec3(1.);\n#endif\n';
/** Street furniture. Instance colour: paint; for signals (seed, ns, 0). */
export const propMat = kitMat('Inst', {
  vHead: INST_V, vEnd: INST_E, fHead: 'varying vec3 vI; float cyc(float ns){ return fract(uTime / 44. + vI.x + (ns > .5 ? 0. : .5)); }',
  color: 'if (fl == 1.) c *= vI;',
  emissive: `if (fl > 9.5 && fl < 13.5) { float p = cyc(vI.y); float on = fl == 12. ? step(p, .4) : fl == 11. ? step(.4, p) * step(p, .465) : fl == 10. ? step(.465, p) : step(p, .33); e *= on * mix(1., .6, uNight); ec = mix(vec3(.02), ec, on); c *= .25; }`,
});

// ---------------------------------------------------------------- placement of furniture for one tile
export type Placer = (k: ProtoKey, x: number, y: number, z: number, yaw: number, r?: number, g?: number, b?: number) => void;
export type Parker = (type: number, x: number, z: number, yaw: number, seed: number) => void;
export function furnish(es: Edge[], ns: Node[], bs: Block[], put: Placer, park: Parker) {
  for (const e of es) {
    const h = e.w / 2, sgn = e.ns ? -1 : 1, key: ProtoKey = e.art ? 'lampA' : 'lampL'; if (e.prof === 2) continue;
    for (const side of [1, -1]) { // side +1: the right-hand kerb of the + direction
      const ph = (side * sgn > 0) ? 0 : 15; // kerbs with larger x (or z) carry phase 0
      for (let s = Math.ceil((e.a + 2 - ph) / 30) * 30 + ph; s < e.b - 2; s += 30) { const c = e.c + side * sgn * (h + 0.9); if (e.prof === 1 && s > 419 && s < 981) continue; e.ns ? put(key, c, 0, s, side * sgn > 0 ? -Math.PI / 2 : Math.PI / 2) : put(key, s, 0, c, side * sgn > 0 ? Math.PI : 0); }
      if (!e.art) for (let s = e.a + 9; s < e.b - 9; s += 6.2) { const q = hash(s * 10, e.id, side); if (q < 0.46) continue; const c = e.c + side * sgn * (h - 1.15), yaw = e.ns ? (side > 0 ? 0 : Math.PI) : side > 0 ? Math.PI / 2 : -Math.PI / 2; const t = q > 0.9 ? 4 : q > 0.76 ? 1 : q > 0.62 ? 2 : 0; e.ns ? park(t, c, s, yaw, q) : park(t, s, c, yaw, q); }
      if (e.art && e.prof === 0 && e.b - e.a > 60 && hash(e.id, side, 6) < 0.5) { const s = e.a + 24, c = e.c + side * sgn * (h + 2.2); e.ns ? put('bus', c, 0, s, side * sgn > 0 ? -Math.PI / 2 : Math.PI / 2) : put('bus', s, 0, c, side * sgn > 0 ? Math.PI : 0); }
    }
  }
  for (const n of ns) for (const id of n.edges) { // one signal per approach, on the near right kerb, facing the arriving driver
    const e = edges[id], atB = e.nb === n.id, dir = atB ? 1 : -1, end = atB ? e.b : e.a, h = e.w / 2 + 0.7, r = e.ns ? -dir : dir; if (e.prof === 2) continue;
    if (n.sig) { if (e.ns) put('signal', e.c + r * h, 0, end - dir * 0.7, dir > 0 ? Math.PI : 0, n.sd, 1, 0); else put('signal', end - dir * 0.7, 0, e.c + r * h, dir > 0 ? -Math.PI / 2 : Math.PI / 2, n.sd, 0, 0); }
    else if (hash(id, n.id) < 0.6) { if (e.ns) put('sign', e.c + r * (h + 0.2), 0, end - dir * 1.4, dir > 0 ? Math.PI : 0); else put('sign', end - dir * 1.4, 0, e.c + r * (h + 0.2), dir > 0 ? -Math.PI / 2 : Math.PI / 2); }
  }
  for (const b of bs) {
    const r = rng(b.id * 17 + 3), w = b.x1 - b.x0, d = b.z1 - b.z0, urban = b.type === 'tower' || b.type === 'office' || b.type === 'comm' || b.type === 'brick' || b.type === 'square';
    if (b.type === 'plaza') { for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2, R = 47; put('bench', Math.sin(a) * R, 0, -44 - Math.cos(a) * R, -a + (i % 2 ? Math.PI : 0)); if (i % 5 === 0) put('bin', Math.sin(a + 0.05) * R, 0, -44 - Math.cos(a + 0.05) * R, 0); } for (let i = -64; i <= 64; i += 4) for (const z of [-113, 25]) if (Math.abs(i) > 5) put('bollard', i, 0, z, 0); continue; }
    for (let s = 0; s < 4; s++) { const L = s < 2 ? w : d; for (let a = 7; a < L - 7; a += 4.4) { const q = r(), at = (o: number): [number, number, number] => (s === 0 ? [b.x0 + a, b.z0 + o, Math.PI] : s === 1 ? [b.x0 + a, b.z1 - o, 0] : s === 2 ? [b.x0 + o, b.z0 + a, -Math.PI / 2] : [b.x1 - o, b.z0 + a, Math.PI / 2]);
      const P = (k: ProtoKey, o: number, c = 0.5) => { const [x, z, y] = at(o); put(k, x, 0, z, y, c, c * 0.8, c * 0.6); };
      if (urban) { if (q < 0.05) P('bench', 1.3); else if (q < 0.09) P('bin', 0.9); else if (q < 0.11) P('hydrant', 0.8); else if (q < 0.19) P('bollard', 0.6); else if (q < 0.23) P('planter', 1.2); else if (q < 0.29 && b.type !== 'tower') { P('cafe', 3.2, 0.3 + r() * 0.6); } } else if (q < 0.012) P('hydrant', 0.8); else if (q < 0.03) P('bin', 0.9); } }
    if (b.type === 'park') { const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2; for (let i = 0; i < 26; i++) { const a = (i / 26) * 6.2832, wv = 0.06 * Math.sin(a * 5 + b.sd * 9), R = 0.66 + wv; const x = cx + Math.cos(a) * (R * w / 2 + 2.6), z = cz + Math.sin(a) * (R * d / 2 + 2.6); put(i % 3 ? 'bench' : 'lampL', x, 0, z, Math.atan2(-Math.cos(a), -Math.sin(a))); } }
    if (b.type === 'comm' || b.type === 'ind') for (let i = 0; i < w * d / 900; i++) { const x = lerp(b.x0 + 8, b.x1 - 8, r()), z = lerp(b.z0 + 8, b.z1 - 8, r()); if (free(x, z, 3.2)) park((r() * 5) | 0, x, z, r() < 0.5 ? 0 : Math.PI, r()); }
  }
}
