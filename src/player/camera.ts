// Cameras: first person, third, shoulder, cinematic, free, photo and the workshop orbit, with eased transitions, collision, speed response and shake.
import * as THREE from 'three';
import { Quaternion, Vector3 } from 'three';
import { S, emit, on, type CamMode } from '../core/state.ts';
import { clamp, damp, lerp, smooth, wrap } from '../core/math.ts';
import { cast } from '../core/physics.ts';
import { settings } from '../core/settings.ts';
import { axis, down, mouse } from '../core/input.ts';
import { G } from '../core/game.ts';
import { PU } from '../armor/pilot.ts';
import { COM } from './player.ts';

const a = new Vector3(), b = new Vector3(), c = new Vector3(), UP = new Vector3(0, 1, 0), E = new THREE.Euler(0, 0, 0, 'YXZ'), Q = new Quaternion(), b4 = new Quaternion(), LM = new THREE.Matrix4(), fwd = new Vector3();
const CYCLE: CamMode[] = ['first', 'third', 'shoulder', 'cinematic', 'free'];

export class Cameras {
  cam: THREE.PerspectiveCamera; pos = new Vector3(); quat = new Quaternion(); fov = 70; trauma = 0; roll = 0;
  free = { pos: new Vector3(), yaw: 0, pitch: 0, roll: 0, speed: 8, fov: 50 }; photo = { focus: 0, aperture: 0.003, exposure: 0, auto: true };
  private from = { pos: new Vector3(), quat: new Quaternion(), fov: 70 }; private blend = 1; private last: string = ''; private pivot = new Vector3(); private pv = new Vector3(); private dist = 4; private shot = { pos: new Vector3(), t: 0, fov: 40, kind: 0 }; private seed = 0; private eye = new Vector3(); private snap = true; private buffet = 0;
  constructor(cam: THREE.PerspectiveCamera) {
    this.cam = cam; on('impact', (e) => this.kick(clamp(e.speed / 26, 0.2, 1))); on('landed', (e) => this.kick(clamp(e.speed / 16, 0, 0.7))); on('mode', (m) => { if (m === 'highspeed') this.kick(0.35); });
  }
  kick(k: number) { this.trauma = Math.min(1, this.trauma + k); }
  cut() { this.snap = true; this.blend = 1; }
  next() { const i = CYCLE.indexOf(S.camMode); this.set(CYCLE[(i + 1) % CYCLE.length]); }
  set(m: CamMode) {
    if (S.camMode === m) return; if (m === 'free' || m === 'photo') { this.free.pos.copy(this.pos); E.setFromQuaternion(this.quat, 'YXZ'); this.free.yaw = E.y; this.free.pitch = E.x; this.free.roll = 0; this.free.fov = m === 'photo' ? Math.min(55, this.fov) : 62; } if (m === 'cinematic') this.shot.t = 0; S.camMode = m; emit('ui');
  }
  /** Which view is really in charge this frame. */
  private active(): string { return S.phase === 'suiting' && S.camMode !== 'photo' && S.camMode !== 'free' ? 'suitup' : S.workshop && S.camMode !== 'photo' ? 'inspect' : S.camMode; }

  update(dt: number) {
    const m = this.active(), p = S.player, pl = G.player; if (m !== this.last) { if (this.last && !this.snap) { this.from.pos.copy(this.pos); this.from.quat.copy(this.quat); this.from.fov = this.fov; this.blend = 0; } this.last = m; this.pivot.copy(pl.rp); }
    const spd = p.speed, sf = S.suit.flying ? smooth(15, 190, spd) : 0; let fov = settings.gfx.fov; const head = (S.phase === 'suited' ? G.suit.rig : pl.pilotRig).j.head; let first = false;
    // roll with the lateral load so turns read in the horizon
    b.set(Math.cos(p.yaw), 0, -Math.sin(p.yaw)); const lat = S.suit.flying ? clamp(pl.aCmd.dot(b) / 26, -1, 1) : 0; this.roll = damp(this.roll, lat * -0.42 - pl.roll * 0.5 * (S.suit.flying ? 1 : 0), 3.5, dt);
    if (m === 'first') {
      first = true; head.updateWorldMatrix(true, false); a.set(0, 0.098, 0.085).applyMatrix4(head.matrixWorld); c.set(0, S.phase === 'suited' ? 0.735 : 0.72, 0.1).applyQuaternion(pl.rq).add(pl.rp); c.y -= pl.drop * (S.suit.flying ? 0 : 1); this.eye.lerpVectors(c, a, S.suit.flying ? 0.25 : 0.4); this.pos.copy(this.eye);
      if (S.suit.mode === 'manual' && !S.suit.stabilize) { this.quat.copy(pl.rq).multiply(Q.setFromEuler(E.set(-(1.2 * pl.prone), Math.PI, 0))); fwd.set(0, 0, -1).applyQuaternion(this.quat); p.yaw = Math.atan2(fwd.x, fwd.z); p.pitch = Math.asin(clamp(fwd.y, -1, 1)); } else this.quat.setFromEuler(E.set(p.pitch, p.yaw + Math.PI, this.roll * 0.8)); fov += sf * 16 + S.suit.boost * 6;
    } else if (m === 'third' || m === 'shoulder') {
      const sh = m === 'shoulder', D = sh ? 1.75 + sf * 1.6 : lerp(S.phase === 'suited' ? 3.9 : 3.4, 5.6, sf) * (S.zone === 'lab' ? 0.82 : 1); a.copy(pl.rp).addScaledVector(UP, lerp(0.62, 0.35, pl.prone)); a.addScaledVector(p.vel, -0.018 * sf); if (this.snap) this.pivot.copy(a); this.pivot.lerp(a, 1 - Math.exp(-dt * lerp(16, 30, sf))); // slight lag shows acceleration
      this.quat.setFromEuler(E.set(p.pitch, p.yaw + Math.PI, this.roll * 0.6)); fwd.set(0, 0, 1).applyQuaternion(this.quat); b.set(1, 0, 0).applyQuaternion(this.quat); a.copy(this.pivot).addScaledVector(b, sh ? 0.52 : 0.0).addScaledVector(UP, sh ? 0.08 : 0.12); const h = cast(this.pivot, c.subVectors(a, this.pivot).addScaledVector(fwd, D).normalize(), D + 0.3), free = h ? Math.max(0.35, h.dist - 0.25) : D; this.dist = free < this.dist ? damp(this.dist, free, 22, dt) : damp(this.dist, free, 4, dt); if (this.snap) this.dist = free; this.pos.copy(a).addScaledVector(fwd, this.dist); fov = settings.gfx.fov - 8 + sf * 20 + S.suit.boost * 5;
    } else if (m === 'cinematic') {
      const s = this.shot; s.t -= dt; a.copy(pl.rp); const d = s.pos.distanceTo(a); c.subVectors(a, s.pos).normalize(); const blocked = s.t < 90 && cast(s.pos, c, d - 1) !== null; if (s.t <= 0 || d > 28 + spd * 0.9 || (blocked && s.t < 6.5)) { this.pickShot(a, spd); this.snap = true; } if (s.kind === 1) s.pos.addScaledVector(p.vel, dt * 0.93); const lead = c.copy(a).addScaledVector(p.vel, 0.05); this.pos.copy(s.pos); LM.lookAt(this.pos, lead, UP); this.quat.slerp(Q.setFromRotationMatrix(LM), this.snap ? 1 : 1 - Math.exp(-dt * 7)); fov = clamp((2 * Math.atan(1.9 / Math.max(2, d)) * 180) / Math.PI * 1.7, 5, 62);
    } else if (m === 'inspect') { G.workshop.camera(this.snap ? 9 : dt, this.cam); this.pos.copy(this.cam.position); this.quat.copy(this.cam.quaternion); fov = lerp(38, 62, smooth(0.1, 0.9, G.workshop.explode) * smooth(1.2, 2.6, G.workshop.orbit.dist)); }
    else if (m === 'suitup') { first = G.suitup.camera(this.pos, this.quat, head); fov = first ? settings.gfx.fov : 44; }
    else { const f = this.free, on_ = !S.menu || S.menu === 'photo'; if (on_) { if (mouse.locked || mouse.buttons) { f.yaw = wrap(f.yaw - mouse.dx * 0.0018 * (f.fov / 60)); f.pitch = clamp(f.pitch - mouse.dy * 0.0018 * (f.fov / 60), -1.55, 1.55); } f.speed = clamp(f.speed * Math.exp(-mouse.wheel * 0.001), 0.4, 160); } this.quat.setFromEuler(E.set(f.pitch, f.yaw, f.roll)); a.set(axis('left', 'right'), axis('down', 'up'), axis('forward', 'back')); if (on_ && a.lengthSq()) { a.multiplyScalar(f.speed * dt * (down('boost') ? 4 : 1)); c.set(a.x, 0, a.z).applyQuaternion(this.quat); c.y += a.y; const L = c.length(), h = cast(f.pos, b.copy(c).normalize(), L + 0.3); if (h) c.multiplyScalar(Math.max(0, (h.dist - 0.3) / L)); f.pos.add(c); } this.pos.copy(f.pos); fov = f.fov; }

    const sus = G.suit; if (sus) { const hide = first && this.blend > 0.6 && S.phase !== 'foot'; for (const k of sus.comps) if (k.meta.group === 'head') k.hidden = hide; PU.uHead.value = first && this.blend > 0.6 ? 1.655 : 9; if (S.workshop && S.phase !== 'foot') PU.uHead.value = 9; PU.uUnder.value = S.phase === 'suited' && !S.workshop ? 1 : 0; }
    this.fov = this.snap ? fov : damp(this.fov, fov, 5, dt); a.copy(this.pos); Q.copy(this.quat); let fv = this.fov;
    if (this.blend < 1) { this.blend = Math.min(1, this.blend + dt / 0.75); const k = this.blend * this.blend * (3 - 2 * this.blend); a.lerpVectors(this.from.pos, this.pos, k); Q.slerpQuaternions(this.from.quat, this.quat, k); fv = lerp(this.from.fov, this.fov, k); }
    // shake: impacts, engine load, buffet at speed, footfalls in heavy armour
    this.trauma = Math.max(0, this.trauma - dt * 1.5); this.buffet = damp(this.buffet, S.suit.flying && (m === 'first' || m === 'third' || m === 'shoulder') ? clamp(S.suit.draw / 9e6) * 0.05 + smooth(80, 330, spd) * 0.09 + smooth(0.9, 1, pl.mach) * smooth(1.12, 1.02, pl.mach) * 0.35 : 0, 5, dt); const amp = (this.trauma ** 2 + this.buffet ** 1.2) * settings.gfx.shake, t = (this.seed += dt * 27); if (amp > 0.0004) { a.x += amp * 0.09 * (Math.sin(t * 1.13) + Math.sin(t * 2.71)); a.y += amp * 0.09 * (Math.sin(t * 1.37 + 2) + Math.sin(t * 3.1)); Q.multiply(new Quaternion().setFromEuler(E.set(amp * 0.022 * Math.sin(t * 1.7), amp * 0.022 * Math.sin(t * 1.9 + 1), amp * 0.035 * Math.sin(t * 1.43 + 4)))); }
    const cam = this.cam; cam.position.copy(a); cam.quaternion.copy(Q); cam.fov = fv; cam.near = m === 'inspect' ? clamp(G.workshop.orbit.dist * 0.12, 0.004, 0.1) : first ? 0.045 : 0.08; cam.updateMatrixWorld(); pl.view.copy(Q);
    const pipe = G.pipe; pipe.suitMove.subVectors(pl.rp, this.rpLast).applyQuaternion(b4.copy(Q).invert()); if (pipe.suitMove.lengthSq() > 100) pipe.suitMove.set(0, 0, 0); this.rpLast.copy(pl.rp); if (this.snap) pipe.cut(); this.snap = false; pipe.nearCut = first ? 1.1 : m === 'third' || m === 'shoulder' ? this.dist + 1.3 : m === 'cinematic' ? this.pos.distanceTo(pl.rp) + 1.3 : 0.02; pipe.blurAmount = m === 'inspect' || m === 'suitup' || m === 'photo' ? 0 : smooth(12, 120, spd) * 0.85;
    pipe.expo = m === 'photo' ? 2 ** this.photo.exposure : 1; if (m === 'photo') { pipe.focus = this.photo.auto ? this.autofocus() : this.photo.focus; pipe.aperture = this.photo.aperture; } else if (m === 'cinematic') { pipe.focus = this.pos.distanceTo(pl.rp); pipe.aperture = 0.0025; } else if (m === 'inspect') { pipe.focus = Math.max(0.05, G.workshop.orbit.dist * 0.94); pipe.aperture = 0.0022 * Math.min(1, G.workshop.orbit.dist); } else if (m === 'suitup' && !first) { pipe.focus = this.pos.distanceTo(b.copy(G.suit.root.position).setY(G.suit.root.position.y + 1.1)); pipe.aperture = 0.006; } else pipe.aperture = 0;
  }
  private rpLast = new Vector3(); private af = 5;
  private autofocus() { fwd.set(0, 0, -1).applyQuaternion(this.quat); const h = cast(this.pos, fwd, 400), s = G.suit.pick(new THREE.Ray(this.pos, fwd)); this.af = damp(this.af, Math.min(h?.dist ?? 400, s?.dist ?? 400), 6, 1 / 60); return this.af; }
  private pickShot(t: Vector3, spd: number) {
    const s = this.shot, v = b.copy(S.player.vel); s.kind = spd > 25 && Math.random() < 0.55 ? 1 : 0; for (let i = 0; i < 14; i++) { const an = Math.random() * 6.283, r = s.kind ? 5 + Math.random() * 7 : 7 + Math.random() * 12 + spd * 0.35; s.pos.copy(t).addScaledVector(v, s.kind ? 0 : 0.45 + Math.random() * 0.4); s.pos.x += Math.cos(an) * r; s.pos.z += Math.sin(an) * r; s.pos.y += -1 + Math.random() * r * 0.5; const g = S.zone === 'city' ? G.city.roofHeight(s.pos.x, s.pos.z) + 1.2 : -1e3; if (s.pos.y < g) s.pos.y = g; a.subVectors(t, s.pos); const d = a.length(); if (!cast(s.pos, a.normalize(), d - 1)) break; } s.t = 5 + Math.random() * 4;
  }
}
void COM;
