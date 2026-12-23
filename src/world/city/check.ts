// Layout self-check: node --experimental-strip-types src/world/city/check.ts
import { BRIDGES, TUNNEL, RIDGE, deckY, edges, groundHeight, isWater, landmarks, maxHeight, nodes, prisms, riverZ, roofHeight, signal } from './plan.ts';
const ok = (c: boolean, m: string) => { if (!c) throw new Error('city check failed: ' + m); };
ok(landmarks.length >= 14, 'at least 14 landmarks');
for (const l of landmarks) ok(Math.abs(Math.max(roofHeight(l.pos.x, l.pos.z), groundHeight(l.pos.x, l.pos.z)) - l.pos.y) < 0.1, `${l.id} stands on a surface`);
ok(prisms.every((q) => q.r > 0 && q.y1 > q.y0), 'no degenerate volumes');
ok(edges.every((e) => nodes[e.na] !== undefined && nodes[e.nb] !== undefined && e.b - e.a > 4), 'every road joins two junctions');
for (const b of BRIDGES) { const z = riverZ(b.x); ok(isWater(b.x, z) && groundHeight(b.x, z) === -4, 'river under ' + b.name); ok(Math.abs(roofHeight(b.x, z) - deckY(z)) < 1e-6, 'deck of ' + b.name); }
ok(groundHeight((TUNNEL.x0 + TUNNEL.x1) / 2, RIDGE.zt) < 0 && roofHeight((TUNNEL.x0 + TUNNEL.x1) / 2, RIDGE.zt) > 40, 'tunnel floor below the hill');
ok(maxHeight(0, 0, 0, -1500, 60) > 400, 'route query sees the tallest tower');
for (let t = 0; t < 44; t += 0.25) ok(signal(7, false, t) === 0 || signal(7, true, t) === 0, 'crossing directions never both open');
console.log('city check passed:', prisms.length, 'volumes,', edges.length, 'roads,', landmarks.length, 'landmarks');
