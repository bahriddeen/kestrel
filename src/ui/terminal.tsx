// Workshop terminal: finish, flight character and the test-range environment. Every change acts on the running simulation and is saved.
import { useEffect, useState } from 'react';
import { S, emit, type Weather } from '../core/state.ts';
import { DEFAULTS, changed, settings } from '../core/settings.ts';
import { act } from '../core/actions.ts';
import { setMenu } from '../core/loop-keys.ts';
import { applyLook } from '../armor/materials.ts';
import { G } from '../core/game.ts';
import { Btn, Panel, Range, Seg, Swatch, Toggle, useLive } from './kit.tsx';

const L = () => settings.look, set = (k: keyof typeof DEFAULTS.look, v: string | number) => { act.look(k, v); };
const SETS: [string, Partial<typeof DEFAULTS.look>][] = [['Slate and rust', DEFAULTS.look], ['Petrol and brass', { primary: '#1d4a4f', secondary: '#a98a4e', accent: '#a8653a', metalness: 0.9, roughness: 0.32, clearcoat: 0.8, core: '#ffb454', eyes: '#ffc46b', thruster: '#ffd9a0' }], ['Night harrier', { primary: '#16191d', secondary: '#4b5155', accent: '#8a6a3c', metalness: 0.9, roughness: 0.42, clearcoat: 0.35, core: '#ffc98a', eyes: '#ffd9a0' }], ['Ember', { primary: '#6b1f1a', secondary: '#2a2624', accent: '#b98a3a', metalness: 0.88, roughness: 0.28, clearcoat: 0.9, core: '#ff8a3c', eyes: '#ffb27a' }], ['Glacier', { primary: '#aeb9bd', secondary: '#e6e2d8', accent: '#3b6a78', metalness: 0.7, roughness: 0.3, clearcoat: 0.8, core: '#a8e6ff', eyes: '#c9f1ff' }], ['Bare metal', { primary: '#8b8f92', secondary: '#6c7073', accent: '#a8653a', metalness: 1, roughness: 0.36, clearcoat: 0, core: '#ffb454', eyes: '#ffc46b' }]];
export function Finish() {
  useLive(); const pct = (v: number) => `${Math.round(v * 100)} %`; return <>
    <div className="picks" role="group" aria-label="Ready-made finishes">{SETS.map(([n, s]) => <button type="button" key={n} onClick={() => { Object.assign(settings.look, s); applyLook(); changed(); emit('sound', { name: 'uiConfirm' }); }}><i style={{ background: `linear-gradient(115deg, ${s.primary} 55%, ${s.secondary} 55% 80%, ${s.accent} 80%)` }} />{n}</button>)}</div>
    <div className="swatches"><Swatch label="Main plates" value={L().primary} onChange={(v) => set('primary', v)} /><Swatch label="Second colour" value={L().secondary} onChange={(v) => set('secondary', v)} /><Swatch label="Trim" value={L().accent} onChange={(v) => set('accent', v)} /><Swatch label="Core light" value={L().core} onChange={(v) => set('core', v)} /><Swatch label="Eyes" value={L().eyes} onChange={(v) => set('eyes', v)} /><Swatch label="Thruster flame" value={L().thruster} onChange={(v) => set('thruster', v)} /><Swatch label="Visor display" value={L().hud} onChange={(v) => set('hud', v)} /></div>
    <Range label="Metallic" min={0} max={1} step={0.01} value={L().metalness} show={pct(L().metalness)} onChange={(v) => set('metalness', v)} /><Range label="Roughness" min={0.08} max={0.9} step={0.01} value={L().roughness} show={pct(L().roughness)} onChange={(v) => set('roughness', v)} /><Range label="Clear coat" min={0} max={1} step={0.01} value={L().clearcoat} show={pct(L().clearcoat)} onChange={(v) => set('clearcoat', v)} /><Range label="Core pulse" min={0} max={2} step={0.05} value={L().corePulse} show={pct(L().corePulse)} onChange={(v) => set('corePulse', v)} />
  </>;
}
export function Flight() {
  useLive(4); const f = settings.flight, up = (k: keyof typeof f, v: number) => { f[k] = v; changed(); }; return <>
    <Range label="Responsiveness" min={0.5} max={1.6} step={0.05} value={f.responsiveness} show={`${Math.round(f.responsiveness * 100)} %`} onChange={(v) => up('responsiveness', v)} /><p className="note">How hard the suit answers the stick. Low feels heavy, high feels nervous.</p>
    <Range label="Stabilisation strength" min={0.4} max={1.6} step={0.05} value={f.stabilization} show={`${Math.round(f.stabilization * 100)} %`} onChange={(v) => up('stabilization', v)} /><p className="note">How firmly the thrusters hold your attitude against wind and bumps.</p>
    <Range label="Propulsion power" min={30} max={130} value={Math.round(S.suit.power * 100)} show={`${Math.round(S.suit.power * 100)} %`} onChange={(v) => act.power(v)} /><Toggle label="Automatic stabilisation" on={S.suit.stabilize} onChange={(v) => act.stabilise(v)} />
  </>;
}
const hh = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
export function Environment() {
  useLive(4); const e = S.env; return <>
    <Seg label="Weather" value={e.weather} options={[['clear', 'Clear'], ['cloudy', 'Cloudy'], ['rain', 'Rain'], ['storm', 'Storm'], ['fog', 'Fog']] as [Weather, string][]} onChange={(v) => act.weather(v)} />
    <Range label="Time of day" min={0} max={23.98} step={0.05} value={Math.min(23.98, e.hour)} show={hh(e.hour)} onChange={(v) => { e.hour = v; emit('ui'); }} /><div className="picks" role="group" aria-label="Time presets">{([['Sunrise', 6.6], ['Noon', 12.5], ['Sunset', 17.4], ['Night', 22]] as const).map(([n, h]) => <button type="button" key={n} onClick={() => { emit('sound', { name: 'uiClick' }); act.time(h); }}>{n}</button>)}</div>
    <Seg label="Passing of time" value={e.timeRate} options={[[0, 'Stopped'], [1 / 60, 'Normal'], [1 / 6, 'Fast']]} onChange={(v) => { e.timeRate = v; emit('ui'); }} />
    <dl className="data"><dt>Outside</dt><dd>{e.airTemp.toFixed(0)} °C</dd><dt>Wind</dt><dd>{e.wind.length().toFixed(1)} m/s</dd><dt>Cloud</dt><dd>{Math.round(e.cloud * 100)} %</dd><dt>Rain</dt><dd>{Math.round(e.rain * 100)} %</dd></dl>
  </>;
}
export function Terminal({ start }: { start: string }) {
  useLive(); const [tab, setTab] = useState(start); useEffect(() => { if (tab !== 'finish' || S.phase !== 'foot' || S.workshop || S.player.pos.y > -20) return; G.workshop.enter(); return () => G.workshop.exit(); }, [tab]); // the suit fills the view while its colours change
  return <Panel title="Workshop terminal" className="dockright" onClose={() => setMenu(null)}><div className="seg tabs" role="tablist" aria-label="Terminal pages">{[['finish', 'Finish'], ['flight', 'Flight'], ['environment', 'Environment']].map(([v, t]) => <button type="button" role="tab" key={v} aria-selected={tab === v} onClick={() => { emit('sound', { name: 'uiClick' }); setTab(v); }}>{t}</button>)}</div>
    <div className="scroll">{tab === 'finish' ? <><Finish /><Btn kind="quiet" onClick={() => { Object.assign(settings.look, DEFAULTS.look); applyLook(); changed(); }}>Back to the factory finish</Btn></> : tab === 'flight' ? <Flight /> : <Environment />}</div></Panel>;
}
