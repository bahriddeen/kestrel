// Distributes a wanted force and torque over the six engines: weighted least squares, then clamped to what each engine can really do.
import { Vector3 } from 'three';

export interface Engine { r: Vector3; dir: Vector3; max: number; w: number; cone: number; f: Vector3 } // r, dir (exhaust, unit) and f (force on suit) in body frame
const M = new Float64Array(36), rhs = new Float64Array(6), T = new Vector3(), LF = new Vector3(), LT = new Vector3(), RF = new Vector3(), RT = new Vector3();

function solve6() {
  for (let c = 0; c < 6; c++) {
    let p = c; for (let r = c + 1; r < 6; r++) if (Math.abs(M[r * 6 + c]) > Math.abs(M[p * 6 + c])) p = r; if (Math.abs(M[p * 6 + c]) < 1e-9) { rhs[c] = 0; continue; }
    if (p !== c) { for (let k = 0; k < 6; k++) { const t = M[c * 6 + k]; M[c * 6 + k] = M[p * 6 + k]; M[p * 6 + k] = t; } const t = rhs[c]; rhs[c] = rhs[p]; rhs[p] = t; }
    const d = 1 / M[c * 6 + c]; for (let r = c + 1; r < 6; r++) { const f = M[r * 6 + c] * d; if (f) { for (let k = c; k < 6; k++) M[r * 6 + k] -= f * M[c * 6 + k]; rhs[r] -= f * rhs[c]; } }
  }
  for (let c = 5; c >= 0; c--) { let s = rhs[c]; for (let k = c + 1; k < 6; k++) s -= M[c * 6 + k] * rhs[k]; const d = M[c * 6 + c]; rhs[c] = Math.abs(d) < 1e-9 ? 0 : s / d; }
}
/** Rotates v into the cone of half-angle `cone` around axis (both unit); returns v. */
export function clampCone(v: Vector3, axis: Vector3, cone: number) {
  const c = v.dot(axis), cc = Math.cos(cone); if (c >= cc) return v; T.copy(v).addScaledVector(axis, -c); if (T.lengthSq() < 1e-10) { T.set(axis.y, axis.z, axis.x).addScaledVector(axis, -(axis.y * axis.x + axis.z * axis.y + axis.x * axis.z)); } T.normalize(); return v.copy(axis).multiplyScalar(cc).addScaledVector(T, Math.sin(cone));
}
/**
 * Fills engine.f (body frame, N). `free` ignores the cones: that is the posture the limbs should aim for.
 * Returns the wrench actually produced in outF / outT.
 */
export function allocate(en: Engine[], F: Vector3, tau: Vector3, free: boolean, outF: Vector3, outT: Vector3, passes = 3) {
  outF.set(0, 0, 0); outT.set(0, 0, 0); for (const e of en) e.f.set(0, 0, 0);
  for (let n = 0; n < (free ? 1 : passes); n++) {
    RF.subVectors(F, outF); RT.subVectors(tau, outT); M.fill(0); let any = false;
    for (const e of en) { const room = e.max - e.f.length(); if (e.max < 1 || (room < e.max * 0.01 && n)) continue; any = true; const w = e.w, { x, y, z } = e.r, rr = x * x + y * y + z * z;
      M[0] += w; M[7] += w; M[14] += w; // force / force
      M[4] += w * z; M[5] -= w * y; M[9] -= w * z; M[11] += w * x; M[15] += w * y; M[16] -= w * x; // force from torque multipliers: lt x r
      M[19] -= w * z; M[20] += w * y; M[24] += w * z; M[26] -= w * x; M[30] -= w * y; M[31] += w * x; // torque from force multipliers: r x lf
      M[21] += w * (rr - x * x); M[22] -= w * x * y; M[23] -= w * x * z; M[27] -= w * x * y; M[28] += w * (rr - y * y); M[29] -= w * y * z; M[33] -= w * x * z; M[34] -= w * y * z; M[35] += w * (rr - z * z); }
    if (!any) break; for (let i = 0; i < 6; i++) M[i * 7] += 1e-7; rhs[0] = RF.x; rhs[1] = RF.y; rhs[2] = RF.z; rhs[3] = RT.x; rhs[4] = RT.y; rhs[5] = RT.z; solve6(); LF.set(rhs[0], rhs[1], rhs[2]); LT.set(rhs[3], rhs[4], rhs[5]);
    for (const e of en) { if (e.max < 1) continue; const f = T.crossVectors(LT, e.r).add(LF).multiplyScalar(e.w); e.f.add(f); const m = e.f.length(); if (m < 1e-6) continue;
      if (!free) { const ax = e.dir; RF.copy(e.f).multiplyScalar(-1 / m); const along = RF.dot(ax); if (along < Math.cos(e.cone)) { clampCone(RF, ax, e.cone); e.f.copy(RF).multiplyScalar(-m * Math.max(0, 0.15 + 0.85 * along)); } }
      const k = e.f.length(); if (k > e.max) e.f.multiplyScalar(e.max / k); }
    outF.set(0, 0, 0); outT.set(0, 0, 0); for (const e of en) { outF.add(e.f); outT.add(T.crossVectors(e.r, e.f)); }
  }
}
