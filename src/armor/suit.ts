// Loads the armour asset, mirrors it, and renders every component as one bone of a GPU-skinned batch (one draw call per material).
import * as THREE from 'three';
import { MeshoptSimplifier } from 'meshoptimizer';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clamp, lerp } from '../core/math.ts';
import { SU, buildMaterials, depthMaterial, setCut } from './materials.ts';

export interface Meta { id: string; label: string; joint: string; layer: number; ex: number[]; seq: number; fn: string; links: string[]; hinge: null | { p: number[]; axis: number[]; a: number; lift: number[] }; group: string; power: number; mass: number; mats: string[]; tris: number; center: number[]; size: number[]; sided: boolean }
const STUFF: Record<string, string> = { primary: 'Titanium aluminide plate, clear-coated', secondary: 'Copper-titanium plate, clear-coated', ceramic: 'Zirconia ceramic plate', shade: 'Titanium plate, graphite-coated', visor: 'Laminated sapphire visor', accent: 'Brushed titanium', copper: 'Drawn copper', frame: 'Forged maraging steel', titan: 'Forged titanium', carbon: 'Woven carbon fibre', heat: 'Inconel, heat-tinted', nozzle: 'Hafnium carbide liner', pad: 'Silicone foam', rubber: 'Fluorosilicone seal', chrome: 'Hard-chromed steel', board: 'Polyimide circuit board', glass: 'Laminated sapphire', coreglass: 'Fused quartz', lens: 'Chalcogenide lens' };
/** What a part is made of, main material first. */
export const materialOf = (c: Component) => c.meta.mats.map((m) => STUFF[m]).filter(Boolean).slice(0, 2).join(', ');
export const LAYERS = ['Outer armour', 'Drives and thrusters', 'Joints and core', 'Internal frame'];

const LOD_SHADE = 0.012; // how many metres of outline error one full unit of shading error is worth
export class Component {
  id: string; label: string; meta: Meta; index: number; side: 0 | 1 | -1; // -1 = right (mirrored)
  joint: THREE.Object3D; node = new THREE.Object3D();
  links: Component[] = [];
  center = new THREE.Vector3(); ex = new THREE.Vector3(); mass: number;
  // live state
  attached = true; condition = 1; temp = 24; watts = 0; throttle = 0;
  sep = 0; // 0 seated .. 1 fully separated (animated)
  open = 0; // access hinge 0..1
  offset = new THREE.Vector3(); spin = new THREE.Quaternion(); // manual placement relative to the seat, joint space
  alpha = 1; alphaTo = 1; hi = 0; hiTo = 0; hidden = false;
  geos: { mat: string; geo: THREE.BufferGeometry }[] = [];
  constructor(meta: Meta, index: number, side: 0 | 1 | -1, joint: THREE.Object3D) {
    this.meta = meta; this.index = index; this.side = side; this.joint = joint; this.mass = meta.mass;
    this.id = side ? `${meta.id}_${side > 0 ? 'L' : 'R'}` : meta.id;
    this.label = side ? `${side > 0 ? 'Left' : 'Right'} ${/^[A-Z]{2}/.test(meta.label) ? meta.label : meta.label[0].toLowerCase() + meta.label.slice(1)}` : meta.label;
    const m = side < 0 ? -1 : 1;
    this.center.set(meta.center[0] * m, meta.center[1], meta.center[2]); this.ex.set(meta.ex[0] * m, meta.ex[1], meta.ex[2]);
    joint.add(this.node);
  }
}

export class Rig {
  root = new THREE.Object3D(); j: Record<string, THREE.Object3D> = {}; rest: Record<string, THREE.Vector3> = {};
  constructor(joints: Record<string, { parent: string | null; pos: number[] }>) {
    const sided = (n: string) => joints[n].pos[0] > 1e-3, mk = (n: string, src: string, par: string | null, m: number) => {
      const o = new THREE.Bone(); o.name = n; const p = new THREE.Vector3(joints[src].pos[0] * m, joints[src].pos[1], joints[src].pos[2]);
      this.rest[n] = p; const pp = par ? this.rest[par] : new THREE.Vector3(); o.position.copy(p).sub(pp); (par ? this.j[par] : this.root).add(o); this.j[n] = o; };
    for (const [n, d] of Object.entries(joints)) if (sided(n)) for (const s of ['L', 'R']) mk(`${n}_${s}`, n, d.parent ? (sided(d.parent) ? `${d.parent}_${s}` : d.parent) : null, s === 'L' ? 1 : -1); else mk(n, n, d.parent, 1);
  }
}

const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), V2 = new THREE.Vector3(), I3 = new THREE.Vector3(1, 1, 1);

export class Suit {
  rig!: Rig; root = new THREE.Group(); skin = new THREE.Group(); // root carries the bones; the skin stays at the origin because its vertices already land in world space
  comps: Component[] = []; by: Record<string, Component> = {}; meshes: THREE.SkinnedMesh[] = [];
  explode = 0; // 0..1 slider value actually shown
  dry = 0; // kg of all installed components
  private data!: Float32Array; private tex!: THREE.DataTexture; private skeleton!: THREE.Skeleton;

  async load(onProgress: (k: number) => void) {
    await MeshoptSimplifier.ready;
    const [doc, gltf] = await Promise.all([fetch('/assets/kestrel.json').then((r) => r.json()), new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('/assets/kestrel.glb', (e) => onProgress(e.loaded / (e.total || 2e7)))]);
    this.rig = new Rig(doc.joints); this.root.add(this.rig.root);
    const src: Record<string, THREE.Mesh[]> = {}; gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; let n: THREE.Object3D = m; while (n.parent && n.parent !== gltf.scene) n = n.parent; (src[n.name] ??= []).push(m); });
    for (const meta of doc.components as Meta[]) for (const s of (meta.sided ? [1, -1] : [0]) as (0 | 1 | -1)[]) {
      const jn = this.rig.j[meta.joint] ? meta.joint : `${meta.joint}_${s > 0 ? 'L' : 'R'}`; const c = new Component(meta, this.comps.length, s, this.rig.j[jn]); this.comps.push(c); this.by[c.id] = c; }
    for (const c of this.comps) for (const l of c.meta.links) { const sfx = c.side < 0 ? '_R' : '_L'; for (const t of this.by[l] ? [l] : c.side ? [l + sfx] : [l + '_L', l + '_R']) if (this.by[t] && this.by[t] !== c && !c.links.includes(this.by[t])) c.links.push(this.by[t]); }
    // merge by material: each vertex carries its component index as skin index
    const mats = buildMaterials(), groups: Record<string, { g: THREE.BufferGeometry; c: Component }[]> = {};
    for (const c of this.comps) for (const m of src[c.meta.id] ?? []) { const name = (m.material as THREE.Material).name; let g = m.geometry; g.applyMatrix4(M4.identity()); if (c.side < 0) g = mirror(g); c.geos.push({ mat: name, geo: g }); (groups[name] ??= []).push({ g, c }); }
    this.data = new Float32Array(256 * 2 * 4); this.tex = new THREE.DataTexture(this.data, 256, 2, THREE.RGBAFormat, THREE.FloatType); SU.uComp.value = this.tex;
    this.skeleton = new THREE.Skeleton(this.comps.map((c) => c.node as THREE.Bone), this.comps.map(() => new THREE.Matrix4())); const depth = depthMaterial();
    for (const [name, list] of Object.entries(groups)) {
      let nv = 0, ni = 0; for (const { g } of list) { nv += g.attributes.position.count; ni += g.index!.count; }
      const P = new Float32Array(nv * 3), N = new Int8Array(nv * 4), T = new Float32Array(nv * 2), B = new Uint8Array(nv * 4), S = new Uint8Array(nv * 4), Wt = new Uint8Array(nv * 4), X = new Uint32Array(ni); let v = 0, i = 0;
      for (const { g, c } of list) { const p = g.attributes.position, n = g.attributes.normal, t = g.attributes.uv, b = g.attributes.color, k = p.count;
        for (let a = 0; a < k; a++) { const o = v + a; P[o * 3] = p.getX(a); P[o * 3 + 1] = p.getY(a); P[o * 3 + 2] = p.getZ(a); N[o * 4] = n.getX(a) * 127; N[o * 4 + 1] = n.getY(a) * 127; N[o * 4 + 2] = n.getZ(a) * 127; T[o * 2] = t.getX(a); T[o * 2 + 1] = t.getY(a); B[o * 4] = b.getX(a) * 255; B[o * 4 + 1] = b.getY(a) * 255; B[o * 4 + 2] = b.getZ(a) * 255; S[o * 4] = c.index; Wt[o * 4] = 255; }
        const x = g.index!; for (let a = 0; a < x.count; a++) X[i + a] = x.getX(a) + v; v += k; i += x.count; }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(T, 2)); g.setAttribute('bake', new THREE.BufferAttribute(B, 4, true)); g.setAttribute('skinIndex', new THREE.BufferAttribute(S, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(Wt, 4, true)); g.setIndex(new THREE.BufferAttribute(X, 1));
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 6);
      const mat = mats[name]; const m = new THREE.SkinnedMesh(g, mat); m.name = 'suit-' + name; m.bind(this.skeleton, new THREE.Matrix4()); m.bindMode = THREE.DetachedBindMode; m.frustumCulled = false; m.layers.set(mat.userData.layer);
      m.castShadow = !mat.userData.layer; m.receiveShadow = true; this.lod(m); m.customDepthMaterial = depth; this.meshes.push(m); this.skin.add(m); m.matrixAutoUpdate = false; }
  }

  /** Appends two lighter copies of the triangles to the same index buffer. `mid` also guards shading (normals, baked wear and cavities), because that is what the flight camera sees; `low` keeps only the outline, for shadows and distance. */
  private lod(m: THREE.SkinnedMesh) {
    const g = m.geometry, full = g.index!.array as Uint32Array, P = g.attributes.position.array as Float32Array, N = g.attributes.normal, B = g.attributes.bake, n = N.count, A = new Float32Array(n * 6);
    for (let i = 0, o = 0; i < n; i++) { A[o++] = N.getX(i); A[o++] = N.getY(i); A[o++] = N.getZ(i); A[o++] = B.getX(i); A[o++] = B.getY(i); A[o++] = B.getZ(i); }
    const part = (k: number) => Math.floor((full.length * k) / 3) * 3, [mid] = MeshoptSimplifier.simplifyWithAttributes(full, P, 3, A, 6, [1, 1, 1, 1.5, 4, 1].map((w) => w * LOD_SHADE), null, part(0.4), 0.002, ['ErrorAbsolute', 'Prune']);
    const [low] = MeshoptSimplifier.simplify(full, P, 3, part(0.16), 0.0022, ['ErrorAbsolute', 'Prune']);
    const all = new Uint32Array(full.length + mid.length + low.length); all.set(full); all.set(mid, full.length); all.set(low, full.length + mid.length); g.setIndex(new THREE.BufferAttribute(all, 1));
    const lv = (m.userData.lv = [[0, full.length], [full.length, mid.length], [full.length + mid.length, low.length]]); g.setDrawRange(0, full.length);
    m.onBeforeShadow = () => g.setDrawRange(lv[2][0], lv[2][1]); m.onAfterShadow = () => this.range(m);
  }
  private range(m: THREE.SkinnedMesh) { const [a, n] = m.userData.lv[this.level]; m.geometry.setDrawRange(a, n); }
  level = 0;
  /** Picks a lighter mesh once the camera is far enough that the difference is under a pixel; the gap between in and out stops flicker at the border. */
  detail(d: number) { const l = d > (this.level > 1 ? 13 : 15) ? 2 : d > (this.level > 0 ? 3.6 : 4.2) ? 1 : 0; if (l !== this.level) { this.level = l; this.meshes.forEach((m) => this.range(m)); } }

  /** Writes component transforms (seat -> hinge -> separation -> manual offset) and per-component shader data. */
  update(dt: number) {
    let mass = 0, cut = SU.uSection.value.w < 1e5; const d = this.data, k = 1 - Math.exp(-dt * 9), kh = 1 - Math.exp(-dt * 16);
    for (const c of this.comps) {
      if (c.attached) mass += c.mass;
      const n = c.node; n.position.set(0, 0, 0); n.quaternion.identity();
      const h = c.meta.hinge; if (h && c.open > 0.001) {
        const m = c.side < 0 ? -1 : 1, e = c.open; V.set(h.axis[0], h.axis[1] * m, h.axis[2] * m); Q.setFromAxisAngle(V, (h.a * Math.PI / 180) * clamp((e - 0.12) / 0.88)); V2.set(h.p[0] * m, h.p[1], h.p[2]);
        n.quaternion.copy(Q); n.position.copy(V2).applyQuaternion(Q).negate().add(V2); const l = clamp(e / 0.35); n.position.x += h.lift[0] * m * l; n.position.y += h.lift[1] * l; n.position.z += h.lift[2] * l; }
      if (c.sep > 0.0001) this.seatOffset(c, c.sep, n);
      if (c.offset.lengthSq() || c.spin.w < 1) { V.copy(c.center).applyQuaternion(c.spin); n.quaternion.premultiply(c.spin); n.position.applyQuaternion(c.spin).add(c.center).sub(V).add(c.offset); }
      c.alpha += (c.alphaTo - c.alpha) * k; if (Math.abs(c.alpha - c.alphaTo) < 0.004) c.alpha = c.alphaTo; c.hi += (c.hiTo - c.hi) * kh;
      const o = c.index * 4, q = 1024 + o; if (!c.hidden && c.alpha < 0.996 && c.alpha > 0.004) cut = true; const away = Math.min(1, c.sep * 4 + c.offset.length() * 12 + c.open);
      d[o] = away; d[o + 1] = c.hi; d[o + 2] = c.hidden ? 0 : c.alpha; d[o + 3] = c.temp; d[q] = c.throttle; d[q + 1] = 1 - c.condition;
    }
    setCut(cut); this.dry = mass; this.tex.needsUpdate = true; SU.uFrame.value++;
  }
  /** Path of a part leaving its seat: straight out along its own axis first, then spreading with its limb; screws turn. */
  private seatOffset(c: Component, s: number, n: THREE.Object3D) {
    const g = c.meta.group, a = s * s * (3 - 2 * s), far = 0.34 + 0.1 * (3 - c.meta.layer), limb = Math.max(0, s - 0.15) / 0.85, L = limb * limb * (3 - 2 * limb), m = c.side || 0;
    V.copy(c.ex).multiplyScalar(far * a);
    if (g === 'arm' || g === 'hand') V.x += m * 0.34 * L; if (g === 'hand') V.y -= 0.22 * L; if (g === 'leg') V.x += m * 0.2 * L; if (g === 'head') V.y += 0.26 * L;
    if (/^(foot|toe)/.test(c.joint.name)) V.y -= 0.0 * L; if (c.meta.joint === 'shin' || c.meta.joint.startsWith('flap')) V.y -= 0.12 * L; if (c.meta.joint === 'foot' || c.meta.joint === 'toe') V.y -= 0.3 * L;
    n.position.add(V);
    if (/thruster|joint|wrist|ankle|core$|sensor/.test(c.meta.id)) { V2.copy(c.ex).normalize(); Q.setFromAxisAngle(V2, lerp(0, Math.PI * 0.75, clamp(s / 0.3))); V.copy(c.center).applyQuaternion(Q); n.quaternion.premultiply(Q); n.position.add(c.center).sub(V); }
  }
  /** Nearest visible component under a world ray, using the real triangles. */
  pick(ray: THREE.Ray, skip?: Component): { c: Component; point: THREE.Vector3; dist: number } | null {
    let best: { c: Component; point: THREE.Vector3; dist: number } | null = null; const inv = new THREE.Matrix4(), r = new THREE.Ray(), a = new THREE.Vector3(), b = new THREE.Vector3(), e = new THREE.Vector3(), hit = new THREE.Vector3(), sph = new THREE.Sphere();
    for (const c of this.comps) { if (c.hidden || c.alpha < 0.4 || c === skip) continue; const s = c.meta.size; sph.center.copy(c.center).applyMatrix4(c.node.matrixWorld); sph.radius = Math.hypot(s[0], s[1], s[2]) / 2 + 0.01; if (!ray.intersectsSphere(sph)) continue;
      inv.copy(c.node.matrixWorld).invert(); r.copy(ray).applyMatrix4(inv);
      for (const { geo } of c.geos) { const p = geo.attributes.position, x = geo.index!; for (let i = 0; i < x.count; i += 3) { a.fromBufferAttribute(p, x.getX(i)); b.fromBufferAttribute(p, x.getX(i + 1)); e.fromBufferAttribute(p, x.getX(i + 2)); if (r.intersectTriangle(a, b, e, false, hit)) { hit.applyMatrix4(c.node.matrixWorld); const d = hit.distanceTo(ray.origin); if (dot4(SU.uSection.value, hit) && (!best || d < best.dist)) best = { c, point: hit.clone(), dist: d }; } } } }
    return best;
  }
  worldCenter(c: Component, out = new THREE.Vector3()) { return out.copy(c.center).applyMatrix4(c.node.matrixWorld); }
}
const dot4 = (p: THREE.Vector4, v: THREE.Vector3) => p.x * v.x + p.y * v.y + p.z * v.z < p.w;
function mirror(g: THREE.BufferGeometry) {
  const o = g.clone(); for (const k of ['position', 'normal']) { const a = o.attributes[k]; for (let i = 0; i < a.count; i++) a.setX(i, -a.getX(i)); }
  const x = o.index!; for (let i = 0; i < x.count; i += 3) { const t = x.getX(i + 1); x.setX(i + 1, x.getX(i + 2)); x.setX(i + 2, t); } return o;
}
export { I3 };
