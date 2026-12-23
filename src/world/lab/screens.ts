// Live canvas screens. Each redraws about four times a second, one per frame at most, so uploads never bunch up.
import * as THREE from 'three';
import { S } from '../../core/state.ts';
import { NOISE, patch } from '../../render/shared.ts';

type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;
export class Screens {
  group = new THREE.Group(); private list: { cv: HTMLCanvasElement; g: CanvasRenderingContext2D; tex: THREE.CanvasTexture; draw: Draw; pos: THREE.Vector3; next: number }[] = []; private i = 0;
  add(w: number, h: number, W: number, H: number, pos: THREE.Vector3, rot: THREE.Euler, draw: Draw, bright = 1.5) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d', { alpha: false })!; draw(g, w, h); const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const m = patch(new THREE.MeshStandardMaterial({ color: 0x030505, roughness: 0.12, metalness: 0 }), { key: 'labScreen', uniforms: { tScr: { value: tex }, uB: { value: bright }, uPx: { value: new THREE.Vector2(w, h) } }, vHead: 'varying vec2 vS;', vEnd: 'vS = uv;', fHead: `varying vec2 vS; uniform sampler2D tScr; uniform float uB; uniform vec2 uPx; uniform float uTime; ${NOISE}`,
      surface: 'roughnessFactor = .1 + .12 * smoothstep(.45, .8, fbm(vS * vec2(5., 3.) + 3.));', emissive: `{ vec3 c = texture2D(tScr, vS).rgb; vec2 q = fract(vS * uPx) - .5; float px = max(fwidth(vS.x) * uPx.x, fwidth(vS.y) * uPx.y); c *= mix(1., .72 + .5 * (1. - dot(q, q) * 2.), smoothstep(.6, .15, px)); c *= .985 + .015 * sin(vS.y * 40. - uTime * 3.); vec2 e = smoothstep(vec2(0.), vec2(.012), vS) * smoothstep(vec2(0.), vec2(.012), 1. - vS); totalEmissiveRadiance = c * uB * e.x * e.y; }` });
    const o = new THREE.Mesh(new THREE.PlaneGeometry(W, H), m); o.position.copy(pos); o.rotation.copy(rot); o.receiveShadow = false; this.group.add(o); this.list.push({ cv, g, tex, draw, pos, next: Math.random() * 0.25 });
  }
  update() {
    for (let n = 0; n < this.list.length; n++) { const s = this.list[(this.i = (this.i + 1) % this.list.length)]; if (S.t < s.next || s.pos.distanceToSquared(S.player.pos) > 900) continue; s.next = S.t + 0.25; s.draw(s.g, s.cv.width, s.cv.height); s.tex.needsUpdate = true; return; }
  }
}
