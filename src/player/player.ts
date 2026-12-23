// The pilot's body, walking and flying. One rigid body throughout: on foot it rides a sprung capsule, in the air six engines push at their real positions.
import * as THREE from 'three';
import { Quaternion, Vector3 } from 'three';
import { S, WORLD, emit, on, type FlightMode, type NozzleId } from '../core/state.ts';
import { RAPIER, STEP, G_PLAYER, cast, world } from '../core/physics.ts';
import { clamp, damp, lerp, smooth, wrap } from '../core/math.ts';
import { settings } from '../core/settings.ts';
import { axis, down, mouse, pad, pressed } from '../core/input.ts';
import { G } from '../core/game.ts';
import { NIDS, NOZZLE } from '../armor/systems.ts';
import { Poser, poseIn } from '../armor/pose.ts';
import { gait } from '../armor/gait.ts';
import { Rig, type Suit } from '../armor/suit.ts';
import { allocate, clampCone, type Engine } from './solver.ts';
import { cancel, progressNav, steer } from './nav.ts';

export const COM = 1.08; // height of the body origin above the soles
const UP = new Vector3(0, 1, 0), W8: Record<NozzleId, number> = { palmL: 0.16, palmR: 0.16, bootL: 1, bootR: 1, backL: 0.22, backR: 0.22 }, CONE: Record<NozzleId, number> = { palmL: 0.55, palmR: 0.55, bootL: 0.5, bootR: 0.5, backL: 0.6, backR: 0.6 };
const a = new Vector3(), b = new Vector3(), c = new Vector3(), d = new Vector3(), F = new Vector3(), T = new Vector3(), OF = new Vector3(), OT = new Vector3(), Fd = new Vector3(), FL = new Vector3(), look = new Vector3(), flat = new Vector3(), left = new Vector3(), vT = new Vector3(), yb = new Vector3(), q0 = new Quaternion(), q1 = new Quaternion(), q2 = new Quaternion(), qi = new Quaternion(), m4 = new THREE.Matrix4();
export const MODES: FlightMode[] = ['hover', 'assisted', 'highspeed', 'manual'];

export class Player {
  body: RAPIER.RigidBody; pose = poseIn(); pilotPose = poseIn(); poser: Poser; pilotPoser: Poser; pilotRig: Rig;
  view = new Quaternion(); // where the pilot looks, world
  engines: (Engine & { id: NozzleId; sm: Vector3; pd: Vector3 })[];
  cruise = 90; bodyYaw = Math.PI; frozen = false; crouch = 0; contact = 0; // contact: seconds since last touching ground
  rp = new Vector3(); rq = new Quaternion(); // interpolated render transform (body origin)
  aCmd = new Vector3(); airspeed = 0; mach = 0; prone = 0; brake = 0; roll = 0; drop = 0; landT = 9; fallT = 0; recovered = 0;
  private walk: RAPIER.Collider; private fly: RAPIER.Collider; private acc = 0; private p0 = new Vector3(); private p1 = new Vector3(); private r0 = new Quaternion(); private r1 = new Quaternion(); private hold: Vector3 | null = null; private jumpT = 0; private vtoTop = 0; private accS = new Vector3(); private comOff = new Vector3(); private lastStep = 0; private phase = 0; private suit: Suit; private spaceT = 0; private wet = false; private footH: [number, number] = [0, 0]; private vDrop = 0;
  constructor(suit: Suit, joints: any) {
    this.suit = suit; this.pilotRig = new Rig(joints); this.poser = new Poser(suit.rig); this.pilotPoser = new Poser(this.pilotRig);
    const s = S.player.pos; this.body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(s.x, s.y + COM, s.z).setCanSleep(false).setCcdEnabled(true).setLinearDamping(0).setAngularDamping(0));
    const cap = (hh: number, r: number, y: number) => world.createCollider(RAPIER.ColliderDesc.capsule(hh, r).setTranslation(0, y, 0).setDensity(0).setFriction(0.25).setRestitution(0.08).setCollisionGroups(G_PLAYER), this.body);
    this.walk = cap(0.36, 0.3, 0.19); this.fly = cap(0.72, 0.31, -0.02); this.fly.setEnabled(false); this.setMass(82);
    this.engines = NIDS.map((id) => ({ id, r: new Vector3(), dir: NOZZLE[id].dir.clone(), max: 0, w: W8[id], cone: CONE[id], f: new Vector3(), sm: new Vector3(), pd: new Vector3(0, -1, 0) }));
    this.p1.set(s.x, s.y + COM, s.z); this.p0.copy(this.p1); on('mode', () => { this.hold = null; this.trim = 0; });
  }
  private setMass(m: number) { const k = m / 195; this.body.setAdditionalMassProperties(m, { x: 0, y: 0, z: 0 }, { x: 67 * k, y: 12 * k, z: 71 * k }, { x: 0, y: 0, z: 0, w: 1 }, true); }
  /** Puts the body somewhere at rest (lift, teleport by the test rig, leaving the suit). */
  place(p: Vector3, yaw = this.bodyYaw) { this.body.setTranslation({ x: p.x, y: p.y + COM, z: p.z }, true); this.body.setLinvel({ x: 0, y: 0, z: 0 }, true); this.body.setAngvel({ x: 0, y: 0, z: 0 }, true); this.bodyYaw = yaw; q0.setFromAxisAngle(UP, yaw); this.body.setRotation(q0, true); this.p0.set(p.x, p.y + COM, p.z); this.p1.copy(this.p0); this.r0.copy(q0); this.r1.copy(q0); S.player.pos.copy(p); S.player.vel.set(0, 0, 0); this.hold = null; }

  get mode() { return S.suit.mode; }
  setMode(m: FlightMode) {
    const s = S.suit; if (s.mode === m) return; if (m !== 'autopilot' && s.mode === 'autopilot') cancel(); const was = s.flying; s.mode = m; s.flying = m !== 'grounded'; this.walk.setEnabled(!s.flying); this.fly.setEnabled(s.flying); if (m === 'highspeed') this.cruise = Math.max(90, S.player.speed); if (m === 'vto') this.vtoTop = S.player.pos.y + 60;
    if (s.flying && !was) { this.jumpT = 0.5; emit('sound', { name: 'thrusterStart', pos: S.player.pos.clone() }); const v = this.body.linvel(); if (S.player.onGround) this.body.setLinvel({ x: v.x, y: Math.max(v.y, 1.2), z: v.z }, true); S.player.onGround = false; } if (!s.flying && was) emit('sound', { name: 'thrusterStop', pos: S.player.pos.clone() }); emit('mode', m); if (m === 'hover' && !was) this.hold = S.player.pos.clone().setY(S.player.pos.y + 1.4); emit('ui');
  }
  /** Why the suit cannot fly right now, or null. */
  noFly(): string | null {
    if (S.phase !== 'suited') return 'You are not wearing the armour.'; if (S.suit.energy <= 0) return 'The core is empty.'; const n = S.suit.nozzles; if (!n.bootL.installed && !n.bootR.installed) return 'Both boot thrusters are offline.'; if (n.bootL.max + n.bootR.max + n.palmL.max + n.palmR.max < S.suit.mass * 9.81 * 1.15) return 'Available thrust is below take-off weight.'; return null;
  }
  takeoff(m: FlightMode = 'hover') { const why = this.noFly(); if (why) return why; this.setMode(m); return null; }

  // ------------------------------------------------------------------ per frame
  update(dt: number) {
    const s = S.player, inp = !S.menu || S.menu === 'chat' ? 1 : 0, ctl = inp && !this.frozen && !S.workshop && (S.camMode !== 'free' && S.camMode !== 'photo');
    if (ctl || (inp && this.frozen)) { const k = 0.0021 * settings.input.sensitivity * (S.vision === 'scan' ? 0.7 : 1); s.yaw = wrap(s.yaw - mouse.dx * k); s.pitch = clamp(s.pitch - mouse.dy * k * (settings.input.invertY ? -1 : 1), -1.5, 1.5); }
    const live = S.phase === 'suited'; const m = live ? S.suit.mass : 82; if (Math.abs(m - this.massT) > 0.05) { this.setMass(m); this.massT = m; }
    this.sync(ctl ? 1 : 0); if (!this.frozen) { this.acc = Math.min(this.acc + dt, 0.06); while (this.acc >= STEP) { this.acc -= STEP; this.p0.copy(this.p1); this.r0.copy(this.r1); this.step(ctl ? 1 : 0); } } else { this.p0.copy(this.p1); this.r0.copy(this.r1); world.step(); }
    const k = this.acc / STEP; this.rp.lerpVectors(this.p0, this.p1, k); this.rq.slerpQuaternions(this.r0, this.r1, k);
    this.animate(dt); progressNav(); if (S.suit.flying) { S.stats.flightTime += dt; S.stats.distance += s.speed * dt; S.stats.topSpeed = Math.max(S.stats.topSpeed, s.speed); S.stats.maxAltitude = Math.max(S.stats.maxAltitude, s.altitude); }
  }
  private trim = 0; private stuckT = 0; private massT = 82; private mx = 0; private mz = 0; private my = 0; private bst = 0;
  private sync(ctl: number) {
    this.mx = ctl ? clamp(axis('left', 'right') + pad.x, -1, 1) : 0; this.mz = ctl ? clamp(axis('back', 'forward') - pad.y, -1, 1) : 0; this.my = ctl ? clamp((down('up') || pressed('up') ? 1 : 0) - (down('down') ? 1 : 0) + (pad.up - pad.down), -1, 1) : 0; this.bst = ctl && down('boost') ? 1 : 0; this.roll = ctl ? axis('rollLeft', 'rollRight') : 0;
    const y = S.player.yaw, p = S.player.pitch; look.set(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)); flat.set(Math.sin(y), 0, Math.cos(y)); left.set(Math.cos(y), 0, -Math.sin(y));
  }

  // ------------------------------------------------------------------ 120 Hz
  private step(ctl: number) {
    const s = S.player, bd = this.body, t = bd.translation(), v0 = bd.linvel(), M = this.massT; s.vel.set(v0.x, v0.y, v0.z); q0.copy(bd.rotation() as Quaternion); qi.copy(q0).invert(); bd.resetForces(false); bd.resetTorques(false); F.set(0, 0, 0); this.jumpT = Math.max(0, this.jumpT - STEP); this.landT += STEP;
    this.surface(t); this.air(M); if (S.suit.flying) this.flight(M, ctl); else this.ground(M);
    F.add(Fd); if (s.inWater) this.buoyancy(M, t.y); bd.addForce(F, true); if (S.suit.flying) bd.addTorque(T.applyQuaternion(q0), true);
    const ex = v0.x + (F.x / M) * STEP, ey = v0.y + (F.y / M - 9.81) * STEP, ez = v0.z + (F.z / M) * STEP; world.step();
    const v1 = bd.linvel(), hit = Math.hypot(v1.x - ex, v1.y - ey, v1.z - ez); if (hit > 3.2 && this.contact > 0.03) { a.set(ex - v1.x, ey - v1.y, ez - v1.z).normalize(); b.set(t.x, t.y, t.z).addScaledVector(a, 0.5); emit('impact', { speed: hit, pos: b.clone(), what: cast(new Vector3(t.x, t.y, t.z), a, 2)?.tag ?? 'concrete' }); }
    if (hit > 0.4) this.contact = 0; else this.contact += STEP;
    a.set((v1.x - v0.x) / STEP, (v1.y - v0.y) / STEP, (v1.z - v0.z) / STEP); this.accS.lerp(a, 0.12); s.acc.copy(this.accS); S.suit.gForce = Math.hypot(this.accS.x, this.accS.y + 9.81, this.accS.z) / 9.81; s.vel.set(v1.x, v1.y, v1.z); s.speed = s.vel.length();
    const p = bd.translation(), r = bd.rotation(); this.p1.set(p.x, p.y, p.z); this.r1.set(r.x, r.y, r.z, r.w); s.quat.copy(this.r1); s.pos.set(p.x, p.y - COM, p.z); s.altitude = s.pos.y; const w = bd.angvel(); s.angVel.set(w.x, w.y, w.z);
    if (p.y < -140) this.place(new Vector3(2, WORLD.labFloor + 0.1, 6)); // never lose the pilot through the world
  }
  private gy: number | null = null; private gtag = 'concrete'; private gNow = 0;
  /** Ground below, from colliders when near and from the city's height data when far. */
  private surface(t: { x: number; y: number; z: number }) {
    const s = S.player; a.set(t.x, t.y, t.z); d.set(0, -1, 0); let h = cast(a, d, 70); if (!h && !S.suit.flying) for (const [x, z] of [[0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2]]) { b.set(t.x + x, t.y, t.z + z); h = cast(b, d, COM + 0.5); if (h) break; }
    const y = h ? t.y - h.dist : G.city && t.y > 0 ? Math.min(t.y - COM, G.city.roofHeight(t.x, t.z)) : null; this.gNow = y ?? -1e3; this.gy = h ? y : null; this.gtag = h?.tag ?? 'concrete'; s.agl = Math.max(0, t.y - COM - (y ?? t.y - COM));
    const wl = WORLD.water, over = t.y > -20 && G.city ? G.city.isWater(t.x, t.z) : false; s.inWater = over && t.y - COM < wl - 0.15; if (over && (y ?? -99) < wl) s.agl = Math.max(0, t.y - COM - wl);
    if (s.inWater !== this.wet) { this.wet = s.inWater; if (this.wet && Math.abs(s.vel.y) + s.speed * 0.3 > 1.5) emit('sound', { name: 'splash', pos: new Vector3(t.x, wl, t.z), gain: clamp(s.speed / 18, 0.3, 1) }); }
  }
  private buoyancy(M: number, y: number) { const k = clamp((WORLD.water - (y - COM)) / 1.9), v = S.player.vel; F.y += M * 9.81 * 1.12 * k; F.addScaledVector(v, -M * (0.9 + 0.35 * v.length()) * k); }
  private air(M: number) {
    const s = S.player, w = S.env.wind, tt = S.t, open = s.pos.y > -4, gust = open ? 1 + 0.35 * Math.sin(tt * 0.7) + 0.25 * Math.sin(tt * 1.9 + s.pos.x * 0.02) + 0.2 * Math.sin(tt * 4.3 + s.pos.z * 0.03) : 0, hk = open ? Math.min(3, 0.35 + Math.max(0, s.altitude) / 260) : 0; a.copy(s.vel).addScaledVector(w, -gust * hk); const v = a.length(); this.airspeed = v; const alt = Math.max(0, s.altitude); this.mach = v / (340 - alt * 0.004); if (v < 0.05) { Fd.set(0, 0, 0); return; }
    yb.copy(UP).applyQuaternion(q0); const cy = a.dot(yb) / v, k = cy * cy, spread = this.pose.fall * 0.5, CdA = lerp(0.95 + spread, cy > 0 ? 0.13 : 0.24, k) + S.suit.flaps * 0.7, wave = 1 + 1.5 * smooth(0.86, 1.04, this.mach) - 0.55 * smooth(1.15, 2, this.mach); Fd.copy(a).multiplyScalar(-0.5 * 1.225 * Math.exp(-alt / 8500) * CdA * wave * v); if (!S.suit.flying && s.onGround) Fd.multiplyScalar(0.3); void M;
  }

  private ground(M: number) {
    const s = S.player, bd = this.body, suited = S.phase === 'suited', v = s.vel, t = bd.translation(); T.set(0, 0, 0); this.crouch = damp(this.crouch, this.my < -0.3 ? 0.34 : 0, 9, STEP); const h = COM - this.crouch * 0.6, dist = this.gy === null ? 99 : t.y - this.gy, can = this.jumpT <= 0 && dist < h + (s.onGround ? 0.42 : 0.03) && v.y < 3.5;
    if (can && !s.onGround) { const sp = Math.max(0, -v.y); s.onGround = true; this.landT = 0; this.drop = Math.max(this.drop, clamp(sp * 0.045, 0, 0.42)); this.vDrop = sp; if (sp > 2.2) emit('landed', { speed: sp }); if (sp > 13) emit('impact', { speed: sp, pos: new Vector3(t.x, t.y - COM, t.z), what: this.gtag }); if (suited && S.stats) S.stats.landings++; } if (!can && this.jumpT <= 0) s.onGround = false; if (this.jumpT > 0) s.onGround = false;
    const want = Math.hypot(this.mx, this.mz), top = (suited ? (this.bst ? 8.2 : 1.8) : this.bst ? 5.4 : 1.6) * (this.crouch > 0.1 ? 0.5 : 1); vT.set(0, 0, 0).addScaledVector(flat, this.mz).addScaledVector(left, -this.mx); if (want > 1) vT.normalize(); vT.multiplyScalar(top);
    if (s.onGround) { const f = clamp(260 * (h - dist) - 30 * v.y, -60, 200); F.y = M * (f + 9.81); a.subVectors(vT, v).setY(0).multiplyScalar(11).clampLength(0, suited ? 22 : 26); F.addScaledVector(a, M); if (this.my > 0.5 && this.landT > 0.12) { this.jumpT = 0.22; s.onGround = false; const j = suited ? 6.6 : 3.9; bd.setLinvel({ x: v.x, y: j, z: v.z }, true); F.set(0, 0, 0); emit('footstep', { suited, pos: s.pos.clone(), surface: this.gtag }); } }
    else { a.subVectors(vT, v).setY(0).multiplyScalar(2.2).clampLength(0, 5); F.addScaledVector(a, M); this.fallT += STEP; } if (s.onGround) this.fallT = 0;
    const third = S.camMode !== 'first'; let ty = this.bodyYaw; if (third) { if (want > 0.1) ty = Math.atan2(vT.x, vT.z); } else ty = s.yaw; const dy = wrap(ty - this.bodyYaw); this.bodyYaw = wrap(this.bodyYaw + dy * (1 - Math.exp(-STEP * (third ? 8 : 16)))); q1.setFromAxisAngle(UP, this.bodyYaw); q2.copy(q0).slerp(q1, 1 - Math.exp(-STEP * 11)); bd.setRotation(q2, true); bd.setAngvel({ x: 0, y: 0, z: 0 }, true);
    const sp = Math.hypot(v.x, v.z); if (s.onGround && sp > 0.15) { const p0 = this.phase; this.phase = (this.phase + STEP / gait(sp, Math.abs(v.x * Math.cos(this.bodyYaw) - v.z * Math.sin(this.bodyYaw)) / sp).T) % 1; if (Math.floor(p0 * 2) !== Math.floor(this.phase * 2) || this.phase < p0) emit('footstep', { suited, pos: s.pos.clone(), surface: s.inWater ? 'water' : this.gtag }); } s.stepPhase = this.phase;
    for (const e of this.engines) { e.f.multiplyScalar(0.9); e.sm.multiplyScalar(0.93); S.suit.nozzles[e.id].thrust = e.sm.length(); } this.aCmd.multiplyScalar(0.9); this.prone = damp(this.prone, 0, 6, STEP); S.suit.stabilizerTorque = 0;
    if (suited && this.my > 0.5 && !s.onGround) { this.spaceT += STEP; if (this.spaceT > 0.32 && !this.noFly()) { this.spaceT = 0; this.setMode('hover'); } } else this.spaceT = 0; // keep holding jump to lift off
  }

  private flight(M: number, ctl: number) {
    const s = S.player, su = S.suit, v = s.vel, R = settings.flight.responsiveness, stab = settings.flight.stabilization, sp = v.length(), bo = this.bst, pw = su.power; let kv = 2.2, am = 9, prone = 0, tilt = 0.6, comp = true, thrust = true; vT.set(0, 0, 0); su.boost = damp(su.boost, bo, 6, STEP);
    const lat = Math.hypot(this.mx, this.mz) > 0.05, vert = Math.abs(this.my) > 0.05;
    switch (su.mode) {
      case 'hover': { vT.addScaledVector(flat, this.mz).addScaledVector(left, -this.mx).multiplyScalar((bo ? 16 : 6.5) * Math.sqrt(pw)); vT.y = this.my * (bo ? 11 : 5); if (!lat && !vert && sp < 2.5) { if (!this.hold) this.hold = s.pos.clone(); a.subVectors(this.hold, s.pos); if (a.length() > 6) this.hold = null; vT.addScaledVector(a, 1.4).clampLength(0, 3); } else this.hold = null; kv = 2.4; am = v.y < -9 ? 27 : 10; /* arriving from a fall */ tilt = 0.5; break; }
      case 'assisted': { const top = (bo ? 175 : 72) * pw; vT.addScaledVector(look, this.mz > 0 ? this.mz * top : 0).addScaledVector(flat, this.mz < 0 ? this.mz * 26 : 0).addScaledVector(left, -this.mx * 34); if (vert) vT.y += this.my * 34; kv = 1.15; am = (bo ? 27 : 15) * Math.max(0.6, pw); prone = smooth(24, 78, sp) * 0.86; tilt = 0.75; break; }
      case 'highspeed': { this.cruise = clamp(this.cruise + (this.mz * 65 + (bo ? 70 : 0) - (this.my < 0 ? 90 : 0)) * STEP, 40, (bo ? 345 : 250) * Math.max(0.6, pw)); vT.copy(look).multiplyScalar(this.cruise).addScaledVector(left, -this.mx * 28); if (this.my > 0) vT.y += 30; kv = 1.25; am = (bo ? 46 : 32) * Math.max(0.7, pw); prone = smooth(18, 60, sp); tilt = 0.9; break; }
      case 'manual': { comp = false; prone = smooth(26, 80, sp) * 0.9; tilt = 1.2; break; }
      case 'vto': { vT.addScaledVector(flat, this.mz * 5).addScaledVector(left, -this.mx * 5); vT.y = bo ? 46 : 22; am = 16; if (s.pos.y > this.vtoTop) { this.setMode('hover'); emit('say', 'Climb complete. Holding.'); } tilt = 0.35; break; }
      case 'descent': { vT.addScaledVector(flat, this.mz * 7).addScaledVector(left, -this.mx * 7); vT.y = -clamp(s.agl * 0.5, 0.65, 24) + (this.my > 0 ? 4 : 0); am = 14; kv = 1.9; tilt = 0.45; if (this.my > 0.6) this.setMode('hover'); break; }
      case 'emergency': { vT.y = -clamp(Math.sqrt(2 * 7.5 * Math.max(0, s.agl - 1.5)) + 0.6, 0.6, 42); am = 24; kv = 2.6; tilt = 0.6; break; }
      case 'autopilot': { const o = steer(vT, bo); if (!o) { if (su.mode === 'autopilot') this.setMode('hover'); break; } if (ctl && (lat || vert)) { emit('say', 'Manual input. Autopilot released.'); this.setMode('assisted'); } kv = 1.5; am = 17; prone = smooth(24, 80, sp) * 0.85 * (S.nav.landing ? 0 : 1) * (1 - smooth(0.3, 0.7, -v.y / Math.max(1, sp))); tilt = 0.6; break; }
      case 'freefall': { thrust = false; comp = false; break; }
    }
    if (su.holdAltitude !== null && (su.mode === 'assisted' || su.mode === 'hover' || su.mode === 'highspeed')) { if (vert) su.holdAltitude = null; else vT.y = clamp((su.holdAltitude - s.altitude) * 0.9, -30, 30); }
    // ---- wanted acceleration
    if (comp) { a.subVectors(vT, v).multiplyScalar(kv * lerp(0.7, 1.3, clamp(R / 2))); const lim = am * lerp(0.6, 1.4, clamp(R / 2)); if (su.mode === 'highspeed') { b.copy(v).multiplyScalar(1 / Math.max(1, sp)); const al = a.dot(b); a.addScaledVector(b, -al).clampLength(0, lim).addScaledVector(b, clamp(al, -30, lim * 0.8)); } else { const y = clamp(a.y, -Math.max(lim, 9.6), lim * 1.1); a.setY(0).clampLength(0, lim); a.y = y; } const ey = vT.y - v.y; this.trim = Math.abs(ey) < 5 ? clamp(this.trim + ey * STEP * 0.8, -3, 3) : this.trim * 0.99; a.y += this.trim; } // the trim removes the steady sink that wind and engine lag leave
    else if (thrust) { a.set(0, 0, 0).addScaledVector(look, this.mz > 0 ? this.mz * (bo ? 46 : 28) * pw : this.mz * 18).addScaledVector(left, -this.mx * 14); a.y += this.my * 18; if (!su.stabilize) a.y -= 9.81; }
    this.aCmd.lerp(a, 1 - Math.exp(-STEP * 7 * lerp(0.6, 1.5, clamp(R / 2)))); this.brake = damp(this.brake, clamp((-this.aCmd.dot(v) / Math.max(1, sp)) / 14) * smooth(6, 24, sp), 6, STEP); su.flaps = damp(su.flaps, clamp(this.brake + (su.mode === 'freefall' ? 0.35 : 0) + Math.abs(this.roll) * 0.4), 9, STEP);
    F.set(0, 0, 0); if (thrust) { F.copy(this.aCmd); F.y += 9.81; F.multiplyScalar(M); if (comp) F.sub(Fd); }
    // a prone body with flaps out is a lifting surface: what the air can carry sideways to the flow, the engines need not
    FL.set(0, 0, 0); if (thrust && sp > 20 && this.prone > 0.05) { b.copy(v).multiplyScalar(1 / sp); FL.copy(F).addScaledVector(b, -F.dot(b)).clampLength(0, Math.min(0.36 * Math.exp(-Math.max(0, s.altitude) / 8500) * sp * sp * this.prone, 6 * M * 9.81)); F.sub(FL); }
    // ---- attitude: head into the thrust when slow, into the airflow when fast
    this.prone = damp(this.prone, prone, 3, STEP); const pr = this.prone; yb.copy(F); if (yb.lengthSq() < 1) yb.copy(UP); yb.normalize(); { const cc = yb.y, lim = Math.cos(tilt); if (cc < lim) { const hz = Math.hypot(yb.x, yb.z) || 1, si = Math.sin(tilt); yb.set((yb.x / hz) * si, lim, (yb.z / hz) * si); } }
    if (sp > 1) { b.copy(v).multiplyScalar(1 / sp); if (b.y < -0.2 && pr > 0) b.y *= 1; c.copy(b).addScaledVector(yb, 0.22).normalize(); yb.lerp(c, pr).normalize(); } if (yb.y < -0.985) yb.x += 0.2;
    if (su.mode === 'freefall') { yb.copy(this.my !== 0 || this.mz > 0.1 ? look : flat).multiplyScalar(1); if (this.mz <= 0.1) yb.set(flat.x * 0.98, -0.12, flat.z * 0.98); yb.normalize(); this.pose.fall = damp(this.pose.fall, this.mz > 0.1 ? 0.1 : 1, 4, STEP); } else this.pose.fall = damp(this.pose.fall, 0, 6, STEP);
    this.bodyYaw = wrap(this.bodyYaw + wrap(s.yaw - this.bodyYaw) * (1 - Math.exp(-STEP * 6))); q1.setFromAxisAngle(UP, this.bodyYaw); q2.setFromUnitVectors(UP, yb).multiply(q1); if (this.roll) { q1.setFromAxisAngle(b.set(0, 1, 0), this.roll * -0.9 * (0.3 + pr)); q2.multiply(q1); }
    const w = s.angVel; let wn = 6.2 * lerp(0.7, 1.25, clamp(R / 2)) * lerp(0.55, 1.15, clamp(stab / 1.5)); if (su.mode === 'manual' && !su.stabilize) wn = 0; if (su.mode === 'freefall') wn = 2.6 * clamp(this.airspeed / 30);
    T.set(0, 0, 0); if (wn > 0) { q2.multiply(q1.copy(q0).invert()); if (q2.w < 0) q2.set(-q2.x, -q2.y, -q2.z, -q2.w); const an = 2 * Math.acos(clamp(q2.w, -1, 1)), si = Math.sqrt(Math.max(1e-9, 1 - q2.w * q2.w)); T.set(q2.x, q2.y, q2.z).multiplyScalar((an / si) * wn * wn).addScaledVector(w, -2 * 0.9 * wn); } else { T.copy(left).multiplyScalar(-mouse.dy * 0.35).addScaledVector(yb.copy(UP).applyQuaternion(q0), -mouse.dx * 0.35 - this.roll * 6).addScaledVector(w, -1.1); }
    T.applyQuaternion(qi); const k = M / 195; T.x *= 67 * k; T.y *= 12 * k; T.z *= 71 * k; T.clampLength(0, 1500);
    // ---- engines
    const lim = (S.suit.energy > 0 ? 240 : 40) + Math.min(320, 0.03 * this.airspeed * this.airspeed), Fb = b.copy(F).applyQuaternion(qi), Tb = c.copy(T); let any = false; for (const e of this.engines) { const n = su.nozzles[e.id]; e.max = thrust ? n.max * Math.min(1.25, Math.max(0.4, pw * (1 + 0.15 * su.boost))) : 0; if (e.max > 1) any = true; }
    if (any && thrust) { allocate(this.engines, Fb, Tb, true, OF, OT); for (const e of this.engines) if (e.f.lengthSq() > 400) e.pd.lerp(d.copy(e.f).normalize().negate(), 0.12).normalize();
      for (let n = 0; n < 7; n++) { allocate(this.engines, Fb, Tb, false, OF, OT); if (a.subVectors(Tb, OT).length() < lim * 0.9) break; Fb.multiplyScalar(0.84); } } // at the limit of the engines, attitude comes before thrust
    else for (const e of this.engines) e.f.set(0, 0, 0);
    F.set(0, 0, 0); OT.set(0, 0, 0); const lag = 1 - Math.exp(-STEP / 0.055); for (const e of this.engines) { e.sm.lerp(e.f, lag); if (e.sm.lengthSq() < 4) e.sm.set(0, 0, 0); F.add(e.sm); OT.add(d.crossVectors(e.r, e.sm)); su.nozzles[e.id].thrust = e.sm.length(); }
    // reaction wheels and flaps close what the engines cannot, within their own limit
    a.subVectors(Tb, OT).clampLength(0, lim); su.stabilizerTorque = a.length(); T.copy(OT).add(a); F.applyQuaternion(q0).add(FL);
    // ---- touchdown
    const slow = Math.abs(v.y) < 6 && Math.hypot(v.x, v.z) < 7, upY = yb.copy(UP).applyQuaternion(q0).y; if (this.jumpT <= 0 && s.agl < 0.16 && slow && upY > 0.8 && this.my <= 0.05 && !s.inWater && su.mode !== 'vto' && su.mode !== 'highspeed' && v.y < 0.4 && vT.y < -0.05) { const sk = Math.max(0, -v.y); s.onGround = false; this.setMode('grounded'); this.jumpT = 0; cancel(); this.vDrop = sk; emit('landed', { speed: sk }); this.drop = clamp(0.12 + sk * 0.06, 0, 0.4); this.landT = 0; S.stats.landings++; s.onGround = true; }
    this.stuckT = su.mode === 'highspeed' && sp < 6 && this.contact < 0.2 ? this.stuckT + STEP : 0; if (this.stuckT > 0.5) { emit('say', 'Obstacle. Holding here.'); this.setMode('hover'); }
    // ---- automatic recovery from a fall
    if (su.mode === 'freefall' && su.stabilize && v.y < -15 && s.agl < (v.y * v.y) / (2 * 19) + 26) { emit('say', 'Terrain. Recovering.'); this.recovered++; this.setMode('hover'); }
    if (S.suit.energy <= 0 && su.mode !== 'freefall') { this.setMode('freefall'); }
  }

  // ------------------------------------------------------------------ body language
  private animate(dt: number) {
    const s = S.player, su = S.suit, suited = S.phase === 'suited', p = suited ? this.pose : this.pilotPose; q0.copy(this.rq); qi.copy(q0).invert(); a.copy(s.vel).applyQuaternion(qi); const gr = s.onGround && !su.flying ? 1 : 0;
    this.drop = damp(this.drop, this.crouch, this.landT < 0.5 ? 5 : 9, dt); p.ground = damp(p.ground, gr || (!su.flying && this.fallT < 0.12) ? 1 : 0, gr ? 14 : 9, dt); p.phase = this.phase; p.vx = damp(p.vx, a.x, 12, dt); p.vz = damp(p.vz, a.z, 12, dt); p.drop = this.drop; p.suited = suited; p.t = S.t; p.prone = this.prone; p.fly = damp(p.fly, su.flying && su.mode !== 'freefall' ? 1 : 0, 7, dt); if (!su.flying) p.fall = damp(p.fall, this.fallT > 0.6 ? 0.55 : 0, 4, dt); p.brace = damp(p.brace, clamp(this.brake + (su.flying && s.agl < 5 && s.vel.y < -0.5 ? 0.6 : 0)), 6, dt); p.flaps = su.flaps; p.vanes = damp(p.vanes, su.flying ? clamp(0.25 + this.prone * 0.35 + this.brake * 0.6 + su.boost * 0.3) : 0, 4, dt);
    const ly = wrap(s.yaw - this.bodyYaw); p.lookYaw = damp(p.lookYaw, Math.abs(ly) < 1.9 ? clamp(ly, -1.2, 1.2) : 0, 9, dt); p.lookPitch = damp(p.lookPitch, s.pitch, 12, dt);
    for (const e of this.engines) if (e.id in p.dir) { p.dir[e.id as 'palmL'].copy(e.pd); if (e.id in p.lvl) p.lvl[e.id as 'palmL'] = damp(p.lvl[e.id as 'palmL'], clamp(e.sm.length() / 900), 10, dt); }
    if (p.ground > 0.5) this.feet(p, dt); if (this.frozen) return; // assembly and bench drive the figures themselves
    if (suited) { this.poser.update(p, dt); this.follow(); } else this.pilotPoser.update(p, dt);
    this.root(suited ? this.suit.root : G.pilot.group); this.root(this.pilotRig.root); G.pilot.group.position.set(0, 0, 0); G.pilot.group.quaternion.identity();
  }
  /** Suit and undersuit share every joint angle. */
  follow() { const s = this.suit.rig.j, t = this.pilotRig.j; for (const n in s) t[n].quaternion.copy(s[n].quaternion); t.pelvis.position.copy(s.pelvis.position); }
  private root(o: THREE.Object3D) { o.quaternion.copy(this.rq); o.position.set(0, -COM, 0).applyQuaternion(this.rq).add(this.rp); }
  private feet(p: typeof this.pose, dt: number) { for (const i of [0, 1] as const) { a.set((i ? -1 : 1) * 0.12, 0, 0.02).applyQuaternion(this.rq).add(this.rp); d.set(0, -1, 0); const h = cast(a, d, COM + 0.5), y = h ? clamp(a.y - h.dist - (this.rp.y - COM + this.drop * 0), -0.4, 0.4) : 0; this.footH[i] = damp(this.footH[i], y, 14, dt); p.footY[i] = this.footH[i]; } }
  /** Reads the real exit planes back from the posed armour; the solver uses them next step. */
  readNozzles() {
    if (S.phase !== 'suited') { for (const id of NIDS) this.nozzleWorld(id); return; } q0.copy(this.rq); qi.copy(q0).invert(); let m = 0; c.set(0, 0, 0); for (const k of this.suit.comps) if (k.attached) { a.copy(k.center).applyMatrix4(k.node.matrixWorld); c.addScaledVector(a, k.mass); m += k.mass; } c.multiplyScalar(1 / Math.max(1, m)).sub(this.rp).applyQuaternion(qi).multiplyScalar(m / (m + 82)); this.comOff.lerp(c, 0.1);
    for (const e of this.engines) { const n = this.nozzleWorld(e.id); e.r.copy(n.pos).sub(this.rp).applyQuaternion(qi).sub(this.comOff); e.dir.copy(n.dir).applyQuaternion(qi).normalize(); if (e.sm.lengthSq() > 25) { d.copy(e.sm).normalize().negate(); clampCone(d, e.dir, 0.38); n.dir.copy(d).applyQuaternion(q0); } }
  }
  private nozzleWorld(id: NozzleId) { const n = S.suit.nozzles[id], z = NOZZLE[id], o = this.suit.by[z.comp].node; m4.copy(o.matrixWorld); n.pos.copy(z.local).applyMatrix4(m4); n.dir.copy(z.dir).transformDirection(m4); return n; }
}
