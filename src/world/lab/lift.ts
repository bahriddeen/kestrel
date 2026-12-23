// Through-car lift between the hall (west doors) and the street kiosk (south doors). The cabin really travels its shaft.
import * as THREE from 'three';
import { Vector3 } from 'three';
import { M, P, Mesher, along, glow } from './kit.ts';
import type { Ctx } from './ctx.ts';
import { addBox, type RAPIER } from '../../core/physics.ts';
import { S, WORLD, emit, interactables } from '../../core/state.ts';
import { clamp } from '../../core/math.ts';
import { SlideDoor, leaf } from './movers.ts';
import { linear } from './hall.ts';

const X = WORLD.elevator.x, Z = WORLD.elevator.z, F = -60, HALF = 1.22, TOP = 0.03, RIDE = 5.2;

function kiosk(O: Mesher, G: Mesher, c: Ctx) {
  const x0 = 18.5, x1 = 23.5, z0 = -6.3, z1 = -0.6, H = 3.35;
  // plinth with an opening for the car
  for (const [a, b, d, e] of [[x0 - 0.2, z0 - 0.2, x1 + 0.2, Z - 1.34], [x0 - 0.2, Z + 1.34, x1 + 0.2, z1 + 0.25], [x0 - 0.2, Z - 1.34, X - 1.34, Z + 1.34], [X + 1.34, Z - 1.34, x1 + 0.2, Z + 1.34]]) { O.bb(M.ceramicGrey, a, -0.3, b, d, TOP, e, 0.006); O.solid((a + d) / 2, TOP - 0.3, (b + e) / 2, d - a, 0.6, e - b, 'concrete', false); }
  O.bb(M.bronze, X - 1.0, TOP, z1 - 0.5, X + 1.0, TOP + 0.012, z1 + 0.05, 0.004);
  // car enclosure: oak and bronze, open to the south above ground
  for (const s of [-1, 1]) { O.box(M.ceramic, X + s * 1.42, 1.45, Z, 0.1, 2.9, 2.94, 0.02); for (let i = 0; i < 20; i++) O.box(along(M.oak, 1), X + s * 1.485, 1.45, Z - 1.38 + i * 0.1453, 0.04, 2.78, 0.115, 0.008); O.solid(X + s * 1.42, 1.5, Z, 0.16, 3, 2.9, 'wood', false); O.box(M.ceramic, X + s * 1.18, 1.45, Z + 1.42, 0.58, 2.9, 0.14, 0.02); O.solid(X + s * 1.2, 1.5, Z + 1.42, 0.55, 3, 0.16, 'wood', false); O.box(along(M.bronze, 1), X + s * 0.88, 1.3, Z + 1.45, 0.04, 2.6, 0.16, 0.006); }
  O.box(M.ceramic, X, 1.45, Z - 1.42, 2.94, 2.9, 0.1, 0.02); O.solid(X, 1.5, Z - 1.42, 2.9, 3, 0.16, 'wood', false); O.box(M.ceramic, X, 2.76, Z + 1.42, 1.84, 0.28, 0.14, 0.02); O.box(M.gun, X, 2.96, Z, 3.0, 0.12, 3.0, 0.02);
  // slender frame, glass skin, floating canopy
  for (const x of [x0, x1]) for (const z of [z0, z1]) O.box(along(M.bronze, 1), x, H / 2, z, 0.08, H, 0.08, 0.012); for (const x of [X - 1.05, X + 1.05]) O.box(along(M.bronze, 1), x, H / 2, z1, 0.06, H, 0.08, 0.01); for (const [x, z, w, d] of [[(x0 + x1) / 2, z0, x1 - x0, 0.06], [(x0 + x1) / 2, z1, x1 - x0, 0.06], [x0, (z0 + z1) / 2, 0.06, z1 - z0], [x1, (z0 + z1) / 2, 0.06, z1 - z0]]) { O.box(along(M.bronze, w > d ? 0 : 2), x, H - 0.04, z, w, 0.08, d, 0.01); O.box(along(M.bronze, w > d ? 0 : 2), x, TOP + 0.04, z, w === 5 && z === z1 ? 0.01 : w, 0.08, d, 0.01); }
  O.box(along(M.bronze, 0), X, 2.62, z1, 2.1, 0.06, 0.09, 0.01); G.box(M.white, X, 2.97, z1, 2.0, 0.62, 0.02, 0.003);
  for (const s of [-1, 1]) { const w = (x1 - x0) / 2 - 1.09; G.box(M.white, X + s * (1.08 + w / 2), H / 2, z1, w, H - 0.16, 0.024, 0.003); O.solid(X + s * (1.08 + w / 2), 1.6, z1, w, 3.2, 0.1, 'glass', false); G.box(M.white, X + s * 2.5, H / 2, (z0 + z1) / 2, 0.024, H - 0.16, z1 - z0 - 0.1, 0.003); O.solid(X + s * 2.5, 1.6, (z0 + z1) / 2, 0.1, 3.2, z1 - z0, 'glass', false); O.box(along(M.bronze, 1), X + s * 2.5, H / 2, Z + 0.55, 0.05, H, 0.05, 0.008); }
  G.box(M.white, X, H / 2, z0, x1 - x0 - 0.1, H - 0.16, 0.024, 0.003); O.solid(X, 1.6, z0, x1 - x0, 3.2, 0.1, 'glass', false);
  O.box(M.ceramic, X, H + 0.12, (z0 + z1) / 2 + 0.3, 6.6, 0.16, 7.2, 0.05); O.box(M.gun, X, H + 0.02, (z0 + z1) / 2 + 0.15, 5.2, 0.06, 6.0, 0.02); O.box(along(M.bronze, 0), X, H + 0.055, (z0 + z1) / 2 + 0.3, 6.62, 0.03, 7.22, 0.008); for (let i = 0; i < 12; i++) O.box(along(M.oak, 2), X - 2.86 + i * 0.52, H + 0.02, (z0 + z1) / 2 + 0.3, 0.46, 0.03, 6.9, 0.006); O.solid(X, H + 0.12, (z0 + z1) / 2 + 0.3, 6.6, 0.2, 7.2, 'metal', false);
  for (const z of [z1 + 0.5, z1 - 1.0, z0 + 0.5]) O.box(glow(0xffd9a4, 7, P.ACCENT), X, H - 0.004, z, 3.6, 0.02, 0.06, 0.006); for (const s of [-1, 1]) O.box(glow(0xffd9a4, 6, P.ACCENT), X + s * 2.1, H - 0.004, Z, 0.05, 0.02, 4.2, 0.006);
  O.box(M.ceramic, 18.0, 1.0, z1 + 0.1, 0.5, 2.0, 0.09, 0.03); O.box(along(M.bronze, 1), 17.735, 1.0, z1 + 0.1, 0.03, 2.0, 0.1, 0.006); O.solid(18.0, 1, z1 + 0.1, 0.5, 2, 0.12, 'metal', false); c.outText.wall('KESTREL', 18.0, 1.6, z1 + 0.147, 0, 0.075, '#4a3a26', { weight: 700 }); c.outText.wall('WORKS', 18.0, 1.49, z1 + 0.147, 0, 0.075, '#4a3a26', { weight: 700 }); c.outText.wall('LIFT TO LEVEL 60', 18.0, 1.32, z1 + 0.147, 0, 0.034, '#4a3a26'); O.box(glow(0xffb45e, 6, P.ACCENT), 18.0, 1.2, z1 + 0.147, 0.34, 0.012, 0.006, 0.002);
}

function shaftLining(m: Mesher) {
  for (const s of [-1, 1]) m.bb(M.concrete, X - 1.75, F - 0.6, Z + s * 1.75, X + 1.75, -0.35, Z + s * 1.6, 0.01);
  m.bb(M.concrete, X + 1.6, F - 0.6, Z - 1.75, X + 1.75, -0.35, Z + 1.75, 0.01); m.bb(M.concrete, X - 1.75, F + 2.95, Z - 1.75, X - 1.6, -0.35, Z + 1.75, 0.01); // west side starts above the hall opening
  for (const s of [-1, 1]) for (const t of [-1, 1]) m.box(along(M.steel, 1), X + s * 1.5, F / 2 - 0.4, Z + t * 0.9, 0.07, 59, 0.12, 0.008);
  for (let y = F + 4; y < -1; y += 4) { m.box(glow(0xffd2a0, 7), X + 1.585, y, Z, 0.03, 0.08, 2.6, 0.01); m.box(glow(0xffd2a0, 7), X, y, Z - 1.585, 2.6, 0.08, 0.03, 0.01); m.box(M.gun, X, y - 1.6, Z + 1.56, 3.0, 0.2, 0.1, 0.02); m.box(M.gun, X, y - 1.6, Z - 1.56, 3.0, 0.2, 0.1, 0.02); }
  // vestibule from the hall opening to the car
  for (const s of [-1, 1]) { m.bb(M.ceramicGrey, 18.05, F, Z + s * 1.29, 19.72, F + 2.9, Z + s * 1.45, 0.012); m.bb(M.ceramicGrey, 19.6, F, Z + s * 0.86, 19.72, F + 2.9, Z + s * 1.4, 0.012); m.solid(18.9, F + 1.5, Z + s * 1.5, 1.8, 3, 0.4, 'metal', false); } m.bb(M.gun, 18.05, F + 2.86, Z - 1.4, 19.72, F + 2.98, Z + 1.4, 0.01); m.bb(M.steelDark, 18.02, F - 0.03, Z - 1.3, 19.74, F + 0.004, Z + 1.3, 0.003); for (let i = 0; i < 7; i++) m.bb(M.bronze, 18.2 + i * 0.22, F, Z - 1.22, 18.23 + i * 0.22, F + 0.007, Z + 1.22, 0.002); m.solid(18.9, F + 3.05, Z, 1.8, 0.3, 3, 'metal', false); m.at(18.85, F + 2.86, Z, Math.PI / 2, () => linear(m, 0, 0, 0, 1.9, 0.08, 0xffd2a0, 6, 5, 1));
  m.solid(X, F - 0.5, Z, 6, 1, 4, 'metal', false); m.solid(X + 1.75, -30, Z, 0.5, 62, 4, 'concrete', false); m.solid(X, -30, Z - 1.75, 4, 62, 0.5, 'concrete', false); m.solid(X, -30.4, Z + 1.75, 4, 60.2, 0.5, 'concrete', false); m.solid(X - 1.75, -28.6, Z, 0.5, 57, 4, 'concrete', false);
}

function cabin(m: Mesher, g: Mesher) {
  const H = 2.72; m.box(M.gun, 0, -0.14, 0, 2.44, 0.22, 2.44, 0.03); for (let i = 0; i < 16; i++) m.box(along(M.oakDark, 0), 0, -0.015, -1.13 + i * 0.1507, 2.4, 0.03, 0.146, 0.003); m.box(M.gun, 0, H + 0.08, 0, 2.44, 0.16, 2.44, 0.03); m.box(M.ceramic, 0, H - 0.015, 0, 2.3, 0.03, 2.3, 0.01); m.ring(glow(0xffe2bc, 7, P.ACCENT), 0, H - 0.035, 0, 0.72, 0.8, 0.012, 64); m.ring(M.bronzeLathe, 0, H - 0.034, 0, 0.8, 0.84, 0.02, 64); m.ring(M.bronzeLathe, 0, H - 0.034, 0, 0.68, 0.72, 0.02, 64);
  // east wall: lower oak, a tall window slit pair; north wall the same
  for (const [yaw] of [[-Math.PI / 2], [0]]) m.at(0, 0, 0, yaw, () => g.at(0, 0, 0, yaw, () => { m.box(M.gun, 0, 0.5, -1.2, 2.36, 1.0, 0.06, 0.01); for (let i = 0; i < 17; i++) m.box(along(M.oak, 1), (i - 8) * 0.138, 0.52, -1.155, 0.118, 0.94, 0.03, 0.007); m.box(M.ceramic, 0, 2.5, -1.18, 2.36, 0.4, 0.08, 0.014); for (const x of [-1.08, 0, 1.08]) m.box(M.ceramic, x, 1.66, -1.18, x ? 0.2 : 0.3, 1.32, 0.08, 0.014); for (const s of [-1, 1]) g.box(M.white, s * 0.57, 1.66, -1.18, 0.86, 1.32, 0.014, 0.002); m.pipe(M.bronze, [[-0.95, 1.02, -1.13], [-0.95, 1.02, -1.07], [0.95, 1.02, -1.07], [0.95, 1.02, -1.13]], 0.018, 0.04, 10); }));
  for (const s of [-1, 1]) { m.box(M.ceramic, s * 1.03, 1.35, 1.18, 0.34, 2.72, 0.08, 0.014); m.box(M.ceramic, -1.18, 1.35, s * 1.03, 0.08, 2.72, 0.34, 0.014); m.box(along(M.bronze, 1), s * 0.86, 1.3, 1.16, 0.02, 2.6, 0.1, 0.004); m.box(along(M.bronze, 1), -1.16, 1.3, s * 0.86, 0.1, 2.6, 0.02, 0.004); } m.box(M.ceramic, 0, 2.66, 1.18, 2.4, 0.12, 0.08, 0.014); m.box(M.ceramic, -1.18, 2.66, 0, 0.08, 0.12, 2.4, 0.014);
  m.box(M.gun, 1.03, 1.3, 1.12, 0.2, 0.5, 0.04, 0.01); for (let i = 0; i < 2; i++) { m.cyl(M.bronze, 1.03, 1.36 - i * 0.11, 1.096, 0.03, 0.02, 24, 'z', 0.004); m.ring(glow(0xffc070, 5, P.ACCENT), 1.03, 1.36 - i * 0.11, 1.094, 0.031, 0.035, 0.012, 24, 'z', 0.001); }
}

export class Lift {
  /** True from the moment the doors close on a passenger until they open again: the player controller must not move the player. */
  riding = false;
  /** Cabin floor height, 0 = -60 m, 1 = street. */
  k = 0; readonly car = new THREE.Group();
  private phase: 'idle' | 'closing' | 'moving' = 'idle'; private dest = 0; private t = 0; private boarding = false; private floor: RAPIER.Collider; private lab: SlideDoor; private street: SlideDoor; private front: SlideDoor; private inLab: SlideDoor; private inStreet: SlideDoor;
  constructor(c: Ctx) {
    const m = new Mesher(), g = new Mesher(); cabin(m, g); this.car.add(m.mesh(c.matOut), g.mesh(c.glass)); this.car.position.set(X, F, Z); c.group.add(this.car); kiosk(c.O, c.GO, c); shaftLining(c.E);
    this.floor = addBox(X, F - 0.15, Z, 2.7, 0.3, 2.7, { tag: 'wood' });
    const slab = (parent: THREE.Object3D, x: number, y: number, z: number, w: number, d: number, travel: Vector3, col: boolean, mat: THREE.Material, oak: boolean) => { const q = new Mesher(); q.box(oak ? M.gun : M.ceramic, 0, 1.3, 0, w, 2.6, d, 0.012); const ax = w > d; for (const s of [-1, 1]) { const o = s * ((ax ? d : w) / 2 + 0.004); q.box(along(M.bronze, 1), ax ? 0 : o, 1.3, ax ? o : 0, ax ? w - 0.16 : 0.012, 2.3, ax ? 0.012 : d - 0.16, 0.003); q.box(oak ? along(M.oak, 1) : M.enamel, ax ? 0 : o * 1.12, 1.3, ax ? o * 1.12 : 0, ax ? w - 0.22 : 0.012, 2.24, ax ? 0.012 : d - 0.22, 0.003); } const o = q.mesh(mat); o.position.set(x, y, z); parent.add(o); return leaf(o, travel, col ? [w, 2.6, d + (ax ? 0.06 : 0)] : null, new Vector3(0, 1.3, 0)); };
    const two = (parent: THREE.Object3D, x: number, y: number, z: number, ns: boolean, w: number, col: boolean, mat: THREE.Material, oak: boolean) => [-1, 1].map((s) => slab(parent, x + (ns ? 0 : (s * w) / 2), y, z + (ns ? (s * w) / 2 : 0), ns ? 0.05 : w, ns ? w : 0.05, ns ? new Vector3(0, 0, s * (w - 0.04)) : new Vector3(s * (w - 0.04), 0, 0), col, mat, oak));
    this.lab = new SlideDoor(two(c.group, 19.76, F, Z, true, 0.87, true, c.mat, true), new Vector3(19.7, F, Z), 3.6, 0.9); this.street = new SlideDoor(two(c.surface, X, TOP, Z + 1.36, false, 0.87, true, c.matOut, true), new Vector3(X, 0, Z + 1.4), 3.0, 0.9);
    this.inLab = new SlideDoor(two(this.car, -1.12, 0, 0, true, 0.86, false, c.matOut, false), new Vector3(19.8, F, Z), 0, 0.9); this.inStreet = new SlideDoor(two(this.car, 0, 0, 1.12, false, 0.86, false, c.matOut, false), new Vector3(X, 0, Z + 1.1), 0, 0.9);
    const gl = [-1, 1].map((s) => { const q = new Mesher(); q.box(M.white, 0, 1.29, 0, 0.99, 2.5, 0.024, 0.003); const o = new THREE.Group(), fr = new Mesher(); fr.box(along(M.bronze, 1), -s * 0.475, 1.2, 0.03, 0.022, 0.5, 0.05, 0.006); fr.box(along(M.bronze, 0), 0, 0.03, 0, 0.99, 0.06, 0.04, 0.006); fr.box(along(M.bronze, 0), 0, 2.55, 0, 0.99, 0.05, 0.04, 0.006); o.add(q.mesh(c.glass), fr.mesh(c.matOut)); o.position.set(X + s * 0.5, TOP, -0.52); c.surface.add(o); return leaf(o, new Vector3(s * 0.97, 0, 0), [1.0, 2.6, 0.08], new Vector3(0, 1.3, 0), 'glass'); });
    this.front = new SlideDoor(gl, new Vector3(X, 0, -0.5), 3.4, 0.8);
    const free = () => S.phase !== 'suiting' && this.phase === 'idle', to = () => (this.at ? 'Ride down to the laboratory' : 'Ride up to the street');
    interactables.push(
      { id: 'lift', pos: this.car.position, radius: 1.5, label: () => (free() && this.inside() ? to() : null), act: () => this.go() },
      { id: 'lift-lab', pos: new Vector3(17.6, F, Z), radius: 2.0, label: () => (!free() || this.inside() ? null : this.at === 0 ? (this.boarding ? null : 'Board the lift to the street') : 'Call the lift'), act: () => this.call(0) },
      { id: 'lift-street', pos: new Vector3(X, 0, Z + 2.6), radius: 2.2, label: () => (!free() || this.inside() ? null : this.at === 1 ? (this.boarding ? null : 'Board the lift to the laboratory') : 'Call the lift'), act: () => this.call(1) },
    );
  }
  /** Level the cabin is at when idle: 0 laboratory, 1 street. */
  get at() { return this.k > 0.5 ? 1 : 0; }
  inside(margin = 0) { const p = S.player.pos; return Math.abs(p.x - X) < HALF - 0.12 - margin && Math.abs(p.z - Z) < HALF - 0.12 - margin && Math.abs(p.y - this.car.position.y) < 1.2; }
  /** Starts the ride (player inside) or sends the empty cabin to the other level. */
  go() { if (this.phase !== 'idle') return; this.dest = this.at ? 0 : 1; this.phase = 'closing'; this.boarding = false; this.riding = this.inside(); emit('sound', { name: 'liftStop', pos: this.car.position }); }
  private call(level: number) { if (this.at !== level) this.go(); else this.boarding = true; }
  update(dt: number) {
    if (this.boarding && this.phase === 'idle') { if (this.inside(0.12)) this.go(); else if (Math.hypot(S.player.pos.x - X, S.player.pos.z - Z) > 7) this.boarding = false; }
    const open = this.phase === 'idle' && (this.inside() || this.boarding), idle = this.phase === 'idle', a = this.at === 0 && (open || (idle && this.lab.near(4))), b = this.at === 1 && (open || (idle && this.street.near(3.4)));
    this.lab.update(dt, a); this.inLab.update(dt, a); this.street.update(dt, b); this.inStreet.update(dt, b); this.front.update(dt);
    if (this.phase === 'closing' && this.lab.k + this.street.k + this.inLab.k + this.inStreet.k === 0) { this.phase = 'moving'; this.t = 0; emit('sound', { name: 'liftStart', pos: this.car.position }); }
    if (this.phase === 'moving') {
      this.t = Math.min(1, this.t + dt / RIDE); const u = this.t, e = u * u * u * (u * (u * 6 - 15) + 10); this.k = this.dest ? e : 1 - e; const y = F + this.k * (TOP - F); this.car.position.y = y; this.floor.setTranslation({ x: X, y: y - 0.15, z: Z });
      if (this.t === 1) { this.phase = 'idle'; this.riding = false; emit('sound', { name: 'liftDing', pos: this.car.position }); }
    }
    if (this.riding || (this.phase === 'moving' && this.inside(-0.1))) { const p = S.player.pos; p.y = this.car.position.y; p.x = X + clamp(p.x - X, -0.85, 0.85); p.z = Z + clamp(p.z - Z, -0.85, 0.85); S.player.vel.set(0, 0, 0); S.player.onGround = true; }
  }
}
