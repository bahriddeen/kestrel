// Body motion: measured gait (gait.ts) put onto the rig with two-bone leg IK, flight postures, palms and legs steered by the thrust solver, fingers, flaps and vanes.
import { Quaternion, Vector3, Matrix4, Euler } from 'three';
import { clamp, damp, lerp, smooth } from '../core/math.ts';
import type { Rig } from './suit.ts';
import { foot, gait, hips } from './gait.ts';

export interface PoseIn {
  ground: number; // 1 = feet planted, 0 = airborne
  phase: number; // gait cycle, turns
  vx: number; vz: number; // velocity in the body's own frame, m/s (x = left, z = forward)
  drop: number; // hips below standing height, m
  lookYaw: number; lookPitch: number; // head relative to body
  prone: number; // 0 upright flight .. 1 fully stretched
  fly: number; // 0 falling / walking .. 1 flying under thrust
  fall: number; // free-fall spread
  brace: number; // landing / braking
  dir: Record<'palmL' | 'palmR' | 'bootL' | 'bootR', Vector3>; // wanted exhaust direction, body frame
  lvl: Record<'palmL' | 'palmR', number>; // how hard each palm is asked to push, 0..1
  footY: [number, number]; // ground height under each foot relative to the body's ground plane (L, R)
  flaps: number; vanes: number; // 0..1
  arms: number; // 1 = arms held out for assembly
  suited: boolean; t: number; reach: Vector3 | null; // hand reaching for something (body frame)
}
export const poseIn = (): PoseIn => ({ ground: 1, phase: 0, vx: 0, vz: 0, drop: 0, lookYaw: 0, lookPitch: 0, prone: 0, fly: 0, fall: 0, brace: 0, dir: { palmL: new Vector3(0, -1, 0), palmR: new Vector3(0, -1, 0), bootL: new Vector3(0, -1, 0), bootR: new Vector3(0, -1, 0) }, lvl: { palmL: 0, palmR: 0 }, footY: [0, 0], flaps: 0, vanes: 0, arms: 0, suited: true, t: 0, reach: null });

const E = new Euler(), Q = new Quaternion(), Q2 = new Quaternion(), QP = new Quaternion(), QT = new Quaternion(), QS = new Quaternion(), A = new Vector3(), B = new Vector3(), X = new Vector3(), Y = new Vector3(), Z = new Vector3(), M = new Matrix4(), HIP = new Vector3(), D = new Vector3(), KN = new Vector3();
const F4 = ['index', 'middle', 'ring', 'pinky'];
/** Rotation taking the bone's -Y onto dir with its +Z as near pole as possible. */
const aimBone = (dir: Vector3, pole: Vector3, out: Quaternion) => { Y.copy(dir).negate().normalize(); Z.copy(pole).addScaledVector(Y, -pole.dot(Y)); if (Z.lengthSq() < 1e-6) Z.set(0, 0, 1).addScaledVector(Y, -Y.z); Z.normalize(); X.crossVectors(Y, Z); return out.setFromRotationMatrix(M.makeBasis(X, Y, Z)); };

export class Poser {
  rig: Rig; private e: Record<string, [number, number, number]> = {}; private cur: Record<string, Quaternion> = {}; rate = 9; private names: string[]; hipY = 0; private lastV = 0; private push = 0;
  constructor(rig: Rig) { this.rig = rig; this.names = Object.keys(rig.j); for (const n of this.names) { this.e[n] = [0, 0, 0]; this.cur[n] = new Quaternion(); } }
  private set(n: string, x: number, y: number, z: number) { const e = this.e[n]; e[0] = x; e[1] = y; e[2] = z; }
  private add(n: string, x: number, y: number, z: number) { const e = this.e[n]; e[0] += x; e[1] += y; e[2] += z; }
  /** left/right pair; the right side mirrors yaw and roll. */
  private pair(n: string, x: number, y: number, z: number) { this.set(n + '_L', x, y, z); this.set(n + '_R', x, -y, -z); }

  update(p: PoseIn, dt: number, snap = false) {
    const j = this.rig.j, g = p.ground, air = 1 - g, sp = Math.hypot(p.vx, p.vz), side = sp > 0.05 ? Math.abs(p.vx) / sp : 0, G = gait(sp, side), run = G.run, mv = smooth(0.08, 0.8, sp) * g, fl = p.fly * air, up = fl * (1 - p.prone), pr = fl * p.prone, fa = p.fall * air, hop = air * (1 - p.fly) * (1 - p.fall), br = Math.sin(p.t * 1.5), sway = Math.sin(p.t * 0.43), idle = g * (1 - mv);
    // left heel strikes at phase 0: that leg and the right arm are then furthest forward, and mid-stance follows a quarter turn later
    const ph = p.phase * 6.28318, fwd = Math.cos(ph), mid = Math.sin(ph), dirZ = p.vz < -0.2 * sp ? -1 : 1, amp = mv * lerp(1, 0.35, side) * clamp(G.travel / 0.8), fast = clamp((sp - 3) / 5);
    this.push = damp(this.push, dt > 0 ? clamp((p.vz - this.lastV) / dt / 14, -1, 1) : 0, 7, dt); this.lastV = p.vz; // leaning into starts and against stops
    // ---- torso: pelvis turns with the forward leg, chest against it, head stays on the target
    const lean = (mv * lerp(0.035, 0.12 + 0.10 * fast, run) * dirZ + this.push * 0.13) * g + p.drop * 0.95 * g, py = -fwd * lerp(0.075, 0.10, run) * amp, cy = fwd * lerp(0.085, 0.17, run) * amp, list = mid * lerp(0.050, 0.035, run) * amp;
    this.set('pelvis', lean * 0.45 + fa * -0.15 + pr * -0.06 + up * 0.03 + hop * 0.10, py, list + sway * 0.014 * idle);
    this.set('spine1', lean * 0.30 + br * 0.006 - pr * 0.07 + fa * 0.10 + up * 0.02 + hop * 0.08, (cy - py) * 0.45, -list * 0.75 - sway * 0.012 * idle);
    this.set('spine2', lean * 0.25 + br * 0.012 - pr * 0.13 + fa * 0.10 - up * 0.05 - idle * 0.02, (cy - py) * 0.55 + p.lookYaw * 0.18, -list * 0.45);
    const hp = p.lookPitch - lean; this.set('neck', clamp(-hp * 0.38 - pr * 0.50, -0.7, 0.5), p.lookYaw * 0.32 - cy * 0.45, 0); this.set('head', clamp(-hp * 0.5 - pr * 0.58, -0.75, 0.6), p.lookYaw * 0.5 - cy * 0.45, 0);
    // ---- arms: opposite to the legs; elbows hang when walking and lock near a right angle when running
    const out = (p.suited ? 0.135 : 0.075) + p.drop * 0.55;
    for (const m of [1, -1]) { const L = m > 0 ? '_L' : '_R', c = fwd * m * dirZ, a = amp * (side > 0.7 ? 0.5 : 1), sh = (lerp(0.05 + c * 0.36, 0.22 + c * lerp(0.48, 0.72, fast), run)) * a, el = lerp(0.20 + 0.17 * mv - 0.13 * c * a, 1.50 - 0.22 * c * a, run * mv) + p.brace * 0.15 * air + p.drop * 1.1;
      this.set('upperarm' + L, (sh - 0.02 * idle + br * 0.008) * g + p.drop * 0.5 * g, -m * (0.16 * (1 - run * mv) + 0.34 * run * mv) * g, m * (out + 0.05 * run * mv)); this.set('forearm' + L, -el * g, m * 0.10, -m * 0.05 * g); this.set('hand' + L, 0, 0, 0); }
    if (air > 0.01) for (const m of [1, -1]) { const L = m > 0 ? '_L' : '_R', lvl = p.lvl[m > 0 ? 'palmL' : 'palmR'];
      // hovering: arms low and a little out, elbows soft, palms down. Stretched flight: arms swept back along the body. Falling: spread. Jumping: out for balance.
      this.add('upperarm' + L, up * (0.10 - 0.22 * p.brace) + pr * 0.20 + fa * -0.35 - hop * 0.12, 0, m * (up * (0.20 + 0.10 * lvl + 0.16 * p.brace) + pr * (0.02 + 0.05 * lvl + 0.25 * p.brace) + fa * 0.95 + hop * 0.42)); this.add('forearm' + L, up * (-0.34 - 0.20 * p.brace) - pr * 0.09 - fa * 0.60 - hop * 0.75, 0, 0); }
    if (p.arms > 0) this.lay(p.arms, { upperarm: [-0.06, 0, 0.52], forearm: [-0.16, 0, 0.10], hand: [0, 0, 0.1] });
    for (const m of [1, -1]) { const L = m > 0 ? '_L' : '_R', u = this.e['upperarm' + L]; this.set('clavicle' + L, 0, -m * u[0] * 0.05, u[2] * 0.12); this.set('shoulder' + L, u[0] * 0.42, 0, u[2] * 0.62 + m * 0.02); }
    // ---- legs, airborne: both legs steer so the soles face the wanted exhaust direction
    for (const s of ['L', 'R'] as const) { const m = s === 'L' ? 1 : -1, d = p.dir[s === 'L' ? 'bootL' : 'bootR'], px = clamp(Math.atan2(-d.z, -d.y), -0.9, 0.9), rz = clamp(Math.atan2(d.x, -d.y), -0.5, 0.5), k = fl, drift = Math.sin(p.t * 0.9 + (m > 0 ? 0 : 2.1)) * 0.035 * up;
      const bend = up * (m > 0 ? 0.62 : 0.20) + fa * 0.85 + p.brace * fl * 0.30 + pr * (m > 0 ? 0.13 : 0.05) + hop * (m > 0 ? 0.95 : 0.60);
      this.set('thigh_' + s, k * px * 0.62 - bend * 0.55 + drift + fa * 0.25 + pr * 0.05, 0, k * rz * 0.7 + m * (up * 0.035 + pr * 0.004 + fa * 0.30 + hop * 0.06)); this.set('shin_' + s, bend + drift * 0.6, 0, 0); this.set('foot_' + s, k * px * 0.3 - bend * 0.28 + up * 0.14 + pr * 0.16 + fa * 0.6 + hop * 0.45, m * up * 0.06, k * rz * 0.25); this.set('toe_' + s, fa * 0.2 + pr * 0.12 + hop * 0.1, 0, 0); }
    // ---- fingers, flaps, vanes
    for (const s of ['_L', '_R']) { const m = s === '_L' ? 1 : -1, lv = p.lvl[s === '_L' ? 'palmL' : 'palmR'] * fl, open = clamp(Math.max(lv * 1.4, up * 0.7, pr * 0.8, p.arms) - run * mv * 0.0), curl = lerp(0.30 + 0.62 * run * mv, -0.08, open) + fa * 0.1;
      F4.forEach((f, i) => { const c = curl * (1 + i * 0.09) + 0.02 * Math.sin(p.t * 0.7 + i); this.set(f + '1' + s, open * (i - 1.5) * -0.07, 0, -m * c * 0.8); this.set(f + '2' + s, 0, 0, -m * c); this.set(f + '3' + s, 0, 0, -m * c * 0.7); }); this.set('thumb1' + s, -0.25 - open * 0.3, 0, -m * (0.35 - open * 0.3)); this.set('thumb2' + s, 0, 0, -m * 0.2 * (1 - open)); this.set('thumb3' + s, 0, 0, -m * 0.25 * (1 - open));
      const f = p.flaps, v = p.vanes; this.set('flapO' + s, f * 0.95, 0, m * f * 0.35); this.set('flapI' + s, f * 0.95, 0, -m * f * 0.35); this.set('fin1' + s, 0, 0, m * f * 0.7); this.set('fin2' + s, 0, 0, m * f * 0.95);
      this.set('vane1' + s, v * 0.5, m * v * 0.35, m * v * 0.75); this.set('vane2' + s, v * 0.7, m * v * 0.55, m * v * 1.15); this.set('vane3' + s, v * 0.9, m * v * 0.7, m * v * 1.55); }
    // ---- smooth towards the targets
    const k = snap ? 1 : 1 - Math.exp(-this.rate * dt), kf = snap ? 1 : 1 - Math.exp(-(16 + 44 * mv) * dt); // a swinging arm must not lag behind its leg
    for (const n of this.names) { const e = this.e[n]; Q.setFromEuler(E.set(e[0], e[1], e[2])); this.cur[n].slerp(Q, g > 0.5 && /arm|hand|spine|pelvis/.test(n) ? kf : k); j[n].quaternion.copy(this.cur[n]); }
    // hips: carried by the planted leg, shifted over it, sinking when a landing compresses
    this.hipY = snap ? -p.drop : damp(this.hipY, (hips(p.phase, G) * mv - 0.008 * idle - p.drop) * g, lerp(22, 60, mv), dt); j.pelvis.position.y = this.rig.rest.pelvis.y + this.hipY; j.pelvis.position.x = (mid * lerp(0.026, 0.010, run) * amp + sway * 0.012 * idle) * g;
    if (g > 0.02) { this.leg('L', p, mv, run, g); this.leg('R', p, mv, run, g); }
    if (fl > 0.02 || p.arms > 0) for (const s of ['L', 'R'] as const) this.palm(s, p, Math.max(fl, 0), dt, snap);
    if (p.reach) this.reachR(p.reach);
  }
  private lay(w: number, o: Record<string, [number, number, number]>) { for (const [n, v] of Object.entries(o)) for (const s of ['_L', '_R']) { const e = this.e[n + s], m = s === '_L' ? 1 : -1; e[0] = lerp(e[0], v[0], w); e[1] = lerp(e[1], v[1] * m, w); e[2] = lerp(e[2], v[2] * m, w); } }

  /** Foot placement from the gait; the knee is solved, never keyed. Walking backwards is the same film played in reverse. */
  private leg(s: 'L' | 'R', p: PoseIn, mv: number, run: number, w: number) {
    const j = this.rig.j, r = this.rig.rest, m = s === 'L' ? 1 : -1, sp = Math.hypot(p.vx, p.vz), dx = sp > 0.05 ? p.vx / sp : 0, dz = sp > 0.05 ? p.vz / sp : 1, back = dz < -0.2, G = gait(sp, Math.abs(dx)), f0 = (((p.phase + (m > 0 ? 0 : 0.5)) % 1) + 1) % 1, F = foot(back ? (G.duty - f0 + 1) % 1 : f0, G), fw = Math.min(1, Math.abs(dz) * 1.4), pitch = F.pitch * mv * fw, along = back ? F.z : F.z * Math.sign(dz || 1);
    const flat = r['foot_' + s].y, y = lerp(flat, lerp(flat + Math.max(0, F.y - flat - Math.abs(F.pitch) * 0.09), F.y, fw), mv), narrow = lerp(1, p.suited ? lerp(0.90, 0.80, run) : lerp(0.70, 0.52, run), mv);
    A.set(r['foot_' + s].x * narrow + dx * F.z * (back ? -1 : 1) * mv + m * 0.022 * (1 - mv), y + p.footY[m > 0 ? 0 : 1], r['foot_' + s].z + Math.abs(dz) * along * mv + m * 0.03 * (1 - mv)); // ankle target, root frame
    QP.copy(j.pelvis.quaternion); HIP.copy(j['thigh_' + s].position).applyQuaternion(QP).add(j.pelvis.position);
    const l1 = 0.445, l2 = 0.445; D.subVectors(A, HIP); const d = clamp(D.length(), 0.25, l1 + l2 - 0.002); D.normalize(); const c = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1), a = Math.acos(c); B.set(m * lerp(0.16, 0.07, mv), 0, 1).addScaledVector(D, -B.dot(D)); B.normalize();
    KN.copy(D).multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a)); aimBone(KN, B, QT); Y.copy(D).multiplyScalar(d).addScaledVector(KN, -l1).normalize(); const sd = X.copy(Y).clone(); aimBone(sd, B, QS);
    const ft = Q2.setFromEuler(E.set(pitch, m * lerp(0.13, 0.07, mv), 0)).clone();
    Q.copy(QP).invert().multiply(QT); j['thigh_' + s].quaternion.slerp(Q, w); Q.copy(QT).invert().multiply(QS); j['shin_' + s].quaternion.slerp(Q, w); Q.copy(QS).invert().multiply(ft); j['foot_' + s].quaternion.slerp(Q, w); j['toe_' + s].quaternion.slerp(Q.setFromEuler(E.set(F.toe * mv * fw, 0, 0)), w);
  }
  /** Turns the hand so the palm jet points where the thrust solver wants it, within wrist range. */
  private palm(s: 'L' | 'R', p: PoseIn, w: number, _dt: number, _snap: boolean) {
    if (w < 0.02) return; const j = this.rig.j, m = s === 'L' ? 1 : -1, d = p.dir[s === 'L' ? 'palmL' : 'palmR']; Q.copy(j.pelvis.quaternion).multiply(j.spine1.quaternion).multiply(j.spine2.quaternion).multiply(j['clavicle_' + s].quaternion).multiply(j['upperarm_' + s].quaternion).multiply(j['forearm_' + s].quaternion); // forearm in body frame
    A.copy(d).applyQuaternion(Q2.copy(Q).invert()); // wanted jet direction seen from the forearm; the jet leaves along -m X of the hand
    X.copy(A).multiplyScalar(-m).normalize(); if (X.y * m < 0) { X.y *= 0.3; X.normalize(); } Y.set(0, 1, 0).addScaledVector(X, -X.y); if (Y.lengthSq() < 0.02) Y.set(-m, 0.05, 0); Y.normalize(); Z.crossVectors(X, Y); QT.setFromRotationMatrix(M.makeBasis(X, Y, Z)); const ang = 2 * Math.acos(clamp(Math.abs(QT.w), 0, 1)); if (ang > 1.5) QT.slerp(QS.identity(), 1 - 1.5 / ang);
    j['hand_' + s].quaternion.slerp(QT, w * this.palmK); }
  palmK = 1;
  private reachR(t: Vector3) { const j = this.rig.j; j.upperarm_R.quaternion.slerp(aimBone(A.subVectors(t, B.set(-0.252, 1.5, 0)), B.set(0, 0.3, 1), QT), 0.9); j.forearm_R.quaternion.slerp(Q.setFromEuler(E.set(-0.25, 0, 0)), 0.8); }
}
