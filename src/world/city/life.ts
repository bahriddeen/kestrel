// Everything that moves by itself: traffic, pedestrians, aircraft, boats, birds, cranes. All state lives in flat arrays.
import * as THREE from 'three';
import { clamp, hash, lerp, rng, wrap } from '../../core/math.ts';
import { S, WORLD } from '../../core/state.ts';
import { LAYER, U, hot } from '../../render/shared.ts';
import { AIR, HALF, ROAD_Y, blockAt, blocks, cranes, deckY, edges, nodes, riverHW, riverZ, signal, type Edge } from './plan.ts';
import { Geo } from './mesh.ts';
import { airliner, boat, craneMast, craneTop } from './infra.ts';
import { TILE, TN, tileOf } from './props.ts';
import { Crowd, Fleet, VEH, sizeOf } from './street.ts';
import { STRIDE, sidestep } from './walk.ts';
import { kitMat } from './mats.ts';

const PAINT = [0xe9e9e6, 0xdcdddc, 0x9ea3a6, 0x5a5f63, 0x16181a, 0x16181a, 0x24303f, 0x2f4a63, 0x6f1f1c, 0x35493c, 0x7a6a52, 0xb9b2a2, 0x8a3a22].map((c) => new THREE.Color(c));
const TAXI = new THREE.Color(0x2f8f7f), BUS = [new THREE.Color(0x2c6f66), new THREE.Color(0xd9d3c3)], WHITE = new THREE.Color(0xe4e4e0);
export const paintOf = (type: number, q: number) => (type === 3 ? TAXI : type === 6 ? BUS[q > 0.5 ? 1 : 0] : type >= 4 && q < 0.6 ? WHITE : PAINT[(q * 997 | 0) % PAINT.length]);
const lanesOf = (e: Edge) => (e.art ? 2 : 1), off = (e: Edge, l: number) => (e.art ? 2.95 + l * 3.5 : 1.75);
const eTiles: number[][] = Array.from({ length: TN * TN }, () => []), bTiles: number[][] = Array.from({ length: TN * TN }, () => []);
for (const e of edges) { const m = (e.a + e.b) / 2; eTiles[tileOf(e.ns ? e.c : m, e.ns ? m : e.c)].push(e.id); } for (const b of blocks) if (b.type !== 'site') bTiles[tileOf((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2)].push(b.id);
const frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), ball = new THREE.Sphere();
const beamMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uNight: U.uNight },
  vertexShader: 'varying vec2 vQ; void main(){ vQ = uv; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.); }',
  fragmentShader: 'varying vec2 vQ; uniform float uNight; void main(){ float x = abs(vQ.x - .5) * 2., y = vQ.y; float a = exp(-pow((x - .32) / (.16 + .3 * y), 2.)) * smoothstep(0., .1, y) * pow(1. - y, 1.6); gl_FragColor = vec4(vec3(1., .92, .76) * a * .15 * uNight, 1.); }' });

export class Life {
  group = new THREE.Group();
  readonly RV = 430; readonly RP = 190; readonly nv: number; readonly np: number;
  // vehicles
  private ty: Uint8Array; private ed: Int32Array; private di: Int8Array; private la: Uint8Array; private s: Float32Array; private v: Float32Array; private on: Uint8Array; private ju: Uint8Array; private ne: Int32Array; private nd: Int8Array; private nl: Uint8Array; private tl: Float32Array; private cv: Float32Array; private col: Float32Array; private wait: Float32Array; private brk: Uint8Array; private turn: Int8Array; private vx: Float32Array; private vz: Float32Array; private dr: Float32Array; private x: Float32Array; private y: Float32Array; private z: Float32Array; private hd: Float32Array;
  private key: Float64Array; private ord: Int32Array; private head: Int32Array; private tail: Int32Array; private stamp: Int32Array; private tick = 1; private occ: Int16Array;
  readonly fleet: Fleet; private odo: Float32Array; /** how far each walker has stepped aside */ private pof: Float32Array; private mat = new Float32Array(16); private tint = new Float32Array(3); /** Parked vehicles near the player, packed by the city: matrices, paint, type. */ parked = { m: new Float32Array(0), c: new Float32Array(0), t: new Uint8Array(0), n: 0 }; private beams: THREE.InstancedMesh; private near = new Int32Array(1200); private nn = 0; private lx = 1e9; private lz = 1e9; private r = rng(1234);
  // pedestrians
  private pb: Int32Array; private ps: Float32Array; private pd: Float32Array; private pv: Float32Array; private pst: Uint8Array; private pdir: Int8Array; private pq: Float32Array; private pwalk: Float32Array; private px: Float32Array; private pz: Float32Array; private pt: Float32Array; private pl: Float32Array; private phd: Float32Array; private pmv: Float32Array; private pnode: Int32Array; private cross = new Int32Array(600); private nb = new Int32Array(700); private nbn = 0; readonly crowd: Crowd;
  private boats: { m: THREE.Mesh; wake: THREE.Mesh; x: number; d: number; v: number; o: number; h: number }[] = []; private planes: THREE.Mesh[] = []; private tops: THREE.Mesh[] = [];
  jib: (i: number, yaw: number) => void = () => {};

  constructor(density: number) {
    const N = (this.nv = Math.round(400 * clamp(density, 0.3, 1.4))), P = (this.np = Math.round(340 * clamp(density, 0.3, 1.4))), f = () => new Float32Array(N), i8 = () => new Uint8Array(N);
    this.ty = i8(); this.ed = new Int32Array(N); this.di = new Int8Array(N); this.la = i8(); this.s = f(); this.v = f(); this.on = i8(); this.ju = i8(); this.ne = new Int32Array(N); this.nd = new Int8Array(N); this.nl = i8(); this.tl = f(); this.cv = new Float32Array(N * 8); this.col = new Float32Array(N * 3); this.wait = f(); this.brk = i8(); this.turn = new Int8Array(N); this.vx = f(); this.vz = f(); this.dr = f(); this.x = f(); this.y = f(); this.z = f(); this.hd = f();
    this.key = new Float64Array(N); this.ord = new Int32Array(N).map((_, i) => i); this.head = new Int32Array(edges.length * 4); this.tail = new Int32Array(edges.length * 4); this.stamp = new Int32Array(edges.length * 4); this.occ = new Int16Array(nodes.length);
    this.fleet = new Fleet(this.group); this.odo = f(); this.pof = new Float32Array(P); this.crowd = new Crowd(this.group, P, this.fleet);
    const bg = new THREE.PlaneGeometry(5.5, 15).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0.07, 9.4); this.beams = new THREE.InstancedMesh(bg, beamMat, N); this.beams.count = 0; this.beams.frustumCulled = false; this.beams.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.beams.layers.set(LAYER.FX); this.group.add(this.beams);
    const q = () => new Float32Array(P); this.pb = new Int32Array(P).fill(-1); this.ps = q(); this.pd = q(); this.pv = q(); this.pst = new Uint8Array(P); this.pdir = new Int8Array(P); this.pq = q(); this.pwalk = q(); this.px = q(); this.pz = q(); this.pt = q(); this.pl = q(); this.phd = q(); this.pmv = q(); this.pnode = new Int32Array(P);
    // boats, aircraft, cranes
    const g = new Geo('kit', 1 << 13), mat = kitMat('Move'), geos = [true, false].map((b) => { boat(g, b); return g.finish()!; });
    const wm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uTime: U.uTime, uSky: U.uSky }, vertexShader: 'varying vec2 vQ; void main(){ vQ = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec2 vQ; uniform float uTime; uniform sampler2D uSky; float h(vec2 p){ return fract(sin(dot(p, vec2(12.98, 78.23))) * 43758.5); } float n(vec2 p){ vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); } void main(){ float y = 1. - vQ.y, x = abs(vQ.x - .5) * 2.; float w = .12 + .8 * y; float a = (smoothstep(.16, .0, abs(x - w * .9)) + .6 * smoothstep(w * .5, 0., x)) * pow(1. - y, 1.5) * (.35 + .9 * n(vec2(vQ.x * 22., vQ.y * 60. + uTime * 5.))); gl_FragColor = vec4(textureLod(uSky, vec2(.5, .95), 0.).rgb * .9 + .01, clamp(a, 0., 1.) * .7); }' });
    for (let i = 0; i < 7; i++) { const big = i < 3, m = new THREE.Mesh(geos[big ? 0 : 1], mat), L = big ? 60 : 30, k = new THREE.Mesh(new THREE.PlaneGeometry(big ? 20 : 9, L).rotateX(-Math.PI / 2), wm); k.position.set(0, 0.06, -L / 2 + (big ? 8 : 3)); k.rotation.y = Math.PI; k.layers.set(LAYER.FX); m.castShadow = m.receiveShadow = true; m.add(k); this.group.add(m); hot(m); this.boats.push({ m, wake: k, x: -2600 + i * 830, d: i % 2 ? 1 : -1, v: big ? 5.5 : 9 + i, o: ((i * 37) % 80) - 40, h: 0 }); }
    const pg = [0x2f7f77, 0xb5642c, 0x39506e].map((c) => { airliner(g, c); return g.finish()!; });
    const stand = [[-2930, 0], [-2810, 1], [-2570, 2], [-2450, 0]].map(([x, c]) => { const m = new THREE.Mesh(pg[c], mat); m.position.set(x + 7, 0.03, 2222); m.rotation.y = Math.PI; return m; }); for (const m of stand) { m.castShadow = m.receiveShadow = true; m.updateMatrix(); this.group.add(m); }
    for (let i = 0; i < 2; i++) { const m = new THREE.Mesh(pg[i], mat); m.castShadow = true; hot(m); this.planes.push(m); this.group.add(m); }
    for (const c of cranes) { craneMast(g, c); const m = new THREE.Mesh(g.finish()!, mat); m.castShadow = m.receiveShadow = true; craneTop(g, c); const t = new THREE.Mesh(g.finish()!, mat); t.position.set(c.x, c.h, c.z); t.castShadow = t.receiveShadow = true; this.tops.push(t); this.group.add(m, t); }
    this.birds(); this.skyLights();
  }
  private birds() {
    const p = [0, 0, 0.32, 0, 0, -0.3, 0.62, 0, -0.12, 0, 0, 0.32, -0.62, 0, -0.12, 0, 0, -0.3], g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); const n = 90, m = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uTime: U.uTime, uSky: U.uSky },
      vertexShader: `uniform float uTime; varying float vS; void main(){ vec4 a = instanceMatrix[3], b = instanceMatrix[0]; float w = .11 + .05 * b.y, t = uTime * w + b.x * 6.28, R = a.w * (1. + .22 * sin(uTime * .07 + b.z * 5.)); vec3 c = a.xyz + vec3(cos(t) * R, sin(uTime * .3 + b.x * 20.) * 3. + b.y * 9., sin(t) * R) + vec3(sin(uTime * .05), 0., cos(uTime * .043)) * 40.; float f = sin(uTime * (7. + 3. * b.y) + b.x * 40.) * (.4 + .6 * step(-.2, sin(uTime * .5 + b.x * 11.))); vec3 q = position * 1.15; q.y = abs(position.x) * f * .8; vec2 d = vec2(-sin(t), cos(t)); vec3 o = vec3(q.x * d.y + q.z * d.x, q.y, -q.x * d.x + q.z * d.y); vS = .6 + .4 * f; gl_Position = projectionMatrix * viewMatrix * vec4(c + o, 1.); }`,
      fragmentShader: 'varying float vS; uniform sampler2D uSky; void main(){ gl_FragColor = vec4(textureLod(uSky, vec2(.3, .9), 0.).rgb * .22 * vS + .002, 1.); }' }), n);
    const C = [[-250, 38, 220, 55], [90, 30, 690, 60], [40, 46, -60, 70], [240, 22, 800, 34], [-900, 60, 640, 90]], a = m.instanceMatrix.array; for (let i = 0; i < n; i++) { const c = C[i % 5], r = hash(i, 1); a[i * 16] = r; a[i * 16 + 1] = hash(i, 2); a[i * 16 + 2] = hash(i, 3); a[i * 16 + 12] = c[0]; a[i * 16 + 13] = c[1]; a[i * 16 + 14] = c[2]; a[i * 16 + 15] = c[3] * (0.5 + 0.7 * hash(i, 4)); } m.frustumCulled = false; this.group.add(m);
  }
  /** Navigation lights of distant air traffic. */
  private skyLights() {
    const n = 16, a = new Float32Array(n * 3), b = new Float32Array(n); for (let i = 0; i < n; i++) { a[i * 3] = 4500 + 9000 * hash(i, 1); a[i * 3 + 1] = 1300 + 3600 * hash(i, 2); a[i * 3 + 2] = hash(i, 3) * 6.28; b[i] = hash(i, 4); } const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(a, 3)).setAttribute('aS', new THREE.BufferAttribute(b, 1));
    const m = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: U.uTime, uNight: U.uNight }, vertexShader: 'attribute float aS; uniform float uTime; varying vec3 vC; void main(){ float a = position.z + uTime * (.006 + .01 * aS) * (aS > .5 ? 1. : -1.); gl_Position = projectionMatrix * viewMatrix * vec4(cos(a) * position.x, position.y, sin(a) * position.x, 1.); gl_PointSize = 5.; float b = fract(uTime * .8 + aS * 7.); vC = vec3(1., .9, .75) * .5 + (b < .08 ? vec3(6.) : b > .5 && b < .6 ? vec3(4., .3, .2) : vec3(0.)); }', fragmentShader: 'varying vec3 vC; uniform float uNight; void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vC * exp(-r * r * 5.) * (.05 + uNight), 1.); }' })); m.frustumCulled = false; m.layers.set(LAYER.FX); this.group.add(m);
  }

  // ------------------------------------------------------------------ traffic
  private lk(e: number, d: number, l: number) { return e * 4 + (d > 0 ? 0 : 2) + l; }
  /** World position on a lane: writes x, z, heading into tmp. */
  private at(e: Edge, d: number, l: number, s: number) { const c = d > 0 ? e.a + s : e.b - s, o = off(e, l) * d; if (e.ns) { tmp[0] = e.c - o; tmp[1] = c; tmp[2] = d > 0 ? 0 : Math.PI; } else { tmp[0] = c; tmp[1] = e.c + o; tmp[2] = d > 0 ? Math.PI / 2 : -Math.PI / 2; } }
  private choose(i: number) { // next road at the junction ahead, respecting the lane
    const e = edges[this.ed[i]], d = this.di[i], n = nodes[d > 0 ? e.nb : e.na], l = this.la[i], hx = e.ns ? 0 : d, hz = e.ns ? d : 0; let best = -1, bw = -1, bd: 1 | -1 = 1, bt = 0;
    for (let k = 0; k < n.edges.length; k++) { const id = n.edges[k]; if (id === e.id) continue; const f = edges[id], fd = f.na === n.id ? 1 : -1, ox = f.ns ? 0 : fd, oz = f.ns ? fd : 0, dot = hx * ox + hz * oz, rt = -hz * ox + hx * oz; const t = dot > 0.5 ? 0 : rt > 0.5 ? 1 : -1; if (dot < -0.5) continue; let w = this.r() * (t === 0 ? 2.4 : 0.8) + (f.art ? 0.5 : 0); if (e.art && ((t === 1 && l === 0) || (t === -1 && l === 1))) w *= 0.05; if (w > bw) { bw = w; best = id; bd = fd; bt = t; } }
    this.ne[i] = best; this.nd[i] = bd; this.turn[i] = bt; if (best >= 0) { const f = edges[best]; this.nl[i] = f.art ? (bt === 1 ? 1 : bt === -1 ? 0 : e.art ? l : this.r() < 0.5 ? 0 : 1) : 0; }
  }
  private place(i: number, e: Edge, d: number, l: number, s: number) { const q = this.r(); let t = 0, a = 0; for (; t < VEH.length - 1; t++) { a += VEH[t].w; if (q < a) break; } if (t === 6 && !e.art) t = 0; this.ty[i] = t; this.ed[i] = e.id; this.di[i] = d; this.la[i] = l; this.s[i] = s; this.v[i] = 6; this.on[i] = 1; this.ju[i] = 0; this.wait[i] = 0; this.dr[i] = 0.85 + this.r() * 0.3; const c = paintOf(t, this.r()); this.col[i * 3] = c.r; this.col[i * 3 + 1] = c.g; this.col[i * 3 + 2] = c.b; this.choose(i); this.at(e, d, l, s); this.x[i] = tmp[0]; this.z[i] = tmp[1]; this.hd[i] = tmp[2]; }
  private gather(p: THREE.Vector3) { this.lx = p.x; this.lz = p.z; this.nn = this.nbn = 0; const R = this.RV + 60, i0 = clamp(Math.floor((p.x - R + HALF) / TILE), 0, TN - 1), i1 = clamp(Math.floor((p.x + R + HALF) / TILE), 0, TN - 1), j0 = clamp(Math.floor((p.z - R + HALF) / TILE), 0, TN - 1), j1 = clamp(Math.floor((p.z + R + HALF) / TILE), 0, TN - 1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const t = eTiles[j * TN + i]; for (let k = 0; k < t.length && this.nn < this.near.length; k++) this.near[this.nn++] = t[k]; const c = bTiles[j * TN + i]; for (let k = 0; k < c.length && this.nbn < this.nb.length; k++) { const b = blocks[c[k]]; if (Math.max(b.x0 - p.x, p.x - b.x1, 0) ** 2 + Math.max(b.z0 - p.z, p.z - b.z1, 0) ** 2 < this.RP ** 2) this.nb[this.nbn++] = c[k]; } } }
  private spawn(i: number, p: THREE.Vector3, any: boolean) {
    for (let k = 0; k < 6; k++) { const e = edges[this.near[(this.r() * this.nn) | 0]]; if (!e || this.r() > ((e.b - e.a) * lanesOf(e)) / (e.art ? 330 : 480) || e.b - e.a < 16) continue; const d = this.r() < 0.5 ? 1 : -1, l = e.art && this.r() < 0.5 ? 1 : 0, s = 6 + this.r() * (e.b - e.a - 14); this.at(e, d, l, s); const x = tmp[0], z = tmp[1], q = Math.hypot(x - p.x, z - p.z); if (q > this.RV || (!any && q < 170)) continue; let ok = true; for (let j = 0; j < this.nv && ok; j++) if (this.on[j] && Math.abs(this.x[j] - x) + Math.abs(this.z[j] - z) < 15) ok = false; if (ok) { this.place(i, e, d, l, s); return; } }
  }
  /** Fills the streets at once (loading, teleport). */
  populate(p: THREE.Vector3) { this.gather(p); for (let i = 0; i < this.nv; i++) { this.on[i] = 0; this.spawn(i, p, true); } for (let i = 0; i < this.np; i++) { this.pb[i] = -1; this.pspawn(i, p, true); } }

  private traffic(dt: number, p: THREE.Vector3) {
    const N = this.nv, { key, ord, ed, di, la, s, v, on, ju, ne, nd, nl, tl, head, tail, stamp, occ } = this, t = U.uTime.value, T = ++this.tick; occ.fill(0);
    let spawns = 10; for (let i = 0; i < N; i++) { if (on[i]) { const q = (this.x[i] - p.x) ** 2 + (this.z[i] - p.z) ** 2; if (q > (this.RV + 60) ** 2) on[i] = 0; } if (!on[i]) { if (spawns-- > 0) this.spawn(i, p, false); } key[i] = !on[i] ? 1e15 : ju[i] ? this.lk(ne[i], nd[i], nl[i]) * 8192 + 4096 + s[i] - tl[i] : this.lk(ed[i], di[i], la[i]) * 8192 + 4096 + s[i]; if (on[i]) { const e = edges[ed[i]], nd_ = di[i] > 0 ? e.nb : e.na; if (nd_ >= 0 && (ju[i] || (e.b - e.a - s[i] - VEH[this.ty[i]].len / 2 < 4.8 && v[i] > 1))) occ[nd_] += e.ns ? 256 : 1; } }
    for (let a = 1; a < N; a++) { const q = ord[a], k = key[q]; let b = a - 1; while (b >= 0 && key[ord[b]] > k) { ord[b + 1] = ord[b]; b--; } ord[b + 1] = q; } // nearly sorted: linear
    for (let a = 0; a < N; a++) { const i = ord[a]; if (!on[i]) break; const k = Math.floor(key[i] / 8192); if (stamp[k] !== T) { stamp[k] = T; tail[k] = i; } head[k] = i; }
    const pp = S.player.pos, foot = pp.y < 20 && pp.y > -3; let nc = 0; for (let i = 0; i < this.np; i++) if (this.pst[i] === 2 && this.pb[i] >= 0) this.cross[nc++] = i;
    for (let a = 0; a < N; a++) { const i = ord[a]; if (!on[i]) break;
      const e = edges[ed[i]], L = e.b - e.a, half = VEH[this.ty[i]].len / 2, k = Math.floor(key[i] / 8192); let gap = 1e3, lv = 0, v0 = (e.art ? 13.5 : 9) * this.dr[i];
      const j = a + 1 < N ? ord[a + 1] : -1; if (j >= 0 && on[j] && Math.floor(key[j] / 8192) === k) { gap = key[j] - key[i] - half - VEH[this.ty[j]].len / 2; lv = v[j]; }
      if (ju[i]) { v0 = this.turn[i] ? 5.2 : 9; }
      else { const dst = L - s[i] - half, n = nodes[di[i] > 0 ? e.nb : e.na], line = (di[i] > 0 ? e.cross & 2 : e.cross & 1) ? 5.9 : 1.5, stop = dst - line, f = ne[i] >= 0 ? this.lk(ne[i], nd[i], nl[i]) : -1;
        if (ne[i] < 0) { if (dst < 1) { on[i] = 0; continue; } }
        else { if (this.turn[i] && dst < 26) v0 = Math.min(v0, 4.6 + dst * 0.3);
          let hold = false; const sig = n.sig ? signal(n.sd, e.ns, t) : 2, canStop = stop > (v[i] * v[i]) / 9 || v[i] < 1; if (sig !== 2 && canStop) hold = true;
          if (stop < 14 && stop > -1) { const other = e.ns ? occ[n.id] & 255 : occ[n.id] >> 8; if (other > 0 && this.wait[i] < 5) hold = true; if (!n.sig && n.edges.length > 2) { v0 = Math.min(v0, 2.6 + Math.max(stop, 0) * 0.5); }
            if (stamp[f] === T && s[tail[f]] < half * 2 + 5 && !ju[tail[f]] && v[tail[f]] < 3) hold = true; // keep the junction clear
            if (this.turn[i] === -1) for (let q = 0; q < n.edges.length; q++) { const o = edges[n.edges[q]]; if (o.ns !== e.ns || o.id === e.id) continue; const od = o.nb === n.id ? 1 : -1; for (let l = 0; l < lanesOf(o); l++) { const h = this.lk(o.id, od, l); if (stamp[h] === T && on[head[h]] && !ju[head[h]] && this.turn[head[h]] !== -1 && (o.b - o.a) - s[head[h]] < 30 && v[head[h]] > 2.5) hold = true; } } }
          if (hold && stop > -1.2) { this.wait[i] += dt; if (stop < gap) { gap = Math.max(stop, 0.01) + 1.2; lv = 0; } } else this.wait[i] = 0;
          if (stamp[f] === T) { const q = tail[f], g2 = dst + (e.ns ? n.z1 - n.z0 : n.x1 - n.x0) * 0.9 + key[q] - k0(key[q]) - VEH[this.ty[q]].len / 2; if (g2 < gap && !hold) { gap = Math.max(g2, 0.1); lv = v[q]; } } } }
      if (foot) { const dx = pp.x - this.x[i], dz = pp.z - this.z[i], sn = Math.sin(this.hd[i]), cs = Math.cos(this.hd[i]), fw = dx * sn + dz * cs, sd = Math.abs(dx * cs - dz * sn); if (fw > 0 && fw < 22 && sd < 1.7) { const g3 = fw - half - 1.2; if (g3 < gap) { gap = Math.max(g3, 0.05); lv = 0; } } }
      if (ju[i] || L - s[i] < 9) { const sn = Math.sin(this.hd[i]), cs = Math.cos(this.hd[i]); for (let q = 0; q < nc; q++) { const w = this.cross[q], dx = this.px[w] - this.x[i], dz = this.pz[w] - this.z[i], fw = dx * sn + dz * cs; if (fw > half - 0.5 && fw < half + 9 && Math.abs(dx * cs - dz * sn) < 1.9 && fw - half - 1 < gap) { gap = Math.max(fw - half - 1, 0.05); lv = 0; } } } // give way on the crossing
      const vi = v[i], ss = 1.9 + Math.max(0, vi * 1.15 + (vi * (vi - lv)) / 5.2); let ac = 2.2 * (1 - (vi / v0) ** 4 - (ss / Math.max(gap, 0.3)) ** 2); ac = clamp(ac, -8.5, 2.4); const nv = Math.max(0, vi + ac * dt); this.brk[i] = ac < -0.7 || (nv < 0.15 && gap < 8) ? 1 : 0; v[i] = nv; s[i] += nv * dt; this.odo[i] += nv * dt;
      if (!ju[i]) { if (s[i] >= L && ne[i] >= 0) { // enter the junction on a curve to the chosen lane
          const f = edges[ne[i]]; this.at(e, di[i], la[i], L); const c = this.cv, o = i * 8, hx = Math.sin(tmp[2]), hz = Math.cos(tmp[2]); c[o] = tmp[0]; c[o + 1] = tmp[1]; this.at(f, nd[i], nl[i], 0); c[o + 6] = tmp[0]; c[o + 7] = tmp[1]; const D = Math.hypot(c[o + 6] - c[o], c[o + 7] - c[o + 1]), m = this.turn[i] ? D * 0.4 : D * 0.35, gx = Math.sin(tmp[2]), gz = Math.cos(tmp[2]); c[o + 2] = c[o] + hx * m; c[o + 3] = c[o + 1] + hz * m; c[o + 4] = c[o + 6] - gx * m; c[o + 5] = c[o + 7] - gz * m; tl[i] = D * (this.turn[i] ? 1.09 : 1.01); s[i] -= L; ju[i] = 1; occ[di[i] > 0 ? e.nb : e.na] += e.ns ? 256 : 1; } }
      if (ju[i] && s[i] >= tl[i]) { s[i] -= tl[i]; ed[i] = ne[i]; di[i] = nd[i]; la[i] = nl[i]; ju[i] = 0; this.choose(i); }
      if (ju[i]) { const u = s[i] / tl[i], w = 1 - u, c = this.cv, o = i * 8, b0 = w * w * w, b1 = 3 * w * w * u, b2 = 3 * w * u * u, b3 = u * u * u; this.x[i] = c[o] * b0 + c[o + 2] * b1 + c[o + 4] * b2 + c[o + 6] * b3; this.z[i] = c[o + 1] * b0 + c[o + 3] * b1 + c[o + 5] * b2 + c[o + 7] * b3; const d0 = w * w, d1 = 2 * w * u, d2 = u * u; this.hd[i] = Math.atan2(d0 * (c[o + 2] - c[o]) + d1 * (c[o + 4] - c[o + 2]) + d2 * (c[o + 6] - c[o + 4]), d0 * (c[o + 3] - c[o + 1]) + d1 * (c[o + 5] - c[o + 3]) + d2 * (c[o + 7] - c[o + 5])); this.y[i] = ROAD_Y; }
      else { const g = edges[ed[i]]; this.at(g, di[i], la[i], s[i]); this.x[i] = tmp[0]; this.z[i] = tmp[1]; this.hd[i] = tmp[2]; this.y[i] = g.prof === 1 ? deckY(tmp[1]) : ROAD_Y; }
    }
  }
  /** Calls f for every moving vehicle within r metres. */
  carsNear(x: number, z: number, r: number, f: (x: number, y: number, z: number, yaw: number, type: number) => void) { for (let i = 0; i < this.nv; i++) if (this.on[i] && (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2 < r * r) f(this.x[i], this.y[i], this.z[i], this.hd[i], this.ty[i]); }
  private drawCars(cam: THREE.Camera) {
    const F = this.fleet, a = this.mat, C = this.tint, E = cam.position, B = this.beams.instanceMatrix.array as Float32Array, night = U.uNight.value > 0.02; let nb = 0; F.begin();
    for (let i = 0; i < this.nv; i++) {
      if (!this.on[i]) continue; const x = this.x[i], y = this.y[i], z = this.z[i], ty = this.ty[i], q = (x - E.x) ** 2 + (y - E.y) ** 2 + (z - E.z) ** 2; ball.center.set(x, y + 1, z); ball.radius = VEH[ty].len; const vis = frustum.intersectsSphere(ball); if (!vis && q > 1600) continue; const h = this.hd[i], c = Math.cos(h), s = Math.sin(h);
      const e = edges[this.ed[i]]; let sl = 0; if (e.prof === 1 && !this.ju[i]) sl = Math.atan((deckY(z + 2) - deckY(z - 2)) / 4) * this.di[i]; const cp = Math.cos(sl), sp = Math.sin(sl);
      a[0] = c; a[1] = 0; a[2] = -s; a[4] = -s * sp; a[5] = cp; a[6] = -c * sp; a[8] = s * cp; a[9] = sp; a[10] = c * cp; a[12] = x; a[13] = y; a[14] = z; a[15] = 1;
      const tn = this.ju[i] || e.b - e.a - this.s[i] < 32 ? this.turn[i] : 0; C[0] = this.col[i * 3] + (this.brk[i] ? 2 : 0); C[1] = this.col[i * 3 + 1] + (tn < 0 ? 2 : 0); C[2] = this.col[i * 3 + 2] + (tn > 0 ? 2 : 0); F.add(ty, a, 0, C, 0, this.odo[i] + 0.01, q, vis);
      if (night && vis && q < 90000) { B.set(a, nb * 16); const f = VEH[ty].len / 2 - 2.3; B[nb * 16 + 12] += s * f; B[nb * 16 + 14] += c * f; nb++; } }
    F.parked(); const P = this.parked; for (let i = 0; i < P.n; i++) { const x = P.m[i * 16 + 12], y = P.m[i * 16 + 13], z = P.m[i * 16 + 14], q = (x - E.x) ** 2 + (y - E.y) ** 2 + (z - E.z) ** 2; ball.center.set(x, y + 1, z); ball.radius = VEH[P.t[i]].len; const vis = frustum.intersectsSphere(ball); if (vis || q < 1600) F.add(P.t[i], P.m, i * 16, P.c, i * 3, 0, q, vis); }
    F.end(); this.beams.count = nb; this.beams.visible = nb > 0; if (nb) this.beams.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------------------------ pedestrians: loops round their block, crossing with the lights
  private pspawn(i: number, p: THREE.Vector3, any: boolean) {
    for (let k = 0; k < 8; k++) { const b = blocks[this.nb[(this.r() * this.nbn) | 0]]; if (!b) return; if (this.r() > (b.type === 'house' ? 0.12 : b.type === 'ind' ? 0.1 : b.type === 'plaza' ? 1 : b.type === 'resi' ? 0.45 : 0.8)) continue; const w = b.x1 - b.x0, d = b.z1 - b.z0, pl = b.type === 'plaza', ins = pl && this.r() < 0.6 ? 6 + this.r() * 17 : 1.9 + this.r() * 1.9; this.pb[i] = b.id; this.pd[i] = ins; this.ps[i] = this.r() * 2 * (w + d - 4 * ins); this.pdir[i] = this.r() < 0.5 ? 1 : -1; this.pst[i] = 0; this.pv[i] = this.r() < 0.12 ? 0 : 1.05 + this.r() * 0.65; this.pq[i] = this.r(); this.pwalk[i] = this.r() * 9; this.peri(i); const q = Math.hypot(this.px[i] - p.x, this.pz[i] - p.z); if (q > this.RP || (!any && q < 95)) { this.pb[i] = -1; continue; } this.phd[i] = tmp[2] + (this.pv[i] === 0 ? this.r() * 6 : 0); return; }
  }
  /** Position on the loop: sides 0 north (+x), 1 east (+z), 2 south (-x), 3 west (-z). Returns the side. */
  private peri(i: number): number { const b = blocks[this.pb[i]], d = this.pd[i], w = b.x1 - b.x0 - 2 * d, h = b.z1 - b.z0 - 2 * d, P = 2 * (w + h), s = ((this.ps[i] % P) + P) % P; this.ps[i] = s; const k = this.pdir[i] > 0 ? 0 : Math.PI; if (s < w) { this.px[i] = b.x0 + d + s; this.pz[i] = b.z0 + d; tmp[2] = Math.PI / 2 + k; return 0; } if (s < w + h) { this.px[i] = b.x1 - d; this.pz[i] = b.z0 + d + s - w; tmp[2] = k; return 1; } if (s < 2 * w + h) { this.px[i] = b.x1 - d - (s - w - h); this.pz[i] = b.z1 - d; tmp[2] = -Math.PI / 2 + k; return 2; } this.px[i] = b.x0 + d; this.pz[i] = b.z1 - d - (s - 2 * w - h); tmp[2] = Math.PI + k; return 3; }
  private people(dt: number, p: THREE.Vector3, cam: THREE.Camera) {
    const W = this.crowd, E = cam.position, t = U.uTime.value; let spawns = 6; W.begin(); if (p.y > 260) { W.end(); return; }
    for (let i = 0; i < this.np; i++) {
      if (this.pb[i] >= 0 && (this.px[i] - p.x) ** 2 + (this.pz[i] - p.z) ** 2 > (this.RP + 25) ** 2) this.pb[i] = -1; if (this.pb[i] < 0) { if (spawns-- > 0) this.pspawn(i, p, false); if (this.pb[i] < 0) continue; }
      let mv = this.pv[i], want = this.phd[i];
      if (this.pst[i] === 0 && mv > 0) { const o = this.peri(i); this.ps[i] += mv * dt * this.pdir[i]; const k = this.peri(i); want = tmp[2]; if (k !== o && this.pd[i] < 4.5) this.corner(i, o); }
      else if (this.pst[i] === 1) { const nd = this.pnode[i], ns = Math.abs(Math.cos(this.phd[i])) > 0.7; mv = 0; if (nd < 0 || !nodes[nd].sig || (signal(nodes[nd].sd, ns, t) === 2 && signal(nodes[nd].sd, ns, t + this.pl[i] / 1.7) === 2)) this.pst[i] = 2; }
      else if (this.pst[i] === 2) { mv = Math.max(this.pv[i], 1.35); const d = mv * dt; this.pt[i] += d; this.px[i] += Math.sin(this.phd[i]) * d; this.pz[i] += Math.cos(this.phd[i]) * d; if (this.pt[i] >= this.pl[i]) this.arrive(i); want = this.phd[i]; }
      const size = sizeOf(this.pq[i]); this.pwalk[i] = (this.pwalk[i] + (mv * dt) / (STRIDE * size)) % 1; this.phd[i] += wrap(want - this.phd[i]) * Math.min(1, dt * 7); this.pmv[i] = lerp(this.pmv[i], mv > 0 ? 1 : 0, Math.min(1, dt * 6));
      const h = this.phd[i], sn = Math.sin(h), cs = Math.cos(h), dx = p.x - this.px[i], dz = p.z - this.pz[i], low = p.y < 2.5 && dx * dx + dz * dz < 49, o0 = this.pof[i], o = (this.pof[i] = low && mv > 0 ? sidestep(o0, dx * sn + dz * cs, dx * cs - dz * sn, dt) : sidestep(o0, 99, 0, mv > 0 ? dt : 0));
      let x = this.px[i] + cs * o, z = this.pz[i] - sn * o; if (low) { const ex = x - p.x, ez = z - p.z, e = Math.hypot(ex, ez); if (e < 0.7) { const k = 0.7 / Math.max(e, 1e-3); x = p.x + ex * k; z = p.z + ez * k; } } // walked into: give way at once
      const y = this.pst[i] === 2 ? ROAD_Y : 0, q = (x - E.x) ** 2 + (y + 1 - E.y) ** 2 + (z - E.z) ** 2; ball.center.set(x, 1, z); ball.radius = 1.2; const vis = frustum.intersectsSphere(ball); if (vis || q < 400) W.add(x, y, z, h + (dt > 0 ? clamp((o - o0) / dt / 1.5, -0.6, 0.6) : 0), size, this.pq[i], this.pmv[i], this.pwalk[i], q, vis);
    }
    W.end();
  }
  private corner(i: number, side: number) { // at the end of a side: maybe cross straight ahead
    if (this.r() > 0.5) return; const h = side === 0 ? Math.PI / 2 : side === 1 ? 0 : side === 2 ? -Math.PI / 2 : Math.PI, a = h + (this.pdir[i] > 0 ? 0 : Math.PI), dx = Math.round(Math.sin(a)), dz = Math.round(Math.cos(a)), d = this.pd[i], x = this.px[i], z = this.pz[i];
    for (const w of WIDTHS) { const L = w + 2 * d, b = blockAt(x + dx * L, z + dz * L); if (!b || b.type === 'site' || b.type === 'plaza' || b.id === this.pb[i]) continue; const mx = x + dx * (d + w / 2), mz = z + dz * (d + w / 2); let nd = -1; for (let k = 0; k < 4 && nd < 0; k++) { const g = eTiles[tileOf(mx, mz)]; for (let q = 0; q < g.length && nd < 0; q++) { const f = edges[g[q]]; for (const c of [f.na, f.nb]) { const o = nodes[c]; if (o && mx > o.x0 - 6 && mx < o.x1 + 6 && mz > o.z0 - 6 && mz < o.z1 + 6) nd = c; } } break; }
      this.pst[i] = 1; this.pt[i] = 0; this.pl[i] = L; this.phd[i] = a; this.pnode[i] = nd; return; }
  }
  private arrive(i: number) { const b = blockAt(this.px[i], this.pz[i]); if (!b) { this.pb[i] = -1; return; } this.pb[i] = b.id; const d = this.pd[i], w = b.x1 - b.x0 - 2 * d, h = b.z1 - b.z0 - 2 * d, x = this.px[i], z = this.pz[i], q = [z - b.z0, b.x1 - x, b.z1 - z, x - b.x0], hx = Math.sin(this.phd[i]); let k = Math.abs(hx) > 0.7 ? (q[0] < q[2] ? 0 : 2) : q[1] < q[3] ? 1 : 3; const s = k === 0 ? x - b.x0 - d : k === 1 ? w + z - b.z0 - d : k === 2 ? w + h + b.x1 - d - x : 2 * w + h + b.z1 - d - z; const f = Math.sin(this.phd[i]) * [1, 0, -1, 0][k] + Math.cos(this.phd[i]) * [0, 1, 0, -1][k]; this.pdir[i] = f > 0 ? 1 : -1; this.ps[i] = s + 0.05 * this.pdir[i]; this.pst[i] = 0; }

  // ------------------------------------------------------------------ slower things
  private others(dt: number) {
    const t = U.uTime.value; for (const b of this.boats) { b.x += b.d * b.v * dt; if (Math.abs(b.x) > 3600) b.d = -Math.sign(b.x); const z = riverZ(b.x) + b.o * (riverHW(b.x) / 100) * b.d, z2 = riverZ(b.x + b.d * 20) + b.o * (riverHW(b.x) / 100) * b.d, w = Math.atan2(b.d * 20, z2 - z); b.h += wrap(w - b.h) * Math.min(1, dt * 0.8); b.m.position.set(b.x, WORLD.water + 0.12 + Math.sin(t * 0.9 + b.o) * 0.09, z); b.m.rotation.set(Math.sin(t * 0.7 + b.o) * 0.015, b.h, Math.sin(t * 0.8 + b.o * 2) * 0.022, 'YXZ'); }
    for (let i = 0; i < 2; i++) this.fly(this.planes[i], (t + i * CIRCUIT * 0.5) % CIRCUIT, dt);
    for (let i = 0; i < this.tops.length; i++) { const c = cranes[i], y = Math.sin(t * 0.045 + c.sd) * 1.9 + Math.sin(t * 0.017 + c.sd * 3) * 1.2; this.tops[i].rotation.y = y; this.jib(i, y); }
  }
  private fly(m: THREE.Mesh, t: number, dt: number) { let k = 0; while (k < PATH.length - 2 && PATH[k + 1][0] <= t) k++; const a = PATH[k], b = PATH[k + 1], z = PATH[Math.max(0, k - 1)], c = PATH[Math.min(PATH.length - 1, k + 2)], T = b[0] - a[0], u = (t - a[0]) / T; // Hermite through timed waypoints
    const tan = (p: number[], q: number[], r: number[], j: number) => ((q[j] === p[j] && q[j + 0] === p[j]) || q[j] === r[j] ? 0 : (r[j] - p[j]) / Math.max(r[0] - p[0], 1)) * T; const h = (j: number, w: number) => { const m0 = tan(z, a, b, j), m1 = tan(a, b, c, j), w2 = w * w, w3 = w2 * w; return (2 * w3 - 3 * w2 + 1) * a[j] + (w3 - 2 * w2 + w) * m0 + (3 * w2 - 2 * w3) * b[j] + (w3 - w2) * m1; };
    const x = h(1, u), y = Math.max(0.05, h(2, u)), Z = h(3, u), e = Math.min(1, u + 0.02), dx = h(1, e) - x, dy = h(2, e) - y, dz = h(3, e) - Z, d = Math.hypot(dx, dz); const cut = Math.hypot(m.position.x - x, m.position.z - Z) > 400; m.position.set(x, y, Z); if (d > 0.02) { const hd = Math.atan2(dx, dz), o = m.rotation.y, turn = wrap(hd - o); m.rotation.order = 'YXZ'; m.rotation.y = cut ? hd : o + turn * Math.min(1, dt * 1.5); const air = y > 3 ? 1 : 0; m.rotation.x = lerp(m.rotation.x, air ? -Math.atan2(dy, d) - (dy < 0 ? 0.08 : 0.05) : 0, Math.min(1, dt * 1.2)); m.rotation.z = lerp(m.rotation.z, air ? clamp(-turn * 1.4, -0.4, 0.4) : 0, Math.min(1, dt)); } }

  update(dt: number, p: THREE.Vector3, cam: THREE.PerspectiveCamera) {
    pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); frustum.setFromProjectionMatrix(pv, THREE.WebGLCoordinateSystem, cam.reversedDepth);
    if (Math.hypot(p.x - this.lx, p.z - this.lz) > 420) this.populate(p); else if (Math.hypot(p.x - this.lx, p.z - this.lz) > 50) this.gather(p);
    const h = Math.min(dt, 0.05); this.traffic(h, p); this.drawCars(cam); this.people(h, p, cam); this.others(h);
  }
  /** Live counts for diagnostics and tests. */
  stats() { let a = 0, st = 0, j = 0, w = 0; for (let i = 0; i < this.nv; i++) if (this.on[i]) { a++; if (this.v[i] < 0.2) st++; if (this.ju[i]) j++; } for (let i = 0; i < this.np; i++) if (this.pb[i] >= 0) w++; return { vehicles: a, stopped: st, turning: j, people: w }; }
}
const WIDTHS = [12, 22], tmp = new Float64Array(3), k0 = (k: number) => Math.floor(k / 8192) * 8192 + 4096;
// time, x, y, z: approach from the east, land westwards, taxi to a stand, taxi out, take off westwards, wide circuit far from the city
const R = AIR.rwZ, X0 = AIR.rw0, X1 = AIR.rw1, TW = AIR.twZ;
const PATH: number[][] = [[0, 9000, 640, R], [60, 3600, 292, R], [108, X1 + 60, 9, R], [114, X1 - 330, 0.05, R], [130, X1 - 1050, 0.05, R], [146, X0 + 120, 0.05, R], [152, X0 + 40, 0.05, R - 40], [160, X0 + 60, 0.05, TW + 8], [176, X0 + 260, 0.05, TW], [205, -2560, 0.05, TW], [214, -2505, 0.05, TW - 40], [226, -2500, 0.05, 2420], [234, -2500, 0.05, 2380], [262, -2500, 0.05, 2380.01], [276, -2470, 0.05, 2436], [286, -2440, 0.05, TW - 20], [294, -2400, 0.05, TW], [326, X1 - 90, 0.05, TW], [334, X1 - 38, 0.05, TW + 40], [342, X1 - 42, 0.05, R - 22], [350, X1 - 90, 0.05, R], [366, X1 - 92, 0.05, R], [378, X1 - 420, 0.05, R], [388, X1 - 1040, 0.05, R], [394, X1 - 1480, 5, R], [410, X0 - 1300, 150, R], [440, X0 - 4300, 620, R], [500, -9000, 1500, 6500], [580, 0, 2100, 10500], [660, 9500, 1300, 7000], [700, 9000, 640, R]];
const CIRCUIT = 700;
