// Turns a downloaded recording into something the mix can use: no lead-in silence, the loudness of the synthesised sound it replaces, and a seamless loop.
type Buf = Float32Array<ArrayBuffer>;
/** Loudest 50 ms of all channels, as RMS. */
export function loud(chs: Buf[], sr: number) {
  const w = Math.min(chs[0].length, Math.round(sr * 0.05)); let best = 0;
  for (let i = 0; i + w <= chs[0].length; i += w) { let e = 0; for (const c of chs) for (let k = i; k < i + w; k++) e += c[k] * c[k]; best = Math.max(best, e / (w * chs.length)); } return Math.sqrt(best);
}
export function fit(chs: Buf[], sr: number, want: number, loop: boolean): Buf[] {
  const n = chs[0].length, have = loud(chs, sr); if (!(have > 1e-5)) return []; let peak = 0; for (const c of chs) for (const v of c) peak = Math.max(peak, Math.abs(v));
  const g = Math.min(want / have, 1 / peak); let a = 0, b = n;
  if (loop) { a = Math.round(sr * 0.06); b = n - a; } else while (a < n && chs.every((c) => Math.abs(c[a]) < peak * 0.02)) a++; // MP3 pads both ends, which would click in a loop
  const x = loop ? Math.min(Math.round(sr * 0.5), (b - a) >> 2) : 0, len = b - a - x;
  return chs.map((c) => { const o = new Float32Array(len); for (let i = 0; i < len; i++) o[i] = g * (i < x ? c[a + i] * Math.sin((i / x) * Math.PI / 2) + c[a + len + i] * Math.cos((i / x) * Math.PI / 2) : c[a + i]); return o; });
}
