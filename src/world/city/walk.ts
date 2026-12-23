// How passers-by move: one walk cycle and one standing loop as tables of joint matrices, made from the armour's own measured gait. No three.js here, so it can be tested alone.
import { foot, gait, hips } from '../../armor/gait.ts';

type M = number[]; // 3 x 4, by rows
type V = [number, number, number];
export const JOINTS = 13, WALK_N = 32, IDLE_N = 24, SIZE = 0.92, PACE = 1.35; // SIZE: these people against the armour's rig; PACE: the speed the cycle was taken at, m/s
const g = gait(PACE / SIZE);
/** Metres walked per full cycle (two steps) by a person of standard height. */
export const STRIDE = (g.travel / g.duty) * SIZE;
// rest joints, the same as in assets/blender/people.py
const HIP: V = [0.088, 0.92, 0], KNEE: V = [0.092, 0.5106, 0.004], ANK: V = [0.094, 0.1012, -0.01], SHO: V = [0.17, 1.396, -0.012], ELB: V = [0.25, 1.135, -0.018], WAIST: V = [0, 1.08, 0], NECK: V = [0, 1.47, -0.02], PEL: V = [0, 0.94, 0];
const L1 = Math.hypot(HIP[1] - KNEE[1], HIP[2] - KNEE[2]), L2 = Math.hypot(KNEE[1] - ANK[1], KNEE[2] - ANK[2]), A1 = Math.atan2(KNEE[2] - HIP[2], HIP[1] - KNEE[1]), A2 = Math.atan2(ANK[2] - KNEE[2], KNEE[1] - ANK[1]);
const mul = (a: M, b: M): M => { const o: M = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) o.push(a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0)); return o; };
const rx = (t: number): M => { const c = Math.cos(t), s = Math.sin(t); return [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0]; }, ry = (t: number): M => { const c = Math.cos(t), s = Math.sin(t); return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0]; }, rz = (t: number): M => { const c = Math.cos(t), s = Math.sin(t); return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0]; };
/** Turn about a rest point, then carry that point to `to`. */
const about = (p: V, r: M, to: V = p): M => { const m = mul(r, [1, 0, 0, -p[0], 0, 1, 0, -p[1], 0, 0, 1, -p[2]]); m[3] += to[0]; m[7] += to[1]; m[11] += to[2]; return m; };
const side = (p: V, k: number): V => [p[0] * k, p[1], p[2]];

interface Pose { dy: number; dx: number; yaw: number; roll: number; twist: number; lean: number; look: number; arm: [number, number]; flex: [number, number]; ank: [[z: number, y: number, pitch: number], [number, number, number]] }
function pose(p: Pose): M[] {
  const J: M[] = new Array(JOINTS), pel = about(PEL, mul(ry(p.yaw), rz(p.roll)), [p.dx, PEL[1] + p.dy, PEL[2]]); J[0] = pel;
  const chest = (J[1] = mul(pel, about(WAIST, mul(ry(p.twist - p.yaw), mul(rz(-p.roll * 1.2), rx(p.lean)))))); J[2] = mul(chest, about(NECK, mul(ry(p.look - p.twist), rx(-p.lean * 0.8))));
  for (let s = 0; s < 2; s++) { const k = s ? -1 : 1, [az, ay, pitch] = p.ank[s], hy = HIP[1] + p.dy, dz = az - HIP[2], dn = hy - ay, d = Math.min(Math.hypot(dz, dn), L1 + L2 - 1e-3), a = Math.atan2(dz, dn), t = a + Math.acos((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)), ky = hy - L1 * Math.cos(t), kz = HIP[2] + L1 * Math.sin(t), q = Math.atan2(az - kz, ky - ay);
    // the hips sway over feet that stay put: each leg leans in proportion to its height
    const lean: M = [1, p.dx / hy, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], b = 3 + s * 3; J[b] = mul(lean, about(side(HIP, k), rx(A1 - t), [HIP[0] * k, hy, HIP[2]])); J[b + 1] = mul(lean, about(side(KNEE, k), rx(A2 - q), [KNEE[0] * k, ky, kz])); J[b + 2] = mul(lean, about(side(ANK, k), rx(pitch), [ANK[0] * k, ay, az]));
    const arm = (J[9 + s * 2] = mul(chest, about(side(SHO, k), mul(rx(-p.arm[s]), rz(-0.2 * k))))); J[10 + s * 2] = mul(arm, about(side(ELB, k), rx(-p.flex[s]))); }
  return J;
}
/** Walk at phase 0..1; the left heel lands at 0. */
export function walkPose(f: number) {
  const c = Math.cos(2 * Math.PI * f), s = Math.sin(2 * Math.PI * f), leg = (x: number): [number, number, number] => { const q = foot(((x % 1) + 1) % 1, g); return [q.z * SIZE + ANK[2], q.y * SIZE + ANK[1] - 0.11 * SIZE, q.pitch]; }, sw = (x: number) => 0.03 + 0.36 * x;
  return pose({ dy: hips(f, g) * SIZE, dx: 0.016 * s, yaw: -0.07 * c, roll: 0.035 * s, twist: 0.09 * c, lean: 0.035, look: 0, arm: [sw(-c), sw(c)], flex: [0.26 + 0.2 * Math.max(0, -c), 0.26 + 0.2 * Math.max(0, c)], ank: [leg(f), leg(f + 0.5)] });
}
/** Standing about: weight from one leg to the other, a slow look around, breath. */
export function idlePose(f: number) {
  const a = 2 * Math.PI * f, s = Math.sin(a); return pose({ dy: -0.012 - 0.004 * s * s, dx: 0.024 * s, yaw: 0.05 * s, roll: 0.03 * s, twist: 0.02 * Math.sin(a + 1), lean: 0.02 + 0.008 * Math.sin(3 * a), look: 0.42 * Math.sin(a + 0.8) + 0.12 * Math.sin(2 * a), arm: [0.02 + 0.02 * s, 0.03 - 0.02 * s], flex: [0.2, 0.26], ank: [[ANK[2] + 0.02, ANK[1], 0], [ANK[2] - 0.03, ANK[1], 0]] });
}
/** Table for the shader: one row per moment, three texels (matrix rows) per joint. */
export function table(n: number, at: (f: number) => M[]) { const o = new Float32Array(n * JOINTS * 12); for (let i = 0; i < n; i++) at(i / n).forEach((m, j) => o.set(m, (i * JOINTS + j) * 12)); return o; }
/** Room a walker leaves beside the player, m. */
export const ROOM = 0.95;
/** Next sideways offset of a walker from their route. fw, sd: where the player stands, ahead of and beside the route. A side once chosen is kept. */
export function sidestep(o: number, fw: number, sd: number, dt: number) {
  const near = fw > -1 && fw < 4.5 && Math.abs(sd) < ROOM, side = Math.abs(o) > 0.05 ? Math.sign(o) : sd > 0 ? -1 : 1, d = (near ? sd + side * ROOM : 0) - o, v = (near ? 1.1 : 0.5) * dt; return o + Math.max(-v, Math.min(v, d));
}
