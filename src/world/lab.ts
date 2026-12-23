// Kestrel Works: the underground laboratory. Geometry lives in lab/*; this class wires it to the simulation state.
import * as THREE from 'three';
import { Vector3 } from 'three';
import { sortLayers } from '../render/shared.ts';
import { S, WORLD, interactables } from '../core/state.ts';
import { addCylinder, type RAPIER } from '../core/physics.ts';
import { clamp, damp, lerp } from '../core/math.ts';
import { Mesher } from './lab/kit.ts';
import { Decals } from './lab/decals.ts';
import { bakeLight } from './lab/bake.ts';
import { LU, fx, glassMaterial, labMaterial, levels } from './lab/material.ts';
import { buildHall, softbox } from './lab/hall.ts';
import { Arms } from './lab/arms.ts';
import { Hoses } from './lab/hoses.ts';
import { buildPlatform } from './lab/platform.ts';
import { Shutter, buildBlastDoors, buildLaunch } from './lab/launch.ts';
import { Lift } from './lab/lift.ts';
import { TestCell } from './lab/testcell.ts';
import { Screens } from './lab/screens.ts';
import { Furniture, type LabAction } from './lab/furniture.ts';
import type { SlideDoor } from './lab/movers.ts';
import type { Ctx } from './lab/ctx.ts';

/** Terminal callbacks; the app replaces these. */
export const labActions: Record<LabAction, () => void> = { customize: () => {}, environment: () => {}, diagnostics: () => {}, missions: () => {} };

const RECT_MOOD = [0.35, 1.6, 0.7]; // how setMood(1) scales the fill, rim and top panels

export class Lab {
  group = new THREE.Group(); surface = new THREE.Group(); platform = new THREE.Group();
  /** Re-read these every frame: setMood and the player's position change intensities and the light rig's targets. */
  keyLight = [
    { pos: new Vector3(2.7, -55.4, 4.5), target: new Vector3(0, -58.95, 0), color: 0xfff0dc, intensity: 150, angle: 0.5 },
    { pos: new Vector3(-3.3, -55.5, -4.0), target: new Vector3(0, -58.7, 0), color: 0xdff3ea, intensity: 150, angle: 0.46 },
  ];
  points = [
    { pos: new Vector3(-6.4, -57.5, 8.2), color: 0xffb066, intensity: 7, distance: 8 }, { pos: new Vector3(9, -56.6, 8), color: 0xffd2a0, intensity: 11, distance: 12 },
    { pos: new Vector3(8.5, -56.4, -8.5), color: 0xffe8cc, intensity: 11, distance: 12 }, { pos: new Vector3(-12.6, -56.8, -2), color: 0xe8fff6, intensity: 12, distance: 10 },
    { pos: new Vector3(3, -54.5, -39), color: 0xffd9a8, intensity: 24, distance: 18 }, { pos: new Vector3(-3, -53.5, -50), color: 0xe0f3ea, intensity: 24, distance: 18 },
  ];
  rects = [
    { pos: new Vector3(-3.2, -55.5, 5.6), look: new Vector3(0, -58.8, 0), w: 2.0, h: 1.2, color: 0xffeedd, intensity: 7.5 },
    { pos: new Vector3(4.5, -56.6, -3.0), look: new Vector3(0, -58.8, 0), w: 0.6, h: 2.0, color: 0xd6f3e6, intensity: 7 },
    { pos: new Vector3(0, -54.7, 0), look: new Vector3(0, -60, 0.01), w: 1.9, h: 1.9, color: 0xfff2e2, intensity: 4 },
  ];
  irisOpen = 0; lift: Lift;
  /** World position of each arm's gripper, updated every frame (extra to the contract). */
  armTips: Vector3[];
  arms: Arms; private hoses = new Hoses(96); private shutter: Shutter; private blast: SlideDoor; private cell: TestCell; private screens = new Screens(); private furniture: Furniture; private plate: RAPIER.Collider;
  private mood = 0; private moodT = 0; private base: { key: number[]; pts: number[]; rect: number[] }; private beams: THREE.Mesh; private dust: THREE.Points; private uDust = { value: new Vector3() }; private plateY = 0; private north: THREE.Object3D[]; private south: THREE.Object3D[];

  constructor() {
    const mat = labMaterial(), matOut = labMaterial({ outdoor: true }), glass = glassMaterial(), k = () => new Mesher();
    const c: Ctx = { A: k(), B: k(), D: k(), E: k(), T: k(), L: k(), H: k(), O: k(), G: k(), GO: k(), text: new Decals(), launchText: new Decals(), outText: new Decals(), group: this.group, surface: this.surface, mat, matOut, glass };
    buildHall(c); for (const r of this.rects.slice(0, 2)) softbox(c.A, r.pos, r.look, r.w, r.h, r.color, 5); for (const s of this.keyLight) this.spotHousing(c.B, s.pos, s.target, s.color);
    this.arms = new Arms(mat, this.hoses, c.B); this.armTips = this.arms.tips; this.blast = buildBlastDoors(c); buildLaunch(c); this.shutter = new Shutter(c); this.lift = new Lift(c); this.cell = new TestCell(c, this.hoses, this.screens); this.furniture = new Furniture(c, this.hoses, this.screens, (id) => labActions[id]());
    this.screens.add(384, 200, 0.4, 0.208, new Vector3(3.7 + Math.sin(-2.45) * -0.02, WORLD.labFloor + 1.084, -36.6 + Math.cos(-2.45) * -0.02), new THREE.Euler(-Math.PI / 2 + 0.42, -2.45, 0, 'YXZ'), (g, w, h) => {
      const o = this.irisOpen, busy = o !== this.shutter?.target; g.fillStyle = '#07100e'; g.fillRect(0, 0, w, h); g.strokeStyle = busy ? '#ffb45e' : '#9fe8cf'; g.lineWidth = 3; for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, b = a + Math.PI / 6, r = 78, q = r * Math.max(0.02, o); g.beginPath(); g.moveTo(100 + Math.cos(a) * r, 100 + Math.sin(a) * r); g.lineTo(100 + Math.cos((a + b) / 2) * q, 100 + Math.sin((a + b) / 2) * q); g.lineTo(100 + Math.cos(b) * r, 100 + Math.sin(b) * r); g.stroke(); }
      g.fillStyle = '#f1e7d2'; g.font = '600 30px "Avenir Next", sans-serif'; g.fillText('Shutter', 208, 62); g.font = '700 46px "Avenir Next", sans-serif'; g.fillText(`${Math.round(o * 100)}%`, 208, 118); g.font = '500 20px Menlo, monospace'; g.fillStyle = busy ? '#ffb45e' : '#9fe8cf'; g.fillText(busy ? 'MOVING' : o ? 'CLEAR' : 'SEALED', 208, 156); }, 1.6);
    const pm = k(); buildPlatform(pm, pm); this.platform.add(pm.mesh(mat, true)); this.platform.position.copy(WORLD.armor); this.plate = addCylinder(0, WORLD.labFloor - 0.35, 0, 1.92, 0.7, { tag: 'metal' });
    c.B.lamp(0, WORLD.labFloor + 0.3, 0, 0, 1, 0, 0xffeedd, 26); // light the platform throws back up
    const v = bakeLight(); LU.uVA.value = v.a; LU.uVB.value = v.b;
    this.north = [c.L.mesh(mat), c.H.mesh(mat), c.launchText.mesh()]; this.south = [c.A.mesh(mat), c.D.mesh(mat), c.T.mesh(mat), c.E.mesh(mat), c.B.mesh(mat, true), c.G.mesh(glass), c.text.mesh(), this.platform, this.arms.group, this.hoses.mesh];
    this.group.add(...this.north, ...this.south, this.screens.group); this.surface.add(c.O.mesh(matOut, true), c.GO.mesh(glass), c.outText.mesh(true));
    this.beams = this.makeBeams(); this.dust = this.makeDust(); this.group.add(this.beams, this.dust);
    this.base = { key: this.keyLight.map((l) => l.intensity), pts: this.points.map((l) => l.intensity), rect: this.rects.map((l) => l.intensity) };
    interactables.push({ id: 'iris', pos: new Vector3(4.1, WORLD.labFloor, -36.1), radius: 1.6, label: () => (S.phase === 'suiting' ? null : this.shutter.target ? 'Close the launch shutter' : 'Open the launch shutter'), act: () => this.setIris(this.shutter.target ? 0 : 1) });
    sortLayers(this.group); sortLayers(this.surface);
  }
  private spotHousing(m: Mesher, p: Vector3, t: Vector3, color: number) { softbox(m, p.clone().addScaledVector(t.clone().sub(p).normalize(), -0.12), t, 0.34, 0.34, color, 14); }

  /** Soft additive cones under the two key lamps. */
  private makeBeams() {
    const g = new THREE.CylinderGeometry(0.17, 1.9, 1, 40, 1, true).translate(0, -0.5, 0), n = this.keyLight.length, o = new THREE.InstancedMesh(g, fx(`varying float vT; varying vec3 vN, vV; void main(){ vT = uv.y; mat4 M = modelViewMatrix * instanceMatrix; vec4 p = M * vec4(position, 1.); vV = -p.xyz; vN = mat3(M) * vec3(normalize(position.xz).x, .2, normalize(position.xz).y); gl_Position = projectionMatrix * p; }`,
      `varying float vT; varying vec3 vN, vV; void main(){ float f = abs(dot(normalize(vN), normalize(vV))); float d = length(vV); gl_FragColor = vec4(vec3(1., .93, .82) * .02 * uLv[5] * pow(f, 2.5) * pow(vT, 1.6) * smoothstep(.3, 1.6, d), 1.); }`), n), d = new THREE.Object3D();
    this.keyLight.forEach((l, i) => { const L = l.pos.distanceTo(l.target) + 0.6; d.position.copy(l.pos); d.up.set(0, 0, 1); d.quaternion.setFromUnitVectors(new Vector3(0, -1, 0), l.target.clone().sub(l.pos).normalize()); d.scale.set(1, L, 1); d.updateMatrix(); o.setMatrixAt(i, d.matrix); }); o.frustumCulled = false; return o;
  }
  /** Fine motes that wrap around the camera; brightest inside the platform's light. */
  private makeDust() {
    const n = 420, p = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) p[i] = Math.random(); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const o = new THREE.Points(g, fx(`uniform vec3 uDust; uniform float uTime; varying float vA; void main(){ vec3 B = vec3(14., 7., 14.); vec3 q = position * B + vec3(sin(uTime * .11 + position.y * 40.) * .3, -uTime * .03, cos(uTime * .09 + position.x * 40.) * .3); vec3 w = uDust + mod(q - uDust, B) - B * .5; vec4 v = viewMatrix * vec4(w, 1.); float d = -v.z; float c = smoothstep(4.5, 1., length(w.xz)) ; vA = (.12 + .88 * c) * smoothstep(.4, 1.4, d) * smoothstep(7., 3., d) * step(w.y, -51.3) * step(-60., w.y); gl_PointSize = clamp(5.5 / d, 1., 4.); gl_Position = projectionMatrix * v; }`,
      `varying float vA; void main(){ vec2 q = gl_PointCoord - .5; gl_FragColor = vec4(vec3(1., .9, .75) * vA * .5 * smoothstep(.5, .1, length(q)), 1.); }`, { uDust: this.uDust })); o.frustumCulled = false; o.onBeforeRender = (_r, _s, cam) => { this.uDust.value.setFromMatrixPosition(cam.matrixWorld); }; return o;
  }

  update(dt: number, p: Vector3) {
    dt = clamp(dt, 0, 0.05); const t = S.t, near = p.y < -20;
    this.lift.update(dt); this.shutter.update(dt); this.irisOpen = this.shutter.open;
    if (near || S.zone !== 'city') { this.arms.update(dt, t); this.blast.update(dt); this.cell.update(dt); this.furniture.update(dt); this.screens.update(); this.hoses.flush(); }
    const shut = this.blast.k === 0, cam = this.uDust.value.z, hall = !shut || p.z > -19 || cam > -19, bay = !shut || p.z < -17 || cam < -17; for (const o of this.south) o.visible = hall; for (const o of this.north) o.visible = bay; // closed blast doors hide one side from the other
    if (bay && S.zone === 'lab') this.surface.visible = true; // the app hides the surface underground, but the closed shutter is the bay's roof
    this.mood = damp(this.mood, this.moodT, 2.2, dt); const m = this.mood, moving = this.shutter.open !== this.shutter.target;
    levels[0] = lerp(1, 0.09, m); levels[1] = lerp(1, 0.55, m); levels[2] = 1; levels[3] = moving ? 1.2 : 0.12; levels[5] = lerp(1, 1.7, m); LU.uAmb.value = lerp(1, 0.13, m); LU.uChase.value = damp(LU.uChase.value, this.shutter.target, 1.5, dt);
    for (let i = 0; i < 2; i++) this.keyLight[i].intensity = this.base.key[i] * lerp(1, i ? 1.7 : 1.15, m); for (let i = 0; i < 6; i++) this.points[i].intensity = this.base.pts[i] * lerp(1, i < 4 ? 0.12 : 0.5, m); for (let i = 0; i < 3; i++) this.rects[i].intensity = this.base.rect[i] * lerp(1, RECT_MOOD[i], m);
  }
  setPlatform(height: number, angle: number) { const h = clamp(height, 0, 0.6); this.platform.position.y = WORLD.labFloor + h; this.platform.rotation.y = angle; if (h !== this.plateY) { this.plateY = h; this.plate.setTranslation({ x: 0, y: WORLD.labFloor + h - 0.35, z: 0 }); } }
  /** grip: 0 open .. 1 closed. */
  armTarget(i: number, p: Vector3 | null, grip: number) { this.arms.target(i, p, grip); }
  /** Moves the street shutter toward open (0..1) at its own mechanical speed, about 3 s for full travel. */
  setIris(open: number) { this.shutter.target = clamp(open); }
  setMood(k: number) { this.moodT = clamp(k); }
}
