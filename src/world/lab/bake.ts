// Irradiance volume for the underground rooms. Emitters registered by the geometry kit are traced through a voxelised copy
// of the static blockers at load time (direct light plus two diffuse bounces), giving soft local light without real lamps.
import * as THREE from 'three';
import { blockers, emitters } from './kit.ts';

const CELL = 0.75, N = [51, 15, 100], MIN = [-19.1, -60.55, -56];
export const VOL = { min: MIN, size: N.map((n) => n * CELL) };

export function bakeLight() {
  const t0 = performance.now(), [nx, ny, nz] = N, H = CELL / 2, [ox, oy, oz] = MIN, X = nx * 2, Y = ny * 2, Z = nz * 2, occ = new Uint8Array(X * Y * Z);
  for (const [x0, y0, z0, x1, y1, z1] of blockers) {
    const r = (v: number, o: number, n: number) => Math.max(0, Math.min(n, Math.round((v - o) / H)));
    for (let z = r(z0, oz, Z); z < r(z1, oz, Z); z++) for (let y = r(y0, oy, Y); y < r(y1, oy, Y); y++) for (let x = r(x0, ox, X); x < r(x1, ox, X); x++) occ[(z * Y + y) * X + x] = 1;
  }
  const solid = (x: number, y: number, z: number) => { const i = ((x - ox) / H) | 0, j = ((y - oy) / H) | 0, k = ((z - oz) / H) | 0; return i < 0 || j < 0 || k < 0 || i >= X || j >= Y || k >= Z ? 0 : occ[(k * Y + j) * X + i]; };
  const count = nx * ny * nz, A = new Float32Array(count * 3), B = new Float32Array(count * 3), bad = new Uint8Array(count);
  const at = (i: number, a: number, n: number) => MIN[a] + ((i + 0.5) / n) * n * CELL;
  for (let k = 0, q = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, q++) {
    const x = at(i, 0, nx), y = at(j, 1, ny), z = at(k, 2, nz); if (solid(x, y, z)) { bad[q] = 1; continue; }
    for (const e of emitters) {
      const dx = e.p.x - x, dy = e.p.y - y, dz = e.p.z - z, d2 = dx * dx + dy * dy + dz * dz + 0.25; if (e.k / d2 < 0.004) continue;
      const d = Math.sqrt(d2), em = e.n.x || e.n.y || e.n.z ? -(dx * e.n.x + dy * e.n.y + dz * e.n.z) / d : 0.6; if (em <= 0) continue;
      let hit = 0; const steps = Math.ceil(d / 0.3); for (let s = 1; s < steps - 1; s++) { const u = s / steps; if (d * (1 - u) < 0.55) break; if (solid(x + dx * u, y + dy * u, z + dz * u)) { hit = 1; break; } }
      if (hit) continue;
      const E = (e.k * em) / d2, w = E * 0.25, l = (e.c.r * 0.25 + e.c.g * 0.6 + e.c.b * 0.15) * w, o = q * 3;
      A[o] += e.c.r * w; A[o + 1] += e.c.g * w; A[o + 2] += e.c.b * w; B[o] += (dx / d) * l; B[o + 1] += (dy / d) * l; B[o + 2] += (dz / d) * l;
    }
  }
  // diffuse bounces: gather from the previous pass at the first blocker along each ray
  const dirs: number[][] = []; for (let s = 0; s < 18; s++) { const y = 1 - (2 * (s + 0.5)) / 18, r = Math.sqrt(1 - y * y), a = s * 2.39996; dirs.push([Math.cos(a) * r, y, Math.sin(a) * r]); }
  const idx = (x: number, y: number, z: number) => { const i = Math.min(nx - 1, Math.max(0, ((x - ox) / CELL) | 0)), j = Math.min(ny - 1, Math.max(0, ((y - oy) / CELL) | 0)), k = Math.min(nz - 1, Math.max(0, ((z - oz) / CELL) | 0)); return (k * ny + j) * nx + i; };
  let S = A.slice();
  for (let pass = 0; pass < 2; pass++) {
    const T = new Float32Array(count * 3);
    for (let k = 0, q = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, q++) {
      if (bad[q]) continue; const x = at(i, 0, nx), y = at(j, 1, ny), z = at(k, 2, nz);
      for (const d of dirs) for (let s = 0.4; s < 16; s += 0.36) if (solid(x + d[0] * s, y + d[1] * s, z + d[2] * s)) {
        const h = idx(x + d[0] * (s - 0.5), y + d[1] * (s - 0.5), z + d[2] * (s - 0.5)) * 3, g = (0.3 * 2 * 1.0) / dirs.length, o = q * 3; if (bad[h / 3]) break;
        const r = S[h] * g, gg = S[h + 1] * g, b = S[h + 2] * g; T[o] += r; T[o + 1] += gg; T[o + 2] += b; const l = r * 0.25 + gg * 0.6 + b * 0.15; B[o] += d[0] * l; B[o + 1] += d[1] * l; B[o + 2] += d[2] * l; break;
      }
    }
    for (let q = 0; q < count * 3; q++) A[q] += T[q]; S = T;
  }
  for (let pass = 0; pass < 2; pass++) { // bleed valid probes into walls so interpolation never darkens a surface
    const was = bad.slice(); let q = 0;
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, q++) if (was[q]) {
      let n = 0; const o = q * 3; for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const I = i + a, J = j + b, K = k + c; if (I < 0 || J < 0 || K < 0 || I >= nx || J >= ny || K >= nz) continue; const p = (K * ny + J) * nx + I; if (was[p]) continue; n++; for (let t = 0; t < 3; t++) { A[o + t] += A[p * 3 + t]; B[o + t] += B[p * 3 + t]; } }
      if (n) { bad[q] = 0; for (let t = 0; t < 3; t++) { A[o + t] /= n; B[o + t] /= n; } }
    }
  }
  const tex = (f: (o: number, d: Uint16Array, q: number) => void) => { const d = new Uint16Array(count * 4); for (let q = 0; q < count; q++) f(q * 3, d, q * 4); const t = new THREE.Data3DTexture(d, nx, ny, nz); t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 2; t.needsUpdate = true; return t; };
  const h = THREE.DataUtils.toHalfFloat, a = tex((o, d, q) => { d[q] = h(A[o] + 0.006); d[q + 1] = h(A[o + 1] + 0.0065); d[q + 2] = h(A[o + 2] + 0.006); d[q + 3] = h(1); });
  const b = tex((o, d, q) => { const l = Math.max(1e-5, A[o] * 0.25 + A[o + 1] * 0.6 + A[o + 2] * 0.15 + 0.004); for (let t = 0; t < 3; t++) d[q + t] = h(B[o + t] / l); d[q + 3] = h(1); });
  return { a, b, ms: performance.now() - t0 };
}
