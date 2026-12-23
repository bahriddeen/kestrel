// The city of Meridian: public API, streaming and per-frame update. Layout lives in city/plan.ts.
import * as THREE from 'three';
import { S, type Landmark } from '../core/state.ts';
import { clamp, smooth } from '../core/math.ts';
import { sortLayers } from '../render/shared.ts';
import { BRIDGES, HALF, TERR, blocks, districtAt, edges, farRiver, farRiverHW, groundHeight, isWater, landmarks, maxHeight, nodes, prisms, riverHW, roofHeight, terrH, terrX, terrZ, type Block, type Edge, type Node, type Prism } from './city/plan.ts';
import { Geo } from './city/mesh.ts';
import { SEC, SN, blockKit, groundBase, parapet, prismBase, relief, ridgeGeo, secOf } from './city/build.ts';
import { CU, buildHeightMap, buildNoise, facadeMat, groundMat, kitMat, terrainMat, waterMat } from './city/mats.ts';
import { PROTO, TILE, TN, compose, furnish, initTrees, plantTrees, propMat, tileOf, treeMeshes, trees, type ProtoKey } from './city/props.ts';
import { airfield, bridge, piers, tunnel } from './city/infra.ts';
import { Collision, Near } from './city/phys.ts';
import { Life, paintOf } from './city/life.ts';
import { VEH } from './city/street.ts';
import { drawMap } from './city/map.ts';

const KEYS = Object.keys(PROTO) as ProtoKey[], NK = KEYS.length, NV = 5; // instanced pools: furniture kinds, then parked vehicle types
const CAP: Partial<Record<ProtoKey, number>> = { lampA: 700, lampL: 700, signal: 420, bollard: 900 };
const RANGE: Partial<Record<ProtoKey, number>> = { signal: 330, hydrant: 90, bench: 150, bin: 110, bollard: 130, sign: 140, cafe: 140, planter: 160 }; // small things stop where they are a few pixels tall
/** One 250 m tile of near detail. Pools hold packed matrices (16) and colours (3) per kind. */
/** Width, height, length of what stands in the street; poles and trunks are thin. */
const SOLID: Partial<Record<ProtoKey, [number, number, number]>> = { lampA: [0.26, 9, 0.26], lampL: [0.26, 6.6, 0.26], signal: [0.28, 6, 0.28], hydrant: [0.3, 0.75, 0.3], bench: [1.7, 0.5, 0.5], bin: [0.5, 0.9, 0.5], bollard: [0.16, 0.9, 0.16], sign: [0.1, 2.9, 0.1], cafe: [0.84, 0.75, 0.84], planter: [1.5, 0.6, 0.6] };
interface Tile { id: number; mesh: THREE.Mesh | null; trees: THREE.InstancedMesh[]; mats: Float32Array[]; cols: Float32Array[]; ready: boolean }

export class City {
  group = new THREE.Group();
  landmarks: Landmark[] = landmarks;
  mapCanvas: HTMLCanvasElement;
  groundHeight = groundHeight; roofHeight = roofHeight; maxHeight = maxHeight; isWater = isWater; districtAt = districtAt;
  readonly collision: Collision; readonly life: Life; readonly timings: Record<string, number> = {};
  private kit = kitMat('Base'); private tiles: (Tile | null)[] = new Array(TN * TN).fill(null); private tp: Prism[][] = lists(); private tb: Block[][] = lists(); private te: Edge[][] = lists(); private tn: Node[][] = lists();
  private job: Generator<void, void> | null = null; private jobTile = -1; private pools: THREE.InstancedMesh[] = []; private dirty = false; private far: { m: THREE.InstancedMesh; x: number; z: number }[] = []; private R: number;
  private geo = new Geo('kit', 1 << 17);

  constructor(quality: { density: number }) {
    const t0 = performance.now(), mark = (k: string) => { this.timings[k] = Math.round(performance.now() - t0); }, G = this.group, dens = quality.density; this.R = 330 * clamp(0.55 + 0.45 * dens, 0.6, 1.25);
    buildHeightMap(); buildNoise(); mark('height');
    const fac = Array.from({ length: SN * SN }, () => new Geo('fac', 1 << 13)), gnd = Array.from({ length: SN * SN }, () => new Geo('gnd', 1 << 11));
    for (const q of prisms) { prismBase(fac[secOf(q.cx, q.cz)], q); this.tp[tileOf(q.cx, q.cz)].push(q); } const walls = fac.map((g) => g.m); for (const q of prisms) parapet(fac[secOf(q.cx, q.cz)], q); groundBase(gnd);
    const add = (g: THREE.BufferGeometry | null, m: THREE.Material, cast: boolean, name: string) => { if (!g) return null; const o = new THREE.Mesh(g, m); o.castShadow = cast; o.receiveShadow = true; o.name = name; o.matrixAutoUpdate = false; G.add(o); return o; };
    for (let i = 0; i < SN * SN; i++) { const f = add(fac[i].finish(), facadeMat, true, 'fac' + i); if (f) this.sectors.push({ g: f.geometry, walls: walls[i], x: -HALF + ((i % SN) + 0.5) * SEC, z: -HALF + (((i / SN) | 0) + 0.5) * SEC }); add(gnd[i].finish(), groundMat, false, 'gnd' + i); } mark('base');
    for (const b of blocks) this.tb[tileOf((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2)].push(b);
    for (const e of edges) { const m = (e.a + e.b) / 2; this.te[tileOf(e.ns ? e.c : m, e.ns ? m : e.c)].push(e); } for (const n of nodes) this.tn[tileOf((n.x0 + n.x1) / 2, (n.z0 + n.z1) / 2)].push(n);
    const g = this.geo; for (const b of BRIDGES) { bridge(g, b); add(g.finish(), this.kit, true, 'bridge'); } tunnel(g); add(g.finish(), this.kit, true, 'tunnel'); piers(g); add(g.finish(), this.kit, true, 'piers'); airfield(g); add(g.finish(), this.kit, true, 'airfield'); ridgeGeo(g); add(g.finish(), terrainMat, true, 'ridge');
    this.terrain(add); this.water(add); mark('land');
    initTrees(); plantTrees(); CU.uFar.value.x = Math.min(220, this.R); const thin = clamp(0.52 * dens, 0.3, 0.7);
    for (let j = 0; j < SN; j++) for (let i = 0; i < SN; i++) { const t: number[] = [], q = SEC / TILE; for (let b = 0; b < q; b++) for (let a = 0; a < q; a++) t.push((j * q + b) * TN + i * q + a); for (const m of treeMeshes(t, 1, thin)) { this.far.push({ m, x: -HALF + (i + 0.5) * SEC, z: -HALF + (j + 0.5) * SEC }); G.add(m); } } mark('trees');
    for (let k = 0; k < NK; k++) { const n = CAP[KEYS[k]] ?? 500, m = new THREE.InstancedMesh(PROTO[KEYS[k]](), propMat, n); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3); m.count = 0; m.frustumCulled = false; m.castShadow = !['hydrant', 'bollard', 'bin'].includes(KEYS[k]); m.receiveShadow = true; this.pools.push(m); G.add(m); }
    this.life = new Life(dens); G.add(this.life.group); mark('life');
    this.collision = new Collision(); this.life.jib = (i, y) => this.collision.jib(i, y); mark('physics');
    this.mapCanvas = drawMap(); mark('map'); sortLayers(G);
  }
  private terrain(add: (g: THREE.BufferGeometry | null, m: THREE.Material, cast: boolean, name: string) => THREE.Mesh | null) {
    const W = TERR.na + 1, K = 12, step = TERR.na / K, nor = new Float32Array(terrH.length * 3); { const p = new Float32Array(terrH.length * 3), idx: number[] = []; for (let i = 0; i < terrH.length; i++) { p[i * 3] = terrX[i]; p[i * 3 + 1] = terrH[i]; p[i * 3 + 2] = terrZ[i]; } for (let j = 0; j < TERR.nr; j++) for (let i = 0; i < TERR.na; i++) { const q = j * W + i; idx.push(q, q + 1, q + W, q + 1, q + W + 1, q + W); } const t = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(p, 3)); t.setIndex(idx); t.computeVertexNormals(); nor.set(t.getAttribute('normal').array as Float32Array); for (let j = 0; j <= TERR.nr; j++) for (let k = 0; k < 3; k++) { const a = j * W * 3 + k, b = (j * W + TERR.na) * 3 + k, v = (nor[a] + nor[b]) / 2; nor[a] = nor[b] = v; } }
    for (let s = 0; s < K; s++) { const n = (step + 1) * (TERR.nr + 1), p = new Float32Array(n * 3), q = new Float32Array(n * 3), idx: number[] = []; let k = 0; for (let j = 0; j <= TERR.nr; j++) for (let i = 0; i <= step; i++, k++) { const o = j * W + s * step + i; p[k * 3] = terrX[o]; p[k * 3 + 1] = terrH[o]; p[k * 3 + 2] = terrZ[o]; q[k * 3] = nor[o * 3]; q[k * 3 + 1] = nor[o * 3 + 1]; q[k * 3 + 2] = nor[o * 3 + 2]; if (i < step && j < TERR.nr) { const w = step + 1; idx.push(k, k + 1, k + w, k + 1, k + w + 1, k + w); } }
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(p, 3)).setAttribute('normal', new THREE.BufferAttribute(q, 3)); g.setIndex(idx); g.computeBoundingSphere(); add(g, terrainMat, false, 'terrain'); }
  }
  private water(add: (g: THREE.BufferGeometry | null, m: THREE.Material, cast: boolean, name: string) => THREE.Mesh | null) {
    const ribbon = (x0: number, x1: number, st: number, w: (x: number) => number) => { const p: number[] = [], idx: number[] = []; let k = 0; for (let x = x0; x <= x1 + 0.1; x += st, k++) { const c = farRiver(x), h = w(x); p.push(x, -4, c - h, x, -4, c + h); if (k) { const a = k * 2 - 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } } const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(idx); g.computeBoundingSphere(); add(g, waterMat, false, 'water'); };
    for (let i = 0; i < 4; i++) ribbon(-4000 + i * 2000, -2000 + i * 2000, 20, (x) => riverHW(x) + 0.5); ribbon(-16400, -4000, 100, (x) => farRiverHW(x) + 130); ribbon(4000, 16400, 100, (x) => farRiverHW(x) + 130);
    const pg = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2); for (const b of blocks) if (b.pond) { const m = add(pg, waterMat, false, 'pond')!; m.position.set(b.pond.x, 0.17, b.pond.z); m.scale.set(b.pond.rx, 1, b.pond.rz); m.updateMatrix(); }
  }

  // ------------------------------------------------------------------ near detail streaming
  private *build(id: number): Generator<void, void> {
    const g = this.geo.reset(), T: Tile = { id, mesh: null, trees: [], mats: [], cols: [], ready: false }; this.tiles[id] = T; let n = 0;
    const m: number[][] = Array.from({ length: NK + NV }, () => []), c: number[][] = Array.from({ length: NK + NV }, () => []);
    furnish(this.te[id], this.tn[id], this.tb[id], (k, x, y, z, yaw, r = 1, gg = 1, b = 1) => { const i = KEYS.indexOf(k); compose(x, y, z, yaw, 1, 1, m[i], m[i].length); c[i].push(r, gg, b); }, (t, x, z, yaw, q) => { const i = NK + t; compose(x, x === x && groundHeight(x, z) < 0 ? -0.15 : 0, z, yaw, 1, 1, m[i], m[i].length); const p = paintOf(t, q * 7.31 % 1); c[i].push(p.r, p.g, p.b); });
    T.mats = m.map((a) => new Float32Array(a)); T.cols = c.map((a) => new Float32Array(a)); T.trees = treeMeshes([id], 0); for (const t of T.trees) this.group.add(t); this.dirty = true; yield;
    for (const q of this.tp[id]) { relief(g, q); if (++n % 3 === 0) yield; } for (const b of this.tb[id]) blockKit(g, b); yield;
    const o = g.finish(); if (o) { T.mesh = new THREE.Mesh(o, this.kit); T.mesh.castShadow = T.mesh.receiveShadow = true; T.mesh.matrixAutoUpdate = false; T.mesh.name = 'near'; this.group.add(T.mesh); } T.ready = true;
  }
  private drop(id: number) { const t = this.tiles[id]; if (!t) return; if (t.mesh) { this.group.remove(t.mesh); t.mesh.geometry.dispose(); } for (const m of t.trees) { this.group.remove(m); m.dispose(); } this.tiles[id] = null; this.dirty = true; }
  private dist(t: number, x: number, z: number) { const cx = -HALF + (t % TN) * TILE, cz = -HALF + ((t / TN) | 0) * TILE; return Math.hypot(Math.max(cx - x, 0, x - cx - TILE), Math.max(cz - z, 0, z - cz - TILE)); }
  /** Repacks the instanced pools from the resident tiles, and lists the parked cars for the fleet. */
  private pack(x: number, z: number) {
    this.dirty = false; this.packX = x; this.packZ = z;
    for (let k = 0; k < NK; k++) { const p = this.pools[k], a = p.instanceMatrix.array as Float32Array, b = p.instanceColor!.array as Float32Array, cap = p.instanceMatrix.count, rg = RANGE[KEYS[k]] ?? 1e4; let n = 0;
      for (const q of this.tiles) { if (!q || !q.mats[k]) continue; const s = q.mats[k], c = q.cols[k]; for (let i = 0; i < s.length / 16 && n < cap; i++) { if ((s[i * 16 + 12] - x) ** 2 + (s[i * 16 + 14] - z) ** 2 > rg * rg) continue; a.set(s.subarray(i * 16, i * 16 + 16), n * 16); b.set(c.subarray(i * 3, i * 3 + 3), n * 3); n++; } }
      this.fin(p, n); }
    let n = 0; for (const q of this.tiles) for (let k = NK; q && k < q.mats.length; k++) n += q.mats[k].length / 16; const P = (this.life.parked = { m: new Float32Array(n * 16), c: new Float32Array(n * 3), t: new Uint8Array(n), n }); n = 0;
    for (const q of this.tiles) for (let k = NK; q && k < q.mats.length; k++) { P.m.set(q.mats[k], n * 16); P.c.set(q.cols[k], n * 3); P.t.fill(k - NK, n, (n += q.mats[k].length / 16)); }
  }
  private near: Near | null = null; private nx = 1e9; private nz = 1e9; private fixed = 0;
  /** Street furniture, trunks and vehicles become solid within 14 m of the player. Only near the ground, where they can be touched. */
  private touch(p: THREE.Vector3) {
    const n = (this.near ??= new Near(96)), R = 14, low = p.y < 14 && p.y > -5; if (!low) { if (n.used) { n.begin(); n.end(); this.nx = 1e9; } return; }
    if (Math.hypot(p.x - this.nx, p.z - this.nz) > 3) {
      this.nx = p.x; this.nz = p.z; n.begin(); const set = new Set([-R, R].flatMap((a) => [-R, R].map((b) => tileOf(p.x + a, p.z + b))));
      for (const t of set) {
        const q = this.tiles[t]; if (!q || !q.mats.length) { this.nx = 1e9; continue; } // still streaming: look again next frame
        for (let k = 0; k < NK + NV; k++) { const d = k < NK ? SOLID[KEYS[k]] : null, m = q.mats[k]; if (k < NK && !d) continue; for (let i = 0; i < m.length; i += 16) { const x = m[i + 12], z = m[i + 14]; if ((x - p.x) ** 2 + (z - p.z) ** 2 > R * R) continue; const yaw = Math.atan2(m[i + 8], m[i]); d ? n.put(x, m[i + 13], z, yaw, d[0], d[1], d[2], d[0] < 0.5) : n.put(x, m[i + 13], z, yaw, VEH[k - NK].wide, VEH[k - NK].high, VEH[k - NK].len, false); } }
        const T = trees[t]; for (let i = 0; i < T.length; i += 7) if ((T[i] - p.x) ** 2 + (T[i + 2] - p.z) ** 2 < R * R) n.put(T[i], T[i + 1], T[i + 2], 0, 0.42 * T[i + 3], 3, 0.42 * T[i + 3], true);
      } this.fixed = n.used;
    }
    n.begin(this.fixed); this.life.carsNear(p.x, p.z, R, (x, y, z, yaw, t) => n.put(x, y, z, yaw, VEH[t].wide, VEH[t].high, VEH[t].len, false)); n.end();
  }
  private sectors: { g: THREE.BufferGeometry; walls: number; x: number; z: number }[] = []; private packX = 1e9; private packZ = 1e9;
  private fin(p: THREE.InstancedMesh, n: number) { p.count = n; p.visible = n > 0; p.instanceMatrix.needsUpdate = p.instanceColor!.needsUpdate = true; }
  private stream(x: number, z: number, vx: number, vz: number, ms: number) {
    const end = performance.now() + ms, R = this.R, ax = x + vx * 0.9, az = z + vz * 0.9;
    if (this.job && Math.min(this.dist(this.jobTile, x, z), this.dist(this.jobTile, ax, az)) > R + 60) { this.job = null; this.drop(this.jobTile); }
    for (;;) {
      if (!this.job) { let best = -1, bd = R; const i0 = Math.floor((Math.min(x, ax) - R + HALF) / TILE), i1 = Math.floor((Math.max(x, ax) + R + HALF) / TILE), j0 = Math.floor((Math.min(z, az) - R + HALF) / TILE), j1 = Math.floor((Math.max(z, az) + R + HALF) / TILE);
        for (let j = Math.max(0, j0); j <= Math.min(TN - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(TN - 1, i1); i++) { const t = j * TN + i; if (this.tiles[t]) continue; const d = Math.min(this.dist(t, x, z), this.dist(t, ax, az) + 20); if (d < bd) { bd = d; best = t; } } if (best < 0) break; this.jobTile = best; this.job = this.build(best); }
      if (this.job.next().done) this.job = null; if (performance.now() > end) break;
    }
    for (let t = 0; t < this.tiles.length; t++) if (this.tiles[t] && this.tiles[t]!.ready && this.dist(t, x, z) > R + 110 && this.dist(t, ax, az) > R + 110) { this.drop(t); break; }
  }
  /** Synchronously builds everything needed around p. */
  prewarm(p: THREE.Vector3) { this.collision.prewarm(p.x, p.z); this.stream(p.x, p.z, 0, 0, 1e9); this.pack(p.x, p.z); CU.uEye.value.copy(p); this.life.populate(p); }
  update(dt: number, p: THREE.Vector3, cam: THREE.PerspectiveCamera) {
    const v = S.player.vel, h = S.env.hour; CU.uEye.value.copy(p); CU.uLit.value = 0.42 + 0.58 * (h > 12 ? 1 - smooth(21.5, 24.5, h) * 0.85 : smooth(4.5, 6.5, h) * 0.5 + 0.13);
    this.collision.update(p.x, p.z, v.x, v.z, 1); this.stream(p.x, p.z, v.x, v.z, 2.4); if (this.dirty || Math.hypot(p.x - this.packX, p.z - this.packZ) > 25) this.pack(p.x, p.z);
    for (let t = 0; t < this.tiles.length; t++) { const q = this.tiles[t]; if (!q) continue; const d = this.dist(t, p.x, p.z); if (q.mesh) q.mesh.castShadow = d < 45; for (const m of q.trees) { m.visible = d < CU.uFar.value.x; m.castShadow = d < 130; } }
    for (const s of this.sectors) s.g.setDrawRange(0, Math.max(Math.abs(s.x - cam.position.x), Math.abs(s.z - cam.position.z)) - SEC / 2 > 900 ? s.walls : Infinity); // fine relief only matters in the sharp cascade
    for (const f of this.far) f.m.visible = Math.hypot(Math.max(Math.abs(f.x - p.x) - SEC / 2, 0), Math.max(Math.abs(f.z - p.z) - SEC / 2, 0)) < CU.uFar.value.y;
    this.life.update(dt, p, cam); this.touch(p);
  }
}
const ONE = [1, 1, 1];
function lists<T>(): T[][] { return Array.from({ length: TN * TN }, () => []); }
