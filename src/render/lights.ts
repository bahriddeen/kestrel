// The fixed light rig. Counts never change, so shaders never recompile mid-game; the rig is re-aimed per zone.
import * as THREE from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import type { Quality } from './pipeline.ts';

export class Lights {
  sun = new SunLight(0xffffff, 0);
  spots = [0, 1].map(() => new THREE.SpotLight(0xffffff, 0, 60, 0.6, 0.6, 1.6));
  points = Array.from({ length: 6 }, () => new THREE.PointLight(0xffffff, 0, 20, 1.8));
  hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 0);
  split = 34;
  constructor(scene: THREE.Scene) {
    const sh = this.sun.shadow as any;
    // three picks the first cascade boundary from near/far; pin it so the suit always gets the sharp cascade.
    Object.defineProperty(sh._cascadeSplits, 1, { get: () => this.split, set: () => {} });
    this.sun.castShadow = true; sh.bias = -0.0004; sh.normalBias = 0.06; sh.radius = 1.6;
    for (const s of this.spots) { s.castShadow = true; s.shadow.mapSize.set(2048, 2048); s.shadow.bias = -0.0006; s.shadow.normalBias = 0.012; s.shadow.radius = 2.4; s.shadow.camera.near = 0.4; scene.add(s, s.target); }
    scene.add(this.sun, ...this.points, this.hemi);
  }
  quality(q: Quality) {
    const sh = this.sun.shadow; sh.mapSize.set(q.shadow, q.shadow); sh.camera.far = q.shadowFar; sh.map?.dispose(); (sh as any).map = null;
  }
}
