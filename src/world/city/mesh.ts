// Growable geometry writers. One scratch instance of each is reused by every build job; finish() copies out exact-size buffers.
import * as THREE from 'three';

export class Geo {
  n = 0; m = 0; // vertices, indices
  pos: Float32Array; nor: Int8Array; col: Uint8Array; a: Uint8Array; b: Uint8Array | null; uv: Float32Array | null; g: Float32Array | null; idx: Uint32Array;
  readonly kind: 'kit' | 'fac' | 'gnd';
  constructor(kind: 'kit' | 'fac' | 'gnd', cap = 1 << 15) {
    this.kind = kind; this.pos = new Float32Array(cap * 3); this.nor = new Int8Array(cap * 4); this.col = new Uint8Array(cap * 4); this.a = new Uint8Array(cap * 4); this.idx = new Uint32Array(cap * 2);
    this.b = kind === 'fac' ? new Uint8Array(cap * 4) : null; this.uv = kind !== 'kit' ? new Float32Array(cap * 2) : null; this.g = kind === 'gnd' ? new Float32Array(cap * 4) : null;
  }
  private grow() {
    const up = <T extends Float32Array | Int8Array | Uint8Array | Uint32Array>(o: T): T => { const q = new (o.constructor as any)(o.length * 2) as T; q.set(o as any); return q; };
    if ((this.n + 8) * 3 > this.pos.length) { this.pos = up(this.pos); this.nor = up(this.nor); this.col = up(this.col); this.a = up(this.a); if (this.b) this.b = up(this.b); if (this.uv) this.uv = up(this.uv); if (this.g) this.g = up(this.g); }
    if (this.m + 16 > this.idx.length) this.idx = up(this.idx);
  }
  // current state written into every vertex
  c0 = 255; c1 = 255; c2 = 255; a0 = 0; a1 = 0; a2 = 0; a3 = 0; b0 = 0; b1 = 0; b2 = 0; b3 = 0; g0 = 0; g1 = 0; g2 = 0; g3 = 0;
  /** Kit surface: sRGB colour, roughness, metalness, emission 0..1 (x16), flag (see kit shader). */
  mat(c: number, rough = 0.7, metal = 0, emis = 0, flag = 0) { this.c0 = c >> 16; this.c1 = (c >> 8) & 255; this.c2 = c & 255; this.a0 = rough * 255; this.a1 = metal * 255; this.a2 = emis * 255; this.a3 = flag; return this; }
  v(x: number, y: number, z: number, nx: number, ny: number, nz: number, u = 0, w = 0) {
    if ((this.n + 8) * 3 > this.pos.length) this.grow(); const i = this.n++, k = i * 3, q = i * 4;
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z; this.nor[q] = nx * 127; this.nor[q + 1] = ny * 127; this.nor[q + 2] = nz * 127;
    this.col[q] = this.c0; this.col[q + 1] = this.c1; this.col[q + 2] = this.c2; this.col[q + 3] = 255; this.a[q] = this.a0; this.a[q + 1] = this.a1; this.a[q + 2] = this.a2; this.a[q + 3] = this.a3;
    if (this.b) { this.b[q] = this.b0; this.b[q + 1] = this.b1; this.b[q + 2] = this.b2; this.b[q + 3] = this.b3; } if (this.uv) { this.uv[i * 2] = u; this.uv[i * 2 + 1] = w; } if (this.g) { this.g[q] = this.g0; this.g[q + 1] = this.g1; this.g[q + 2] = this.g2; this.g[q + 3] = this.g3; }
    return i;
  }
  tri(a: number, b: number, c: number) { if (this.m + 16 > this.idx.length) this.grow(); this.idx[this.m++] = a; this.idx[this.m++] = b; this.idx[this.m++] = c; }
  /** Counter-clockwise quad seen from its front; uv runs (u0,v0)->(u1,v1) along a->b and a->d. */
  quad(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, dx: number, dy: number, dz: number, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
    const ux = cx - ax, uy = cy - ay, uz = cz - az, wx = dx - bx, wy = dy - by, wz = dz - bz; let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const i = this.v(ax, ay, az, nx, ny, nz, u0, v0); this.v(bx, by, bz, nx, ny, nz, u1, v0); this.v(cx, cy, cz, nx, ny, nz, u1, v1); this.v(dx, dy, dz, nx, ny, nz, u0, v1); this.tri(i, i + 1, i + 2); this.tri(i, i + 2, i + 3); return i;
  }
  /** Horizontal rectangle facing up. */
  flat(x0: number, z0: number, x1: number, z1: number, y: number, u0 = 0, v0 = 0, u1 = 1, v1 = 1) { return this.quad(x0, y, z1, x1, y, z1, x1, y, z0, x0, y, z0, u0, v1, u1, v0); }
  /** Box from its centre and size, yawed about Y. Faces: 1 bottom, 2 top, 4 sides. */
  box(x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw = 0, faces = 7) {
    const c = Math.cos(yaw), s = Math.sin(yaw), hx = sx / 2, hz = sz / 2, y0 = y - sy / 2, y1 = y + sy / 2;
    const px = (i: number) => x + (i === 0 || i === 3 ? -hx : hx) * c + (i < 2 ? hz : -hz) * s, pz = (i: number) => z - (i === 0 || i === 3 ? -hx : hx) * s + (i < 2 ? hz : -hz) * c;
    if (faces & 4) for (let i = 0; i < 4; i++) { const j = (i + 1) & 3; this.quad(px(i), y0, pz(i), px(j), y0, pz(j), px(j), y1, pz(j), px(i), y1, pz(i)); }
    if (faces & 2) this.quad(px(0), y1, pz(0), px(1), y1, pz(1), px(2), y1, pz(2), px(3), y1, pz(3)); if (faces & 1) this.quad(px(3), y0, pz(3), px(2), y0, pz(2), px(1), y0, pz(1), px(0), y0, pz(0)); return this;
  }
  /** Vertical (cone) cylinder with smooth sides. */
  cyl(x: number, y0: number, z: number, r0: number, r1: number, h: number, n = 10, cap = true) {
    const sl = (r0 - r1) / Math.max(h, 1e-4), nl = Math.hypot(1, sl), at = this.n; for (let i = 0; i <= n; i++) { const a = (i / n) * 6.2831853, c = Math.cos(a), s = Math.sin(a); this.v(x + c * r0, y0, z + s * r0, c / nl, sl / nl, s / nl); this.v(x + c * r1, y0 + h, z + s * r1, c / nl, sl / nl, s / nl); }
    for (let i = 0; i < n; i++) { const k = at + i * 2; this.tri(k, k + 1, k + 2); this.tri(k + 1, k + 3, k + 2); }
    if (cap && r1 > 0.001) { const o = this.v(x, y0 + h, z, 0, 1, 0); for (let i = 0; i <= n; i++) { const a = (i / n) * 6.2831853; this.v(x + Math.cos(a) * r1, y0 + h, z + Math.sin(a) * r1, 0, 1, 0); } for (let i = 0; i < n; i++) this.tri(o, o + 2 + i, o + 1 + i); } return this;
  }
  /** Square or round member between two points. */
  beam(ax: number, ay: number, az: number, bx: number, by: number, bz: number, t: number, n = 4) {
    let dx = bx - ax, dy = by - ay, dz = bz - az; const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l; let ux = -dz, uy = 0, uz = dx; const ul = Math.hypot(ux, uz); if (ul < 1e-3) { ux = 1; uz = 0; } else { ux /= ul; uz /= ul; }
    const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux, r = n === 4 ? t * 0.7071 : t / 2, at = this.n, o = n === 4 ? 0.785398 : 0, flatN = n === 4;
    for (let i = 0; i < n; i++) { const p = (k: number, q: number, e: number) => { const a = o + (k / n) * 6.2831853, b = o + ((flatN ? i + 0.5 : k) / n) * 6.2831853, c = Math.cos(a) * r, s = Math.sin(a) * r, d = Math.cos(b), f = Math.sin(b); const X = e ? bx : ax, Y = e ? by : ay, Z = e ? bz : az; void q; return this.v(X + ux * c + vx * s, Y + uy * c + vy * s, Z + uz * c + vz * s, ux * d + vx * f, uy * d + vy * f, uz * d + vz * f); };
      const a = p(i, 0, 0), b = p(i + 1, 0, 0), c = p(i + 1, 0, 1), d = p(i, 0, 1); this.tri(a, b, c); this.tri(a, c, d); } void at; return this;
  }
  reset() { this.n = this.m = 0; return this; }
  finish(): THREE.BufferGeometry | null {
    if (!this.m) return null; const o = new THREE.BufferGeometry(), n = this.n, A = (d: any, s: number, nrm = false) => new THREE.BufferAttribute(d, s, nrm);
    o.setAttribute('position', A(this.pos.slice(0, n * 3), 3)); o.setAttribute('normal', A(this.nor.slice(0, n * 4), 4, true)); if (this.kind !== 'gnd') { o.setAttribute('aCol', A(this.col.slice(0, n * 4), 4, true)); o.setAttribute('aA', A(this.a.slice(0, n * 4), 4)); }
    if (this.b) o.setAttribute('aB', A(this.b.slice(0, n * 4), 4)); if (this.uv) o.setAttribute('aUv', A(this.uv.slice(0, n * 2), 2)); if (this.g) o.setAttribute('aG', A(this.g.slice(0, n * 4), 4));
    o.setIndex(new THREE.BufferAttribute(n < 65536 ? new Uint16Array(this.idx.subarray(0, this.m)) : this.idx.slice(0, this.m), 1)); o.computeBoundingSphere(); this.reset(); return o;
  }
}
