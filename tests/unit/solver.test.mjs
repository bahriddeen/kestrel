import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { allocate } from '../../src/player/solver.ts';
const V = (x, y, z) => new Vector3(x, y, z);
const engines = () => [['palmL', V(0.45, -0.1, 0.05), 2100, 0.16], ['palmR', V(-0.45, -0.1, 0.05), 2100, 0.16], ['bootL', V(0.12, -1.05, 0), 6200, 1], ['bootR', V(-0.12, -1.05, 0), 6200, 1], ['backL', V(0.05, 0.2, -0.2), 2600, 0.25], ['backR', V(-0.05, 0.2, -0.2), 2600, 0.25]].map(([id, r, max, w]) => ({ id, r, max, w, dir: V(0, -1, 0), cone: 0.6, f: V(0, 0, 0) }));
const near = (a, b, tol, what) => assert.ok(a.distanceTo(b) < tol, `${what}: ${a.toArray().map((x) => x.toFixed(2))} vs ${b.toArray()}`);

test('hover force and a trim torque are met exactly', () => {
  const e = engines(), F = V(0, 0, 0), T = V(0, 0, 0); allocate(e, V(60, 1920, -40), V(20, 5, -30), false, F, T);
  near(F, V(60, 1920, -40), 1, 'force'); near(T, V(20, 5, -30), 1, 'torque'); for (const x of e) assert.ok(x.f.length() <= x.max + 1e-6);
});
test('a lost boot engine is compensated by the others', () => {
  const e = engines(); e[2].max = 0; const F = V(0, 0, 0), T = V(0, 0, 0); allocate(e, V(0, 1920, 0), V(0, 0, 0), false, F, T, 6);
  assert.equal(e[2].f.length(), 0); near(F, V(0, 1920, 0), 60, 'force'); assert.ok(T.length() < 60, 'torque ' + T.length());
});
test('no engine ever exceeds its limit or pushes outside its cone', () => {
  const e = engines(), F = V(0, 0, 0), T = V(0, 0, 0); allocate(e, V(9000, 60000, 0), V(500, 0, 0), false, F, T);
  for (const x of e) { assert.ok(x.f.length() <= x.max + 1e-6); if (x.f.length() > 1) assert.ok(x.f.clone().negate().normalize().dot(x.dir) >= Math.cos(x.cone) - 1e-6); } assert.ok(F.y > 15000);
});
