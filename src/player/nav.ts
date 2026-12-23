// Autopilot: plans a safe route over the skyline and turns it into a velocity command.
import { Vector3 } from 'three';
import { S, WORLD, emit, type Landmark } from '../core/state.ts';
import { clamp } from '../core/math.ts';
import { cast } from '../core/physics.ts';
import { G } from '../core/game.ts';

export const LAB_MARK: Landmark = { id: 'lab', name: 'Kestrel Works', kind: 'lab', pos: new Vector3(WORLD.shaft.x, WORLD.labFloor, WORLD.shaft.z), height: WORLD.labFloor };
const A = new Vector3(), D = new Vector3(), UP = new Vector3(0, 1, 0);
let leg = 0, land = true;
const shaftTop = () => new Vector3(WORLD.shaft.x, 34, WORLD.shaft.z);

/** Route: climb clear, cruise above everything in the corridor, come down over the landing point. */
export function plan(t: Landmark, landing = true) {
  const p = S.player.pos, path: Vector3[] = []; let from = p.clone();
  if (p.y < -8) { // still underground: line up under the shaft first
    if (Math.hypot(p.x - WORLD.shaft.x, p.z - WORLD.shaft.z) > 2.5) path.push(new Vector3(0, WORLD.labFloor + 1.6, -10), new Vector3(WORLD.shaft.x, WORLD.labFloor + 1.8, WORLD.shaft.z)); if (t.id === 'lab') { S.nav.path = [new Vector3(WORLD.shaft.x, WORLD.labFloor + 1.2, WORLD.shaft.z)]; leg = 0; land = true; S.nav.target = t; return; } path.push(shaftTop()); from = shaftTop(); G.lab.setIris(1); }
  const end = t.id === 'lab' ? shaftTop() : t.pos.clone(), d = Math.hypot(end.x - from.x, end.z - from.z), top = d > 25 ? G.city.maxHeight(from.x, from.z, end.x, end.z, 34) : 0, cruise = d > 25 ? Math.max(top + 32, end.y + 26, Math.min(from.y, 1200), 70) : Math.max(end.y + 8, from.y);
  if (d > 25) { path.push(new Vector3(from.x, cruise, from.z)); const k = Math.min(1, Math.max(0.5, 1 - 90 / d)); if (d > 260) path.push(new Vector3(from.x + (end.x - from.x) * k, cruise, from.z + (end.z - from.z) * k)); path.push(new Vector3(end.x, Math.max(end.y + 16, Math.min(cruise, end.y + 40)), end.z)); }
  if (t.id === 'lab') { G.lab.setIris(1); path.push(shaftTop(), new Vector3(WORLD.shaft.x, WORLD.labFloor + 1.2, WORLD.shaft.z)); } else path.push(end.clone().add(new Vector3(0, landing ? 0 : 12, 0)));
  S.nav.target = t; S.nav.path = path; leg = 0; land = landing;
}
export function cancel() { S.nav.target = null; S.nav.path = []; S.nav.landing = false; }
/** Velocity wanted right now, or null when the route is finished. */
export function steer(out: Vector3, boost: number): Vector3 | null {
  const n = S.nav, p = S.player.pos, v = S.player.vel; if (!n.path.length) return null; const last = leg === n.path.length - 1, w = n.path[leg];
  if (w.y > -6 && n.target?.id === 'lab' && leg >= n.path.length - 2 && G.lab.irisOpen < 0.95) { A.copy(shaftTop()).sub(p); return out.copy(A).multiplyScalar(0.8).clampLength(0, 12); } // hold over the shutter until it is open
  D.subVectors(w, p); const flat = Math.hypot(D.x, D.z), dist = D.length(); n.landing = last && land;
  if (last && land) { // vertical leg: hold the axis, sink at a rate that always leaves room to stop
    const lab = p.y < 0 && n.target?.id === 'lab', h = Math.max(0, p.y - w.y), s = lab ? S.player.agl : Math.max(0, Math.min(S.player.agl, h + 0.3)), over = flat < Math.max(1.3, Math.min(h * 0.1, 4)); out.set(D.x, 0, D.z).multiplyScalar(0.9).clampLength(0, 14); out.y = over ? -clamp(s * 0.55, 0.6, lab ? 16 : 14) : clamp((w.y + Math.max(5, Math.min(h, 24)) - p.y) * 0.8, -4, 9); return out; }
  const inside = p.y < -8, shaft = Math.hypot(p.x - WORLD.shaft.x, p.z - WORLD.shaft.z) < 3;
  if (dist < (inside ? 1.3 : Math.max(2.2, Math.min(26, v.length() * 0.42)))) { if (last) { cancel(); emit('say', 'Holding at the waypoint.'); return null; } leg++; return steer(out, boost); }
  // slow for the corner at the next point; full stop only at the last one
  let vc = 0; if (!last) { A.subVectors(n.path[leg + 1], w).normalize(); vc = clamp((A.dot(D) / dist + 0.15) / 1.15) * 60; if (n.target?.id === 'lab' && leg >= n.path.length - 3) vc = Math.min(vc, 11); } const cruise = (95 + 120 * boost) * Math.max(0.6, S.suit.power), narrow = inside || (p.y < 30 && Math.hypot(p.x - WORLD.shaft.x, p.z - WORLD.shaft.z) < 12), vm = Math.min(narrow ? (inside && !shaft ? 5 : 17) : cruise, Math.sqrt(vc * vc + 2 * 8 * Math.max(0, dist - 1 - v.length() * 0.35)));
  out.copy(D).multiplyScalar(vm / dist); if (narrow) { if (Math.abs(D.y) > 3 && flat < 4) { out.x = D.x * 1.6; out.z = D.z * 1.6; } }
  if (!narrow && v.length() > 12) { const h = cast(A.copy(p).addScaledVector(UP, 1.1), D.copy(v).normalize(), v.length() * 2.6); if (h) { out.multiplyScalar(clamp(h.dist / (v.length() * 2.6), 0.15, 1)); out.y += 26; } } // something is in the way: slow and climb over
  return out;
}
/** Remaining distance along the route and time at the present closing speed. */
export function progressNav() { const n = S.nav; if (!n.target) { n.distance = n.eta = 0; return; } let d = 0, a = S.player.pos; for (let i = leg; i < n.path.length; i++) { d += a.distanceTo(n.path[i]); a = n.path[i]; } if (!n.path.length) d = S.player.pos.distanceTo(n.target.pos); n.distance = d; n.eta = d / Math.max(4, S.player.speed); }
export const routeLeg = () => leg;
