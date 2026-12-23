import test from 'node:test';
import assert from 'node:assert/strict';
import { foot, gait, hips } from '../../src/armor/gait.ts';
const speeds = [0.4, 1, 1.4, 1.8, 2.6, 3.5, 5.6, 8.2], low = (q, p) => q.y + p.y * Math.cos(q.pitch) - p.z * Math.sin(q.pitch), HEEL = { z: -0.1, y: -0.11 }, BALL = { z: 0.115, y: -0.075 };
test('the point of the foot that touches the ground moves with the ground, so feet never skate', () => {
  for (const v of speeds) { const g = gait(v), d = 1e-3, touch = (q, p) => q.z + p.z * Math.cos(q.pitch) + p.y * Math.sin(q.pitch);
    for (let s = 0.01; s < 0.98; s += 0.03) { const a = foot(s * g.duty, g), b = foot(s * g.duty + d, g), p = a.pitch > 0 ? BALL : HEEL; assert.ok(Math.abs((touch(b, p) - touch(a, p)) / (d * g.T) + v) < v * 0.02 + 0.02, `v ${v} s ${s}`); assert.ok(Math.abs(low(a, p) - (p === BALL ? 0.035 : 0)) < 1e-6); } }
});
test('no leg is asked to stretch, no foot digs into the ground, and nothing jumps', () => {
  for (const v of speeds) { const g = gait(v); let py = null; for (let f = 0; f < 1; f += 0.005) { const q = foot(f, g), h = 1 + hips(f, g), d = Math.hypot(q.z, h - q.y); assert.ok(d < (q.planted ? 0.8902 : 0.905), `v ${v} f ${f.toFixed(3)} leg ${d.toFixed(3)}`); assert.ok(low(q, HEEL) > -0.012 && low(q, BALL) > 0.022, `v ${v} f ${f.toFixed(3)} sole ${low(q, HEEL).toFixed(3)} ${low(q, BALL).toFixed(3)}`); if (py) assert.ok(Math.hypot(q.y - py.y, q.z - py.z) < 0.035 && Math.abs(h - py.h) < 0.012, `jump v ${v} f ${f.toFixed(3)}`); py = { y: q.y, z: q.z, h }; } }
});
test('the passing leg stays bent: no straight knee in mid-swing, and the ankle has no corner in its path', () => {
  for (const v of [1, 1.4, 1.8, 2.6]) { const g = gait(v); let a = null, b = null; for (let t = 0.02; t < 0.98; t += 0.01) { const f = g.duty + t * (1 - g.duty), q = foot(f, g), h = 1 + hips(f, g); if (t > 0.25 && t < 0.65) assert.ok(Math.hypot(q.z, h - q.y) < 0.878, `v ${v} t ${t.toFixed(2)} leg ${Math.hypot(q.z, h - q.y).toFixed(3)}`); if (b) assert.ok(Math.abs(q.y - 2 * a.y + b.y) < 0.004, `corner v ${v} t ${t.toFixed(2)}`); b = a; a = q; } }
});
test('step rate is human', () => { for (const [v, lo, hi] of [[1.4, 95, 130], [1.8, 110, 145], [3.5, 150, 185], [5.6, 165, 210]]) { const c = 120 / gait(v).T; assert.ok(c > lo && c < hi, `${v} m/s ${c.toFixed(0)} steps a minute`); } });
test('sliding in at flight speed still gives a real pose', () => { for (const v of [0, 0.01, 12, 60, 340]) for (let f = 0; f < 1; f += 0.1) { const g = gait(v, f), q = foot(f, g); for (const x of [g.T, q.y, q.z, q.pitch, hips(f, g)]) assert.ok(Number.isFinite(x), `v ${v}`); } });
