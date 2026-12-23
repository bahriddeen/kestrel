// The inspection bench: how to look, what to take apart, and everything known about the selected component.
import { useMemo, useState } from 'react';
import * as THREE from 'three';
import { S, emit } from '../core/state.ts';
import { settings } from '../core/settings.ts';
import { G } from '../core/game.ts';
import { act } from '../core/actions.ts';
import { condWord } from '../armor/systems.ts';
import { LAYERS, materialOf, type Component } from '../armor/suit.ts';
import { lockPointer } from '../core/input.ts';
import { Btn, Key, Range, Seg, Toggle, run, useLive } from './kit.tsx';
import { Finish } from './terminal.tsx';

const GROUPS = ['helmet', 'chest', 'core', 'torso', 'back', 'left arm', 'right arm', 'left hand', 'right hand', 'left leg', 'right leg', 'left boot', 'right boot', 'thrusters'];
const cm = (v: THREE.Vector3) => `${(v.x * 100).toFixed(1)}, ${(v.y * 100).toFixed(1)}, ${(v.z * 100).toFixed(1)} cm`;
const leave = () => { act.bench(false); lockPointer(); };

export function Bench() {
  useLive(8); const w = G.workshop, k = settings.keys, [tab, setTab] = useState<'look' | 'parts' | 'finish'>('look'), [region, setRegion] = useState('left arm'), loose = w.loose;
  return <div className="bench">
    <section className="side left" aria-label="Workshop tools">
      <div className="seg tabs" role="tablist" aria-label="Workshop tools">{([['look', 'Inspect'], ['parts', 'Sections'], ['finish', 'Finish']] as const).map(([v, t]) => <button type="button" role="tab" key={v} aria-selected={tab === v} onClick={() => { emit('sound', { name: 'uiClick' }); setTab(v); }}>{t}</button>)}</div>
      {tab === 'look' && <>
        <Seg label="Armour" value={w.view} options={[['solid', 'Solid'], ['ghost', 'Clear'], ['xray', 'X-ray']]} onChange={(v) => act.view(v)} />
        <Seg label="Peel away layers" value={w.layers} options={[[0, 'None'], [1, '1'], [2, '2'], [3, '3']]} onChange={(v) => act.layers(v)} /><p className="note">{w.layers ? `Hidden: ${LAYERS.slice(0, w.layers).join(', ').toLowerCase()}` : 'All four layers are visible'}</p>
        <Toggle label="Cross-section" on={w.section.on} onChange={(v) => act.section(v)} />
        {w.section.on && <><Seg label="Cut" value={w.section.axis} options={[['x', 'Side'], ['z', 'Front'], ['y', 'Height']]} onChange={(v) => act.section(true, v, 0)} /><Range label="Position" min={-100} max={100} value={Math.round(w.section.pos * 100)} onChange={(v) => { w.section.pos = v / 100; emit('ui'); }} /><Toggle label="Look from the other side" on={w.section.flip} onChange={(v) => { w.section.flip = v; emit('ui'); }} /></>}
        <Toggle label="Access panels open" on={w.panels} onChange={(v) => act.panels(v)} /><Toggle label="Helmet open" on={S.helmetTarget > 0.5} onChange={(v) => run(act.helmet(v))} /><Toggle label="Show connections" on={w.deps} onChange={(v) => { w.deps = v; emit('ui'); }} />
      </>}
      {tab === 'parts' && <><div className="picks" role="group" aria-label="Section">{GROUPS.map((g) => <button type="button" key={g} aria-pressed={g === region} onClick={() => { emit('sound', { name: 'uiClick' }); setRegion(g); }}>{g}</button>)}</div>
        <div className="row"><Btn onClick={() => run(act.strip(region))}>Take apart</Btn><Btn onClick={() => run(act.rebuild(region))}>Rebuild</Btn></div><p className="note">Works on the {region}, one component at a time, in service order.</p></>}
      {tab === 'finish' && <Finish />}
    </section>
    {w.sel ? <Part c={w.sel} key={w.sel.id} /> : <Browser />}
    <section className="dock" aria-label="Assembly">
      <div className="dockrow"><Btn onClick={() => run(act.explode(w.explode > 0 ? 0 : 100))}><Key code={k.explode} />{w.explode > 0 ? 'Put together' : 'Take apart'}</Btn>
        <Range label="Exploded view" min={0} max={100} value={Math.round(w.explode * 100)} show={`${Math.round(w.explode * 100)} %`} onChange={(v) => w.setExplode(v / 100)} />
        <Btn kind={loose ? 'main' : ''} off={!loose} onClick={() => run(act.rebuild())}><Key code={k.rebuild} />Rebuild</Btn><Btn kind="quiet" onClick={leave}><Key code={k.pause} />Leave</Btn></div>
      <p className="note" aria-live="polite">{loose ? `${w.busy === 'rebuild' ? 'Rebuilding, ' : ''}${loose} of ${G.suit.comps.length} components are off` : `All ${G.suit.comps.length} components seated`}. Drag a part to move it, right-drag to turn it, drag empty space to orbit, scroll to zoom.</p>
    </section>
  </div>;
}

function Browser() {
  const [q, setQ] = useState(''), list = useMemo(() => [...G.suit.comps].sort((a, b) => a.label.localeCompare(b.label)), []), hit = list.filter((c) => c.label.toLowerCase().includes(q.toLowerCase().trim()));
  return <section className="side right" aria-label="Components"><h2>Components</h2><input className="text" type="search" placeholder="Search, for example palm" aria-label="Search components" value={q} onChange={(e) => setQ(e.target.value)} />
    <ul className="list">{hit.map((c) => <li key={c.id}><button type="button" onClick={() => { G.workshop.select(c); G.workshop.focus(c); }}><span>{c.label}</span><em>{c.attached ? `${c.mass.toFixed(c.mass < 1 ? 2 : 1)} kg` : 'off'}</em></button></li>)}{!hit.length && <li className="note">No component has that name.</li>}</ul></section>;
}

const UPY = new THREE.Vector3(0, 1, 0), TQ = new THREE.Quaternion();
function Part({ c }: { c: Component }) {
  const w = G.workshop, watts = c.watts > 950 ? `${(c.watts / 1000).toFixed(1)} kW` : `${c.watts.toFixed(c.watts < 10 ? 1 : 0)} W`, seat = G.suit.rig.rest[c.joint.name], away = c.offset.length() + c.sep * c.ex.length();
  return <section className="side right" aria-label="Selected component"><h2>{c.label}</h2><p className="fn">{c.meta.fn}</p>
    <dl className="data"><dt>Material</dt><dd>{materialOf(c)}</dd><dt>Weight</dt><dd>{c.mass.toFixed(2)} kg</dd><dt>Energy use</dt><dd>{watts}</dd><dt>Temperature</dt><dd>{c.temp.toFixed(1)} °C</dd><dt>Condition</dt><dd><meter min={0} max={1} low={0.35} high={0.8} optimum={1} value={c.condition} />{Math.round(c.condition * 100)} % {condWord(c).toLowerCase()}</dd><dt>Fitted</dt><dd>{c.attached ? 'Seated and locked' : `Off, ${(away * 100).toFixed(0)} cm from its seat`}</dd></dl>
    <div className="row">{c.attached ? <Btn onClick={() => w.detach(c)}>Remove</Btn> : <Btn kind="main" onClick={() => run(act.attach(c.id))}>Fit</Btn>}<Btn pressed={w.isolated} onClick={() => { w.isolated = !w.isolated; w.focus(c); emit('ui'); }}>{w.isolated ? 'Show all' : 'Isolate'}</Btn><Btn onClick={() => w.focus(c)}>Zoom</Btn><Btn off={c.attached} label="Turn a quarter" onClick={() => { c.spin.premultiply(TQ.setFromAxisAngle(UPY, Math.PI / 4)).normalize(); if (c.sep < 0.05) w.detach(c, 0.4); }}>Turn</Btn></div>
    <h3>Connected to</h3><ul className="links">{c.links.map((l) => <li key={l.id}><button type="button" className={l.meta.seq < c.meta.seq ? 'on' : 'by'} onClick={() => { w.select(l); w.focus(l); }}>{l.label}</button></li>)}</ul><p className="note key"><i className="on" />it mounts on <i className="by" />it carries</p>
    <details><summary>Engineering data</summary><dl className="data"><dt>Layer</dt><dd>{LAYERS[c.meta.layer]}</dd><dt>Assembly step</dt><dd>{c.meta.seq}</dd><dt>Joint</dt><dd>{c.joint.name}</dd><dt>Attachment point</dt><dd>{cm(new THREE.Vector3(seat.x + c.center.x, seat.y + c.center.y, seat.z + c.center.z))}</dd><dt>Pivot</dt><dd>{cm(new THREE.Vector3(seat.x, seat.y, seat.z))}</dd><dt>Leaves along</dt><dd>{cm(c.ex)}</dd><dt>Size</dt><dd>{c.meta.size.map((v) => (v * 100).toFixed(1)).join(' × ')} cm</dd></dl></details>
    <Btn kind="quiet" onClick={() => w.select(null)}>All components</Btn></section>;
}
