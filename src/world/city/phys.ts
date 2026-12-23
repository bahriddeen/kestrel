// Static collision, streamed by tile around and ahead of the player. Sizes come straight from the plan, never from meshes.
import { clamp, lerp } from '../../core/math.ts';
import { WORLD } from '../../core/state.ts';
import { G_STATIC, G_THIN, RAPIER, addBox, addCylinder, addMesh, removeCollider, tags, world } from '../../core/physics.ts';
import { Geo } from './mesh.ts';
import { AIR, ART_W, AX, AZ, BED, BRIDGES, HALF, PIERS, RAMP_SOLID, RIDGE, ROAD_Y, ROOF, ST, TERR, TUNNEL, blocks, cranes, deckY, edges, groundHeight, inRidge, nodes, prisms, ridgeY, riverHW, riverZ, terrCell, terrH, terrX, terrZ, type Prism } from './plan.ts';
import { RAMP, ridgeGeo } from './build.ts';
import { bridgeSolids } from './infra.ts';
import { TILE, TN, tileOf } from './props.ts';

type Col = RAPIER.Collider;
function hull(p: number[] | Float32Array, tag: string): Col | null { const d = RAPIER.ColliderDesc.convexHull(p instanceof Float32Array ? p : new Float32Array(p)); if (!d) return null; const c = world.createCollider(d.setCollisionGroups(G_STATIC).setFriction(0.8).setRestitution(0.05)); tags.set(c.handle, tag); return c; }
const tagOf = (q: Prism) => (q.st === ST.glass || q.st === ST.fins || q.st === ST.ribbon ? 'glass' : q.st === ST.metal ? 'metal' : 'concrete');
function prismCol(q: Prism): Col | null {
  const p = q.p, tag = tagOf(q), H = q.y1 - q.y0;
  if (q.top === 1 && p.length === 8 && (q.roof === ROOF.flat || q.roof === ROOF.none)) return addBox((p[0] + p[2]) / 2, (q.y0 + q.y1) / 2, (p[1] + p[5]) / 2, p[2] - p[0], H, p[5] - p[1], { tag });
  if (q.top === 1 && p.length >= 40 && q.r < 15 && Math.abs(p[0] - q.cx) + Math.abs(p[1] - q.cz) > q.r * 0.98) return addCylinder(q.cx, (q.y0 + q.y1) / 2, q.cz, q.r, H, { tag });
  const v: number[] = []; for (let i = 0; i < p.length; i += 2) { v.push(p[i], q.y0, p[i + 1], q.cx + (p[i] - q.cx) * q.top, q.y1, q.cz + (p[i + 1] - q.cz) * q.top); }
  const mx = (p[0] + p[2]) / 2, mz = (p[1] + p[5]) / 2, y = q.y1 + q.rh; if (q.roof === ROOF.gableX) v.push(p[0], y, mz, p[2], y, mz); else if (q.roof === ROOF.gableZ) v.push(mx, y, p[1], mx, y, p[5]); else if (q.roof === ROOF.shed) v.push(p[2], y, p[1], p[2], y, p[5]);
  return hull(v, tag);
}
const slab = (x0: number, z0: number, x1: number, z1: number, y: number, tag: string, h = 3) => addBox((x0 + x1) / 2, y - h / 2, (z0 + z1) / 2, x1 - x0, h, z1 - z0, { tag });

type Item = () => Col | null;
export class Collision {
  private items: Item[][] = Array.from({ length: TN * TN }, () => []);
  private live: (Col[] | null)[] = new Array(TN * TN).fill(null);
  private done = new Int32Array(TN * TN); // items built so far; -1 = not wanted
  private order: Int32Array; private patch: Col | null = null; private px = 1e9; private pz = 1e9; private jibs: Col[] = [];
  readonly R = 600; count = 0;
  constructor() {
    this.done.fill(-1); const at = (x: number, z: number, f: Item) => this.items[tileOf(x, z)].push(f);
    for (const b of blocks) if (b.type !== 'plaza') at((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, () => slab(b.x0, b.z0, b.x1, b.z1, 0, b.type === 'park' || b.type === 'house' || b.type === 'resi' ? 'grass' : 'concrete'));
    for (const e of edges) if (e.prof !== 1) { const h = e.w / 2, n = Math.ceil((e.b - e.a) / 240); for (let i = 0; i < n; i++) { const a = lerp(e.a, e.b, i / n), b = lerp(e.a, e.b, (i + 1) / n); e.ns ? at(e.c, (a + b) / 2, () => slab(e.c - h, a, e.c + h, b, ROAD_Y, 'road')) : at((a + b) / 2, e.c, () => slab(a, e.c - h, b, e.c + h, ROAD_Y, 'road')); } }
    for (const n of nodes) at((n.x0 + n.x1) / 2, (n.z0 + n.z1) / 2, () => slab(n.x0, n.z0, n.x1, n.z1, ROAD_Y, 'road'));
    for (const q of prisms) at(q.cx, q.cz, () => prismCol(q));
    // river corridor: solid banks, bed far below the surface
    for (let x = -HALF; x < HALF; x += 25) { const b = x + 25, m = x + 12.5, na = riverZ(x) - riverHW(x), nb = riverZ(b) - riverHW(b), sa = riverZ(x) + riverHW(x), sb = riverZ(b) + riverHW(b);
      at(m, 450, () => hull([x, 0, 411, b, 0, 411, x, 0, na, b, 0, nb, x, BED, 411, b, BED, 411, x, BED, na, b, BED, nb], 'grass')); at(m, 950, () => hull([x, 0, 989, b, 0, 989, x, 0, sa, b, 0, sb, x, BED, 989, b, BED, 989, x, BED, sa, b, BED, sb], 'grass')); at(m, 700, () => slab(x, 480, b, 920, BED, 'concrete', 2)); }
    // open country between the city and its outer square
    const X = [-HALF, ...AX.flatMap((x) => [x - ART_W / 2, x + ART_W / 2]), HALF], Z = [-HALF, ...AZ.flatMap((z) => [z - ART_W / 2, z + ART_W / 2]), HALF];
    for (let i = 0; i < X.length - 1; i++) for (let j = 0; j < Z.length - 1; j++) { const x = (X[i] + X[i + 1]) / 2, z = (Z[j] + Z[j + 1]) / 2; if ((z > 411 && z < 989) || inRidge(x, z) || (x > AIR.x0 && x < AIR.x1 && z > AIR.z0 && z < AIR.z1) || groundHeight(x, z) !== 0 || blocks.some((b) => x >= b.x0 - 1 && x <= b.x1 + 1 && z >= b.z0 - 1 && z <= b.z1 + 1)) continue; const c = blocks.some((b) => b.x0 >= X[i] - 1 && b.x1 <= X[i + 1] + 1 && b.z0 >= Z[j] - 1 && b.z1 <= Z[j + 1] + 1); if (!c) at(x, z, () => slab(X[i], Z[j], X[i + 1], Z[j + 1], -0.03, 'grass')); }
    for (const p of PIERS) at((p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2, () => slab(p.x0, p.z0, p.x1, p.z1, 0, 'concrete', 1));
    const o: number[] = []; for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) o.push(i, j); const k = Array.from({ length: o.length / 2 }, (_, i) => i).sort((a, b) => o[a * 2] ** 2 + o[a * 2 + 1] ** 2 - o[b * 2] ** 2 - o[b * 2 + 1] ** 2); this.order = new Int32Array(k.flatMap((i) => [o[i * 2], o[i * 2 + 1]]));
    this.permanent();
  }
  /** Large or intricate pieces that stay resident: plaza ring, bridges, tunnel, hill, airfield, cranes. */
  private permanent() {
    const s = WORLD.shaft, e = WORLD.elevator, q = 10, x0 = -70, x1 = 70, z0 = -114, z1 = 26, P = (a: number, b: number, c: number, d: number) => slab(a, b, c, d, 0, 'concrete');
    for (let i = 0; i < 48; i++) { const a = (i / 48) * Math.PI * 2, b = ((i + 1) / 48) * Math.PI * 2, v: number[] = []; for (const t of [a, b]) { const c = Math.cos(t), n = Math.sin(t), k = q / Math.max(Math.abs(c), Math.abs(n)); for (const y of [0, -3]) v.push(s.x + c * WORLD.shaftRadius, y, s.z + n * WORLD.shaftRadius, s.x + c * k, y, s.z + n * k); } hull(v, 'concrete'); }
    P(x0, z0, -q, z1); P(-q, z0, q, s.z - q); P(-q, s.z + q, q, z1); P(q, z0, e.x - 2, z1); P(e.x - 2, z0, e.x + 2, e.z - 2); P(e.x - 2, e.z + 2, e.x + 2, z1); P(e.x + 2, z0, x1, z1);
    for (const b of BRIDGES) { const x = b.x, h = 12.4, n = 24; for (let i = 0; i < n; i++) { const a = lerp(411, 989, i / n), c = lerp(411, 989, (i + 1) / n), ya = deckY(a), yc = deckY(c), sol = Math.min(ya, yc) < RAMP_SOLID && Math.max(ya, yc) < RAMP_SOLID + 1.5, da = sol ? -1 : ya - 1.6, dc = sol ? -1 : yc - 1.6; hull([x - h, ya, a, x + h, ya, a, x - h, yc, c, x + h, yc, c, x - h, da, a, x + h, da, a, x - h, dc, c, x + h, dc, c], 'road'); for (const k of [-1, 1]) hull([x + k * h, ya + 0.95, a, x + k * (h - 0.35), ya + 0.95, a, x + k * h, yc + 0.95, c, x + k * (h - 0.35), yc + 0.95, c, x + k * h, ya - 0.2, a, x + k * (h - 0.35), ya - 0.2, a, x + k * h, yc - 0.2, c, x + k * (h - 0.35), yc - 0.2, c], 'concrete'); }
      for (const v of bridgeSolids(b)) addBox(v[0], v[1], v[2], v[3], v[4], v[5], { tag: 'metal' }); for (const z of [RAMP.a + 40, RAMP.b - 40]) for (const o of [-7, 7]) addCylinder(x + o, deckY(z) / 2 - 1, z, 1.2, deckY(z), { tag: 'concrete' }); }
    const T = TUNNEL, m = (T.x0 + T.x1) / 2, L = T.x1 - T.x0, zt = RIDGE.zt; for (const k of [-1, 1]) { addBox(m, 3, zt + k * 12.9, L, 7, 1, { tag: 'concrete' }); addBox(m, -0.5, zt + k * 11.9, L, 1, 1.8, { tag: 'concrete' }); hull([T.x0, 4.6, zt + k * 12.4, T.x1, 4.6, zt + k * 12.4, T.x0, 6.9, zt + k * 9.4, T.x1, 6.9, zt + k * 9.4, T.x0, 7.9, zt + k * 12.4, T.x1, 7.9, zt + k * 12.4], 'concrete');
      for (const [a, b] of [[RIDGE.x0, T.x0], [T.x1, RIDGE.x0 + RIDGE.nx * RIDGE.dx]]) { slab(a, zt + (k < 0 ? -13 : 11), b, zt + (k < 0 ? -11 : 13), 0, 'grass', 1); for (let i = 0; i < 6; i++) { const u = lerp(a, b, i / 6), v = lerp(a, b, (i + 1) / 6), h = Math.max(ridgeY(u, zt + k * 13), ridgeY(v, zt + k * 13)) + 0.4; if (h > 0.6) addBox((u + v) / 2, h / 2, zt + k * 13.3, v - u, h, 0.8, { tag: 'concrete' }); } } }
    addBox(m, 8.4, zt, L, 1.4, 26, { tag: 'concrete' }); for (const x of [T.x0 - 0.8, T.x1 + 0.8]) { const t = Math.max(ridgeY(x, zt - 13), ridgeY(x, zt + 13), ridgeY(x, zt)) + 1; addBox(x, (7.6 + t) / 2, zt, 1.6, t - 7.6, 28, { tag: 'concrete' }); }
    { const g = new Geo('kit'); ridgeGeo(g); addMesh(g.pos.slice(0, g.n * 3), g.idx.slice(0, g.m), { tag: 'grass' }); const r = RIDGE, a = r.x0, b = r.x0 + r.nx * r.dx, c = r.z0, d = r.z0 + r.nz * r.dz; slab(1471, -1489, 2319, c, 0, 'grass'); slab(1471, d, 2319, -136, 0, 'grass'); slab(1471, c, a, zt - 11, 0, 'grass'); slab(1471, zt + 11, a, d, 0, 'grass'); slab(b, c, 2319, zt - 11, 0, 'grass'); slab(b, zt + 11, 2319, d, 0, 'grass'); }
    slab(AIR.x0, AIR.z0, AIR.x1, AIR.z1, 0.03, 'road', 4);
    for (const c of cranes) { addBox(c.x, c.h / 2, c.z, 2.1, c.h, 2.1, { tag: 'metal' }); this.jibs.push(addBox(c.x, c.h + 2.5, c.z, 1.5, 1.6, c.jib + 15, { tag: 'metal' })); }
  }
  /** Crane jibs slew; their boxes follow. */
  jib(i: number, yaw: number) { const c = cranes[i], off = (c.jib - 13) / 2; const b = this.jibs[i]; tmpT.x = c.x + Math.sin(yaw) * off; tmpT.y = c.h + 2.5; tmpT.z = c.z + Math.cos(yaw) * off; tmpR.y = Math.sin(yaw / 2); tmpR.w = Math.cos(yaw / 2); b.setTranslation(tmpT); b.setRotation(tmpR); }
  private near(t: number, x: number, z: number) { const cx = -HALF + (t % TN) * TILE, cz = -HALF + ((t / TN) | 0) * TILE; return Math.hypot(Math.max(cx - x, 0, x - cx - TILE), Math.max(cz - z, 0, z - cz - TILE)); }
  /** Builds what is missing around (x,z) nearest first, for at most `ms`. Returns true when complete. */
  private around(x: number, z: number, until: number): boolean {
    const i0 = Math.floor((x + HALF) / TILE), j0 = Math.floor((z + HALF) / TILE), o = this.order;
    for (let k = 0; k < o.length; k += 2) { const i = i0 + o[k], j = j0 + o[k + 1]; if (i < 0 || j < 0 || i >= TN || j >= TN) continue; const t = j * TN + i; if (this.near(t, x, z) > this.R) continue; const it = this.items[t]; let n = this.done[t]; if (n >= it.length) continue; if (n < 0) { n = 0; this.live[t] = []; } const l = this.live[t]!;
      while (n < it.length) { const c = it[n++](); if (c) { l.push(c); this.count++; } if ((n & 3) === 0 && performance.now() > until) { this.done[t] = n; return false; } } this.done[t] = Math.max(n, 0); }
    return true;
  }
  update(x: number, z: number, vx: number, vz: number, ms: number) {
    const until = performance.now() + ms, sp = Math.hypot(vx, vz);
    if (Math.abs(x) < HALF && Math.abs(z) < HALF) { const t = tileOf(x, z); if (this.done[t] < this.items[t].length) this.around(x, z, performance.now() + 6); } // standing in an unbuilt tile: do not wait
    if (sp > 40 && !this.around(x + vx * 1.1, z + vz * 1.1, until)) return; if (!this.around(x, z, until)) return;
    for (let t = 0; t < this.live.length; t++) { const l = this.live[t]; if (!l || this.near(t, x, z) < this.R + 180 || (sp > 40 && this.near(t, x + vx * 1.1, z + vz * 1.1) < this.R + 60)) continue; for (let i = 0; i < l.length; i++) removeCollider(l[i]); this.count -= l.length; this.live[t] = null; this.done[t] = -1; break; } // one tile per frame
    const ax = x + vx * 0.8, az = z + vz * 0.8; if ((Math.max(Math.abs(ax), Math.abs(az)) > HALF - 700) && Math.hypot(ax - this.px, az - this.pz) > 160) this.country(ax, az);
  }
  /** Triangles of the outer terrain around a point, exactly as rendered. */
  private country(x: number, z: number) {
    this.px = x; this.pz = z; const [i0, j0] = terrCell(x, z), W = TERR.na + 1, ni = 16, nj = 9, a = clamp(j0 - nj, 0, TERR.nr - 1), b = clamp(j0 + nj, 1, TERR.nr), v = new Float32Array((2 * ni + 1) * (b - a + 1) * 3), idx: number[] = []; let k = 0;
    for (let j = a; j <= b; j++) for (let i = -ni; i <= ni; i++) { const q = j * W + ((i0 + i + TERR.na) % TERR.na); v[k++] = terrX[q]; v[k++] = terrH[q]; v[k++] = terrZ[q]; }
    const w = 2 * ni + 1; for (let j = 0; j < b - a; j++) for (let i = 0; i < 2 * ni; i++) { const q = j * w + i; idx.push(q, q + 1, q + w, q + 1, q + w + 1, q + w); }
    const old = this.patch; this.patch = addMesh(v, new Uint32Array(idx), { tag: 'grass' }); if (old) removeCollider(old);
  }
  /** Synchronous build for loading screens and teleports. */
  prewarm(x: number, z: number) { this.around(x, z, Infinity); if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 700) this.country(x, z); }
}
/** Boxes that follow the furniture, trunks, parked cars and traffic within arm's reach of the player. */
export class Near {
  private pool: Col[] = []; private n = 0;
  constructor(size: number) { for (let i = 0; i < size; i++) { const c = world.createCollider(RAPIER.ColliderDesc.cuboid(1, 1, 1).setFriction(0.5).setRestitution(0.05).setEnabled(false)); tags.set(c.handle, 'metal'); this.pool.push(c); } }
  begin(from = 0) { this.n = from; } get used() { return this.n; }
  /** Box standing on (x, y, z): full width, height, length; `thin` ones do not stop the camera. */
  put(x: number, y: number, z: number, yaw: number, w: number, h: number, l: number, thin: boolean) {
    const c = this.pool[this.n]; if (!c) return; this.n++; tmpT.x = w / 2; tmpT.y = h / 2; tmpT.z = l / 2; c.setHalfExtents(tmpT); tmpT.x = x; tmpT.y = y + h / 2; tmpT.z = z; c.setTranslation(tmpT); tmpR.y = Math.sin(yaw / 2); tmpR.w = Math.cos(yaw / 2); c.setRotation(tmpR); c.setCollisionGroups(thin ? G_THIN : G_STATIC); c.setEnabled(true);
  }
  end() { for (let i = this.n; i < this.pool.length; i++) if (this.pool[i].isEnabled()) this.pool[i].setEnabled(false); }
}
const tmpT = { x: 0, y: 0, z: 0 }, tmpR = { x: 0, y: 0, z: 0, w: 1 };
