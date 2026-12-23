// The assembly turntable: face-turned rings, engraved graduations, inset light, telescoping skirt. Local origin = standing surface.
import { M, P, Mesher, glow, tint } from './kit.ts';

export function buildPlatform(m: Mesher, skirt: Mesher) {
  m.lathe(M.latheDark, 0, 0, 0, [[0, -0.05], [0.52, -0.05], [0.52, 0], [0.5, 0], [0.5, -0.003], [0.47, -0.003], [0.47, 0], [0, 0]].reverse().map(([r, y]) => [r, y] as [number, number]).reverse(), 96, 0.002);
  m.lathe(M.bronzeLathe, 0, 0, 0, [[0.53, -0.05], [0.58, -0.05], [0.58, 0], [0.53, 0]], 96, 0.003, true); m.lathe(M.lathe, 0, 0, 0, [[0.59, -0.05], [1.12, -0.05], [1.12, 0], [0.96, 0], [0.96, -0.004], [0.94, -0.004], [0.94, 0], [0.59, 0]], 128, 0.003, true);
  m.ring(glow(0xffd9a6, 6, P.STAGE), 0, -0.006, 0, 1.128, 1.152, 0.008, 128); m.lathe({ ...M.lathe, p: P.DIAL }, 0, 0, 0, [[1.16, -0.05], [1.79, -0.05], [1.79, 0], [1.16, 0]], 160, 0.003, true); m.lathe(M.bronzeLathe, 0, 0, 0, [[1.8, -0.08], [1.92, -0.08], [1.92, -0.012], [1.905, 0], [1.8, 0]], 160, 0.004, true);
  for (let i = 0; i < 24; i++) { const a = ((i + 0.5) / 24) * Math.PI * 2; m.bolt(M.steel, Math.sin(a) * 1.86, -0.006, Math.cos(a) * 1.86, 0.011); } for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; m.cyl(M.steelDark, Math.sin(a) * 0.77, -0.004, Math.cos(a) * 0.77, 0.045, 0.012, 24); m.ring(M.bronze, Math.sin(a) * 0.77, -0.003, Math.cos(a) * 0.77, 0.045, 0.054, 0.012, 24, 'y', 0.002); }
  for (const s of [-1, 1]) { m.box(M.rubber, s * 0.16, 0.0005, 0.02, 0.15, 0.003, 0.34, 0.001); m.box(M.bronze, s * 0.16, 0.0003, 0.02, 0.164, 0.003, 0.354, 0.001); }
  skirt.lathe(M.gun, 0, 0, 0, [[1.88, -0.08], [1.88, -1.0]].reverse() as [number, number][], 96, 0.004); for (let i = 0; i < 48; i++) { const a = (i / 48) * Math.PI * 2; skirt.at(Math.sin(a) * 1.885, -0.5, Math.cos(a) * 1.885, a, () => skirt.box(i % 4 ? tint(M.steelDark, 0x4a5251) : M.bronze, 0, 0, 0, i % 4 ? 0.03 : 0.05, 0.82, 0.02, 0.004)); }
  skirt.ring(glow(0xffb35c, 5, P.STAGE), 0, -0.1, 0, 1.86, 1.895, 0.014, 128);
}
