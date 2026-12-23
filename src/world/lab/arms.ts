// Six 6-axis assembly robots around the platform: four on radial floor tracks, two inverted on gantry masts.
// Joint angles come from analytic IK and are followed by velocity- and acceleration-limited servos, so nothing pops.
import * as THREE from 'three';
import { Vector3 } from 'three';
import { clamp, damp, lerp, wrap } from '../../core/math.ts';
import { M, P, Mesher, along, extGeo, glow, hole, poly, rrect } from './kit.ts';
import { Hoses } from './hoses.ts';
import { fx } from './material.ts';

const A = 1.75, B = 1.6, SH = 1.1, BASE = 0.52, ROLL = 0.34, NOSE = 0.14, TIP = 0.35, TOOL = NOSE + TIP;
/** Track angle around the platform (0 = +Z) and mounting. */
const LAYOUT = [{ a: 0.88, up: false }, { a: Math.PI, up: true }, { a: Math.PI - 0.88, up: false }, { a: Math.PI + 0.88, up: false }, { a: 0, up: true }, { a: -0.88, up: false }];
const VMAX = [1.5, 1.35, 1.6, 2.4, 2.4, 3.2, 0.55], AMAX = [7, 6, 8, 14, 14, 18, 2.6];

interface Arm {
  up: boolean; a: number; root: THREE.Object3D; j: THREE.Object3D[]; tip: THREE.Object3D; q: number[]; v: number[]; t: number[]; home: number[]; grip: number; gripT: number; target: Vector3 | null; fresh: boolean; hose: number[]; phase: number;
}

function links() {
  const k = () => new Mesher(), L: Mesher[] = [];
  { // 0: carriage and pedestal
    const m = k(); L.push(m); m.box(M.gun, 0, 0.1, 0, 0.74, 0.11, 0.8, 0.02); for (const x of [-0.27, 0.27]) for (const z of [-0.28, 0.28]) { m.box(M.steelDark, x, 0.035, z, 0.14, 0.07, 0.16, 0.01); m.bolt(M.steel, x - 0.04, 0.165, z, 0.015); m.bolt(M.steel, x + 0.04, 0.165, z, 0.015); }
    m.lathe(M.ceramic, 0, 0, 0, [[0.33, 0.15], [0.33, 0.2], [0.27, 0.26], [0.245, 0.44], [0.262, 0.46], [0.262, 0.5], [0, 0.5]], 40, 0.012); m.ring(M.bronzeLathe, 0, 0.475, 0, 0.24, 0.27, 0.035, 48); for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; m.bolt(M.steelDark, Math.sin(a) * 0.302, 0.215, Math.cos(a) * 0.302, 0.014); }
    m.box(M.gun, 0, 0.3, -0.33, 0.26, 0.26, 0.14, 0.02); m.box(M.bronze, 0, 0.3, -0.405, 0.2, 0.18, 0.012, 0.004); for (const x of [-0.07, 0, 0.07]) m.cyl(M.black, x, 0.34, -0.42, 0.02, 0.05, 12, 'z'); m.box(glow(0xffb35c, 5, P.ACCENT), 0.05, 0.25, -0.413, 0.05, 0.01, 0.006, 0.002);
  }
  { // 1: turret with the shoulder fork
    const m = k(); L.push(m); m.lathe(M.gun, 0, 0, 0, [[0, 0], [0.25, 0], [0.25, 0.07], [0.22, 0.12], [0, 0.12]], 40, 0.01); m.ring(M.knurl, 0, 0.035, 0, 0.245, 0.256, 0.04, 48); m.box(M.ceramic, 0, 0.17, -0.02, 0.5, 0.14, 0.38, 0.03);
    const ck = poly([[-0.2, 0.12], [0.2, 0.12], [0.215, 0.5]], []); ck.absarc(0, 0.58, 0.215, -0.35, Math.PI + 0.35, false); ck.lineTo(-0.2, 0.12); ck.holes.push(hole(0, 0.58, 0.1), hole(-0.1, 0.26, 0.05), hole(0.1, 0.26, 0.05));
    const g = extGeo(ck, 0.09, 0.014, 14); for (const s of [-1, 1]) { m.add(g, M.ceramic, s * 0.215, 0, 0, 0, Math.PI / 2, 0); m.cyl(M.bronzeLathe, s * 0.268, 0.58, 0, 0.125, 0.03, 40, 'x', 0.006); m.ring(M.gun, s * 0.27, 0.58, 0, 0.14, 0.2, 0.025, 40, 'x'); for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; m.bolt(M.steel, s * 0.285, 0.58 + Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0.012, 'x'); } }
    m.cyl(M.gun, 0.36, 0.58, 0, 0.1, 0.16, 28, 'x', 0.012); for (let i = 0; i < 6; i++) m.ring(M.black, 0.31 + i * 0.022, 0.58, 0, 0.09, 0.108, 0.008, 28, 'x', 0.002); m.cyl(M.bronze, 0.445, 0.58, 0, 0.05, 0.02, 20, 'x'); m.box(M.gun, 0, 0.34, -0.2, 0.3, 0.2, 0.12, 0.02); m.cyl(M.gun, -0.1, 0.36, -0.29, 0.06, 0.14, 20, 'z'); m.cyl(M.bronze, -0.1, 0.36, -0.365, 0.04, 0.015, 20, 'z');
  }
  { // 2: upper arm, a hollow-pocketed casting
    const m = k(); L.push(m); const s = new THREE.Shape(); s.absarc(0, 0, 0.19, Math.PI, 0, false); s.lineTo(0.12, 0.55); s.lineTo(0.105, A - 0.4); s.lineTo(0.145, A); s.absarc(0, A, 0.145, 0, Math.PI, false); s.lineTo(-0.105, A - 0.4); s.lineTo(-0.12, 0.55); s.closePath(); s.holes.push(hole(0, 0, 0.07), hole(0, A, 0.05));
    m.add(extGeo(s, 0.2, 0.022, 14), M.ceramic, 0, 0, 0, 0, Math.PI / 2, 0);
    for (const x of [-0.101, 0.101]) { const p = rrect(0.13, 0.78, 0.05, 0, 0.88); m.add(extGeo(p, 0.012, 0.004, 5), M.gun, x, 0, 0, 0, Math.PI / 2, 0); for (let i = 0; i < 3; i++) m.ring(M.bronze, x * 1.05, 0.62 + i * 0.26, 0, 0.026, 0.042, 0.014, 24, 'x', 0.003); m.cyl(M.latheDark, x * 1.05, 0, 0, 0.14, 0.024, 40, 'x', 0.006); m.cyl(M.bronzeLathe, x * 1.12, A, 0, 0.1, 0.026, 32, 'x', 0.006); for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + 0.2; m.bolt(M.steel, x * 1.22, A + Math.cos(a) * 0.075, Math.sin(a) * 0.075, 0.009, 'x'); } }
    m.cyl(M.gun, 0, 0.62, -0.165, 0.042, 0.7, 20); m.cyl(M.chrome, 0, 1.12, -0.165, 0.018, 0.4, 14); m.box(M.bronze, 0, 0.3, -0.15, 0.07, 0.07, 0.1, 0.012); m.box(M.bronze, 0, 1.33, -0.13, 0.06, 0.06, 0.1, 0.012); m.box(M.gun, 0.12, 0.95, -0.07, 0.05, 0.05, 0.1, 0.01); m.box(M.hazard, 0, A - 0.28, 0.108, 0.12, 0.1, 0.004, 0.001);
  }
  { // 3: elbow with the three wrist motors
    const m = k(); L.push(m); const ck = new THREE.Shape(); ck.absarc(0, 0, 0.15, Math.PI, 0, false); ck.lineTo(0.13, 0.22); ck.lineTo(-0.13, 0.22); ck.closePath(); ck.holes.push(hole(0, 0, 0.045)); const g = extGeo(ck, 0.055, 0.01, 12);
    for (const s of [-1, 1]) { m.add(g, M.ceramic, s * 0.158, 0, 0, 0, Math.PI / 2, 0); m.cyl(M.gun, s * 0.192, 0, 0, 0.1, 0.02, 32, 'x', 0.005); } m.box(M.ceramic, 0, 0.23, 0, 0.36, 0.12, 0.27, 0.03); m.lathe(M.gun, 0, 0, 0, [[0.16, 0.26], [0.16, 0.3], [0.125, 0.335], [0, 0.335]], 32, 0.008); m.ring(M.bronzeLathe, 0, 0.292, 0, 0.14, 0.168, 0.02, 36);
    for (const [x, z] of [[-0.09, -0.19], [0.0, -0.215], [0.09, -0.19]]) { m.cyl(M.gun, x, 0.13, z, 0.038, 0.24, 18, 'y', 0.006); m.cyl(M.bronze, x, 0.0, z, 0.026, 0.02, 14); for (let i = 0; i < 4; i++) m.ring(M.black, x, 0.06 + i * 0.022, z, 0.034, 0.042, 0.008, 18, 'y', 0.002); } m.box(M.gun, 0, 0.25, -0.17, 0.28, 0.05, 0.13, 0.012); m.cyl(M.gun, 0.24, 0, 0, 0.07, 0.09, 24, 'x', 0.01); m.cyl(M.bronze, 0.29, 0, 0, 0.035, 0.014, 18, 'x');
  }
  { // 4: forearm tube and wrist fork
    const m = k(); L.push(m); const e = B - ROLL; m.lathe(M.ceramic, 0, 0, 0, [[0, 0], [0.12, 0], [0.122, 0.06], [0.1, 0.24], [0.078, e - 0.3], [0.082, e - 0.2], [0, e - 0.2]], 36, 0.01); for (const y of [0.05, e - 0.24]) m.ring(M.bronzeLathe, 0, y, 0, 0.07, y < 0.1 ? 0.126 : 0.086, 0.022, 36); m.ring(M.gun, 0, 0.5, 0, 0.07, 0.098, 0.05, 32); m.box(M.gun, 0, 0.5, -0.1, 0.06, 0.05, 0.05, 0.01); m.box(M.gun, 0, e - 0.42, -0.09, 0.05, 0.05, 0.05, 0.01);
    const f = new THREE.Shape(); f.moveTo(-0.055, e - 0.21); f.lineTo(0.055, e - 0.21); f.lineTo(0.062, e); f.absarc(0, e, 0.062, 0, Math.PI, false); f.closePath(); f.holes.push(hole(0, e, 0.022)); const g = extGeo(f, 0.03, 0.007, 10); for (const s of [-1, 1]) { m.add(g, M.gun, s * 0.076, 0, 0, 0, Math.PI / 2, 0); m.cyl(M.bronzeLathe, s * 0.095, e, 0, 0.04, 0.012, 24, 'x', 0.003); }
  }
  { // 5: wrist
    const m = k(); L.push(m); m.cyl(M.ceramic, 0, 0, 0, 0.06, 0.118, 28, 'x', 0.012); m.lathe(M.ceramic, 0, 0, 0, [[0.05, 0.02], [0.056, 0.06], [0.05, 0.12], [0, 0.12]], 28, 0.006); m.ring(M.bronzeLathe, 0, 0.122, 0, 0.02, 0.052, 0.018, 28);
  }
  { // 6: tool changer, parallel gripper, camera and work light
    const m = k(); L.push(m); m.cyl(M.steelDark, 0, 0.012, 0, 0.05, 0.022, 28); m.cyl(M.bronzeLathe, 0, 0.034, 0, 0.044, 0.018, 28); m.box(M.gun, 0, 0.085, 0, 0.17, 0.085, 0.09, 0.014); m.box(M.ceramic, 0, 0.085, 0.045, 0.12, 0.06, 0.016, 0.006); m.box(along(M.chrome, 0), 0, 0.133, 0, 0.18, 0.014, 0.03, 0.003);
    for (const x of [-0.06, 0.06]) m.bolt(M.steel, x, 0.085, 0.056, 0.007, 'z'); m.cyl(M.gun, 0, 0.1, -0.075, 0.03, 0.08, 20, 'y', 0.005); m.cyl(glow(0xfff0d6, 14, P.TOOL), 0, 0.142, -0.075, 0.022, 0.006, 20); m.ring(M.bronze, 0, 0.141, -0.075, 0.023, 0.03, 0.008, 20); m.cyl(M.black, 0.05, 0.12, 0.062, 0.014, 0.04, 14); m.sph(M.chrome, 0.05, 0.138, 0.062, 0.009, 10); m.cyl(M.copper, -0.095, 0.085, 0, 0.012, 0.03, 12, 'x'); m.cyl(M.copper, -0.095, 0.085, 0.028, 0.009, 0.03, 12, 'x');
  }
  { // 7: gripper finger (instanced twice per arm)
    const m = k(); L.push(m); m.box(M.steelDark, 0.022, 0.158, 0, 0.042, 0.036, 0.056, 0.006); const f = poly([[0.004, 0.17], [0.04, 0.17], [0.04, 0.24], [0.02, 0.33], [0.018, TIP + 0.02], [0.004, TIP + 0.02]], [hole(0.023, 0.2, 0.008)]); m.add(extGeo(f, 0.036, 0.004, 6), M.steel); m.box(M.rubber, 0.002, TIP - 0.02, 0, 0.006, 0.06, 0.03, 0.002);
  }
  return L;
}
const v0 = new Vector3(), v1 = new Vector3(), v2 = new Vector3(), v3 = new Vector3(), mtx = new THREE.Matrix4(), flip = new THREE.Matrix4().makeRotationY(Math.PI), inv = new THREE.Matrix4();

export class Arms {
  group = new THREE.Group(); arms: Arm[] = []; tips: Vector3[] = LAYOUT.map(() => new Vector3());
  private inst: THREE.InstancedMesh[]; private mast: THREE.InstancedMesh; private trolley: THREE.InstancedMesh; private cone: THREE.InstancedMesh; private want = new Array(7).fill(0);
  private hoses: Hoses;
  constructor(mat: THREE.Material, hoses: Hoses, near: Mesher) {
    this.hoses = hoses; const L = links(); this.inst = L.map((m, i) => m.instanced(mat, i === 7 ? 12 : 6));
    const mm = new Mesher(); mm.box(along(M.steel, 1), 0, 1.0, 0, 0.18, 2.0, 0.18, 0.012); for (const x of [-0.095, 0.095]) mm.box(along(M.bronze, 1), x, 1.0, 0, 0.012, 1.96, 0.04, 0.003); for (let i = 0; i < 38; i++) mm.box(M.steelDark, 0, 0.06 + i * 0.05, 0.094, 0.06, 0.024, 0.014, 0.003); mm.box(M.gun, 0, 0.03, 0, 0.5, 0.06, 0.5, 0.015); this.mast = mm.instanced(mat, 2);
    const tr = new Mesher(); tr.box(M.gun, 0, 0.13, 0, 0.56, 0.07, 0.46, 0.015); tr.box(M.gun, 0, -0.1, 0, 0.5, 0.05, 0.42, 0.012); for (const x of [-0.24, 0.24]) { tr.box(M.ceramic, x, 0.02, 0, 0.06, 0.26, 0.4, 0.015); tr.cyl(M.bronze, x * 1.15, 0.02, 0.1, 0.04, 0.02, 20, 'x'); tr.cyl(M.bronze, x * 1.15, 0.02, -0.1, 0.04, 0.02, 20, 'x'); } tr.cyl(M.gun, 0.2, 0.24, 0.12, 0.055, 0.16, 20); tr.box(glow(0xffb35c, 5, P.ACCENT), 0, 0.02, 0.235, 0.12, 0.012, 0.01, 0.003); this.trolley = tr.instanced(mat, 2);
    const cg = new THREE.CylinderGeometry(0.02, 0.3, 0.75, 20, 1, true).translate(0, 0.375, 0); { const p = cg.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); const r = 0.02 + y * 0.3, l = Math.hypot(p.getX(i), p.getZ(i)); p.setXYZ(i, (p.getX(i) / l) * r, y, (p.getZ(i) / l) * r); } }
    this.cone = new THREE.InstancedMesh(cg, fx(`varying vec3 vP; varying vec3 vN, vV; void main(){ vP = position; mat4 M = viewMatrix * modelMatrix * instanceMatrix; vec4 p = M * vec4(position, 1.); vV = -p.xyz; vN = mat3(M) * vec3(position.x, 0., position.z); gl_Position = projectionMatrix * p; }`, `varying vec3 vP, vN, vV; void main(){ float f = abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(vec3(1., .9, .72) * uLv[7] * .11 * f * f * pow(1. - vP.y / .75, 2.), 1.); }`), 6); this.cone.frustumCulled = false; this.cone.renderOrder = 3;
    this.group.add(...this.inst, this.mast, this.trolley, this.cone);
    LAYOUT.forEach((l, i) => {
      const root = new THREE.Object3D(), j = [0, 1, 2, 3, 4, 5].map(() => new THREE.Object3D()), tip = new THREE.Object3D(); root.add(j[0]); for (let k = 1; k < 6; k++) j[k - 1].add(j[k]); j[5].add(tip);
      j[0].position.y = BASE; j[1].position.y = SH - BASE; j[2].position.y = A; j[3].position.y = ROLL; j[4].position.y = B - ROLL; j[5].position.y = NOSE; tip.position.y = TIP;
      const side = Math.sin(l.a) * Math.cos(l.a) > 0 ? 1 : -1, home = l.up ? [0.12, -1.38, 2.72, 0.25, 1.35, 0, 0] : [side * 0.42, -0.72, 2.56, side * 0.3, 1.15, 0.4, 0];
      const hose = [0, 1, 2, 3, 4, 5, 6].map((k) => hoses.add(k % 2 ? M.rubber : k === 2 ? { ...M.enamel, r: 0.5 } : M.rubber, k === 6 ? 0.011 : k % 2 ? 0.015 : 0.019));
      this.arms.push({ up: l.up, a: l.a, root, j, tip, q: [...home], v: new Array(7).fill(0), t: [...home], home, grip: 0.3, gripT: 0.3, target: null, fresh: true, hose, phase: i * 1.7 });
      if (!l.up) near.at(Math.sin(l.a) * 2.98, -60, Math.cos(l.a) * 2.98, l.a + Math.PI, () => { for (const x of [-0.27, 0.27]) { near.box(along(M.steelDark, 2), x, 0.012, 0, 0.12, 0.024, 1.72, 0.004); near.box(along(M.chrome, 2), x, 0.03, 0, 0.045, 0.02, 1.7, 0.004); for (let k = -3; k <= 3; k++) near.bolt(M.steel, x + 0.045, 0.027, k * 0.25, 0.007); } near.box(M.gun, 0, 0.008, 0, 0.36, 0.016, 1.72, 0.004); for (let k = 0; k < 34; k++) near.box(M.steel, 0, 0.018, (k - 16.5) * 0.05, 0.05, 0.012, 0.022, 0.002); for (const z of [-0.88, 0.88]) near.box(M.red, 0, 0.05, z, 0.6, 0.1, 0.05, 0.012); });
    });
    for (const a of this.arms) this.fk(a);
    this.write();
  }
  target(i: number, p: Vector3 | null, grip: number) { const a = this.arms[i]; if (!a) return; if (p) { if (!a.target) { a.target = new Vector3(); a.fresh = true; } a.target.copy(p); } else a.target = null; a.gripT = clamp(grip); }
  /** Track or mast position k (0 parked .. 1 fully advanced). */
  private place(a: Arm, k: number) {
    const r = a.up ? lerp(3.02, 1.7, k) : lerp(3.4, 2.42, k); a.root.position.set(Math.sin(a.a) * r, a.up ? lerp(-55.42, -56.75, k) : -60, Math.cos(a.a) * r);
    a.root.rotation.set(0, a.a + Math.PI, a.up ? Math.PI : 0); a.root.updateMatrix();
  }
  /** Writes joint targets for the gripper at world point p. Returns the shoulder-to-wrist distance. */
  private ik(a: Arm, p: Vector3, k: number, out: number[]) {
    this.place(a, k); inv.copy(a.root.matrix).invert(); const h = clamp((p.y + 60) / 2.4); v0.copy(p).applyMatrix4(inv);
    const yaw = Math.atan2(v0.x, v0.z), tau = a.up ? lerp(0.95, 0.45, h) : lerp(2.3, 1.5, h), rr = Math.hypot(v0.x, v0.z) - Math.sin(tau) * TOOL, v = v0.y - Math.cos(tau) * TOOL - SH;
    const D = Math.hypot(rr, v), d = clamp(D, 0.75, (A + B) * 0.995), phi = Math.atan2(rr, v), c1 = clamp((A * A + d * d - B * B) / (2 * A * d), -1, 1), c2 = clamp((A * A + B * B - d * d) / (2 * A * B), -1, 1);
    out[0] = yaw; out[1] = phi - Math.acos(c1); out[2] = Math.PI - Math.acos(c2); out[3] = 0; out[4] = tau - out[1] - out[2]; out[5] = 0; out[6] = k; return D;
  }
  private fk(a: Arm) { this.place(a, clamp(a.q[6])); a.j[0].rotation.y = a.q[0]; a.j[1].rotation.x = a.q[1]; a.j[2].rotation.x = a.q[2]; a.j[3].rotation.y = a.q[3]; a.j[4].rotation.x = a.q[4]; a.j[5].rotation.y = a.q[5]; a.root.updateMatrixWorld(true); }
  update(dt: number, t: number) {
    const w = this.want;
    for (const a of this.arms) {
      if (a.target) { // advance the carriage only as far as the reach needs
        let lo = 0, hi = 1; if (this.ik(a, a.target, 0, w) > (A + B) * 0.9) { for (let n = 0; n < 9; n++) { const m = (lo + hi) / 2; if (this.ik(a, a.target, m, w) > (A + B) * 0.9) lo = m; else hi = m; } this.ik(a, a.target, hi, w); }
      } else for (let n = 0; n < 7; n++) w[n] = a.home[n] + (n === 5 ? Math.sin(t * 0.35 + a.phase) * 0.5 : n === 0 ? Math.sin(t * 0.21 + a.phase) * 0.03 : n === 4 ? Math.sin(t * 0.27 + a.phase * 2) * 0.05 : 0);
      for (let n = 0; n < 7; n++) {
        const step = n === 6 ? w[n] - a.t[n] : wrap(w[n] - a.t[n]), ff = a.fresh || Math.abs(step) > 0.12 ? 0 : step / Math.max(dt, 1e-3), e = n === 6 ? w[n] - a.q[n] : wrap(w[n] - a.q[n]); a.t[n] = w[n];
        const vd = clamp(ff + e * 5, -VMAX[n], VMAX[n]); a.v[n] += clamp(vd - a.v[n], -AMAX[n] * dt, AMAX[n] * dt); a.q[n] += a.v[n] * dt;
      }
      a.fresh = false; a.grip = damp(a.grip, a.gripT, 7, dt); this.fk(a);
    }
    this.write();
  }
  private write() {
    let up = 0;
    this.arms.forEach((a, i) => {
      const nodes = [a.root, ...a.j]; for (let k = 0; k < 7; k++) this.inst[k].setMatrixAt(i, nodes[k].matrixWorld); const o = lerp(0.052, 0.002, a.grip);
      this.inst[7].setMatrixAt(i * 2, mtx.makeTranslation(o, 0, 0).premultiply(a.j[5].matrixWorld)); this.inst[7].setMatrixAt(i * 2 + 1, mtx.copy(flip).setPosition(-o, 0, 0).premultiply(a.j[5].matrixWorld));
      this.cone.setMatrixAt(i, mtx.makeTranslation(0, 0.146, -0.075).premultiply(a.j[5].matrixWorld)); this.tips[i].setFromMatrixPosition(a.tip.matrixWorld);
      if (a.up) { this.mast.setMatrixAt(up, mtx.makeTranslation(a.root.position.x, a.root.position.y - 0.0, a.root.position.z)); this.trolley.setMatrixAt(up++, mtx.makeRotationY(a.a + Math.PI).setPosition(a.root.position.x, -55.14, a.root.position.z)); }
      const [T, U, E, R, , G] = a.j, h = this.hoses, S = (n: number, f: THREE.Object3D, x: number, y: number, z: number, tx: number, ty: number, tz: number, g: THREE.Object3D, X: number, Y: number, Z: number, TX: number, TY: number, TZ: number) => h.set(a.hose[n], v0.set(x, y, z).applyMatrix4(f.matrixWorld), v1.set(tx, ty, tz).transformDirection(f.matrixWorld).multiplyScalar(Math.hypot(tx, ty, tz)), v2.set(X, Y, Z).applyMatrix4(g.matrixWorld), v3.set(TX, TY, TZ).transformDirection(g.matrixWorld).multiplyScalar(Math.hypot(TX, TY, TZ)));
      S(0, T, -0.13, 0.36, -0.26, 0, 0.05, -0.42, U, -0.14, 0.92, -0.12, 0, -0.4, -0.1); S(1, T, -0.09, 0.36, -0.26, 0, 0.05, -0.38, U, -0.14, 0.92, -0.08, 0, -0.36, -0.08);
      S(2, U, -0.14, 0.98, -0.12, 0, 0.42, -0.14, E, -0.1, -0.02, -0.21, 0, -0.34, -0.12); S(3, U, -0.14, 0.98, -0.08, 0, 0.38, -0.12, E, 0.02, -0.03, -0.24, 0, -0.32, -0.1);
      S(4, E, -0.12, 0.27, -0.2, 0, 0.16, -0.1, R, -0.02, 0.5, -0.12, 0, -0.18, -0.07); S(5, E, 0.12, 0.27, -0.2, 0, 0.16, -0.1, R, 0.02, 0.5, -0.12, 0, -0.18, -0.07); S(6, R, 0, 0.52, -0.12, 0, 0.3, -0.05, G, -0.095, 0.07, -0.02, -0.12, -0.12, -0.12);
    });
    for (const m of this.inst) m.instanceMatrix.needsUpdate = true; this.mast.instanceMatrix.needsUpdate = this.trolley.instanceMatrix.needsUpdate = this.cone.instanceMatrix.needsUpdate = true;
  }
}
