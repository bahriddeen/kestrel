// Flexible hoses and cables: instanced cubic Bezier tubes bent in the vertex shader, one draw call for the whole lab.
import * as THREE from 'three';
import type { Vector3 } from 'three';
import { labMaterial } from './material.ts';
import type { Mat } from './kit.ts';

const SEG = 18, RAD = 8;
export class Hoses {
  readonly mesh: THREE.Mesh; count = 0;
  private a: THREE.InstancedBufferAttribute[]; private c: THREE.InstancedBufferAttribute; private p: THREE.InstancedBufferAttribute; private g: THREE.InstancedBufferGeometry;
  constructor(max: number) {
    const g = (this.g = new THREE.InstancedBufferGeometry()), pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= SEG; i++) for (let j = 0; j <= RAD; j++) { pos.push(i / SEG, (j / RAD) * Math.PI * 2, 0); if (i && j) { const q = i * (RAD + 1) + j, r = q - RAD - 1; idx.push(r - 1, q - 1, q, r - 1, q, r); } }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    this.a = ['hA', 'hB', 'hC', 'hD'].map((n) => { const t = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); t.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, t); return t; });
    this.c = new THREE.InstancedBufferAttribute(new Uint8Array(max * 4), 4, true); this.p = new THREE.InstancedBufferAttribute(new Uint8Array(max * 4), 4, true); g.setAttribute('aC', this.c); g.setAttribute('aP', this.p); g.instanceCount = 0;
    const m = labMaterial({ key: 'hose', vHead: 'attribute vec4 hA, hB, hC, hD;', vertex: 'transformed = hP + objectNormal * hA.w * (1. + hB.w * sin(position.x * hC.w));',
      vNormal: `vec3 hP, objectNormal; { float t = position.x, u = 1. - t; hP = u*u*u*hA.xyz + 3.*u*u*t*hB.xyz + 3.*u*t*t*hC.xyz + t*t*t*hD.xyz; vec3 T = normalize(u*u*(hB.xyz-hA.xyz) + 2.*u*t*(hC.xyz-hB.xyz) + t*t*(hD.xyz-hC.xyz) + 1e-6); vec3 n0 = normalize(cross(T, vec3(.383,.217,.898))), b0 = cross(T, n0); objectNormal = cos(position.y) * n0 + sin(position.y) * b0; }` });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true;
  }
  add(m: Mat, r: number): number {
    const i = this.count++, c = new THREE.Color(m.c); this.g.instanceCount = this.count; this.a[0].array[i * 4 + 3] = r;
    [c.r, c.g, c.b].forEach((v, k) => { this.c.array[i * 4 + k] = Math.round(Math.sqrt(v) * 255); }); this.c.array[i * 4 + 3] = m.p; this.p.array[i * 4] = m.m * 255; this.p.array[i * 4 + 1] = m.r * 255; this.p.array[i * 4 + 3] = 1; return i;
  }
  /** Ends p and q, leaving along tp and arriving along tq (vectors scaled to the bulge wanted). */
  set(i: number, p: Vector3, tp: Vector3, q: Vector3, tq: Vector3) {
    const k = i * 4, A = this.a[0].array, B = this.a[1].array, C = this.a[2].array, D = this.a[3].array; A[k] = p.x; A[k + 1] = p.y; A[k + 2] = p.z; B[k] = p.x + tp.x; B[k + 1] = p.y + tp.y; B[k + 2] = p.z + tp.z; C[k] = q.x + tq.x; C[k + 1] = q.y + tq.y; C[k + 2] = q.z + tq.z; D[k] = q.x; D[k + 1] = q.y; D[k + 2] = q.z;
  }
  flush() { for (const t of this.a) t.needsUpdate = true; }
}
