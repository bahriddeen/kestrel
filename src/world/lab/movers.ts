// Sliding door leaves with colliders that travel with them.
import * as THREE from 'three';
import { Vector3 } from 'three';
import type { RAPIER } from '../../core/physics.ts';
import { emit, S } from '../../core/state.ts';
import { clamp, smooth } from '../../core/math.ts';
import { addBox } from '../../core/physics.ts';

export interface Leaf { obj: THREE.Object3D; from: Vector3; travel: Vector3; col: RAPIER.Collider | null; colFrom: Vector3 }
export function leaf(obj: THREE.Object3D, travel: Vector3, size: [number, number, number] | null, centre = new Vector3(), tag = 'metal'): Leaf {
  const p = obj.position; return { obj, from: p.clone(), travel, col: size ? addBox(p.x + centre.x, p.y + centre.y, p.z + centre.z, ...size, { tag }) : null, colFrom: p.clone().add(centre) };
}
const t = new Vector3();
export class SlideDoor {
  k = 0; private was = 0; private leaves: Leaf[]; private centre: Vector3; private range: number; private time: number;
  constructor(leaves: Leaf[], centre: Vector3, range: number, time: number) { this.leaves = leaves; this.centre = centre; this.range = range; this.time = time; }
  near(range = this.range) { const p = S.player.pos; return Math.hypot(p.x - this.centre.x, p.z - this.centre.z) < range && Math.abs(p.y - this.centre.y) < 4; }
  /** open: true/false, or undefined to follow the player's proximity (with hysteresis). */
  update(dt: number, open: boolean = this.near(this.was ? this.range + 0.6 : this.range)) {
    const goal = open ? 1 : 0; if (goal !== this.was) { this.was = goal; emit('sound', { name: 'door', pos: this.centre }); }
    if (this.k === goal) return; this.k = clamp(this.k + (goal ? dt : -dt) / this.time); const e = smooth(0, 1, this.k);
    for (const l of this.leaves) { l.obj.position.copy(l.from).addScaledVector(l.travel, e); l.col?.setTranslation(t.copy(l.colFrom).addScaledVector(l.travel, e)); }
  }
}
