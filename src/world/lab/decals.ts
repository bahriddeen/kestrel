// Painted lettering and engraved numerals: one shared canvas atlas, one mesh per area, lit by the baked volume.
import * as THREE from 'three';
import { LAB_LIGHT, LU } from './material.ts';
import { NOISE, U } from '../../render/shared.ts';

const SIZE = 2048, cv = document.createElement('canvas'); cv.width = cv.height = SIZE;
const cx = cv.getContext('2d')!, tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
let penX = 4, penY = 4, rowH = 0; const known = new Map<string, number[]>();
const FONT = '"Avenir Next", "Futura", "Century Gothic", "Helvetica Neue", sans-serif';

/** Reserves an atlas cell and draws into it. Returns [u0, v0, u1, v1, aspect]. */
function cell(key: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const old = known.get(key); if (old) return old;
  if (penX + w + 4 > SIZE) { penX = 4; penY += rowH + 6; rowH = 0; }
  cx.save(); cx.translate(penX, penY); cx.beginPath(); cx.rect(0, 0, w, h); cx.clip(); draw(cx); cx.restore(); rowH = Math.max(rowH, h);
  const r = [penX / SIZE, 1 - (penY + h) / SIZE, (penX + w) / SIZE, 1 - penY / SIZE, w / h]; penX += w + 6; known.set(key, r); tex.needsUpdate = true; return r;
}
const text = (t: string, px: number, color: string, weight: number, track: number) => {
  cx.font = `${weight} ${px}px ${FONT}`; (cx as any).letterSpacing = `${px * track}px`; const w = Math.ceil(cx.measureText(t).width + px * 0.3);
  return cell(`${t}|${px}|${color}|${weight}`, w, Math.ceil(px * 1.2), (c) => { c.font = `${weight} ${px}px ${FONT}`; (c as any).letterSpacing = `${px * track}px`; c.fillStyle = color; c.textBaseline = 'middle'; c.fillText(t, px * 0.12, px * 0.64); });
};

export class Decals {
  private p: number[] = []; private uv: number[] = []; private n: number[] = []; private i: number[] = [];
  private quad(r: number[], o: THREE.Vector3, ux: THREE.Vector3, uy: THREE.Vector3, w: number, h: number, align: number) {
    const b = this.p.length / 3, nn = new THREE.Vector3().crossVectors(ux, uy);
    for (const [a, c] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { const v = o.clone().addScaledVector(ux, (a - align) * w).addScaledVector(uy, (c - 0.5) * h).addScaledVector(nn, 0.004); this.p.push(v.x, v.y, v.z); this.n.push(nn.x, nn.y, nn.z); this.uv.push(a ? r[2] : r[0], c ? r[3] : r[1]); }
    this.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  /** Lettering on a wall facing `yaw` (0 = facing +Z). h = letter height in metres. */
  wall(t: string, x: number, y: number, z: number, yaw: number, h: number, color = '#e4dccb', o: { weight?: number; align?: number; track?: number; px?: number } = {}) {
    const r = text(t, o.px ?? (h > 0.3 ? 128 : h > 0.08 ? 64 : 40), color, o.weight ?? 600, o.track ?? 0.08); this.quad(r, new THREE.Vector3(x, y, z), new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), new THREE.Vector3(0, 1, 0), h * 1.2 * r[4], h * 1.2, o.align ?? 0.5);
  }
  /** Lettering lying on the floor; up points along (sin yaw, 0, cos yaw). */
  floor(t: string, x: number, y: number, z: number, yaw: number, h: number, color = '#d8c9a8', o: { weight?: number; align?: number; px?: number } = {}) {
    const r = text(t, o.px ?? (h > 0.2 ? 128 : 48), color, o.weight ?? 600, 0.08); this.quad(r, new THREE.Vector3(x, y, z), new THREE.Vector3(-Math.cos(yaw), 0, Math.sin(yaw)), new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), h * 1.2 * r[4], h * 1.2, o.align ?? 0.5);
  }
  /** Any drawing: w and h in metres. */
  art(key: string, pw: number, ph: number, draw: (c: CanvasRenderingContext2D) => void, x: number, y: number, z: number, yaw: number, w: number, flat = false) {
    const r = cell(key, pw, ph, draw), s = Math.sin(yaw), c = Math.cos(yaw); this.quad(r, new THREE.Vector3(x, y, z), flat ? new THREE.Vector3(-c, 0, s) : new THREE.Vector3(c, 0, -s), flat ? new THREE.Vector3(s, 0, c) : new THREE.Vector3(0, 1, 0), w, w / r[4], 0.5);
  }
  mesh(outdoor = false) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setIndex(this.i);
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...U, ...LU, tMap: { value: tex } }, vertexShader: `varying vec2 vUv; varying vec3 vW, vN; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform float uTime, uNight; uniform sampler2D tMap; varying vec2 vUv; varying vec3 vW, vN; ${NOISE} ${LAB_LIGHT}
void main(){ vec4 t = texture2D(tMap, vUv); if (t.a < .01) discard; vec3 d; float f; vec3 E = ${outdoor ? 'vec3(mix(5., .7, uNight))' : 'labE(vW, normalize(vN), d, f) + .25'}; float w = smoothstep(.75, .4, fbm(vW.xy * 7. + vW.z * 9.) * .7 + vnoise(vW.xz * 60. + vW.y * 60.) * .3); gl_FragColor = vec4(t.rgb / max(t.a, .01) * E * .3183, t.a * (.55 + .4 * w)); }` });
    const o = new THREE.Mesh(g, m); this.p = []; this.uv = []; this.n = []; this.i = []; return o;
  }
}
