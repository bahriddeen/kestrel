// City map: the real street plan with live position, landmarks and route. Pick a place to mark it or fly there.
import { useEffect, useRef, useState } from 'react';
import { S, WORLD, emit, type Landmark } from '../core/state.ts';
import { act } from '../core/actions.ts';
import { G } from '../core/game.ts';
import { setMenu } from '../core/loop-keys.ts';
import { LAB_MARK, routeLeg } from '../player/nav.ts';
import { clamp } from '../core/math.ts';
import { Btn, Panel, run, useLive } from './kit.tsx';
import { Vector3 } from 'three';

const KIND: Record<Landmark['kind'], string> = { lab: 'Laboratory', tower: 'Tower', helipad: 'Helipad', rooftop: 'Rooftop', park: 'Park', airport: 'Airport', bridge: 'Bridge', site: 'Construction site', waterfront: 'Waterfront', district: 'District' };
const far = (l: Landmark) => Math.hypot(l.pos.x - S.player.pos.x, l.pos.z - S.player.pos.z), dist = (m: number) => (m > 950 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);
export function CityMap() {
  useLive(2); const cv = useRef<HTMLCanvasElement>(null), view = useRef({ x: S.player.pos.x, z: S.player.pos.z, k: 0 }), drag = useRef<{ x: number; y: number; moved: number } | null>(null), [sel, setSel] = useState<Landmark | null>(S.nav.target), pick = useRef(sel); pick.current = sel;
  const all = [LAB_MARK, ...S.landmarks].sort((a, b) => far(a) - far(b));
  useEffect(() => {
    const c = cv.current!, g = c.getContext('2d')!; let on = true; const size = () => { const r = c.getBoundingClientRect(), d = Math.min(2, devicePixelRatio); c.width = r.width * d; c.height = r.height * d; if (!view.current.k) view.current.k = r.height / 3200; }; size(); const ro = new ResizeObserver(size); ro.observe(c);
    const draw = () => {
      if (!on) return; const d = Math.min(2, devicePixelRatio), W = c.width / d, H = c.height / d, v = view.current, q = (x: number, z: number): [number, number] => [W / 2 + (x - v.x) * v.k, H / 2 + (z - v.z) * v.k]; g.setTransform(d, 0, 0, d, 0, 0); g.fillStyle = '#0a1416'; g.fillRect(0, 0, W, H); const [x0, y0] = q(-WORLD.half, -WORLD.half); g.imageSmoothingQuality = 'high'; g.drawImage(G.city.mapCanvas, x0, y0, WORLD.half * 2 * v.k, WORLD.half * 2 * v.k);
      const p = S.player.pos; if (S.nav.path.length) { g.strokeStyle = '#ffb454'; g.lineWidth = 2.5; g.setLineDash([9, 6]); g.beginPath(); g.moveTo(...q(p.x, p.z)); for (let i = routeLeg(); i < S.nav.path.length; i++) g.lineTo(...q(S.nav.path[i].x, S.nav.path[i].z)); g.stroke(); g.setLineDash([]); }
      g.font = '400 13px B612, sans-serif'; g.textBaseline = 'middle'; const used: [number, number][] = [];
      for (const l of [...(pick.current && !all.includes(pick.current) ? [pick.current] : []), ...all]) { const [x, y] = q(l.pos.x, l.pos.z), a = l.id === pick.current?.id; if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue; g.fillStyle = a ? '#ffb454' : l.kind === 'lab' ? '#ffb454' : '#bfe9df'; g.beginPath(); if (l.kind === 'lab') { g.moveTo(x, y - 9); g.lineTo(x + 6, y); g.lineTo(x, y + 9); g.lineTo(x - 6, y); } else g.arc(x, y, a ? 6 : 4, 0, 7); g.fill(); if (a) { g.strokeStyle = '#ffb454'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 12, 0, 7); g.stroke(); } if (!a && used.some(([ux, uy]) => Math.abs(uy - y) < 15 && Math.abs(ux - x) < 130)) continue; used.push([x, y]); g.lineWidth = 4; g.strokeStyle = 'rgba(8,17,19,.85)'; g.strokeText(l.name, x + 12, y); g.fillStyle = a ? '#ffd9a0' : '#e4dfd2'; g.fillText(l.name, x + 12, y); }
      const [px, py] = q(p.x, p.z); g.save(); g.translate(px, py); g.rotate(Math.PI - S.player.yaw); g.fillStyle = '#fff'; g.strokeStyle = '#0a1416'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -12); g.lineTo(8, 9); g.lineTo(0, 4); g.lineTo(-8, 9); g.closePath(); g.fill(); g.stroke(); g.restore(); requestAnimationFrame(draw);
    }; draw(); return () => { on = false; ro.disconnect(); };
  }, []);
  const at = (e: { clientX: number; clientY: number }) => { const r = cv.current!.getBoundingClientRect(), v = view.current; return { x: v.x + (e.clientX - r.left - r.width / 2) / v.k, z: v.z + (e.clientY - r.top - r.height / 2) / v.k }; };
  const zoom = (f: number, m = { x: view.current.x, z: view.current.z }) => { const v = view.current, k = clamp(v.k * f, 0.06, 2.2), r = v.k / k; v.x = m.x + (v.x - m.x) * r; v.z = m.z + (v.z - m.z) * r; v.k = k; };
  const choose = (l: Landmark, centre: boolean) => { setSel(l); emit('sound', { name: 'uiClick' }); if (centre) { view.current.x = l.pos.x; view.current.z = l.pos.z; } };
  const click = (e: { clientX: number; clientY: number }) => { const m = at(e), near = all.find((l) => Math.hypot(l.pos.x - m.x, l.pos.z - m.z) * view.current.k < 14); if (near) return choose(near, false); if (Math.max(Math.abs(m.x), Math.abs(m.z)) > WORLD.half) return; const wet = G.city.isWater(m.x, m.z), y = wet ? 12 : G.city.roofHeight(m.x, m.z); choose({ id: 'pin', name: wet ? 'Point over water' : y > 4 ? 'Marked rooftop' : 'Marked point', kind: 'district', pos: new Vector3(m.x, y, m.z), height: y }, false); };
  const water = sel?.id === 'pin' && G.city.isWater(sel.pos.x, sel.pos.z);
  return <Panel title="Meridian" className="full map" onClose={() => setMenu(null)}><div className="mapbody">
    <div className="mapwrap"><canvas ref={cv} aria-label="Map of the city. Use the list of places to choose with the keyboard." role="img" onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY, moved: 0 }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { const d = drag.current; if (!d) return; const v = view.current; d.moved += Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y); v.x -= (e.clientX - d.x) / v.k; v.z -= (e.clientY - d.y) / v.k; d.x = e.clientX; d.y = e.clientY; }} onPointerUp={(e) => { const d = drag.current; drag.current = null; if (d && d.moved < 5) click(e); }} onWheel={(e) => zoom(Math.exp(-e.deltaY * 0.0014), at(e))} />
      <div className="mapctl"><Btn label="Zoom in" onClick={() => zoom(1.5)}>+</Btn><Btn label="Zoom out" onClick={() => zoom(1 / 1.5)}>−</Btn><Btn onClick={() => { view.current.x = S.player.pos.x; view.current.z = S.player.pos.z; }}>Me</Btn></div></div>
    <aside><div className="dest" aria-live="polite">{sel ? <><h2>{sel.name}</h2><p className="note">{sel.id === 'pin' ? G.city.districtAt(sel.pos.x, sel.pos.z) : KIND[sel.kind]}, {dist(far(sel))} away{sel.id !== 'lab' && !water && sel.height > 3 ? `, ${Math.round(sel.height)} m high` : ''}</p>
      <div className="row"><Btn kind="main" onClick={() => { if (run(act.goto(sel, !water))) setMenu(null); }}>{water ? 'Fly there' : 'Fly there and land'}</Btn><Btn onClick={() => run(act.mark(sel))}>Mark</Btn>{S.nav.target && <Btn kind="quiet" onClick={() => run(act.cancelNav())}>Clear route</Btn>}</div></> : <p className="note">Pick a place in the list, or click anywhere on the map.</p>}</div>
      <ul className="list">{all.map((l) => <li key={l.id}><button type="button" aria-pressed={sel?.id === l.id} onClick={() => choose(l, true)}><span>{l.name}<small>{KIND[l.kind]}</small></span><em>{dist(far(l))}</em></button></li>)}</ul></aside></div></Panel>;
}
