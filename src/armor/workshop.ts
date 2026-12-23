// Disassembly bench: exploded view, picking, dragging, rotating, isolation, layers, ghost / x-ray, section cut, dependency lines and rebuild.
import * as THREE from 'three';
import { S, WORLD, emit } from '../core/state.ts';
import { clamp, damp, smooth } from '../core/math.ts';
import { LAYER, U } from '../render/shared.ts';
import { SU } from './materials.ts';
import type { Component, Suit } from './suit.ts';

export type View = 'solid' | 'ghost' | 'xray';
const V = new THREE.Vector3(), V2 = new THREE.Vector3(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), PL = new THREE.Plane(), HIT = new THREE.Vector3();
/** Named regions for "disassemble the left arm". */
export const REGIONS: Record<string, (c: Component) => boolean> = {
  helmet: (c) => c.meta.group === 'head' || c.meta.id === 'neck_bellows', chest: (c) => /^(chest|sternum|underbust|collar|core|core_housing|ribs)$/.test(c.meta.id), core: (c) => /^(core|core_housing|sternum|chest)$/.test(c.meta.id),
  back: (c) => /^(back_upper|pack|back_thruster|vane\d|vertebra_\d)$/.test(c.meta.id), torso: (c) => c.meta.group === 'torso',
  'left arm': (c) => c.side > 0 && /arm|hand/.test(c.meta.group), 'right arm': (c) => c.side < 0 && /arm|hand/.test(c.meta.group), arms: (c) => /arm|hand/.test(c.meta.group),
  'left hand': (c) => c.side > 0 && c.meta.group === 'hand', 'right hand': (c) => c.side < 0 && c.meta.group === 'hand', hands: (c) => c.meta.group === 'hand',
  'left leg': (c) => c.side > 0 && c.meta.group === 'leg', 'right leg': (c) => c.side < 0 && c.meta.group === 'leg', legs: (c) => c.meta.group === 'leg',
  'left boot': (c) => c.side > 0 && /^(boot|ankle)/.test(c.meta.id), 'right boot': (c) => c.side < 0 && /^(boot|ankle)/.test(c.meta.id), boots: (c) => /^(boot|ankle)/.test(c.meta.id),
  thrusters: (c) => /thruster/.test(c.meta.id), suit: () => true,
};

export class Workshop {
  suit: Suit; group = new THREE.Group();
  explode = 0; view: View = 'solid'; layers = 0; deps = true; panels = false; isolated = false; sel: Component | null = null; hover: Component | null = null;
  section = { on: false, axis: 'x' as 'x' | 'y' | 'z', pos: 0, flip: false };
  region: string | null = null; busy: null | 'rebuild' | 'strip' = null;
  /** Orbit camera around the focus. */
  orbit = { yaw: 0.5, pitch: 0.12, dist: 3.2, target: new THREE.Vector3(0, WORLD.labFloor + 1.05, 0), to: new THREE.Vector3(0, WORLD.labFloor + 1.05, 0), distTo: 3.2 };
  lift = 0;
  private out = new Map<Component, number>(); // individually separated parts -> distance 0..1
  private queue: { c: Component; at: number }[] = []; private t = 0; private drag: null | { c: Component; mode: 'move' | 'turn' | 'orbit' | 'pan'; moved: number; grab: THREE.Vector3; depth: THREE.Vector3; last: THREE.Vector2 } = null;
  private dots: THREE.InstancedMesh; private plane: THREE.Mesh; private ray = new THREE.Raycaster(); private pickT = 0; private rank = new Map<Component, number>();
  private restore = { x: 0, y: 0 };

  constructor(suit: Suit) {
    this.suit = suit; const by = [0, 1, 2, 3].map((l) => suit.comps.filter((c) => c.meta.layer === l).sort((a, b) => b.meta.seq - a.meta.seq));
    by.forEach((list, l) => list.forEach((c, i) => this.rank.set(c, l * 0.2 + (i / list.length) * 0.16))); // outer shells leave first, frame last
    this.dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0021, 8, 6), new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false }), 700); this.dots.count = 0; this.dots.frustumCulled = false; this.dots.layers.set(LAYER.FX); this.dots.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(2100), 3);
    const pm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uC: SU.uHi, uTime: U.uTime }, vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec2 vU; uniform vec3 uC; uniform float uTime; void main(){ vec2 e = min(vU, 1. - vU) * vec2(1.5, 2.6); float b = smoothstep(.006, .003, min(e.x, e.y)); vec2 g = abs(fract(vU * vec2(15., 26.)) - .5); float l = smoothstep(.485, .5, max(g.x, g.y)) * .12; float s = smoothstep(.02, 0., abs(vU.y - fract(uTime * .22))) * .16; gl_FragColor = vec4(uC * (b * .9 + l + s + .012), 1.); }' });
    this.plane = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.6), pm); this.plane.visible = false; this.plane.layers.set(LAYER.FX); this.group.add(this.dots, this.plane);
  }
  get loose() { return this.suit.comps.filter((c) => !c.attached).length; }
  get intact() { return this.loose === 0; }

  enter() { S.workshop = true; const o = this.orbit; o.target.set(0, WORLD.labFloor + 1.0, 0); o.to.copy(o.target); o.distTo = 3.3; emit('ui'); }
  exit() { S.workshop = false; this.select(null); this.isolated = this.panels = false; this.view = 'solid'; this.layers = 0; this.section.on = false; this.hover = null; emit('ui'); }
  select(c: Component | null) { this.sel = c; if (!c) this.isolated = false; if (c) emit('sound', { name: 'uiClick', pos: this.suit.worldCenter(c) }); emit('ui'); }
  focus(c: Component | null) { const o = this.orbit; if (c) { this.suit.worldCenter(c, o.to); const s = c.meta.size; o.distTo = clamp(Math.hypot(s[0], s[1], s[2]) * 2.6, 0.16, 2.6); } else { o.to.set(0, WORLD.labFloor + 1.02, 0); o.distTo = 3.3; } }

  // ---- separation
  setExplode(k: number) { if (!this.sel && (k > 0.3) !== (this.explode > 0.3)) { this.orbit.to.set(0, WORLD.labFloor + (k > 0.3 ? 1.55 : 1.02), 0); this.orbit.distTo = 3.3; } this.explode = clamp(k); this.queue.length = 0; this.busy = null; emit('ui'); }
  /** Takes a region apart in service order (last fitted comes off first). Returns how many parts moved. */
  strip(region: string) {
    const f = REGIONS[region]; if (!f) return 0; const list = this.suit.comps.filter((c) => f(c) && c.attached).sort((a, b) => b.meta.seq - a.meta.seq || a.index - b.index); if (region === 'suit') { this.setExplode(1); return list.length; }
    this.busy = list.length ? 'strip' : null; this.queue = list.map((c, i) => ({ c, at: this.t + i * Math.min(0.09, 3 / list.length) })); this.region = region; emit('ui'); return list.length;
  }
  /** Seats every loose part (or one region) in assembly order. */
  rebuild(region = 'suit') {
    const f = REGIONS[region] ?? REGIONS.suit, all = region === 'suit', list = this.suit.comps.filter((c) => f(c) && !c.attached).sort((a, b) => a.meta.seq - b.meta.seq || a.index - b.index);
    for (const c of this.suit.comps) if (all ? !c.attached : this.explode > 0) this.out.set(c, Math.max(this.out.get(c) ?? 0, c.sep, 0.0011)); this.explode = 0;
    const step = Math.min(0.12, 7.5 / Math.max(1, list.length)); this.queue = list.map((c, i) => ({ c, at: this.t + i * step })); this.busy = list.length ? 'rebuild' : null; this.region = region; if (list.length) emit('sound', { name: 'servo', pos: V.set(0, WORLD.labFloor + 1.4, 0).clone() }); emit('ui'); return list.length;
  }
  detach(c: Component, k = 0.85) { this.out.set(c, k); emit('sound', { name: 'unlock', pos: this.suit.worldCenter(c) }); emit('ui'); }
  attach(c: Component): string | null { const need = this.blockers(c); if (need.length) return `${c.label} mounts on the ${need[0].label.toLowerCase()}, which is not fitted.`; this.out.delete(c); this.queue = this.queue.filter((q) => q.c !== c); emit('ui'); return null; }
  /** Mounts this part needs that are not seated yet. */
  blockers(c: Component) { const m = c.links.filter((l) => l.meta.seq < c.meta.seq); return m.length && !m.some((l) => l.attached) ? m.filter((l) => !l.attached) : []; }

  // ---- pointer
  private aim(x: number, y: number, cam: THREE.PerspectiveCamera) { this.ray.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), cam); return this.ray.ray; }
  pointerDown(x: number, y: number, button: number, alt: boolean, cam: THREE.PerspectiveCamera) {
    const hit = button === 1 ? null : this.suit.pick(this.aim(x, y, cam)), last = new THREE.Vector2(x, y); this.restore = { x, y };
    if (hit && (button === 0 || (button === 2 && hit.c === this.sel))) this.drag = { c: hit.c, mode: button === 2 || alt ? 'turn' : 'move', moved: 0, grab: hit.point.clone(), depth: hit.point.clone(), last };
    else this.drag = { c: hit?.c ?? this.suit.comps[0], mode: button === 1 || button === 2 ? 'pan' : 'orbit', moved: 0, grab: new THREE.Vector3(), depth: new THREE.Vector3(), last };
  }
  pointerMove(x: number, y: number, cam: THREE.PerspectiveCamera) {
    const d = this.drag; if (!d) { this.pickT = 1; this.restore = { x, y }; return; } const dx = x - d.last.x, dy = y - d.last.y; d.last.set(x, y); d.moved += Math.abs(dx) + Math.abs(dy); const o = this.orbit;
    if (d.mode === 'orbit') { o.yaw -= dx * 0.0055; o.pitch = clamp(o.pitch + dy * 0.0045, -1.2, 1.45); return; }
    if (d.mode === 'pan') { const k = o.dist * 0.0013; V.setFromMatrixColumn(cam.matrixWorld, 0).multiplyScalar(-dx * k); V2.setFromMatrixColumn(cam.matrixWorld, 1).multiplyScalar(dy * k); o.to.add(V).add(V2); o.target.add(V).add(V2); return; }
    if (d.moved < 5) return; const c = d.c; if (this.sel !== c) this.select(c); if (c.attached) emit('sound', { name: 'unlock', pos: d.grab.clone() }); c.attached = false;
    const inv = c.joint.getWorldQuaternion(Q).invert();
    if (d.mode === 'turn') { V.setFromMatrixColumn(cam.matrixWorld, 1).applyQuaternion(inv); V2.setFromMatrixColumn(cam.matrixWorld, 0).applyQuaternion(inv); Q2.setFromAxisAngle(V, dx * 0.009); c.spin.premultiply(Q2); Q2.setFromAxisAngle(V2, dy * 0.009); c.spin.premultiply(Q2).normalize(); return; }
    PL.setFromNormalAndCoplanarPoint(cam.getWorldDirection(V), d.depth); if (!this.aim(x, y, cam).intersectPlane(PL, HIT)) return; V.subVectors(HIT, d.depth).applyQuaternion(inv); d.depth.copy(HIT); c.offset.add(V);
    if (!this.out.has(c) && this.explode < 0.01 && c.offset.length() > 0.02) this.out.set(c, 0.0011);
  }
  pointerUp() {
    const d = this.drag; this.drag = null; if (!d) return; if (d.mode === 'move' && d.moved < 5) { this.select(this.sel === d.c ? null : d.c); return; } if (d.mode === 'orbit' && d.moved < 4) { this.select(null); return; }
    if (d.mode !== 'move') return; const c = d.c, r = c.offset.length();
    if (this.explode < 0.01 && r < Math.max(0.07, Math.min(0.16, Math.max(...c.meta.size) * 0.5)) && (this.out.get(c) ?? 0) < 0.3) { const why = this.attach(c); if (why) { emit('toast', why); emit('sound', { name: 'uiError', pos: this.suit.worldCenter(c) }); } }
    emit('ui');
  }
  wheel(dy: number) { const o = this.orbit; o.distTo = clamp(o.distTo * Math.exp(dy * 0.0012), 0.045, 9); }
  get dragging() { return !!this.drag && this.drag.mode !== 'orbit' && this.drag.mode !== 'pan'; }

  update(dt: number, cam: THREE.PerspectiveCamera, active: boolean) {
    this.t += dt; const comps = this.suit.comps;
    while (this.queue.length && this.queue[0].at <= this.t) { const { c } = this.queue.shift()!; if (this.busy === 'strip') { this.out.set(c, 0.9); emit('sound', { name: 'unlock', pos: this.suit.worldCenter(c), gain: 0.6 }); } else this.out.delete(c); }
    let moving = 0;
    for (const c of comps) {
      const slot = this.rank.get(c)!, want = Math.max(clamp((this.explode * 1.3 - slot) / 0.55), this.out.get(c) ?? 0), held = this.drag?.c === c && (this.drag.mode === 'move' || this.drag.mode === 'turn');
      if (want > c.sep) c.sep = Math.min(want, damp(c.sep, want, 5, dt) + 0.02 * dt);
      else if (want < c.sep) { c.sep = Math.max(want, damp(c.sep, want, 6.5, dt) - 0.12 * dt); }
      const home = want < 0.0005; if (home && !held && (c.offset.lengthSq() > 0 || c.spin.w < 1)) { const k = 1 - Math.exp(-dt * 7); c.offset.multiplyScalar(1 - k); c.spin.slerp(Q2.identity(), k); if (c.offset.lengthSq() < 4e-6) c.offset.set(0, 0, 0); if (c.spin.w > 0.99996) c.spin.identity(); }
      const seated = home && c.sep < 0.004 && c.offset.lengthSq() === 0 && c.spin.w === 1 && !held;
      if (seated) { if (!c.attached) { c.attached = true; c.sep = 0; c.hi = 0.9; emit('sound', { name: c.mass > 1.2 ? 'clamp' : c.mass > 0.1 ? 'lock' : 'ratchet', pos: this.suit.worldCenter(c), gain: clamp(0.35 + c.mass * 0.12, 0.3, 1), rate: 1.15 - Math.min(0.35, c.mass * 0.05) }); } c.sep = 0; }
      else { if (c.sep > 0.004 || c.offset.lengthSq() > 0) c.attached = false; if (home) moving++; }
    }
    if (this.busy && !this.queue.length && !moving) { const b = this.busy; this.busy = null; if (b === 'rebuild') { emit('toast', this.intact ? `All ${comps.length} components seated and locked.` : 'Section rebuilt.'); emit('sound', { name: 'uiConfirm' }); } emit('ui'); }
    // ---- look
    const iso = active && this.isolated && this.sel, x = active ? this.view : 'solid';
    for (const c of comps) {
      const l = c.meta.layer; let a = 1; if (active) { if (l < this.layers) a = 0; if (x === 'ghost' && l === 0) a = Math.min(a, 0.16); if (x === 'xray') a = Math.min(a, l === 0 ? 0.07 : l === 1 ? 0.22 : 1); if (iso) a = c === this.sel ? 1 : 0.035; else if (c === this.sel) a = Math.max(a, 0.9); if (c === this.sel || !this.sel) { /* full */ } }
      c.alphaTo = a; c.hiTo = !active ? 0 : c === this.sel ? 0.5 : c === this.hover ? 0.32 : x === 'xray' && l < 2 ? 0.3 : 0;
    }
    if (active && !this.drag && this.pickT > 0) { this.pickT = 0; const h = this.suit.pick(this.aim(this.restore.x, this.restore.y, cam))?.c ?? null; if (h !== this.hover) { this.hover = h; emit('ui'); } }
    // ---- section plane
    const s = this.section, on_ = active && s.on; this.plane.visible = on_;
    if (on_) { const y0 = this.suit.root.position.y, sg = s.flip ? -1 : 1, ex = { x: 0.42, y: 1.0, z: 0.36 }[s.axis], p = s.pos * ex + (s.axis === 'y' ? y0 + 1 : 0); V.set(+(s.axis === 'x'), +(s.axis === 'y'), +(s.axis === 'z')).multiplyScalar(sg); SU.uSection.value.set(V.x, V.y, V.z, p * sg); this.plane.position.set(s.axis === 'x' ? p : 0, s.axis === 'y' ? p : y0 + 1, s.axis === 'z' ? p : 0); this.plane.rotation.set(s.axis === 'y' ? Math.PI / 2 : 0, s.axis === 'x' ? Math.PI / 2 : 0, 0); this.plane.scale.set(1, s.axis === 'y' ? 0.55 : 1, 1); } else SU.uSection.value.w = 1e6;
    this.lift = damp(this.lift, smooth(0, 0.8, Math.max(this.explode, ...[...this.out].map(([c, k]) => (/leg/.test(c.meta.group) ? k : 0)))) * 0.62, 2.2, dt);
    this.lines(active);
  }

  /** Flowing dots: assembly path of the selected part, then its links (mint = mounts on, copper = carries). */
  private lines(active: boolean) {
    let n = 0; const m = new THREE.Matrix4(), col = new THREE.Color(), a = this.dots.instanceColor!.array as Float32Array, put = (p: THREE.Vector3, k: number) => { if (n >= 700) return; m.makeScale(k, k, k).setPosition(p); this.dots.setMatrixAt(n, m); a[n * 3] = col.r; a[n * 3 + 1] = col.g; a[n * 3 + 2] = col.b; n++; }; const c = this.sel;
    if (active && c && this.deps) {
      const from = this.suit.worldCenter(c).clone(), sc = clamp(this.orbit.dist / 2.2, 0.35, 1.7);
      if (!c.attached) { const seat = V.copy(c.center).applyMatrix4(c.joint.matrixWorld).clone(), L = seat.distanceTo(from), k = Math.max(4, Math.min(60, Math.round(L / 0.018))); for (let i = 0; i < k; i++) { col.set('#ffffff').multiplyScalar(0.35 + 0.8 * Math.max(0, Math.cos((i / k + S.t * 0.8) * 6.283 * 2))); put(V2.lerpVectors(from, seat, i / k), 0.7 * sc); } }
      for (const l of c.links) { const to = this.suit.worldCenter(l).clone(), sup = l.meta.seq < c.meta.seq, L = to.distanceTo(from), k = Math.max(8, Math.min(48, Math.round(L / 0.014))), mid = V.addVectors(from, to).multiplyScalar(0.5).clone(); mid.x += (mid.x - this.orbit.target.x) * 0.35 + (Math.abs(mid.x) < 0.03 ? 0.08 : 0); mid.z += 0.1 + L * 0.12;
        for (let i = 0; i <= k; i++) { const t = i / k, u = 1 - t; V2.set(0, 0, 0).addScaledVector(from, u * u).addScaledVector(mid, 2 * u * t).addScaledVector(to, t * t); const w = Math.max(0, Math.cos((t * (sup ? -1 : 1) + S.t * 0.55) * 6.283 * 2)); col.set(sup ? '#7ff0d0' : '#ff9a4d').multiplyScalar(0.3 + 1.6 * w * w); put(V2, sc * (i === k ? 2.6 : 0.8 + 0.5 * w)); } } }
    this.dots.count = n; if (n) { this.dots.instanceMatrix.needsUpdate = true; this.dots.instanceColor!.needsUpdate = true; }
  }
  /** Drives the orbit camera. */
  camera(dt: number, cam: THREE.PerspectiveCamera) {
    const o = this.orbit; if (this.isolated && this.sel) this.suit.worldCenter(this.sel, o.to); o.target.lerp(o.to, 1 - Math.exp(-dt * 6)); o.dist = damp(o.dist, o.distTo, 7, dt); const cp = Math.cos(o.pitch); V.set(o.target.x + Math.sin(o.yaw) * cp * o.dist, Math.max(WORLD.labFloor + 0.08, o.target.y + Math.sin(o.pitch) * o.dist), o.target.z + Math.cos(o.yaw) * cp * o.dist); cam.position.copy(V); cam.lookAt(o.target);
  }
}
