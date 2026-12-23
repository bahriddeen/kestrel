// The one command layer. Keys, panels, voice and the optional AI all call these; each returns what really happened, so nothing can claim success it did not have.
import { Ray, Vector3 } from 'three';
import { S, WORLD, emit, type CamMode, type FlightMode, type Landmark, type Vision, type Weather } from './state.ts';
import { clamp } from './math.ts';
import { cast } from './physics.ts';
import { changed, save, settings } from './settings.ts';
import { G } from './game.ts';
import { ESSENTIAL, NIDS, condWord, endurance, type Systems } from '../armor/systems.ts';
import { REGIONS } from '../armor/workshop.ts';
import { LAYERS, materialOf, type Component } from '../armor/suit.ts';
import { LAB_MARK, cancel, plan } from '../player/nav.ts';
import { applyLook } from '../armor/materials.ts';

export interface Result { ok: boolean; msg: string }
const ok = (msg: string): Result => ({ ok: true, msg }), no = (msg: string): Result => ({ ok: false, msg });
const from = (why: string | null, msg: string) => (why ? no(why) : ok(msg));
export const sys = {} as { systems: Systems };
export const MODE_NAME: Record<FlightMode, string> = { grounded: 'On foot', hover: 'Precision hover', assisted: 'Assisted flight', manual: 'Manual flight', highspeed: 'High speed', vto: 'Vertical climb', descent: 'Controlled descent', freefall: 'Free fall', emergency: 'Emergency landing', autopilot: 'Autopilot' };
export const mins = (s: number) => (s > 5400 ? `${(s / 3600).toFixed(1)} hours` : s > 90 ? `${Math.round(s / 60)} minutes` : `${Math.round(s)} seconds`);
const km = (m: number) => (m > 950 ? `${(m / 1000).toFixed(1)} kilometres` : `${Math.round(m)} metres`);
const inLab = () => S.player.pos.y < -20, near = (r: number) => inLab() && Math.hypot(S.player.pos.x, S.player.pos.z) < r;

/** Finds a component from words such as "left forearm" or an id. */
export function findPart(q: string): Component | null {
  const w = q.toLowerCase().replace(/[^a-z0-9 _]/g, ' ').trim(), by = G.suit.by[w.replace(/ /g, '_')]; if (by) return by; const words = w.split(/\s+/).filter((x) => !/^(the|a|my|of|armou?r|part|suit|please)$/.test(x)); if (!words.length) return null; let best: Component | null = null, bs = 0;
  for (const c of G.suit.comps) { const l = c.label.toLowerCase() + ' ' + c.id.replace(/_/g, ' '); let s = 0; for (const x of words) s += new RegExp(`\\b${x}`).test(l) ? 1 : l.includes(x.replace(/s$/, '')) ? 0.7 : -0.6; s -= l.length * 0.002; if (s > bs) { bs = s; best = c; } } return bs > words.length * 0.45 ? best : null;
}
export function findPlace(q: string): Landmark | null {
  const w = q.toLowerCase().replace(/\b(the|a|to|at|on|of)\b/g, ' ').trim(); if (/\b(lab|laboratory|home|base|kestrel)\b/.test(w)) return LAB_MARK; const L = S.landmarks, p = S.player.pos, dist = (l: Landmark) => Math.hypot(l.pos.x - p.x, l.pos.z - p.z); if (/tallest|highest/.test(w)) return [...L].sort((a, b) => b.height - a.height)[0] ?? null;
  const kinds: [RegExp, Landmark['kind']][] = [[/heli ?pad/, 'helipad'], [/airport|runway|airfield/, 'airport'], [/bridge/, 'bridge'], [/park|garden/, 'park'], [/construction|crane|site/, 'site'], [/waterfront|harbou?r|pier|river/, 'waterfront'], [/roof/, 'rooftop'], [/tower|skyscraper/, 'tower']];
  let best: Landmark | null = null, bs = 0; for (const l of L) { const n = l.name.toLowerCase(); let s = 0; for (const x of w.split(/\s+/)) if (x.length > 2 && n.includes(x)) s += x.length; if (s > bs) { bs = s; best = l; } } const k = kinds.find(([r]) => r.test(w)); if (k && (bs < 5 || /nearest|closest/.test(w))) return L.filter((l) => l.kind === k[1]).sort((a, b) => dist(a) - dist(b))[0] ?? null; return bs >= 3 ? best : null;
}
export const describe = (c: Component) => ({ name: c.label, id: c.id, layer: LAYERS[c.meta.layer], purpose: c.meta.fn, material: materialOf(c), massKg: +c.mass.toFixed(2), powerW: Math.round(c.watts), temperatureC: Math.round(c.temp), condition: `${Math.round(c.condition * 100)} % (${condWord(c)})`, fitted: c.attached, connected: c.links.map((l) => l.label) });

const bench = (): string | null => { if (S.phase !== 'foot') return 'Take the armour off first; the bench only works on the empty suit.'; if (!inLab()) return 'The workshop is in the laboratory.'; if (!S.workshop) { G.workshop.enter(); } return null; };
let diag: null | { t: number; step: number; rep: ReturnType<Systems['report']> } = null; export const diagnostic = () => diag;

export const act = {
  // ---- armour
  helmet(open = !(S.helmetTarget > 0.5)): Result {
    if (S.phase === 'suiting') return no('The helmet is part of the running sequence.'); const h = G.suit.by.faceplate; if (!h.attached || !G.suit.by.helmet_shell.attached) return no('The helmet is not fitted.'); if (open === S.helmetTarget > 0.5) return ok(open ? 'The helmet is already open.' : 'The helmet is already closed.'); if (open && S.suit.flying && S.player.speed > 70) return no('Too fast to open the helmet. Slow below 250 kilometres per hour.');
    S.helmetTarget = open ? 1 : 0; emit('sound', { name: open ? 'helmetOpen' : 'helmetClose', ...(S.phase === 'suited' ? {} : { pos: G.suit.worldCenter(h).clone() }) }); emit('ui'); return ok(open ? 'Helmet open.' : 'Helmet closed and sealed.');
  },
  suitUp(): Result { if (S.phase === 'foot' && !near(7)) return no(inLab() ? 'Come closer to the assembly platform.' : 'The armour is in the laboratory.'); return from(G.suitup.start(), 'Assembly sequence started.'); },
  suitDown(): Result { return from(G.suitup.exit(), 'Taking the armour off.'); },
  replay(): Result { return from(G.suitup.replay(), 'Replaying the assembly sequence.'); },
  reverse(): Result { if (S.phase !== 'suiting') return no('No sequence is running.'); G.suitup.reverse(); return ok(G.suitup.dir > 0 ? 'Sequence resumed.' : 'Sequence reversed.'); },

  // ---- bench
  bench(on = !S.workshop): Result { if (!on) { if (S.workshop) G.workshop.exit(); return ok('Workshop closed.'); } if (!S.workshop && !near(9)) return no(inLab() ? 'Come closer to the armour.' : 'The workshop is in the laboratory.'); return from(bench(), 'Workshop open.'); },
  explode(pct: number): Result { const e = bench(); if (e) return no(e); G.workshop.setExplode(pct / 100); emit('sound', { name: 'servo', pos: WORLD.armor.clone().setY(WORLD.labFloor + 1) }); return ok(pct > 0 ? `Exploded view at ${Math.round(pct)} percent.` : 'Exploded view closed. The parts are seating.'); },
  view(v: 'solid' | 'ghost' | 'xray'): Result { const e = bench(); if (e) return no(e); G.workshop.view = v; emit('ui'); return ok({ solid: 'Solid view.', ghost: 'Outer armour transparent. The internal structure is visible.', xray: 'X-ray view.' }[v]); },
  section(on: boolean, axis?: 'x' | 'y' | 'z', pos?: number): Result { const e = bench(); if (e) return no(e); const s = G.workshop.section; s.on = on; if (axis) s.axis = axis; if (pos !== undefined) s.pos = clamp(pos, -1, 1); emit('ui'); return ok(on ? 'Cross-section on. Drag the slider to move the cut.' : 'Cross-section off.'); },
  panels(on = !G.workshop.panels): Result { const e = bench(); if (e) return no(e); G.workshop.panels = on; emit('sound', { name: on ? 'pneumatic' : 'servo', pos: WORLD.armor.clone().setY(WORLD.labFloor + 1.4) }); emit('ui'); return ok(on ? 'Access panels open.' : 'Access panels closed.'); },
  layers(n: number): Result { const e = bench(); if (e) return no(e); G.workshop.layers = clamp(Math.round(n), 0, 3); emit('ui'); return ok(n ? `${LAYERS.slice(0, G.workshop.layers).join(', ')} hidden.` : 'All layers visible.'); },
  strip(region: string): Result { const e = bench(); if (e) return no(e); if (!REGIONS[region]) return no(`I have no section called ${region}.`); const n = G.workshop.strip(region); return n ? ok(`Disassembling the ${region}: ${n} components.`) : no(`The ${region} is already apart.`); },
  rebuild(region = 'suit'): Result { const e = bench(); if (e) return no(e); if (!REGIONS[region]) return no(`I have no section called ${region}.`); const n = G.workshop.rebuild(region); return n ? ok(`Rebuilding the ${region}: ${n} components to seat.`) : ok(`The ${region} is already complete.`); },
  detach(q: string): Result { const e = bench(); if (e) return no(e); const c = findPart(q); if (!c) return no(`I found no component matching ${q}.`); if (!c.attached) return no(`${c.label} is already off.`); G.workshop.select(c); G.workshop.focus(c); G.workshop.detach(c); return ok(`${c.label} removed.`); },
  attach(q: string): Result { const e = bench(); if (e) return no(e); const c = findPart(q); if (!c) return no(`I found no component matching ${q}.`); if (c.attached) return ok(`${c.label} is already fitted.`); return from(G.workshop.attach(c), `Fitting the ${c.label.toLowerCase()}.`); },
  inspect(q: string, isolate = false): Result { const e = bench(); if (e) return no(e); const c = findPart(q); if (!c) return no(`I found no component matching ${q}.`); G.workshop.select(c); G.workshop.isolated = isolate; G.workshop.focus(c); emit('ui'); return ok(`${c.label}. ${c.meta.fn} ${c.mass.toFixed(1)} kilograms, ${Math.round(c.temp)} degrees, condition ${Math.round(c.condition * 100)} percent.`); },
  repair(): Result { const w = G.suit.comps.filter((c) => c.condition < 0.999).length; if (!w) return ok('Every component is at 100 percent.'); if (S.phase === 'suited' && !S.suit.charging) return no('Stand on the charging dock and start charging; I repair while the suit is coupled.'); if (!inLab()) return no('Repairs need the laboratory.'); sys.systems.repairing = true; return ok(`Repairing ${w} component${w > 1 ? 's' : ''}.`); },
  look(k: keyof typeof settings.look, v: string | number): Result { if (!(k in settings.look)) return no('That is not adjustable.'); (settings.look as any)[k] = v; applyLook(); changed(); return ok('Finish updated.'); },

  // ---- systems
  diagnostics(): Result { if (diag) return no('A diagnostic is already running.'); diag = { t: 0, step: -1, rep: sys.systems.report() }; emit('ui'); return ok('Running a full diagnostic.'); },
  power(pct: number): Result { S.suit.power = clamp(pct / 100, 0.3, 1.3); emit('ui'); return ok(`Propulsion power ${Math.round(S.suit.power * 100)} percent.`); },
  stabilise(on = !S.suit.stabilize): Result { S.suit.stabilize = on; emit('ui'); return ok(on ? 'Automatic stabilisation on.' : 'Automatic stabilisation off. Attitude is yours in manual flight.'); },

  // ---- flight
  fly(m: FlightMode): Result {
    if (S.phase === 'suiting') return no('The suit is still assembling.'); if (m === 'grounded') return act.land(); if (S.suit.mode === m) return ok(`${MODE_NAME[m]} is already active.`); if (m === 'freefall' && S.player.agl < 60) return no('Too low for free fall. Climb above 60 metres.'); if (m === 'freefall' && !S.suit.flying) return no('You are on the ground.');
    if (m === 'autopilot') return S.nav.target ? act.goto(S.nav.target) : no('Choose a destination first.'); if (m === 'highspeed' && inLab()) return no('Not inside the laboratory.'); if (m === 'vto' && inLab()) return act.launch(); if (S.nav.target && S.suit.mode === 'autopilot') cancel(); const why = G.player.takeoff(m); if (why) return no(why); S.suit.holdAltitude = null; return ok(`${MODE_NAME[m]}.`);
  },
  land(): Result { if (!S.suit.flying) return no('You are already on the ground.'); if (S.player.agl > 900) act.hold(false); G.player.setMode('descent'); return ok('Descending. I will touch down gently.'); },
  toggleFlight(): Result { return S.suit.flying ? (S.suit.mode === 'descent' ? act.fly('hover') : act.land()) : act.fly('hover'); },
  hover(): Result { return act.fly('hover'); },
  emergency(): Result { if (!S.suit.flying) return no('You are on the ground.'); G.player.setMode('emergency'); return ok('Emergency landing.'); },
  hold(on = S.suit.holdAltitude === null, alt?: number): Result { if (!on) { S.suit.holdAltitude = null; emit('ui'); return ok('Altitude hold released.'); } if (!S.suit.flying) return no('We are not flying.'); if (!['hover', 'assisted', 'highspeed'].includes(S.suit.mode)) G.player.setMode('hover'); S.suit.holdAltitude = clamp(alt ?? S.player.altitude, S.player.altitude - S.player.agl + 2, 9000); emit('ui'); return ok(`Holding ${Math.round(S.suit.holdAltitude)} metres.`); },
  climb(m: number): Result { if (!S.suit.flying) { const r = act.fly('hover'); if (!r.ok) return r; } if (inLab()) return no('The ceiling is in the way. Launch first.'); S.suit.holdAltitude = null; if (!['hover', 'assisted'].includes(S.suit.mode)) G.player.setMode('hover'); S.suit.holdAltitude = Math.max(S.player.altitude - S.player.agl + 2, S.player.altitude + m); emit('ui'); return ok(`${m > 0 ? 'Climbing' : 'Descending'} to ${Math.round(S.suit.holdAltitude)} metres.`); },
  launch(): Result { const why = G.player.noFly(); if (why) return no(why); if (!inLab()) return act.fly('vto'); S.helmetTarget = 0; plan({ id: 'launch', name: 'Launch', kind: 'lab', pos: new Vector3(WORLD.shaft.x, 58, WORLD.shaft.z), height: 58 }, false); G.player.setMode('autopilot'); return ok('Opening the shutter. Launch path is set.'); },
  goto(l: Landmark, land = true): Result {
    const why = G.player.noFly(); if (why) return no(why); const d = Math.hypot(l.pos.x - S.player.pos.x, l.pos.z - S.player.pos.z); if (l.id === 'lab' && inLab() && !S.suit.flying) return ok('You are in the laboratory.'); if (d < 4 && Math.abs(l.pos.y - S.player.pos.y) < 3) return ok(`You are at ${l.name}.`); plan(l, land); S.suit.holdAltitude = null; G.player.setMode('autopilot'); return ok(`Course set for ${l.name}, ${km(d)}.`);
  },
  gotoName(q: string, land = true): Result { const l = findPlace(q); return l ? act.goto(l, land) : no(`I have no place called ${q} on the map.`); },
  /** Marks a destination without flying there. */
  mark(l: Landmark | null): Result { if (S.suit.mode === 'autopilot') G.player.setMode('hover'); cancel(); S.nav.target = l; emit('ui'); return ok(l ? `${l.name} marked.` : 'Navigation cleared.'); },
  cancelNav(): Result { if (!S.nav.target) return no('No route is active.'); if (S.suit.mode === 'autopilot') G.player.setMode('hover'); cancel(); emit('ui'); return ok('Route cancelled. Holding.'); },
  /** Lands on the surface the pilot is looking at. */
  landThere(): Result {
    const p = aimPoint(); if (!p) return no('I cannot see a landing surface there. Look at a rooftop and ask again.'); return act.goto({ id: 'aim', name: p.y > 3 ? 'that rooftop' : 'that spot', kind: 'rooftop', pos: p, height: p.y });
  },
  home(): Result { return S.zone === 'lab' && inLab() && !S.suit.flying ? ok('You are in the laboratory.') : act.goto(LAB_MARK); },
  iris(open: boolean): Result { G.lab.setIris(open ? 1 : 0); return ok(open ? 'Launch shutter opening.' : 'Launch shutter closing.'); },

  // ---- perception
  vision(v: Vision): Result { if (S.phase !== 'suited') return no('Vision modes need the helmet.'); if (S.helmet > 0.5 && v !== 'normal') return no('Close the helmet first.'); S.vision = v; emit('ui'); emit('sound', { name: 'uiConfirm' }); return ok({ normal: 'Normal vision.', night: 'Night vision.', thermal: 'Thermal vision.', scan: 'Scanner active.', nav: 'Navigation overlay.', diag: 'Diagnostics overlay.' }[v]); },
  camera(m: CamMode): Result { if (S.phase === 'suiting' && m === 'first') return no('The camera follows the sequence.'); if (m === 'inspect') return act.bench(true); G.cams.set(m); return ok(`${{ first: 'First person', third: 'Third person', shoulder: 'Shoulder', cinematic: 'Cinematic', free: 'Free', photo: 'Photo', inspect: 'Inspection' }[m]} camera.`); },
  map(open = S.menu !== 'map'): Result { S.menu = open ? 'map' : null; emit('ui'); return ok(open ? 'City map.' : 'Map closed.'); },
  weather(w: Weather): Result { S.env.weather = w; emit('ui'); return ok({ clear: 'Clear skies.', cloudy: 'Clouds building.', rain: 'Rain moving in.', storm: 'Storm front arriving.', fog: 'Fog rolling in.' }[w]); },
  time(h: number): Result { S.env.hour = ((h % 24) + 24) % 24; emit('ui'); G.pipe.cut(); return ok(`Time set to ${String(Math.floor(S.env.hour)).padStart(2, '0')}:${String(Math.floor((S.env.hour % 1) * 60)).padStart(2, '0')}.`); },
  save(): Result { return save() ? ok('Saved.') : no('This browser refused to store the save.'); },

  // ---- questions, answered from live state
  energy(): Result { const s = S.suit, p = Math.round((s.energy / s.capacity) * 100); return ok(`${p} percent, ${Math.round(s.energy / 3.6e6)} kilowatt hours. ${s.flying ? `At this rate that is ${mins(endurance())} of flight.` : `Idle draw is ${(s.drawAvg / 1000).toFixed(1)} kilowatts.`}`); },
  status(): Result { const s = S.suit, off = G.suit.comps.filter((c) => !c.attached), miss = off.filter((c) => ESSENTIAL.test(c.id)).length; return ok(`Integrity ${Math.round(s.integrity * 100)} percent, energy ${Math.round((s.energy / s.capacity) * 100)} percent, core ${Math.round(s.coreTemp)} degrees. ${off.length ? `${off.length} components are off, ${miss} of them essential.` : 'All components fitted.'} ${S.warnings.length ? S.warnings.map((w) => w.text).join('. ') + '.' : 'No warnings.'}`); },
  altitude(): Result { return ok(`${Math.round(S.player.altitude)} metres above street level, ${Math.round(S.player.agl)} above the surface below us.`); },
  speed(): Result { const v = S.player.speed; return ok(`${Math.round(v * 3.6)} kilometres per hour${v > 280 ? `, Mach ${G.player.mach.toFixed(2)}` : ''}.`); },
  temperature(): Result { const hot = [...G.suit.comps].sort((a, b) => b.temp - a.temp)[0]; return ok(`Core at ${Math.round(S.suit.coreTemp)} degrees. Hottest part is the ${hot.label.toLowerCase()} at ${Math.round(hot.temp)}. Outside air is ${Math.round(S.env.airTemp)}.`); },
  thrusters(): Result { return ok(NIDS.map((id) => { const n = S.suit.nozzles[id], nm = { palmL: 'left palm', palmR: 'right palm', bootL: 'left boot', bootR: 'right boot', backL: 'left back', backR: 'right back' }[id]; return n.installed ? `${nm} ${Math.round(n.thrust)} of ${Math.round(n.max)} newtons` : `${nm} offline`; }).join(', ') + '.'); },
  where(): Result { const p = S.player.pos; if (inLab()) return ok('In the laboratory, 60 metres under the street.'); const l = [...S.landmarks].sort((a, b) => a.pos.distanceTo(p) - b.pos.distanceTo(p))[0]; return ok(`Over ${G.city.districtAt(p.x, p.z)}. ${l ? `${l.name} is ${km(l.pos.distanceTo(p))} away. ` : ''}The laboratory is ${km(Math.hypot(p.x - WORLD.shaft.x, p.z - WORLD.shaft.z))} from here.`); },
};

const A = new Vector3(), D = new Vector3();
/** Flat surface along the pilot's line of sight; a wall hit is carried up to its roof. */
export function aimPoint(): Vector3 | null {
  if (inLab()) return null; D.set(0, 0, -1).applyQuaternion(G.player.view); A.copy(G.cam.position); let q: Vector3 | null = null; const h = cast(A, D, 700);
  if (h) { q = A.clone().addScaledVector(D, h.dist); if (h.normal.y < 0.7) q.addScaledVector(D.clone().setY(0).normalize(), 3.5); }
  else for (let t = 20; t < 3500; t += 6) { const x = A.x + D.x * t, y = A.y + D.y * t, z = A.z + D.z * t; if (y <= G.city.roofHeight(x, z)) { q = new Vector3(x + Math.sign(D.x) * 2, y, z + Math.sign(D.z) * 2); break; } } // beyond the loaded colliders the height data still knows every roof
  if (!q || G.city.isWater(q.x, q.z)) return null; q.y = G.city.roofHeight(q.x, q.z); return q;
}
void Ray;

/** Diagnostic routine: walks the real component list section by section, then reports what it found. */
const SECT: [string, RegExp][] = [['Frame and joints', /torso|leg|arm/], ['Core and power', /torso/], ['Thrusters', /./], ['Hands and boots', /hand|leg/], ['Helmet and sensors', /head/]];
export const DIAG_STEPS = SECT.map((s) => s[0]);
export function updateDiag(dt: number) {
  if (!diag) return; diag.t += dt; const i = Math.floor(diag.t / 0.95); if (i === diag.step) return; diag.step = i;
  if (i < SECT.length) { const bad = diag.rep.bad.filter((c) => SECT[i][1].test(c.meta.group)); emit('sound', { name: bad.length ? 'diagFail' : 'diagTick' }); G.suit.comps.forEach((c) => { if (i === 2 ? /thruster/.test(c.id) : SECT[i][1].test(c.meta.group)) c.hi = 0.8; }); emit('ui'); return; }
  const r = (diag.rep = sys.systems.report()); diag = null; const bits = [`${r.attached} of ${r.total} components fitted`, `integrity ${Math.round(r.integrity * 100)} percent`, `energy ${Math.round(r.energy * 100)} percent`, `core ${Math.round(r.coreTemp)} degrees`];
  if (r.bad.length) bits.push(`worst part is the ${r.bad[0].label.toLowerCase()} at ${Math.round(r.bad[0].condition * 100)} percent`); if (r.hot.length) bits.push(`${r.hot[0].label.toLowerCase()} is hot at ${Math.round(r.hot[0].temp)} degrees`); emit('sound', { name: r.bad.length || r.off.length ? 'diagFail' : 'diagOk' }); emit('say', `Diagnostic complete. ${bits.join(', ')}.`); emit('ui');
}
