// Dark cartographic sheet of [-4000,4000]^2, north up, drawn once from the plan.
import { AIR, BRIDGES, HALF, RIDGE, ROOF, ST, blocks, edges, landmarks, nodes, prisms, ridgeAt, riverHW, riverZ } from './plan.ts';

export function drawMap(): HTMLCanvasElement {
  const N = 1024, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d')!, k = N / (2 * HALF); g.setTransform(k, 0, 0, k, N / 2, N / 2);
  const R = (x0: number, z0: number, x1: number, z1: number, f: string) => { g.fillStyle = f; g.fillRect(x0, z0, x1 - x0, z1 - z0); };
  R(-HALF, -HALF, HALF, HALF, '#0c1417');
  g.strokeStyle = 'rgba(120,160,150,0.05)'; g.lineWidth = 6; for (let i = -HALF; i <= HALF; i += 500) { g.beginPath(); g.moveTo(i, -HALF); g.lineTo(i, HALF); g.moveTo(-HALF, i); g.lineTo(HALF, i); g.stroke(); }
  for (const b of blocks) R(b.x0, b.z0, b.x1, b.z1, b.type === 'park' ? '#16302a' : b.type === 'plaza' ? '#2b3a35' : b.d > 0.3 ? '#152024' : '#111b1e');
  // hill as contour lines
  R(RIDGE.x0, RIDGE.z0, RIDGE.x0 + RIDGE.nx * RIDGE.dx, RIDGE.z0 + RIDGE.nz * RIDGE.dz, '#13241f'); for (let j = 0; j < RIDGE.nz; j++) for (let i = 0; i < RIDGE.nx; i++) { const a = Math.floor(ridgeAt(i, j) / 15), d = Math.max(Math.abs(Math.floor(ridgeAt(i + 1, j) / 15) - a), Math.abs(Math.floor(ridgeAt(i, j + 1) / 15) - a)); if (d || a) R(RIDGE.x0 + i * RIDGE.dx, RIDGE.z0 + j * RIDGE.dz, RIDGE.x0 + (i + 1) * RIDGE.dx + 1, RIDGE.z0 + (j + 1) * RIDGE.dz + 1, d ? '#33594b' : `rgba(60,110,90,${0.05 * a})`); }
  g.beginPath(); for (let x = -HALF; x <= HALF; x += 20) g.lineTo(x, riverZ(x) - riverHW(x)); for (let x = HALF; x >= -HALF; x -= 20) g.lineTo(x, riverZ(x) + riverHW(x)); g.closePath(); g.fillStyle = '#123745'; g.fill(); g.strokeStyle = '#2c6474'; g.lineWidth = 7; g.stroke();
  R(AIR.x0, AIR.z0, AIR.x1, AIR.z1, '#12201f'); R(-3100, 2195, -1840, 2465, '#1d2b2d'); R(AIR.rw0, AIR.twZ - 9, AIR.rw1, AIR.twZ + 9, '#2a3a3c'); R(AIR.rw0, AIR.rwZ - 24, AIR.rw1, AIR.rwZ + 24, '#5b7372'); g.setLineDash([60, 40]); g.strokeStyle = '#c9d8d2'; g.lineWidth = 5; g.beginPath(); g.moveTo(AIR.rw0 + 60, AIR.rwZ); g.lineTo(AIR.rw1 - 60, AIR.rwZ); g.stroke(); g.setLineDash([]);
  for (const e of edges) { const h = e.art ? 13 : 6, f = e.art ? (e.prof === 2 ? '#3a4a46' : '#50686a') : '#253438'; e.ns ? R(e.c - h, e.a - 1, e.c + h, e.b + 1, f) : R(e.a - 1, e.c - h, e.b + 1, e.c + h, f); } for (const n of nodes) R(n.x0, n.z0, n.x1, n.z1, n.x1 - n.x0 > 20 || n.z1 - n.z0 > 20 ? '#50686a' : '#253438');
  for (const p of prisms) { if (p.y0 > 1 || p.r < 4 || (p.st === ST.plain && p.y1 < 2)) continue; const t = Math.min(1, p.y1 / 260), l = 34 + 78 * Math.sqrt(t); g.fillStyle = p.roof === ROOF.flat ? `rgb(${l * 0.82},${l * 1.02},${l})` : '#22312f'; g.beginPath(); for (let i = 0; i < p.p.length; i += 2) g.lineTo(p.p[i], p.p[i + 1]); g.closePath(); g.fill(); if (p.y1 > 60) { g.strokeStyle = 'rgba(190,220,210,0.22)'; g.lineWidth = 3; g.stroke(); } }
  for (const b of BRIDGES) { R(b.x - 13, 411, b.x + 13, 989, '#8aa6a0'); R(b.x - 9, 411, b.x + 9, 989, '#566f70'); }
  for (const l of landmarks) { g.strokeStyle = '#e0a868'; g.lineWidth = 9; g.beginPath(); g.arc(l.pos.x, l.pos.z, 22, 0, 7); g.stroke(); }
  const v = g.createRadialGradient(0, 0, 2600, 0, 0, 5600); v.addColorStop(0, 'rgba(8,14,16,0)'); v.addColorStop(1, 'rgba(6,10,12,0.85)'); g.fillStyle = v; g.fillRect(-HALF, -HALF, 2 * HALF, 2 * HALF);
  return c;
}
