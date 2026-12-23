// The pilot: one skinned undersuit driven by the armour's own joints, so body and armour can never drift apart.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { NOISE, patch } from '../render/shared.ts';
import type { Rig } from './suit.ts';

/** Hides the hood in first person: everything above this rest height is discarded. */
export const PU = { uHead: { value: 9 }, uUnder: { value: 0 } }; // uUnder: 1 while the armour is closed around the body, where hardly any light gets in
const VH = `attribute vec3 color; varying vec3 vO; varying float vAo; varying vec2 vU;`, V1 = `vO = position; vAo = color.r; vU = uv;`;
const FH = `uniform float uHead, uUnder; varying vec3 vO; varying float vAo; varying vec2 vU; ${NOISE}`;
const BUMP = (h: string) => `{ float h_ = ${h}; vec3 dx = dFdx(vViewPosition), dy = dFdy(vViewPosition), r1 = cross(dy, normal), r2 = cross(normal, dx); float det = dot(dx, r1); vec3 g = sign(det) * (dFdx(h_) * r1 + dFdy(h_) * r2); float fw_ = 1. - smoothstep(.0006, .004, length(dx) + length(dy)); normal = normalize(abs(det) * normal - g * fw_); }`;
const DEF: Record<string, [THREE.MeshPhysicalMaterialParameters, string?, string?]> = {
  knit: [{ color: '#121618', roughness: 0.86, sheen: 0.35, sheenRoughness: 0.45, sheenColor: new THREE.Color('#3a4648') }, `vec2 k_ = vU * vec2(420., 300.); k_.x += .25 * sin(k_.y * 3.1416); float kn_ = abs(fract(k_.x) - .5) * 2. * (.6 + .4 * abs(sin(k_.y * 3.1416))); diffuseColor.rgb *= .74 + .4 * kn_ + .16 * (vnoise3(vO * 30.) - .5);`, `kn_ * .00022`],
  glove: [{ color: '#0e1011', roughness: 0.7, sheen: 0.4, sheenRoughness: 0.5, sheenColor: new THREE.Color('#4b5556') }, `float g_ = vnoise3(vO * 1300.); diffuseColor.rgb *= .8 + .4 * g_;`, `g_ * .00010`],
  panel: [{ color: '#4e2213', roughness: 0.62, sheen: 0.3, sheenColor: new THREE.Color('#7a4a38') }, `vec2 k_ = fract(vU * 230.) - .5; float w_ = max(step(.34, abs(k_.x)), step(.34, abs(k_.y))); diffuseColor.rgb *= .84 + .2 * w_ + .2 * (vnoise3(vO * 46.) - .5);`, `w_ * .00008`],
  goggle: [{ color: '#0a0b0b', roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.02, iridescence: 0.5, iridescenceIOR: 1.6 }],
  trim: [{ color: '#c08052', metalness: 1, roughness: 0.28 }, `diffuseColor.rgb *= .85 + .3 * vnoise3(vO * 80.);`],
  rub: [{ color: '#090a0a', roughness: 0.74 }, `diffuseColor.rgb *= .8 + .5 * vnoise3(vO * 60.);`],
};

export class Pilot {
  group = new THREE.Group(); mats: THREE.MeshPhysicalMaterial[] = []; private hood: THREE.Mesh[] = [];
  async load(rig: Rig) {
    const g = await new GLTFLoader().loadAsync('/assets/pilot.glb');
    const names = Object.keys(rig.j).filter((n) => !/^(vane|fin|flap|shoulder)/.test(n)), P = (n: string) => rig.rest[n];
    // bone segments in rest pose; the skin follows whichever is nearest, blending across joints
    const segs: { b: number; a: THREE.Vector3; e: THREE.Vector3; s: number; arm: boolean }[] = []; const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const kid: Record<string, string> = { neck: 'head', upperarm: 'forearm', forearm: 'hand', thigh: 'shin', shin: 'foot', foot: 'toe', clavicle: 'upperarm' };
    names.forEach((n, b) => {
      const [base, sd] = n.split('_'), sf = sd ? '_' + sd : '', x = sd === 'R' ? -1 : 1, fin = /\d$/.test(base) && !/spine/.test(base); const add = (a: THREE.Vector3, e: THREE.Vector3) => segs.push({ b, a, e, arm: fin || /arm|hand/.test(base), s: fin ? 0.0035 : base === 'hand' ? 0.006 : 0.016 });
      if (base === 'pelvis') { add(v(-0.07, 1.03, 0), v(0.07, 1.03, 0)); add(v(0, 0.98, -0.03), v(0, 1.08, 0)); }
      else if (base === 'spine1') add(v(0, 1.17, 0), v(0, 1.27, 0)); else if (base === 'spine2') { add(v(0, 1.36, 0), v(0, 1.56, 0)); add(v(-0.09, 1.44, 0), v(0.09, 1.44, 0)); }
      else if (base === 'head') add(v(0, 1.75, 0), v(0, 1.92, 0)); else if (base === 'toe') add(P(n), P(n).clone().add(v(0, 0, 0.08))); else if (base === 'clavicle') add(v(0.11 * x, 1.53, 0), v(0.19 * x, 1.525, 0));
      else if (base === 'hand') add(P(n), P(n).clone().add(v(0, -0.085, 0))); else if (fin) { const nx = P(base.slice(0, -1) + (+base.slice(-1) + 1) + sf); add(P(n), nx ?? P(n).clone().add(v(0, -0.02, 0))); }
      else add(P(n), P(kid[base] + sf));
    });
    const bones = names.map((n) => rig.j[n]) as THREE.Bone[], inv = names.map((n) => new THREE.Matrix4().makeTranslation(-P(n).x, -P(n).y, -P(n).z)), sk = new THREE.Skeleton(bones, inv);
    const p = v(0, 0, 0), q = v(0, 0, 0), ln = new THREE.Line3();
    g.scene.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh) return; const geo = m.geometry, pos = geo.attributes.position, n = pos.count, SI = new Uint8Array(n * 4), SW = new Float32Array(n * 4), d = new Float32Array(names.length);
      for (let i = 0; i < n; i++) {
        p.fromBufferAttribute(pos, i); d.fill(9); const sc = new Float32Array(names.length);
        for (const s of segs) { if (p.x * s.a.x < -0.004 && Math.abs(s.a.x) > 0.1) continue; if (s.arm ? Math.abs(p.x) < (p.y > 1.2 ? 0.195 : 0.203) : p.y < 1.4 && Math.abs(p.x) > 0.203) continue; ln.set(s.a, s.e).closestPointToPoint(p, true, q); const k = q.distanceTo(p); if (k < d[s.b]) { d[s.b] = k; sc[s.b] = s.s; } }
        const ix = [...d.keys()].sort((a, b) => d[a] - d[b]).slice(0, 4), m0 = d[ix[0]]; let t = 0; const w = ix.map((k) => { const x = Math.exp(-(d[k] - m0) / Math.max(sc[k], sc[ix[0]])); t += x; return x; });
        ix.forEach((k, j) => { SI[i * 4 + j] = k; SW[i * 4 + j] = w[j] / t; });
      }
      geo.setAttribute('skinIndex', new THREE.BufferAttribute(SI, 4)); geo.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4)); const c = geo.attributes.color; if (c.itemSize === 4) { const a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a[i * 3] = c.getX(i); geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); }
      const name = (m.material as THREE.Material).name, [par, col, h] = DEF[name];
      const mat = patch(new THREE.MeshPhysicalMaterial(par), { key: 'pilot-' + name, uniforms: PU, vHead: VH, vertex: V1, fHead: FH, color: 'if (vO.y > uHead) discard;' + (col ?? ''), normal: h && BUMP(h), ao: `reflectedLight.indirectDiffuse *= vAo; reflectedLight.indirectSpecular *= vAo; reflectedLight.directDiffuse *= mix(1., vAo, .4); { float u_ = 1. - .88 * uUnder * smoothstep(1.54, 1.48, vO.y); reflectedLight.indirectDiffuse *= u_; reflectedLight.indirectSpecular *= u_; reflectedLight.directDiffuse *= u_; reflectedLight.directSpecular *= u_; }` });
      const s = new THREE.SkinnedMesh(geo, mat); s.bind(sk, new THREE.Matrix4()); s.bindMode = THREE.DetachedBindMode; s.frustumCulled = false; s.castShadow = s.receiveShadow = true; s.matrixAutoUpdate = false; this.group.add(s); this.mats.push(mat);
    });
  }
}
