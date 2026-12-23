// The assembly sequence as a pure function of one time value, so it can be interrupted, reversed and replayed at any point.
import { Quaternion, Vector3 } from 'three';
import * as THREE from 'three';
import { S, WORLD, emit } from '../core/state.ts';
import { clamp, damp, hash, lerp, smooth } from '../core/math.ts';
import { G } from '../core/game.ts';
import { ESSENTIAL } from './systems.ts';
import type { Component } from './suit.ts';

const T_OPEN = 3.4, T_WALK = [2.2, 5.0], T_ASM = [5.2, 16.4], T_FACE = [17.0, 18.0], T_BOOT = [17.8, 21.6];
export const T_END = 21.6;
const a = new Vector3(), b = new Vector3(), c = new Vector3(), Q = new Quaternion(), Q2 = new Quaternion(), LM = new THREE.Matrix4(), UP = new Vector3(0, 1, 0), E = new THREE.Euler();
const p0 = new Vector3(), p1 = new Vector3(), q3 = new Vector3(), q4 = new Vector3(), dA = new Vector3(), dB = new Vector3(), dC = new Vector3();
/** Shortest distance between two segments, and how far along the first it happens (0..1). */
function gap(a0: Vector3, a1: Vector3, b0: Vector3, b1: Vector3): [number, number] {
  dA.subVectors(a1, a0); dB.subVectors(b1, b0); dC.subVectors(a0, b0); const A = dA.dot(dA), B = dB.dot(dB) + 1e-9, F = dB.dot(dC), C = dA.dot(dC), D = dA.dot(dB), den = A * B - D * D; let s = den > 1e-9 ? clamp((D * F - C * B) / den) : 0; const u = clamp((D * s + F) / B); s = clamp((D * u - C) / A); return [dC.addScaledVector(dA, s).addScaledVector(dB, -u).length(), s];
}
interface Slot { c: Component; ring: Vector3; spin: Quaternion; out: number; in_: number; dur: number; arm: number; swirl: number; locked: boolean }

export class SuitUp {
  t = 0; dir: 1 | -1 | 0 = 0; speed = 1; replaying = false; private slots: Slot[] = []; private from = new Vector3(); private yaw0 = 0; private cueT = -1; private label = '';
  build() {
    const comps = [...G.suit.comps].sort((x, y) => x.meta.seq - y.meta.seq || x.index - y.index), n = comps.length; let arm = 0; const rest = G.suit.rig.rest;
    comps.forEach((k, i) => {
      const jn = k.joint.name, w = a.copy(rest[jn]).add(k.center).clone(), e = b.copy(k.ex); let an = Math.atan2(w.x * 1.4 + e.x * 0.35 + (hash(i, 3) - 0.5) * 0.12, w.z * 1.2 + e.z * 0.5 + (hash(i, 9) - 0.5) * 0.1); if (Math.abs(an) < 0.62) an = (k.side || (hash(i) < 0.5 ? -1 : 1)) * (0.62 + Math.abs(an) * 0.35); // leave the front clear for the pilot to walk in
      const R = 1.28 + hash(i, 5) * 0.42 + (k.meta.layer === 0 ? 0.16 : 0), y = clamp(w.y * 0.86 + 0.18 + (hash(i, 7) - 0.5) * 0.3, 0.16, 2.35); const ring = new Vector3(Math.sin(an) * R, y, Math.cos(an) * R), head = k.meta.seq >= 86;
      const t0 = head ? lerp(15.2, T_ASM[1], (k.meta.seq - 86) / 10) : lerp(T_ASM[0], 15.0, i / n); this.slots.push({ c: k, ring, spin: new Quaternion().setFromEuler(E.set((hash(i, 1) - 0.5) * 1.2, an * 0.8 + (hash(i, 2) - 0.5), (hash(i, 4) - 0.5) * 1.2)), out: lerp(0.25, T_OPEN - 1.1, 1 - i / n), in_: t0, dur: head ? 1.05 : 0.95, arm: k.mass > 1.55 ? arm++ % 6 : -1, swirl: (hash(i, 8) - 0.5) * 1.1, locked: true });
    });
  }
  /** Why the sequence cannot start, or null. */
  blocked(): string | null {
    const m = G.suit.comps.filter((k) => !k.attached && ESSENTIAL.test(k.id)); if (m.length) return `${m[0].label} is not fitted${m.length > 1 ? ` (and ${m.length - 1} more)` : ''}. Rebuild the suit first.`; if (S.suit.energy <= 0) return 'The core is empty. Charge the suit first.'; return null;
  }
  start(): string | null {
    if (S.phase !== 'foot') return S.phase === 'suited' ? 'You are already wearing the armour.' : 'The sequence is already running.'; const why = this.blocked(); if (why) return why; if (S.player.pos.y > -40) return 'The armour is in the laboratory.';
    if (S.workshop) G.workshop.exit(); this.from.copy(S.player.pos); if (Math.hypot(this.from.x, this.from.z) < 2.4) this.from.set(0.2, WORLD.labFloor, 3.2); this.yaw0 = S.player.yaw; this.begin(0, 1); return null;
  }
  private begin(t: number, dir: 1 | -1) { S.phase = 'suiting'; S.suit.charging = false; S.helmetTarget = 1; this.t = t; this.dir = dir; this.speed = dir > 0 ? 1 : 1.9; G.player.frozen = true; G.player.setMode('grounded'); for (const s of this.slots) s.locked = dir < 0 || t <= 0; this.cueT = t - 0.001 * dir; emit('ui'); emit('sound', { name: 'platform', pos: WORLD.armor.clone() }); }
  /** Takes the armour off on the platform: the same sequence backwards. */
  exit(): string | null {
    if (S.phase !== 'suited') return 'You are not wearing the armour.'; const p = S.player.pos; if (p.y > -50 || Math.hypot(p.x, p.z) > 2.6) return 'Stand on the assembly platform to take the armour off.'; this.from.set(0.2, WORLD.labFloor, 3.2); this.yaw0 = Math.PI; this.begin(T_END, -1); return null;
  }
  reverse() { if (S.phase !== 'suiting') return; this.dir = this.dir > 0 ? -1 : 1; this.speed = this.dir > 0 ? 1 : 1.9; emit('sound', { name: 'servoLong', pos: a.copy(WORLD.armor).setY(WORLD.labFloor + 1).clone() }); emit('ui'); }
  replay(): string | null { if (S.phase !== 'suited') return this.start(); const p = S.player.pos; if (p.y > -50 || Math.hypot(p.x, p.z) > 2.6) return 'Stand on the assembly platform to replay the sequence.'; this.from.set(0.2, WORLD.labFloor, 3.2); this.replaying = true; S.hudBoot = 0; this.begin(0, 1); return null; }
  skip() { if (S.phase === 'suiting') this.speed = 6; }
  get step() { return this.label; }

  update(dt: number) {
    if (S.phase !== 'suiting') return; const t0 = this.t; this.t = clamp(this.t + dt * this.dir * this.speed, 0, T_END); this.apply(this.t, t0, dt);
    if (this.dir > 0 && this.t >= T_END) this.finish(true); else if (this.dir < 0 && this.t <= 0) this.finish(false);
  }
  private finish(on: boolean) {
    this.dir = 0; this.replaying = false; for (const s of this.slots) { s.c.offset.set(0, 0, 0); s.c.spin.identity(); s.c.attached = true; } for (let i = 0; i < 6; i++) G.lab.armTarget(i, null, 0); G.lab.setMood(0); G.lab.setPlatform(0, 0); const pl = G.player; pl.frozen = false;
    if (on) { S.phase = 'suited'; pl.place(new Vector3(0, WORLD.labFloor, 0), 0); S.player.yaw = 0; S.player.pitch = 0; S.helmet = S.helmetTarget = 0; S.hudBoot = 1; if (S.camMode !== 'third' && S.camMode !== 'shoulder') S.camMode = 'first'; emit('say', 'Suit integrity confirmed. All systems are yours.'); }
    else { S.phase = 'foot'; S.hudBoot = 0; S.helmet = S.helmetTarget = 0; pl.place(this.from.clone(), this.yaw0); S.player.yaw = Math.atan2(-this.from.x, -this.from.z); S.player.pitch = -0.05; if (S.camMode === 'cinematic') S.camMode = 'first'; emit('save'); }
    emit('ui');
  }
  private cue(t: number, t0: number, at: number, name: string, h = 1.2, gain = 1) { if (Math.abs(this.t - t0) > 1) return; if (this.dir > 0 ? t0 < at && t >= at : t0 > at && t <= at) emit('sound', { name, pos: new Vector3(WORLD.armor.x, WORLD.labFloor + h, WORLD.armor.z), gain }); }

  /** Everything visible at time t. */
  private apply(t: number, t0: number, dt: number) {
    const lab = G.lab, su = G.suit, pl = G.player, mood = smooth(0.2, 1.8, t) * (1 - smooth(17.6, 20, t)), h = 0.34 * smooth(0.4, 2.4, t) * (1 - smooth(18.6, 21, t)), ang = Math.PI * 2 * smooth(5.4, 17, t); lab.setMood(mood); lab.setPlatform(h, ang);
    // pilot path: walk round to the front, step up, turn to face out
    const w = smooth(T_WALK[0], T_WALK[1], t), floor = WORLD.labFloor, front = b.set(0, 0, 2.3), p0 = a.copy(this.from).setY(0), pos = c; if (w < 0.55) pos.lerpVectors(p0, front, w / 0.55); else pos.lerpVectors(front, a.set(0, 0, 0), (w - 0.55) / 0.45); const onPad = Math.hypot(pos.x, pos.z) < 1.92; pos.y = floor + (onPad ? h * smooth(1.92, 1.5, Math.hypot(pos.x, pos.z)) : 0);
    const inward = Math.atan2(-pos.x + 1e-5, -pos.z), turn = smooth(T_WALK[1] - 0.5, T_WALK[1] + 0.35, t), yaw = w < 0.55 ? Math.atan2(front.x - this.from.x, front.z - this.from.z) : lerp(Math.abs(inward), 0, turn) * Math.sign(inward || 1), moving = t > T_WALK[0] && t < T_WALK[1] - 0.15 ? 1 : 0, arms = smooth(5.0, 6.0, t) * (1 - smooth(18.4, 20.4, t));
    const pp = pl.pilotPose, inside = t > T_WALK[1] + 0.3; pp.ground = 1; pp.arms = arms; pp.vx = 0; pp.vz += ((moving ? 1.35 * (this.dir || 1) : 0) - pp.vz) * (1 - Math.exp(-dt * 8)); pp.phase = (pp.phase + (moving ? (dt * this.speed * (this.dir || 1)) / 1.05 : 0) + 1) % 1; pp.t = S.t; pp.lookYaw = pp.lookPitch = 0; pp.drop = 0.02 * arms; pp.suited = false; pp.footY[0] = pp.footY[1] = 0; pp.fly = pp.fall = pp.brace = 0;
    pl.pilotPoser.update(pp, dt); const r = pl.pilotRig.root; r.position.copy(pos); r.quaternion.setFromAxisAngle(UP, yaw + (inside ? ang : 0)); pl.rp.set(pos.x, pos.y + 1.08, pos.z); pl.rq.copy(r.quaternion); S.player.pos.copy(pos);
    // the open suit shares the pilot's stance, on the turntable
    const sj = su.rig.j, pj = pl.pilotRig.j; if (inside) { for (const n in sj) sj[n].quaternion.copy(pj[n].quaternion); sj.pelvis.position.copy(pj.pelvis.position); } else { const q = pl.pose; q.arms = 0.35 + arms * 0.65; q.ground = 1; q.vx = q.vz = 0; q.drop = 0; q.fly = 0; q.t = S.t; pl.poser.update(q, dt); } su.root.position.set(WORLD.armor.x, floor + h, WORLD.armor.z); su.root.quaternion.setFromAxisAngle(UP, ang); su.root.updateMatrixWorld(true);
    // parts
    const busy = [0, 0, 0, 0, 0, 0]; let seated = 0; const inv = Q2.copy(su.root.quaternion).invert();
    for (const s of this.slots) {
      const k = s.c, o = smooth(s.out, s.out + 1.05, t), i = clamp((t - s.in_) / s.dur), u = o * (1 - (i < 0.8 ? 0.94 * smooth(0, 0.8, i) : 0.94 + 0.06 * smooth(0.8, 1, i))), lock = t < s.out + 0.02 || i >= 1; // hover a finger's width off the seat, then snap home
      if (lock) seated++; if (lock !== s.locked) { s.locked = lock; const wp = su.worldCenter(k).clone(); if (Math.abs(t - t0) < 0.6) { if (lock) { k.hi = 1; emit('sound', { name: k.mass > 1.5 ? 'clamp' : k.mass > 0.12 ? 'lock' : 'ratchet', pos: wp, gain: clamp(0.3 + k.mass * 0.14, 0.22, 0.95), rate: 1.12 - Math.min(0.3, k.mass * 0.05) }); G.fx?.sparks(wp, k.mass > 1.5 ? 9 : 2); } else if (k.mass > 0.5) emit('sound', { name: 'magnet', pos: wp, gain: 0.35 }); } }
      k.sep = 0; k.attached = lock; if (u <= 0.0001) { k.offset.set(0, 0, 0); k.spin.identity(); k.open = 0; continue; }
      a.copy(k.center).applyMatrix4(k.joint.matrixWorld).sub(su.root.position).applyQuaternion(inv); const bobY = Math.sin(S.t * 0.9 + k.index) * 0.012 * o; b.copy(s.ring).applyAxisAngle(UP, s.swirl * (1 - i) * 0.3 - (inside ? 0 : 0) + smooth(0, 1, i) * s.swirl * 0.4); b.y += bobY; b.sub(a).multiplyScalar(u); // root frame
      const jq = k.joint.getWorldQuaternion(Q).invert(); b.applyQuaternion(su.root.quaternion).applyQuaternion(jq); k.offset.copy(b); k.spin.identity().slerp(s.spin, clamp(u * 1.25 - 0.06)); k.open = 0;
      if (s.arm >= 0 && i > 0 && i < 1 && !busy[s.arm]) { busy[s.arm] = 1; lab.armTarget(s.arm, su.worldCenter(k, a), i > 0.12 && i < 0.94 ? 1 : 0); }
    }
    for (let i = 0; i < 6; i++) if (!busy[i]) { const an = ((i + 0.5) / 6) * Math.PI * 2 + 0.2 * Math.sin(S.t * 0.7 + i); if (t > 4 && t < 16.8) lab.armTarget(i, a.set(Math.sin(an) * 1.75, floor + 1.25 + 0.2 * Math.sin(S.t + i), Math.cos(an) * 1.75), 0); else lab.armTarget(i, null, 0); }
    S.helmetTarget = t < T_FACE[0] ? 1 : 0; S.helmet = 1 - smooth(T_FACE[0], T_FACE[1], t); S.hudBoot = clamp((t - T_BOOT[0]) / (T_BOOT[1] - T_BOOT[0]));
    const cu = (at: number, n: string, hh = 1.2, g = 1) => this.cue(t, t0, at, n, hh, g); cu(0.1, 'unlock'); cu(0.35, 'platform', 0.1); cu(0.9, 'magnet'); cu(5.3, 'platform', 0.2, 0.7); cu(5.2, 'servoLong'); cu(9, 'servoLong', 1, 0.7); cu(12.5, 'servoLong', 1.4, 0.7); cu(T_FACE[0], this.dir > 0 ? 'helmetClose' : 'helmetOpen', 1.8); cu(T_FACE[1], 'visorSeal', 1.8); cu(T_BOOT[0] + 0.4, this.dir > 0 ? 'boot' : 'powerDown', 1.4); cu(18.6, 'charge', 1.4, 0.7); cu(19.2, 'platform', 0.1, 0.8); for (let i = 0; i < 6; i++) cu(5.6 + i * 1.6, 'arm', 1.5, 0.6);
    const L = t < T_OPEN ? 'Opening armour' : t < T_ASM[0] ? 'Pilot to platform' : t < T_ASM[1] + 1 ? `Assembling ${seated} / ${this.slots.length}` : t < T_FACE[1] ? 'Closing helmet' : 'Starting systems'; if (L !== this.label) { this.label = L; emit('ui'); }
  }

  private dodge = 0; private aimAt = 0;
  /** Swings the camera sideways to the nearest angle no robot arm crosses. */
  private clear(th: number, r: number, y: number) {
    const cost = (o: number) => { let k = Math.abs(o) * 0.55 + Math.abs(o - this.aimAt) * 0.3; p0.set(Math.sin(th + o) * r, WORLD.labFloor + y + 0.2, Math.cos(th + o) * r); for (const h of [0.5, 1.25, 1.95]) { p1.set(0, WORLD.labFloor + h, 0); for (const m of G.lab.arms.arms) { const J = [m.root, m.j[1], m.j[2], m.j[4], m.tip]; for (let i = 1; i < 5; i++) { q3.setFromMatrixPosition(J[i - 1].matrixWorld); q4.setFromMatrixPosition(J[i].matrixWorld); const [d, near] = gap(p0, p1, q3, q4); if (near < 0.72) k += smooth(0.75, 0.25, d) * (1.2 - near); } } } return k; };
    let best = 1e9; for (let i = -8; i <= 8; i++) { const c = cost(i * 0.13); if (c < best) { best = c; this.aimAt = i * 0.13; } } this.dodge = this.t < 0.05 || this.t > T_END - 0.05 ? this.aimAt : damp(this.dodge, this.aimAt, 1.9, S.dt); return this.dodge;
  }
  /** Camera for the sequence. Returns true once the view is inside the helmet. */
  camera(pos: Vector3, quat: Quaternion, head: THREE.Object3D) {
    const t = this.t, f = WORLD.labFloor, inside = t > 16.9; if (inside) { head.updateWorldMatrix(true, false); pos.set(0, 0.098, 0.085).applyMatrix4(head.matrixWorld); a.set(0, 0.098 - 0.03 * (1 - smooth(18, 20, t)), 2).applyMatrix4(head.matrixWorld); quat.setFromRotationMatrix(LM.lookAt(pos, a, UP)); return true; }
    const K = [[0, 2.6, 1.7, 4.0, 0, 1.15], [2.6, 3.5, 1.35, 3.0, 0, 1.1], [5.2, 1.5, 0.45, 2.7, 0, 0.5], [7.6, -2.1, 0.7, 2.2, 0, 0.7], [10, -2.7, 1.5, -1.7, 0, 1.2], [12.6, 2.0, 1.75, -1.8, 0, 1.4], [14.8, 1.35, 1.7, 1.9, 0, 1.55], [16.9, 0.05, 1.86, 1.05, 0, 1.76]]; let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++; const A = K[i], B = K[i + 1], k = smooth(0, 1, clamp((t - A[0]) / (B[0] - A[0]))), g = (n: number) => lerp(A[n], B[n], k);
    // blend in polar form so the camera circles the suit instead of cutting through it
    const r0 = Math.hypot(A[1], A[3]), r1 = Math.hypot(B[1], B[3]), t0 = Math.atan2(A[1], A[3]), dT = Math.atan2(Math.sin(Math.atan2(B[1], B[3]) - t0), Math.cos(Math.atan2(B[1], B[3]) - t0)), r = lerp(r0, r1, k); let th = t0 + dT * k; th += this.clear(th, r, g(2)); pos.set(Math.sin(th) * r, f + g(2) + 0.2, Math.cos(th) * r); a.set(g(4), f + g(5) + 0.24, 0); quat.setFromRotationMatrix(LM.lookAt(pos, a, UP)); return false;
  }
}
