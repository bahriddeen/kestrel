// Turns the plan into geometry. Base sectors (1 km, always resident) hold walls, roofs and ground; near tiles add relief on top of them.
import { ShapeUtils, Vector2 } from 'three';
import { hash, lerp, rng } from '../../core/math.ts';
import { WORLD } from '../../core/state.ts';
import { Geo } from './mesh.ts';
import { AIR, ART_W, AX, AZ, BED, BRIDGES, G, HALF, RAMP_SOLID, RIDGE, ROAD_Y, ROOF, ST, TUNNEL, blocks, deckY, edges, groundHeight, inset, nodes, prisms, ridgeAt, riverHW, riverZ, type Block, type Prism } from './plan.ts';

export const SEC = 1000, SN = (2 * HALF) / SEC;
export const secOf = (x: number, z: number) => Math.min(SN - 1, Math.max(0, Math.floor((z + HALF) / SEC))) * SN + Math.min(SN - 1, Math.max(0, Math.floor((x + HALF) / SEC)));

// ---------------------------------------------------------------- walls and roofs
const col = (g: Geo, c: number) => { g.c0 = c >> 16; g.c1 = (c >> 8) & 255; g.c2 = c & 255; };
const face = (g: Geo, st: number, gl: number, sd: number, fh: number, bw: number) => { g.a0 = st; g.a1 = gl > 5 ? 0 : gl; g.a2 = sd * 255; g.a3 = Math.min(255, fh * 12); g.b0 = Math.min(255, bw * 20); };
const roofStyle = (q: Prism) => (q.gl >= 20 ? q.gl : q.roof === ROOF.flat ? ST.roof : q.st === ST.metal || q.roof === ROOF.shed ? ST.seam : ST.tile);
function ringWall(g: Geo, q: Prism, y0: number, y1: number, s0: number, s1: number, nf: number, bw: number, round: boolean, inward = false) {
  const p = q.p, n = p.length;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n, ax = p[i] - q.cx, az = p[i + 1] - q.cz, bx = p[j] - q.cx, bz = p[j + 1] - q.cz, L = Math.hypot(bx - ax, bz - az); if (L < 0.05) continue; const N = Math.max(1, Math.round(L / bw)); g.b0 = Math.min(255, (L / N) * 20);
    const s = inward ? -1 : 1, nx = ((bz - az) / L) * s, nz = (-(bx - ax) / L) * s, u0 = (N / 2) * (1 - s0), u1 = (N / 2) * (1 + s0), u2 = (N / 2) * (1 - s1), u3 = (N / 2) * (1 + s1), k = g.n;
    let n0x = nx, n0z = nz, n1x = nx, n1z = nz; if (round) { const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz); n0x = lerp(nx, (ax / la) * s, 0.8); n0z = lerp(nz, (az / la) * s, 0.8); n1x = lerp(nx, (bx / lb) * s, 0.8); n1z = lerp(nz, (bz / lb) * s, 0.8); }
    g.v(q.cx + bx * s0, y0, q.cz + bz * s0, n1x, 0, n1z, u0, 0); g.v(q.cx + ax * s0, y0, q.cz + az * s0, n0x, 0, n0z, u1, 0); g.v(q.cx + ax * s1, y1, q.cz + az * s1, n0x, 0, n0z, u3, nf); g.v(q.cx + bx * s1, y1, q.cz + bz * s1, n1x, 0, n1z, u2, nf);
    if (inward) { g.tri(k, k + 2, k + 1); g.tri(k, k + 3, k + 2); } else { g.tri(k, k + 1, k + 2); g.tri(k, k + 2, k + 3); }
  }
}
export function prismBase(g: Geo, q: Prism) {
  const n = q.p.length / 2, round = n >= 16, H = q.y1 - q.y0; col(g, q.col); let y = q.y0;
  const sAt = (v: number) => lerp(1, q.top, (v - q.y0) / H);
  if (q.shop > 0 && q.shop < H) { face(g, ST.shop, 0, q.sd, q.shop, 4.6); ringWall(g, q, y, y + q.shop, 1, sAt(y + q.shop), 1, round ? 3 : 4.6, round); y += q.shop; }
  const nf = Math.max(1, Math.round((q.y1 - y) / q.fh)); face(g, q.st, q.gl, q.sd, (q.y1 - y) / nf, q.bw); ringWall(g, q, y, q.y1, sAt(y), q.top, nf, q.bw, round);
  const t = q.top;
  col(g, q.rc); face(g, roofStyle(q), 0, q.sd, 1, 1); if (g.a0 === ST.heli) g.b0 = Math.min(255, q.r) ;
  if (q.roof === ROOF.flat) { const o = g.v(q.cx, q.y1, q.cz, 0, 1, 0, 0, 0); for (let i = 0; i < n; i++) { const x = (q.p[i * 2] - q.cx) * t, z = (q.p[i * 2 + 1] - q.cz) * t; g.v(q.cx + x, q.y1, q.cz + z, 0, 1, 0, x, z); } for (let i = 0; i < n; i++) g.tri(o, o + 1 + ((i + 1) % n), o + 1 + i); }
  else if (q.roof !== ROOF.none) {
    const x0 = q.p[0], z0 = q.p[1], x1 = q.p[2], z1 = q.p[5], w = x1 - x0, d = z1 - z0, y1 = q.y1, y2 = y1 + q.rh, e = q.st === ST.metal ? 0.2 : 0.45, tri = (a: number[], b: number[], c: number[]) => { const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), l = Math.hypot(nx, ny, nz), U = (v: number[]) => (Math.abs(nx) > Math.abs(nz) ? v[2] - z0 : v[0] - x0) / 2.4, V = (v: number[]) => (v[1] - y1) / 1.2, i = g.v(a[0], a[1], a[2], nx / l, ny / l, nz / l, U(a), V(a)); g.v(b[0], b[1], b[2], nx / l, ny / l, nz / l, U(b), V(b)); g.v(c[0], c[1], c[2], nx / l, ny / l, nz / l, U(c), V(c)); g.tri(i, i + 1, i + 2); };
    if (q.roof === ROOF.gableX) { const m = (z0 + z1) / 2, dy = (q.rh / (d / 2)) * e, sl = Math.hypot(d / 2, q.rh); g.quad(x0 - e, y1 - dy, z1 + e, x1 + e, y1 - dy, z1 + e, x1 + e, y2, m, x0 - e, y2, m, 0, 0, w, sl); g.quad(x1 + e, y1 - dy, z0 - e, x0 - e, y1 - dy, z0 - e, x0 - e, y2, m, x1 + e, y2, m, 0, 0, w, sl); g.quad(x0 - e, y2 - 0.02, m, x1 + e, y2 - 0.02, m, x1 + e, y1 - dy - 0.02, z1 + e, x0 - e, y1 - dy - 0.02, z1 + e); g.quad(x1 + e, y2 - 0.02, m, x0 - e, y2 - 0.02, m, x0 - e, y1 - dy - 0.02, z0 - e, x1 + e, y1 - dy - 0.02, z0 - e); col(g, q.col); face(g, ST.plain, 0, q.sd, 1.2, 2.4); tri([x1, y1, z1], [x1, y1, z0], [x1, y2, m]); tri([x0, y1, z0], [x0, y1, z1], [x0, y2, m]); }
    else if (q.roof === ROOF.gableZ) { const m = (x0 + x1) / 2, dy = (q.rh / (w / 2)) * e, sl = Math.hypot(w / 2, q.rh); g.quad(x1 + e, y1 - dy, z1 + e, x1 + e, y1 - dy, z0 - e, m, y2, z0 - e, m, y2, z1 + e, 0, 0, d, sl); g.quad(x0 - e, y1 - dy, z0 - e, x0 - e, y1 - dy, z1 + e, m, y2, z1 + e, m, y2, z0 - e, 0, 0, d, sl); g.quad(m, y2 - 0.02, z1 + e, m, y2 - 0.02, z0 - e, x1 + e, y1 - dy - 0.02, z0 - e, x1 + e, y1 - dy - 0.02, z1 + e); g.quad(m, y2 - 0.02, z0 - e, m, y2 - 0.02, z1 + e, x0 - e, y1 - dy - 0.02, z1 + e, x0 - e, y1 - dy - 0.02, z0 - e); col(g, q.col); face(g, ST.plain, 0, q.sd, 1.2, 2.4); tri([x0, y1, z1], [x1, y1, z1], [m, y2, z1]); tri([x1, y1, z0], [x0, y1, z0], [m, y2, z0]); }
    else { const u = Math.hypot(w, q.rh); g.quad(x0, y1, z1, x1, y2, z1, x1, y2, z0, x0, y1, z0, 0, d, u, 0); col(g, q.col); face(g, q.st === ST.metal ? ST.metal : ST.glass, q.gl, q.sd, q.st === ST.metal ? 4 : q.fh, q.bw); const nb = Math.max(1, Math.round(d / q.bw)), nr = Math.max(1, Math.round(q.rh / (q.st === ST.metal ? 4 : q.fh))); g.quad(x1, y1, z1, x1, y1, z0, x1, y2, z0, x1, y2, z1, 0, 0, nb, nr); tri([x0, y1, z1], [x1, y1, z1], [x1, y2, z1]); tri([x1, y1, z0], [x0, y1, z0], [x1, y2, z0]); }
  }
  if (q.y0 > 3 && q.det) { col(g, q.col); face(g, ST.plain, 0, q.sd, 3, 3); const o = g.v(q.cx, q.y0, q.cz, 0, -1, 0); for (let i = 0; i < n; i++) g.v(q.p[i * 2], q.y0, q.p[i * 2 + 1], 0, -1, 0); for (let i = 0; i < n; i++) g.tri(o, o + 1 + i, o + 1 + ((i + 1) % n)); } // soffit
}

/** Roof parapet, written after all walls so distant sectors can leave it out through the draw range. */
export function parapet(g: Geo, q: Prism) {
  const n = q.p.length / 2, round = n >= 16, t = q.top; col(g, q.col);
  if (q.para > 0) { face(g, ST.plain, 0, q.sd, 1.2, 2.4); const k = t * (1 - 0.4 / Math.max(q.r, 1)); ringWall(g, q, q.y1, q.y1 + q.para, t, t, q.para / 1.2, 2.4, round); ringWall(g, q, q.y1, q.y1 + q.para, k, k, q.para / 1.2, 2.4, round, true);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n, ax = q.p[i * 2] - q.cx, az = q.p[i * 2 + 1] - q.cz, bx = q.p[j * 2] - q.cx, bz = q.p[j * 2 + 1] - q.cz, Y = q.y1 + q.para; g.quad(q.cx + bx * t, Y, q.cz + bz * t, q.cx + ax * t, Y, q.cz + az * t, q.cx + ax * k, Y, q.cz + az * k, q.cx + bx * k, Y, q.cz + bz * k, 0, 0, 1, 0.1); } }
}

// ---------------------------------------------------------------- ground
const gset = (g: Geo, t: number, a = 0, b = 0, c = 0) => { g.g0 = t; g.g1 = a; g.g2 = b; g.g3 = c; };
/** Rectangle with metre coordinates measured from its centre. */
const patchQ = (g: Geo, x0: number, z0: number, x1: number, z1: number, y: number, t: number, s = 0) => { const a = (x1 - x0) / 2, b = (z1 - z0) / 2; gset(g, t, a, b, s); g.flat(x0, z0, x1, z1, y, -a, -b, a, b); };
export const plazaHoles = () => { const c: Vector2[] = [], n = 48; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; c.push(new Vector2(WORLD.shaft.x + Math.cos(a) * WORLD.shaftRadius, WORLD.shaft.z + Math.sin(a) * WORLD.shaftRadius)); } const e = WORLD.elevator; return [c, [new Vector2(e.x - 2, e.z - 2), new Vector2(e.x + 2, e.z - 2), new Vector2(e.x + 2, e.z + 2), new Vector2(e.x - 2, e.z + 2)]]; };
/** z where an approach ramp stops being earth-filled, north and south. */
export const RAMP = (() => { let a = 411, b = 989; while (deckY(a) < RAMP_SOLID) a += 1; while (deckY(b) < RAMP_SOLID) b -= 1; return { a, b }; })();

export function groundBase(sec: Geo[]) {
  const at = (x: number, z: number) => sec[secOf(x, z)];
  for (const e of edges) {
    const h = e.w / 2, L = e.b - e.a, sd = hash(e.id, 3), fl = (e.ns ? 1 : 0) + 2 * e.cross, m = (e.a + e.b) / 2, g = at(e.ns ? e.c : m, e.ns ? m : e.c);
    const strip = (a: number, b: number, ya: number, yb: number, t: number) => { gset(g, t, L, sd, fl); const u = a - e.a, v = b - e.a; if (e.ns) g.quad(e.c + h, ya, a, e.c - h, ya, a, e.c - h, yb, b, e.c + h, yb, b, 0, 0, 0, 0); else g.quad(a, ya, e.c + h, b, yb, e.c + h, b, yb, e.c - h, a, ya, e.c - h, 0, 0, 0, 0);
      const k = (g.n - 4) * 2, uv = g.uv!; if (e.ns) { uv[k] = u; uv[k + 1] = -h; uv[k + 2] = u; uv[k + 3] = h; uv[k + 4] = v; uv[k + 5] = h; uv[k + 6] = v; uv[k + 7] = -h; } else { uv[k] = u; uv[k + 1] = h; uv[k + 2] = v; uv[k + 3] = h; uv[k + 4] = v; uv[k + 5] = -h; uv[k + 6] = u; uv[k + 7] = -h; } };
    if (e.prof === 1) for (let z = e.a; z < e.b - 0.1; z += L / 60) strip(z, z + L / 60, deckY(z), deckY(z + L / 60), G.deck);
    else if (e.prof === 2) { strip(e.a, TUNNEL.x0, ROAD_Y, ROAD_Y, G.art); strip(TUNNEL.x0, TUNNEL.x1, ROAD_Y, ROAD_Y, G.tunnel); strip(TUNNEL.x1, e.b, ROAD_Y, ROAD_Y, G.art); }
    else strip(e.a, e.b, ROAD_Y, ROAD_Y, e.art ? G.art : G.local);
  }
  for (const n of nodes) patchQ(at((n.x0 + n.x1) / 2, (n.z0 + n.z1) / 2), n.x0, n.z0, n.x1, n.z1, ROAD_Y, G.junction);
  const kind: Record<Block['type'], number> = { tower: G.block, office: G.block, comm: G.lot, resi: G.yard, brick: G.block, house: G.yard, ind: G.lot, park: G.park, plaza: G.plaza, site: G.dirt, square: G.block };
  for (const b of blocks) {
    const g = at((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2), t = kind[b.type];
    if (b.type === 'plaza') { const c = [new Vector2(b.x0, b.z0), new Vector2(b.x1, b.z0), new Vector2(b.x1, b.z1), new Vector2(b.x0, b.z1)], h = plazaHoles(), all = [c, ...h].flat(), tr = ShapeUtils.triangulateShape(c, h), cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, k = g.n; gset(g, t, 70, 70, b.sd); for (const p of all) g.v(p.x, 0, p.y, 0, 1, 0, p.x - cx, p.y - cz); for (const [p, q, r] of tr) { const A = all[p], B = all[q], C = all[r]; (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x) < 0 ? g.tri(k + p, k + q, k + r) : g.tri(k + p, k + r, k + q); } }
    else patchQ(g, b.x0, b.z0, b.x1, b.z1, 0, t, b.sd);
    gset(g, G.kerb); const y = ROAD_Y; g.quad(b.x1, y, b.z0, b.x0, y, b.z0, b.x0, 0, b.z0, b.x1, 0, b.z0); g.quad(b.x1, y, b.z1, b.x1, y, b.z0, b.x1, 0, b.z0, b.x1, 0, b.z1); g.quad(b.x0, y, b.z1, b.x1, y, b.z1, b.x1, 0, b.z1, b.x0, 0, b.z1); g.quad(b.x0, y, b.z0, b.x0, y, b.z1, b.x0, 0, b.z1, b.x0, 0, b.z0);
    for (const d of b.drives) patchQ(g, d.x0, d.z0, d.x1, d.z1, 0.02, G.drive);
  }
  // open land: every cell of the arterial grid that is neither road, block, hill, river nor airport
  const X = [-HALF, ...AX.flatMap((x) => [x - ART_W / 2, x + ART_W / 2]), HALF], Z = [-HALF, ...AZ.flatMap((z) => [z - ART_W / 2, z + ART_W / 2]), HALF], city = new Set(blocks.map((b) => (cellIx(X, b.x0 + 1) << 8) | cellIx(Z, b.z0 + 1)));
  for (let i = 0; i < X.length - 1; i++) for (let j = 0; j < Z.length - 1; j++) {
    const x = (X[i] + X[i + 1]) / 2, z = (Z[j] + Z[j + 1]) / 2; if (city.has((i << 8) | j) || (z > 411 && z < 989) || (x > AIR.x0 && x < AIR.x1 && z > AIR.z0 && z < AIR.z1) || (x > 1471 && x < 2319 && z > -1489 && z < -136)) continue;
    if (groundHeight(x, z) === ROAD_Y) continue; patchQ(at(x, z), X[i], Z[j], X[i + 1], Z[j + 1], -0.03, G.field);
  }
  { const g = at(1900, -820), a = RIDGE, x1 = a.x0 + a.nx * a.dx, z1 = a.z0 + a.nz * a.dz; for (const [p, q, r, s] of [[1471, -1489, 2319, a.z0], [1471, z1, 2319, -136], [1471, a.z0, a.x0, -831], [1471, -809, a.x0, z1], [x1, a.z0, 2319, -831], [x1, -809, 2319, z1]]) patchQ(g, p, q, r, s, 0, G.field); 
    for (const s of [-1, 1]) for (const [p, q] of [[1471, TUNNEL.x0], [TUNNEL.x1, 2319]]) patchQ(g, p, a.zt + (s < 0 ? -a.dz : 11), q, a.zt + (s < 0 ? -11 : a.dz), 0, G.drive); }
  // river corridor: banks, quay walls
  const xs: number[] = []; for (let x = -HALF; x <= HALF; x += 20) xs.push(x); for (const b of BRIDGES) xs.push(b.x - 11, b.x + 11); xs.sort((p, q) => p - q);
  for (let i = 0; i < xs.length - 1; i++) {
    const a = xs[i], b = xs[i + 1], m = (a + b) / 2, g = at(m, 700), br = BRIDGES.some((q) => Math.abs(q.x - m) < 11), na = riverZ(a) - riverHW(a), nb = riverZ(b) - riverHW(b), sa = riverZ(a) + riverHW(a), sb = riverZ(b) + riverHW(b), z0 = br ? RAMP.a : 411, z1 = br ? RAMP.b : 989;
    gset(g, G.river); g.quad(a, 0, na, b, 0, nb, b, 0, z0, a, 0, z0, 0, 0, 0, 0); let k = (g.n - 4) * 2; const uv = () => g.uv!; uv()[k] = uv()[k + 2] = 0; uv()[k + 4] = nb - z0; uv()[k + 6] = na - z0;
    g.quad(a, 0, z1, b, 0, z1, b, 0, sb, a, 0, sa, 0, 0, 0, 0); k = (g.n - 4) * 2; uv()[k] = z1 - sa; uv()[k + 2] = z1 - sb; uv()[k + 4] = uv()[k + 6] = 0;
    gset(g, G.wall); g.quad(a, BED, na, b, BED, nb, b, 0, nb, a, 0, na); g.quad(b, BED, sb, a, BED, sa, a, 0, sa, b, 0, sb);
  }
  // airfield
  { const A = AIR, g = at(-2700, 2400), run = (x0: number, x1: number, z: number, hw: number, y: number, t: number, w = 1) => { const L = x1 - x0; gset(g, t, L, hw, w); g.flat(x0, z - hw, x1, z + hw, y, 0, -hw, L, hw); };
    patchQ(g, A.x0, A.z0, A.x1, A.z1, 0, G.field, 1); run(A.rw0, A.rw1, A.rwZ, 23, 0.05, G.runway); run(A.rw0 + 20, A.rw1 - 20, A.twZ, 9, 0.04, G.apron); run(-3100, -1840, 2330, 135, 0.03, G.apron, 0); run(-3200, -2150, 1890, 60, 0.03, G.apron, 0);
    for (const x of [A.rw0 + 35, -3050, -2400, A.rw1 - 35]) { gset(g, G.apron, A.rwZ - A.twZ, 9, 1); const z0 = A.twZ + 9, z1 = A.rwZ - 23; g.quad(x + 9, 0.04, z0, x - 9, 0.04, z0, x - 9, 0.04, z1, x + 9, 0.04, z1); const k = (g.n - 4) * 2, uv = g.uv!; uv[k] = 0; uv[k + 1] = 9; uv[k + 2] = 0; uv[k + 3] = -9; uv[k + 4] = z1 - z0; uv[k + 5] = -9; uv[k + 6] = z1 - z0; uv[k + 7] = 9; }
    for (const x of [-2900, -2500, -2100]) run(x - 11, x + 11, 2538, 73, 0.03, G.apron, 0); }
}
const cellIx = (a: number[], v: number) => { let i = 0; while (i < a.length - 2 && a[i + 1] <= v) i++; return i; };

/** Hill mesh from the same grid the queries use, with the tunnel cutting removed. */
export function ridgeGeo(g: Geo) {
  const R = RIDGE, j0 = TUNNEL.j, W = R.nx + 1; g.mat(0x5d7a3c, 0.95);
  const n = (i: number, j: number) => { const a = ridgeAt(Math.max(0, i - 1), j), b = ridgeAt(Math.min(R.nx, i + 1), j), c = ridgeAt(i, Math.max(0, j - 1)), d = ridgeAt(i, Math.min(R.nz, j + 1)), x = (a - b) / (2 * R.dx), z = (c - d) / (2 * R.dz), l = Math.hypot(x, 1, z); return [x / l, 1 / l, z / l]; };
  const at = g.n; for (let j = 0; j <= R.nz; j++) for (let i = 0; i <= R.nx; i++) { const m = n(i, j); g.v(R.x0 + i * R.dx, ridgeAt(i, j), R.z0 + j * R.dz, m[0], m[1], m[2]); }
  for (let j = 0; j < R.nz; j++) for (let i = 0; i < R.nx; i++) { if ((j === j0 || j === j0 + 1) && (i < TUNNEL.i0 || i >= TUNNEL.i1)) continue; const k = at + j * W + i; g.tri(k, k + W, k + 1); g.tri(k + 1, k + W, k + W + 1); }
}

/** Same hash as the shaders, in single precision, so relief can follow what the facade shader draws. */
const F = Math.fround, fr = (x: number) => F(x - Math.floor(x));
function h21(x: number, y: number) { let a = fr(F(F(x) * F(0.1031))), b = fr(F(F(y) * F(0.1031))), c = a; const d = F(F(F(a * F(b + F(33.33))) + F(b * F(c + F(33.33)))) + F(c * F(a + F(33.33)))); a = F(a + d); b = F(b + d); c = F(c + d); return fr(F(F(a + b) * c)); }

// ---------------------------------------------------------------- near relief
type Side = (ax: number, az: number, dx: number, dz: number, nx: number, nz: number, L: number, yaw: number) => void;
function sides(q: Prism, f: Side) { const p = q.p, n = p.length; for (let i = 0; i < n; i += 2) { const j = (i + 2) % n, dx = p[j] - p[i], dz = p[j + 1] - p[i + 1], L = Math.hypot(dx, dz); if (L > 0.6) f(p[i], p[i + 1], dx / L, dz / L, dz / L, -dx / L, L, Math.atan2(-dz, dx)); } }
/** Mitred ledge around a footprint: outer, top and bottom faces only. */
function ring(g: Geo, q: Prism, y: number, h: number, out: number, k = 1) {
  const p = q.p, n = p.length, y0 = y - h / 2, y1 = y + h / 2; let ox = 0, oz = 0, px = 0, pz = 0;
  for (let i = -2; i < n; i += 2) {
    const a = (i + n - 2 + n) % n, b = (i + n) % n, c = (i + 2 + n) % n, ex = p[b] - p[a], ez = p[b + 1] - p[a + 1], fx = p[c] - p[b], fz = p[c + 1] - p[b + 1], l0 = Math.hypot(ex, ez) || 1, l1 = Math.hypot(fx, fz) || 1, n0 = ez / l0, m0 = -ex / l0, n1 = fz / l1, m1 = -fx / l1, d = out / Math.max(0.3, 1 + n0 * n1 + m0 * m1);
    const ix = q.cx + (p[b] - q.cx) * k, iz = q.cz + (p[b + 1] - q.cz) * k, X = ix + (n0 + n1) * d, Z = iz + (m0 + m1) * d;
    if (i >= 0) { g.quad(X, y0, Z, ox, y0, oz, ox, y1, oz, X, y1, Z); g.quad(X, y1, Z, ox, y1, oz, px, y1, pz, ix, y1, iz); g.quad(ix, y0, iz, px, y0, pz, ox, y0, oz, X, y0, Z); } ox = X; oz = Z; px = ix; pz = iz;
  }
}
/** Vertical blade standing off a wall: front and two flanks. */
function fin(g: Geo, x: number, z: number, nx: number, nz: number, w: number, d: number, y0: number, y1: number) { const tx = (nz * w) / 2, tz = (-nx * w) / 2, X = x + nx * d, Z = z + nz * d; g.quad(X - tx, y0, Z - tz, X + tx, y0, Z + tz, X + tx, y1, Z + tz, X - tx, y1, Z - tz); g.quad(X + tx, y0, Z + tz, x + tx, y0, z + tz, x + tx, y1, z + tz, X + tx, y1, Z + tz); g.quad(x - tx, y0, z - tz, X - tx, y0, Z - tz, X - tx, y1, Z - tz, x - tx, y1, z - tz); }
const AWN = [0x7d2b2b, 0x23504a, 0x2f3f5c, 0xa8772f, 0x3b3b3d, 0x8f8a7c, 0x6b2f4a];

export function relief(g: Geo, q: Prism) {
  if (!q.det || q.y1 - q.y0 < 2.5) return;
  const H = q.y1 - q.y0, r = rng((q.sd * 1e6) | 0), y0 = q.y0 + q.shop, nf = Math.max(1, Math.round((q.y1 - y0) / q.fh)), fh = (q.y1 - y0) / nf, trim = q.st === ST.glass ? 0x3f464b : q.col, taper = q.top !== 1, small = q.r < 5;
  if (q.para > 0.5) { g.mat(q.st === ST.glass || q.st === ST.fins ? 0x8d9498 : 0x8f8b83, 0.5, 0.2); ring(g, q, q.y1 + q.para + 0.05, 0.12, 0.14, q.top); }
  if (taper) { g.mat(trim, 0.4, 0.6); for (let i = 0; i <= nf; i += 1) { const y = y0 + i * fh; ring(g, q, y, 0.14, 0.12, lerp(1, q.top, (y - q.y0) / H)); } return; }
  const bays = (f: (x: number, z: number, i: number, n: number, bw: number, nx: number, nz: number, yaw: number, dx: number, dz: number) => void, w = q.bw, lim = 1e9) => sides(q, (ax, az, dx, dz, nx, nz, L, yaw) => { const n = Math.max(1, Math.round(L / w)), b = L / n; if (n < lim) for (let i = 0; i <= n; i++) f(ax + dx * b * i, az + dz * b * i, i, n, b, nx, nz, yaw, dx, dz); });
  const mid = (y0 + q.y1) / 2, HH = q.y1 - y0;
  switch (q.st) {
    case ST.glass: g.mat(trim, 0.35, 0.7); bays((x, z, _i, _n, _b, nx, nz) => fin(g, x, z, nx, nz, 0.06, 0.13, y0, q.y1)); for (let i = 1; i <= nf; i++) ring(g, q, y0 + i * fh, 0.09, 0.08); break;
    case ST.fins: g.mat(q.col, 0.4, 0.25); bays((x, z, _i, _n, _b, nx, nz) => fin(g, x, z, nx, nz, 0.16, 0.45, y0, q.y1 + 0.9)); for (let i = 1; i <= nf; i += 1) ring(g, q, y0 + i * fh, 0.12, 0.1); break;
    case ST.grid: g.mat(q.col, 0.8); bays((x, z, _i, _n, _b, nx, nz) => fin(g, x, z, nx, nz, 0.5, 0.28, y0, q.y1)); for (let i = 0; i <= nf; i++) ring(g, q, y0 + i * fh, 0.42, 0.18); break;
    case ST.ribbon: g.mat(q.col, 0.6, 0.1); for (let i = 0; i <= nf; i++) { ring(g, q, y0 + i * fh + fh * 0.9, 0.12, 0.42); ring(g, q, y0 + i * fh + fh * 0.3, 0.07, 0.12); if (i === nf - 1) break; } break;
    case ST.stone: { g.mat(q.col, 0.8); const e = H > 70 ? 5 : 1; bays((x, z, i, n, _b, nx, nz) => { if (i % 2 === 0 || i === n) fin(g, x, z, nx, nz, 0.62, 0.3, y0, q.y1); }); for (let i = 0; i <= nf; i += e) ring(g, q, y0 + i * fh, 0.3, i % 5 === 0 ? 0.38 : 0.14); ring(g, q, q.y1 + 0.1, 0.55, 0.6); ring(g, q, q.y1 - 0.35, 0.3, 0.35);
      if (H < 70) bays((x, z, i, n, b, nx, nz, yaw, dx, dz) => { if (i < n) for (let k = 0; k < nf; k++) g.box(x + dx * b * 0.5 + nx * 0.07, y0 + k * fh + fh * 0.13, z + dz * b * 0.5 + nz * 0.07, b * 0.66, 0.12, 0.26, yaw, 6); }); break; }
    case ST.brick: { g.mat(0xb3aa98, 0.8); bays((x, z, i, n, b, nx, nz, yaw, dx, dz) => { if (i < n) for (let k = 0; k < Math.min(nf, 14); k++) { const X = x + dx * b * 0.5 + nx * 0.06, Z = z + dz * b * 0.5 + nz * 0.06, Y = y0 + k * fh; g.box(X, Y + fh * 0.235, Z, b * 0.56, 0.1, 0.24, yaw, 6); g.box(X, Y + fh * 0.83, Z, b * 0.54, 0.2, 0.14, yaw, 5); } });
      if (H > 7) { g.mat(lerpC(q.col, 0xcdc2a4, 0.5), 0.8); ring(g, q, q.y1 - 0.2, 0.35, 0.45); ring(g, q, q.y1 + 0.12, 0.25, 0.62); if (q.shop) ring(g, q, y0, 0.3, 0.3); g.mat(0x2b2d2f, 0.6, 0.3); sides(q, (ax, az, dx, dz, nx, nz, L, yaw) => { if (L > 12) g.box(ax + dx * 0.5 + nx * 0.1, mid, az + dz * 0.5 + nz * 0.1, 0.12, HH, 0.12, yaw, 4); }); } break; }
    case ST.resi: { const deep = 1.35, skip = r() < 0.4 ? 2 : 1, glass = r() < 0.6, railC = [0x2f3335, 0xcfccc4, 0x6b5140][(r() * 3) | 0]; ringLite(g, q, y0, nf, fh); bays((x, z, i, n, b, nx, nz, yaw, dx, dz) => { if (i >= n || (skip === 2 && i % 2) || (n > 5 && (i === 0 || i === n - 1) && skip === 1)) return; const X = x + dx * b * 0.5, Z = z + dz * b * 0.5;
        const hw = b * 0.46, tx = dx * hw, tz = dz * hw, ox = nx * deep, oz = nz * deep; // left/right ends and outer edge
        for (let k = 0; k < nf; k++) { const Y = y0 + k * fh, y1 = Y + 0.08, y2 = Y - 0.14; g.mat(0xc4c1b9, 0.7);
          g.quad(X + tx + ox, y2, Z + tz + oz, X - tx + ox, y2, Z - tz + oz, X - tx + ox, y1, Z - tz + oz, X + tx + ox, y1, Z + tz + oz); g.quad(X + tx + ox, y1, Z + tz + oz, X - tx + ox, y1, Z - tz + oz, X - tx, y1, Z - tz, X + tx, y1, Z + tz); g.quad(X + tx, y2, Z + tz, X - tx, y2, Z - tz, X - tx + ox, y2, Z - tz + oz, X + tx + ox, y2, Z + tz + oz);
          glass ? g.mat(0x8fa3a4, 0.08, 0, 0, 8) : g.mat(railC, 0.6, 0.3); const top = Y + 1.08, p2 = 0.985; for (const f of [1, p2]) { const a = f === 1 ? 1 : -1, ex = X + ox * f, ez = Z + oz * f; g.quad(ex + tx * a, y1, ez + tz * a, ex - tx * a, y1, ez - tz * a, ex - tx * a, top, ez - tz * a, ex + tx * a, top, ez + tz * a); }
          g.mat(glass ? 0x4a4f52 : railC, 0.4, 0.6); ring3(g, X, Z, tx, tz, ox, oz, top, 0.05); g.mat(q.col, 0.7); for (const s of [-1, 1]) { const ex = X + tx * s, ez = Z + tz * s; g.quad(ex + ox, y1, ez + oz, ex, y1, ez, ex, top, ez, ex + ox, top, ez + oz); g.quad(ex, y1, ez, ex + ox, y1, ez + oz, ex + ox, top, ez + oz, ex, top, ez); }
          if (hash(i, k, (q.sd * 999) | 0) < 0.2) { g.mat([0x4c6b33, 0x8a5a3a, 0xb9a07a][(i + k) % 3], 0.9); g.box(X + dx * b * 0.24 + nx * 0.7, Y + 0.4, Z + dz * b * 0.24 + nz * 0.7, 0.5, 0.65, 0.5, yaw + i, 6); } } }); break; }
    case ST.park: g.mat(q.col, 0.85); for (let i = 0; i < nf; i++) ring(g, q, y0 + i * fh + fh * 0.17, fh * 0.34, 0.22); bays((x, z, _i, _n, _b, nx, nz) => fin(g, x, z, nx, nz, 0.5, 0.2, y0, q.y1)); break;
    case ST.metal: if (!small && H > 5) { g.mat(0x5b6063, 0.5, 0.5); ring(g, q, q.y1 - 0.12, 0.25, 0.2); sides(q, (ax, az, dx, dz, nx, nz, L, yaw) => { for (let s = 4; s < L; s += 12) g.box(ax + dx * s + nx * 0.1, H / 2, az + dz * s + nz * 0.1, 0.14, H, 0.14, yaw, 4); }); } break;
    case ST.house: if (q.roof !== ROOF.flat) { const sd8 = (q.sd * 255) | 0; g.mat(0xd9d5cb, 0.7); ring(g, q, q.y1 - 0.1, 0.16, 0.3); bays((x, z, i, n, b, nx, nz, yaw, dx, dz) => { if (i < n && n > 1) for (let k = 0; k < nf; k++) if (h21(n - 1 - i + sd8, k + sd8) >= 0.24 && (k || h21(n - 1 - i, sd8 + 5) >= 0.3)) g.box(x + dx * b * 0.5 + nx * 0.05, y0 + k * fh + fh * 0.32, z + dz * b * 0.5 + nz * 0.05, b * 0.46, 0.08, 0.2, yaw, 6); }); } break;
  }
  if (q.roof === ROOF.gableX || q.roof === ROOF.gableZ) { if (q.st !== ST.metal && q.r < 12) { g.mat(0x8a5a48, 0.85); const s = q.sd > 0.5 ? 1 : -1, ax = q.roof === ROOF.gableX; g.box(q.cx + (ax ? s * q.r * 0.42 : 0.8), q.y1 + q.rh * 0.8 + 0.4, q.cz + (ax ? 0.8 : s * q.r * 0.42), 0.7, 2.2, 0.7); g.mat(0x3a3a3a, 0.9); g.box(q.cx + (ax ? s * q.r * 0.42 : 0.8), q.y1 + q.rh * 0.8 + 1.6, q.cz + (ax ? 0.8 : s * q.r * 0.42), 0.4, 0.3, 0.4); } }
  if (q.shop > 0) { // canopies, awnings, doors and sign boxes at street level
    bays((x, z, i, n, b, nx, nz, yaw, dx, dz) => { if (i >= n) { g.mat(lerpC(q.col, 0x222222, 0.3), 0.7); g.box(x + nx * 0.08, q.y0 + q.shop / 2, z + nz * 0.08, 0.5, q.shop, 0.4, yaw, 4); return; } const X = x + dx * b * 0.5, Z = z + dz * b * 0.5, k = hash(i + ((ax0(x, z) * 13) | 0), 5, (q.sd * 9999) | 0), Y = q.y0 + q.shop * 0.75;
      g.mat(lerpC(q.col, 0x222222, 0.3), 0.7); g.box(x + nx * 0.08, q.y0 + q.shop / 2, z + nz * 0.08, 0.5, q.shop, 0.4, yaw, 4);
      if (k < 0.42) { const c = AWN[(k * 71) % AWN.length | 0], w = b * 0.44, o = 1.5; g.mat(c, 0.9); g.quad(X - dx * w, Y, Z - dz * w, X - dx * w + nx * o, Y - 0.75, Z - dz * w + nz * o, X + dx * w + nx * o, Y - 0.75, Z + dz * w + nz * o, X + dx * w, Y, Z + dz * w); g.quad(X + dx * w, Y - 0.03, Z + dz * w, X + dx * w + nx * o, Y - 0.78, Z + dz * w + nz * o, X - dx * w + nx * o, Y - 0.78, Z - dz * w + nz * o, X - dx * w, Y - 0.03, Z - dz * w); g.quad(X - dx * w + nx * o, Y - 0.75, Z - dz * w + nz * o, X - dx * w + nx * o, Y - 1, Z - dz * w + nz * o, X + dx * w + nx * o, Y - 1, Z + dz * w + nz * o, X + dx * w + nx * o, Y - 0.75, Z + dz * w + nz * o); }
      else if (k < 0.62) { g.mat(0x54585a, 0.4, 0.6); g.box(X + nx * 0.9, Y + 0.05, Z + nz * 0.9, b * 0.94, 0.16, 1.8, yaw); g.mat(0xfff0d0, 0.5, 0, 0.22, 2); g.box(X + nx * 0.9, Y - 0.05, Z + nz * 0.9, b * 0.5, 0.05, 0.25, yaw, 1); }
      else if (k < 0.74) { g.mat(AWN[(k * 97) % AWN.length | 0], 0.5, 0, 0.1, 2); g.box(x + dx * 0.4 + nx * 0.75, Y + 0.5, z + dz * 0.4 + nz * 0.75, 0.16, 1.1, 0.95, yaw); }}, q.p.length >= 32 ? 3 : 4.6);
    g.mat(lerpC(q.col, 0xffffff, 0.1), 0.7); ring(g, q, q.y0 + q.shop, 0.3, 0.28); }
  if (q.roof === ROOF.flat && q.y1 > 5 && q.r > 5 && q.gl < 20) roofKit(g, q, r);
}
/** Handrail along the outer edge of a balcony: outward and top faces. */
const ring3 = (g: Geo, X: number, Z: number, tx: number, tz: number, ox: number, oz: number, y: number, h: number) => { const k = 1.03; g.quad(X + tx + ox * k, y, Z + tz + oz * k, X - tx + ox * k, y, Z - tz + oz * k, X - tx + ox * k, y + h, Z - tz + oz * k, X + tx + ox * k, y + h, Z + tz + oz * k); g.quad(X + tx + ox * k, y + h, Z + tz + oz * k, X - tx + ox * k, y + h, Z - tz + oz * k, X - tx + ox * 0.96, y + h, Z - tz + oz * 0.96, X + tx + ox * 0.96, y + h, Z + tz + oz * 0.96); };
const ax0 = (x: number, z: number) => Math.abs(x * 3.7 + z * 1.3);
const lerpC = (a: number, b: number, k: number) => (lerp(a >> 16, b >> 16, k) << 16) | (lerp((a >> 8) & 255, (b >> 8) & 255, k) << 8) | (lerp(a & 255, b & 255, k) | 0);
const ringLite = (g: Geo, q: Prism, y0: number, nf: number, fh: number) => { g.mat(0xbdbab2, 0.8); for (let i = 1; i <= nf; i++) ring(g, q, y0 + i * fh - 0.1, 0.24, 0.1); };
/** Small rooftop equipment, kept clear of whatever already stands on the roof. */
function roofKit(g: Geo, q: Prism, r: () => number) {
  const s = q.r * 0.62 * q.top, y = q.y1, n = Math.min(9, 2 + ((q.r / 5) | 0)), up = prisms, box = q.p.length === 8; void up; const hx = box ? (q.p[2] - q.p[0]) / 2 - 2.2 : s, hz = box ? (q.p[5] - q.p[1]) / 2 - 2.2 : s; if (hx < 1.5 || hz < 1.5) return;
  for (let i = 0; i < n; i++) { const x = q.cx + (r() * 2 - 1) * hx, z = q.cz + (r() * 2 - 1) * hz, k = r(), yaw = r() < 0.5 ? 0 : Math.PI / 2;
    if (k < 0.45) { const w = 1.6 + r() * 1.4, h = 1 + r() * 0.8; g.mat(0xb4b8b8, 0.5, 0.4); g.box(x, y + 0.2 + h / 2, z, w, h, w * 0.72, yaw, 6); g.mat(0x2a2d2f, 0.6, 0.4); g.cyl(x, y + 0.2 + h, z, w * 0.3, w * 0.3, 0.12, 12); g.box(x, y + 0.12, z, w * 0.9, 0.2, w * 0.6, yaw, 4); }
    else if (k < 0.65) { g.mat(0x9da3a4, 0.4, 0.6); const L = 3 + r() * 5; g.box(x, y + 0.65, z, L, 0.55, 0.7, yaw, 7); g.box(x, y + 0.2, z, 0.3, 0.4, 0.5, yaw, 4); }
    else if (k < 0.82) { g.mat(0x7f8586, 0.5, 0.5); g.cyl(x, y, z, 0.22, 0.22, 1.3, 8); g.cyl(x, y + 1.3, z, 0.4, 0.12, 0.28, 8); }
    else if (k < 0.92) { g.mat(0xd9dcdb, 0.5); g.cyl(x, y, z, 0.07, 0.07, 1.1, 6); g.cyl(x + 0.2, y + 1, z, 0.1, 0.75, 0.3, 12); }
    else { g.mat(0x8b9093, 0.4, 0.8); const h = 4 + r() * 7; g.cyl(x, y, z, 0.12, 0.05, h, 6); for (let j = 1; j < 4; j++) g.box(x, y + h * (0.45 + j * 0.15), z, 1.3 - j * 0.25, 0.05, 0.05, j, 7); if (q.y1 > 70) { g.mat(0xff2a18, 0.4, 0, 0.9, 4); g.cyl(x, y + h, z, 0.16, 0.16, 0.3, 8); } } }
  if (q.y1 > 90 && q.r > 14) { g.mat(0xc7a23a, 0.5, 0.3); const x = q.cx + hx * 0.8, z = q.cz - hz * 0.75; g.box(x, y + 1.1, z, 2.2, 1.6, 3); g.beam(x, y + 1.8, z, x + 3.4, y + 4.4, z, 0.35); g.beam(x + 3.4, y + 4.4, z - 2.2, x + 3.4, y + 4.4, z + 2.2, 0.2); }
}
/** Garden walls, hedges, ponds, playground pieces, piers and other per-block ground furniture. */
export function blockKit(g: Geo, b: Block) {
  const r = rng(b.id * 31 + 7), l = inset(b, 4.6);
  if (b.type === 'house') { const ns = b.z1 - b.z0 > b.x1 - b.x0, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, L = ns ? l.z1 - l.z0 : l.x1 - l.x0; g.mat(0x85725a, 0.9, 0, 0, 9); ns ? g.box(cx, 0.85, cz, 0.08, 1.7, L, 0, 6) : g.box(cx, 0.85, cz, L, 1.7, 0.08, 0, 6);
    for (let s = 0; s < L; s += 7.6 + r() * 7) { const t = (ns ? b.z0 : b.x0) + 3.6 + s, hedge = r() < 0.4; for (const d of [-1, 1]) { const h = hedge ? 1.1 : 0.9, a = (ns ? b.x1 - b.x0 : b.z1 - b.z0) / 2 - 4.2, w = a * 0.98; if (r() < 0.3) continue; hedge ? g.mat(0x3c5a26, 0.95, 0, 0, 7) : g.mat(0x8f7f66, 0.95, 0, 0, 9); ns ? g.box(cx + (d * w) / 2, h / 2 + 0.1, t, w * 0.62, h, hedge ? 0.6 : 0.07, 0, 6) : g.box(t, h / 2 + 0.1, cz + (d * w) / 2, hedge ? 0.6 : 0.07, h, w * 0.62, 0, 6); } }
  }
  if (b.type === 'park' && b.pond) pondRim(g, b.pond);
  if (b.type === 'site') { g.mat(0xc9ccca, 0.6, 0.2); const h = 2.2, e = b, I = 5.2; for (const [x, z, sx, sz] of [[(e.x0 + e.x1) / 2, e.z0 + I, e.x1 - e.x0 - 2 * I, 0.08], [(e.x0 + e.x1) / 2, e.z1 - I, (e.x1 - e.x0) * 0.6, 0.08], [e.x0 + I, (e.z0 + e.z1) / 2, 0.08, e.z1 - e.z0 - 2 * I], [e.x1 - I, (e.z0 + e.z1) / 2, 0.08, e.z1 - e.z0 - 2 * I]]) g.box(x, h / 2, z, sx, h, sz, 0, 6);
    for (let i = 0; i < 9; i++) { const x = lerp(l.x0 + 3, l.x1 - 3, r()), z = lerp(l.z0 + 2, l.z0 + 7, r()); g.mat([0x3f6f8f, 0xb5632f, 0xd6d0c4, 0x8a7a5a][i % 4], 0.6, 0.2); i < 4 ? g.box(x, 1.3, z, 6, 2.6, 2.4, 0, 6) : g.box(x, 0.35, z, 4, 0.7, 1.2, r() * 3, 6); } }
  if (b.type === 'plaza') { // raised beds with seating edges, and slim light columns; radial, clear of shaft and kiosk
    for (let i = 0; i < 16; i++) { const a = ((i + 0.5) / 16) * Math.PI * 2, R = i % 2 ? 54 : 40, x = Math.sin(a) * R, z = -44 - Math.cos(a) * R; if (Math.hypot(x - 21, z + 4) < 9) continue; const w = 9.5, d = 2.6, yaw = -a; g.mat(0x8f8a80, 0.6); g.box(x, 0.27, z, w, 0.54, d, yaw, 6); g.mat(0x7a5638, 0.7); g.box(x, 0.57, z, w + 0.1, 0.07, d + 0.1, yaw, 6); g.mat(0x3a2c20, 0.95); g.box(x, 0.6, z, w - 1.1, 0.06, d - 1.1, yaw, 2); g.mat(0xffc88a, 0.5, 0, 0.12, 2); g.box(x, 0.07, z, w + 0.02, 0.05, d + 0.04, yaw, 4); }
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, x = Math.sin(a) * 30, z = -44 - Math.cos(a) * 30; if (Math.hypot(x - 21, z + 4) < 6) continue; g.mat(0x2c3134, 0.35, 0.8); g.box(x, 2.6, z, 0.18, 5.2, 0.18, -a, 6); g.mat(0xffd9a4, 0.4, 0, 0.55, 2); g.box(x - Math.sin(a) * 0.1, 3.9, z + Math.cos(a) * 0.1, 0.07, 2.2, 0.03, -a, 4); } }
}
function pondRim(g: Geo, p: NonNullable<Block['pond']>) { const n = 40; g.mat(0x9a948a, 0.8); for (let i = 0; i < n; i++) { const a = (i / n) * 6.28319, b = ((i + 1) / n) * 6.28319, x = p.x + (Math.cos(a) * p.rx + Math.cos(b) * p.rx) / 2, z = p.z + (Math.sin(a) * p.rz + Math.sin(b) * p.rz) / 2, L = Math.hypot((Math.cos(b) - Math.cos(a)) * p.rx, (Math.sin(b) - Math.sin(a)) * p.rz); g.box(x, 0.16, z, L * 1.08, 0.36, 0.55, Math.atan2(-(Math.sin(b) - Math.sin(a)) * p.rz, (Math.cos(b) - Math.cos(a)) * p.rx), 6); } }
