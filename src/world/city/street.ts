// Cars and people: models from assets/blender/cars.py and people.py, their materials, and the pools that draw them at three levels of detail.
import * as THREE from 'three';
import { LAYER, U, hot } from '../../render/shared.ts';
import { kitMat } from './mats.ts';
import { IDLE_N, JOINTS, WALK_N, idlePose, table, walkPose } from './walk.ts';

/** Length, share of the traffic, width, height, wheel radius. */
export const VEH = [
  { name: 'sedan', len: 4.7, w: 0.34, wide: 1.84, high: 1.42, r: 0.33 }, { name: 'suv', len: 4.75, w: 0.24, wide: 1.94, high: 1.7, r: 0.375 }, { name: 'hatch', len: 4.15, w: 0.2, wide: 1.78, high: 1.46, r: 0.315 }, { name: 'taxi', len: 4.7, w: 0.08, wide: 1.84, high: 1.5, r: 0.33 },
  { name: 'van', len: 5.6, w: 0.08, wide: 2.02, high: 2.31, r: 0.36 }, { name: 'truck', len: 8.4, w: 0.04, wide: 2.44, high: 3.5, r: 0.48 }, { name: 'bus', len: 11.8, w: 0.02, wide: 2.52, high: 3.3, r: 0.48 }];
export const PEOPLE = 8;
const CAR_NEAR = 18, CAR_MID = 70, MAN_NEAR = 11, MAN_MID = 36; // metres at which the next simpler model takes over

const G: Record<string, THREE.BufferGeometry> = {}, KIND = { float32: Float32Array, uint32: Uint32Array, int16: Int16Array, int8: Int8Array, uint8: Uint8Array };
async function read(url: string) {
  const res = await fetch(url); if (!res.ok) throw new Error(`${url}: ${res.status}. Run "npm run assets" to build it.`);
  const b = await res.arrayBuffer(), n = new DataView(b).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))).meshes as Record<string, Record<string, [number, number, keyof typeof KIND, number]>>;
  for (const [k, m] of Object.entries(h)) { const g = (G[k] = new THREE.BufferGeometry()); for (const [a, [at, len, type, size]] of Object.entries(m)) { const t = new THREE.BufferAttribute(new KIND[type](b, 4 + n + at, len), size, a === 'normal' || a === 'aCol'); a === 'index' ? g.setIndex(t) : g.setAttribute(a, t); } }
}
/** Must finish before the city is built. */
export const loadStreet = () => Promise.all([read('/assets/cars.bin'), read('/assets/people.bin')]);

// ---------------------------------------------------------------- materials
const V_INST = 'varying vec3 vI; attribute vec2 aX;', E_INST = '\n#ifdef USE_INSTANCING_COLOR\n vI = instanceColor;\n#else\n vI = vec3(1.);\n#endif\n';
/** Instance colour: paint, +2 on r = braking, +2 on g / b = indicator left / right. aX: axle z and wheel radius in mm, (0, -1) for the driver. aDrive: metres driven, 0 = parked. */
const CAR = {
  vHead: `${V_INST} attribute float aDrive;`, vEnd: `${E_INST} if (aDrive == 0.) vA.z = 0.;`, /* parked: lights off */ fHead: 'varying vec3 vI;',
  vertex: `if (aX.y > 0.) { vec2 c_ = aX.yx * .001; float a_ = aDrive / c_.x, s_ = sin(a_), k_ = cos(a_); vec2 q_ = transformed.yz - c_; transformed.yz = c_ + vec2(q_.x * k_ - q_.y * s_, q_.x * s_ + q_.y * k_); objectNormal.yz = vec2(objectNormal.y * k_ - objectNormal.z * s_, objectNormal.y * s_ + objectNormal.z * k_); } else if (aX.y < 0. && aDrive == 0.) transformed = vec3(0.); // no driver in a parked car`,
  color: 'if (fl == 1.) c *= mod(vI, 2.);',
  emissive: 'if (fl == 5.) e *= .06 + .94 * uNight; else if (fl == 6.) e *= max(uNight * .45, step(1.99, vI.x) * 2.2) + .02; else if (fl == 15. || fl == 16.) e = 9. * step(1.99, fl == 15. ? vI.y : vI.z) * step(.5, fract(uTime * 1.5));',
};
const carMat = kitMat('Car', { ...CAR, gloss: 'max(gG, step(.5, vA.w) * step(vA.w, 1.5))' }); // paint mirrors the street, not only the sky
/** Windows and lamp covers of near cars. Reflections are added at full strength over whatever is darkened behind. */
const glassMat = kitMat('CarGlass', { ...CAR, gloss: 'gG', emissive: 'diffuseColor.a = fl == 17. ? .10 : .56; gG = 1.; gF0 = vec3(.06); gK *= 0.;' });
Object.assign(glassMat, { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });

const poses = (n: number, f: (p: number) => number[][]) => { const h = Uint16Array.from(table(n, f), THREE.DataUtils.toHalfFloat), t = new THREE.DataTexture(h, JOINTS * 3, n, THREE.RGBAFormat, THREE.HalfFloatType); t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return { value: t }; };
/** Instance colour: (seed, how much walking, phase of the walk). aX: two joints, share of the first. */
const POSES = { uWalk: poses(WALK_N, walkPose), uIdle: poses(IDLE_N, idlePose) }, texel = (n: number) => (n / (JOINTS * 3)).toFixed(8);
const POSE_V = `uniform sampler2D uWalk, uIdle;
    void joint(sampler2D t, float j, float v, float w, inout vec4 a, inout vec4 b, inout vec4 c){ float x = (j * 3. + .5) * ${texel(1)}; a += texture2D(t, vec2(x, v)) * w; b += texture2D(t, vec2(x + ${texel(1)}, v)) * w; c += texture2D(t, vec2(x + ${texel(2)}, v)) * w; }
    void pose(vec3 who, inout vec3 p, inout vec3 n){ float j0 = mod(aX.x, 16.), j1 = floor(aX.x / 16.), w = aX.y / 255., mv = who.y, vw = who.z + ${(0.5 / WALK_N).toFixed(6)}, vi = uTime / 9. + who.x * 7. + ${(0.5 / IDLE_N).toFixed(6)}; vec4 a = vec4(0.), b = vec4(0.), c = vec4(0.);
      if (mv > .01) { joint(uWalk, j0, vw, w * mv, a, b, c); if (w < .995) joint(uWalk, j1, vw, (1. - w) * mv, a, b, c); }
      if (mv < .99) { joint(uIdle, j0, vi, w * (1. - mv), a, b, c); if (w < .995) joint(uIdle, j1, vi, (1. - w) * (1. - mv), a, b, c); }
      vec4 q = vec4(p, 1.); p = vec3(dot(a, q), dot(b, q), dot(c, q)); n = vec3(dot(a.xyz, n), dot(b.xyz, n), dot(c.xyz, n)); }`;
const manMat = kitMat('Man', {
  uniforms: POSES, vHead: `${V_INST} ${POSE_V}`, vEnd: E_INST, fHead: 'varying vec3 vI;',
  vertex: '#ifdef USE_INSTANCING_COLOR\n pose(instanceColor, transformed, objectNormal);\n#endif',
  // skin and hair tones, then clothes that go together: muted jacket, dark or denim trousers, a light layer beneath
  color: `{ float s = vI.x * 8., t = floor(s), q = fract(s) * 97. + t * 13.; vec3 hue = .5 + .5 * cos(6.283 * (h11(q + 3.) + vec3(0., .33, .67))); float g = h11(q + 7.), k = h11(q + 11.); vec3 cl = mix(vec3(dot(hue, vec3(.33))), hue, .34), st = g < .4 ? vec3(.030,.032,.036) : g < .75 ? vec3(.024,.032,.056) : vec3(.10,.095,.09);
    if (fl == 20.) c *= mix(mix(vec3(.62,.38,.27), vec3(.36,.19,.11), smoothstep(.2, .6, g)), vec3(.12,.06,.038), smoothstep(.62, .95, g));
    else if (fl == 21.) c *= t == 1. ? st : k < .34 ? vec3(.02 + .10 * g) : k < .55 ? mix(vec3(.42,.36,.27), vec3(.20,.15,.10), g) : cl * (.06 + .20 * g);
    else if (fl == 22.) c *= t == 1. ? st : k < .45 ? vec3(.035,.055,.10) * (.6 + 1.2 * g) : k < .8 ? vec3(.022 + .03 * g) : vec3(.23,.19,.14) * (.6 + .5 * g);
    else if (fl == 23.) c *= t == 3. ? mix(vec3(.10,.075,.055), vec3(.30,.28,.26), h11(q + 19.)) : g > .93 ? vec3(.36,.35,.33) : mix(vec3(.016,.012,.010), vec3(.20,.115,.05), pow(h11(q + 17.), 2.5));
    else if (fl == 24.) c *= k < .6 ? vec3(.62,.60,.56) : mix(vec3(.5), hue, .35) * .42;
    else if (fl == 25.) c *= h11(q + 23.) < .7 ? vec3(.028,.024,.022) : vec3(.20,.11,.06);
    else if (fl == 26.) c *= t == 1. ? mix(vec3(.05,.042,.038), vec3(.16,.08,.04), step(.5, h11(q + 29.))) : h11(q + 29.) < .5 ? vec3(.05,.045,.042) : mix(vec3(.24,.13,.07), cl * .3, step(.6, h11(q + 31.))); }`,
});

/** Soft dark patch under everything that stands on the ground: the sun is often behind a tower, and without it cars and people seem to float. */
const blobMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  vertexShader: 'varying vec2 q; void main(){ q = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }',
  fragmentShader: 'varying vec2 q; void main(){ vec2 d = smoothstep(1., .3, abs(q)); gl_FragColor = vec4(0., 0., 0., .75 * d.x * d.y); }' });
const blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0.02, 0);

/** Shadows walk too. */
const manShadow = new THREE.MeshDepthMaterial();
manShadow.onBeforeCompile = (s) => { Object.assign(s.uniforms, U, POSES); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec2 aX; uniform float uTime; ${POSE_V}`).replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef USE_INSTANCING_COLOR\n { vec3 n_ = vec3(0.); pose(instanceColor, transformed, n_); }\n#endif'); };
manShadow.customProgramCacheKey = () => 'manShadow';

// ---------------------------------------------------------------- pools
/** What a pool is for. Only body and shade cast shadows. shade is seen by the sun alone: a simple stand-in for near models and for things behind the camera. */
type Role = 'near' | 'body' | 'far' | 'glass' | 'shade';
class Pool {
  readonly m: THREE.InstancedMesh; n = 0; warm = 0; readonly a: Float32Array; readonly c: Float32Array; readonly d: Float32Array | null;
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, cap: number, drive: boolean, role: Role, root: THREE.Object3D) {
    const g = new THREE.BufferGeometry(); for (const [k, t] of Object.entries(geo.attributes)) g.setAttribute(k, t); g.setIndex(geo.index); // same buffers, own instance data
    const m = (this.m = new THREE.InstancedMesh(g, mat, cap)); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); this.a = m.instanceMatrix.array as Float32Array; this.c = m.instanceColor.array as Float32Array; this.d = drive ? new Float32Array(cap) : null; if (this.d) g.setAttribute('aDrive', new THREE.InstancedBufferAttribute(this.d, 1).setUsage(THREE.DynamicDrawUsage));
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.instanceColor.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.matrixAutoUpdate = false; m.castShadow = role === 'body' || role === 'shade'; if (mat === manMat) m.customDepthMaterial = manShadow; m.receiveShadow = true; m.visible = false; m.count = 0; root.add(m); if (mat.transparent) m.layers.set(LAYER.FX); else hot(m);
    m.onBeforeRender = (_r, scene) => { m.count = role === 'shade' ? 0 : (scene as THREE.Scene).overrideMaterial ? this.warm : this.n; }; // thermal vision: only what is running is warm, and those come first
    m.onAfterRender = () => { m.count = this.n; };
  }
  /** Next free slot, or -1 when full. */
  slot() { return this.n < this.m.instanceMatrix.count ? this.n++ : -1; }
  done() { const m = this.m; m.count = this.n; m.visible = this.n > 0; if (!this.n) return; const up = (b: THREE.BufferAttribute, k: number) => { b.clearUpdateRanges(); b.addUpdateRange(0, this.n * k); b.needsUpdate = true; }; up(m.instanceMatrix, 16); up(m.instanceColor!, 3); if (this.d) up(m.geometry.attributes.aDrive as THREE.BufferAttribute, 1); }
}
/** Draws moving and parked vehicles together. Order per frame: begin, add the moving ones, parked(), add the parked ones, end. */
export class Fleet {
  private p: Pool[][]; private blob: Pool;
  constructor(root: THREE.Object3D) { this.blob = new Pool(blobGeo, blobMat, 400, false, 'glass', root); this.p = VEH.map((v) => { const c = v.w > 0.1 ? 1 : 0.4, P = (g: string, m: THREE.Material, n: number, role: Role) => new Pool(G[v.name + g], m, Math.ceil(n * c), true, role, root); return [P('0', carMat, 70, 'near'), P('1', carMat, 240, 'body'), P('2', carMat, 700, 'far'), P('0g', glassMat, 70, 'glass'), P('1', carMat, 90, 'shade')]; }); }
  begin() { this.blob.n = 0; for (const t of this.p) for (const q of t) q.n = 0; }
  parked() { for (const t of this.p) for (const q of t) q.warm = q.n; }
  /** m: 16 numbers at mi, c: 3 at ci; dist2: squared distance to the eye; seen: inside the view; the others only cast shadows. */
  add(type: number, m: ArrayLike<number>, mi: number, c: ArrayLike<number>, ci: number, drive: number, dist2: number, seen: boolean) {
    const t = this.p[type], l = dist2 > CAR_MID * CAR_MID ? 2 : dist2 > CAR_NEAR * CAR_NEAR ? 1 : 0;
    if (l < 2 && seen) this.ground(m, mi, VEH[type].wide * 1.45, VEH[type].len * 1.16);
    for (const q of !seen ? [t[4]] : l ? [t[l]] : [t[0], t[3], t[4]]) { const k = q.slot(); if (k < 0) continue; for (let i = 0; i < 16; i++) q.a[k * 16 + i] = m[mi + i]; for (let i = 0; i < 3; i++) q.c[k * 3 + i] = c[ci + i]; q.d![k] = drive; }
  }
  /** Contact shadow of the given width and length under something placed by a matrix. */
  ground(m: ArrayLike<number>, mi: number, w: number, l: number) { const k = this.blob.slot(); if (k < 0) return; const a = this.blob.a; for (let i = 0; i < 16; i++) a[k * 16 + i] = m[mi + i] * (i < 3 ? w : i > 7 && i < 11 ? l : 1); }
  end() { for (const t of this.p) for (const q of t) q.done(); }
  /** Last of all: people add their shadows after the cars are done. */
  flush() { this.blob.done(); }
  counts() { return VEH.map((v, i) => [v.name, ...this.p[i].map((q) => q.n)]); }
}
/** Draws people; the seed also picks the body, so each keeps the same looks for life. */
export class Crowd {
  private p: Pool[][]; private fleet: Fleet; private m = new Float32Array(16);
  constructor(root: THREE.Object3D, n: number, fleet: Fleet) { this.fleet = fleet; this.p = Array.from({ length: PEOPLE }, (_, i) => ([[0, 0.12, 'near'], [1, 0.25, 'body'], [2, 0.3, 'far'], [2, 0.15, 'shade']] as [number, number, Role][]).map(([l, k, role]) => new Pool(G[`p${i}${l}`], manMat, Math.max(16, Math.ceil(n * k)), false, role, root))); }
  begin() { for (const t of this.p) for (const q of t) q.n = 0; }
  add(x: number, y: number, z: number, yaw: number, size: number, seed: number, moving: number, phase: number, dist2: number, seen: boolean) {
    const l = dist2 > MAN_MID * MAN_MID ? 2 : dist2 > MAN_NEAR * MAN_NEAR ? 1 : 0, t = this.p[Math.min(PEOPLE - 1, (seed * PEOPLE) | 0)], c = Math.cos(yaw) * size, s = Math.sin(yaw) * size, m = this.m;
    m[0] = c; m[2] = -s; m[5] = size; m[8] = s; m[10] = c; m[12] = x; m[13] = y; m[14] = z; m[15] = 1; if (l < 2 && seen) this.fleet.ground(m, 0, 0.75, 0.85);
    for (const q of !seen ? [t[3]] : l ? [t[l]] : [t[0], t[3]]) { const k = q.slot(); if (k < 0) continue; q.a.set(m, k * 16); q.c[k * 3] = seed; q.c[k * 3 + 1] = moving; q.c[k * 3 + 2] = phase; }
  }
  end() { for (const t of this.p) for (const q of t) { q.warm = q.n; q.done(); } this.fleet.flush(); }
  counts() { return this.p.map((t) => t.map((q) => q.n)); }
}
/** Height of a person against the standard 1.76 m. */
export const sizeOf = (seed: number) => { const s = seed * PEOPLE, f = s - Math.floor(s); return (s < 4 ? 0.98 : 0.92) + 0.09 * ((f * 31) % 1); };
