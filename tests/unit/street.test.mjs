import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JOINTS, ROOM, STRIDE, idlePose, sidestep, walkPose } from '../../src/world/city/walk.ts';
const at = (m, [x, y, z]) => [0, 4, 8].map((r) => m[r] * x + m[r + 1] * y + m[r + 2] * z + m[r + 3]), BALL = [0.094, 0.004, 0.09], FOOT = 5, leg = (k) => [[0.092 * k, 0.51, 0], [0.094 * k, 0.1, -0.01], [0.094 * k, 0.004, 0.09]], arm = (k) => [[0.25 * k, 1.135, -0.018], [0.304 * k, 0.902, 0.012]], END = [[0, 1.08, 0], [0, 1.47, -0.02], [0, 1.7, 0], ...leg(1), ...leg(-1), ...arm(1), ...arm(-1)]; // far end of each bone
test('a walker\'s planted foot stays where it is while the body passes over it', () => {
  for (let f = 0.12; f < 0.42; f += 0.02) { const a = at(walkPose(f)[FOOT], BALL), b = at(walkPose(f + 0.01)[FOOT], BALL), slip = b[2] - a[2] + STRIDE * 0.01; assert.ok(Math.abs(slip) < 0.004, `phase ${f.toFixed(2)} slips ${(slip * 1000).toFixed(1)} mm`); assert.ok(Math.abs(b[0] - a[0]) < 0.004); assert.ok(a[1] > -0.03 && a[1] < 0.05, `height ${a[1]}`); }
});
test('walking and standing poses are smooth, whole and close their loop', () => {
  for (const [pose, step] of [[walkPose, 0.06], [idlePose, 0.02]]) { let p = pose(0.99); for (let f = 0; f < 1; f += 0.01) { const q = pose(f); assert.equal(q.length, JOINTS); q.forEach((m, j) => { assert.ok(m.every(Number.isFinite)); const o = at(m, END[j]), l = at(p[j], END[j]); assert.ok(Math.hypot(...o.map((v, i) => v - l[i])) < step, `joint ${j} jumps at ${f.toFixed(2)}`); }); p = q; } }
});
test('walkers go round the player and return to their route', () => {
  for (const v of [1.05, 1.7]) for (const sd of [-0.9, -0.3, 0, 0.3, 0.9]) { let o = 0, near = 9; for (let z = -8; z < 6; z += v / 60) { o = sidestep(o, -z, sd, 1 / 60); near = Math.min(near, Math.hypot(z, sd - o)); } assert.ok(near > ROOM - 0.02, `passes at ${near.toFixed(2)} m`); assert.ok(Math.abs(o) < 0.01, 'back on the route'); }
});
test('knees and elbows hold together: both sides of a joint agree where it is', () => {
  for (let f = 0; f < 1; f += 0.05) { const q = walkPose(f); for (const [a, b, p] of [[3, 4, [0.092, 0.5106, 0.004]], [4, 5, [0.094, 0.1012, -0.01]], [9, 10, [0.25, 1.135, -0.018]], [0, 1, [0, 1.08, 0]]]) { const u = at(q[a], p), v = at(q[b], p); assert.ok(Math.hypot(...u.map((x, i) => x - v[i])) < 0.012, `joints ${a} and ${b} part at ${f.toFixed(2)}`); } }
});
test('the browser and the Blender script agree on the joints', () => {
  const ts = readFileSync(new URL('../../src/world/city/walk.ts', import.meta.url), 'utf8'), py = readFileSync(new URL('../../assets/blender/people.py', import.meta.url), 'utf8'), nums = (s) => s.match(/-?\d*\.?\d+/g).map(Number);
  for (const n of ['SHO', 'ELB', 'HIP', 'KNEE', 'ANK']) { const a = nums(ts.match(new RegExp(`\\b${n}: V = \\[([^\\]]+)`))[1]), row = py.split('\n').find((l) => new RegExp(`^[A-Z, ]*\\b${n}\\b[A-Z, ]*= A\\(`).test(l)), b = nums(row.split('A(')[row.split('=')[0].split(',').map((s) => s.trim()).indexOf(n) + 1]).slice(0, 3); assert.deepEqual(a, b, n); }
});
test('model files hold every car and person at every level', () => {
  for (const [file, names] of [['cars', ['sedan', 'suv', 'hatch', 'taxi', 'van', 'truck', 'bus'].flatMap((n) => [n + 0, n + 1, n + 2, n + '0g'])], ['people', Array.from({ length: 24 }, (_, i) => `p${Math.floor(i / 3)}${i % 3}`)]]) {
    const b = readFileSync(new URL(`../../public/assets/${file}.bin`, import.meta.url)), n = b.readUInt32LE(0), h = JSON.parse(b.subarray(4, 4 + n)).meshes, o = b.byteOffset + 4 + n;
    for (const k of names) { const m = h[k]; assert.ok(m, `${file}: ${k} is missing`); const [at0, len] = m.index, idx = new Uint32Array(b.buffer.slice(o + at0, o + at0 + len * 4)), verts = m.position[1] / 3; let top = 0; for (const i of idx) if (i > top) top = i; assert.equal(top, verts - 1); assert.ok(len / 3 < (k.includes('0') && !/[12]$/.test(k) ? 60000 : /1$/.test(k) ? 6000 : 1000), `${k}: ${len / 3} triangles`);
      if (file === 'people') { const x = new Int16Array(b.buffer.slice(o + m.aX[0], o + m.aX[0] + m.aX[1] * 2)); for (let i = 0; i < x.length; i += 2) assert.ok((x[i] & 15) < JOINTS && x[i] >> 4 < JOINTS && x[i + 1] >= 0 && x[i + 1] <= 255); } }
  }
});
