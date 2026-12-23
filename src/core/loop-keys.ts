// Key bindings to commands. Everything goes through the command layer, exactly like voice and the panels.
import { S, WORLD, emit, interactables, type FlightMode, type Interactable, type Vision } from './state.ts';
import { freePointer, lockPointer, mouse, pressed } from './input.ts';
import { settings } from './settings.ts';
import { G } from './game.ts';
import { act, type Result } from './actions.ts';
import { MODES } from '../player/player.ts';

const say = (r: Result) => { if (r.msg) emit('toast', r.msg); if (!r.ok) emit('sound', { name: 'uiError' }); return r.ok; };
export const VISIONS: Vision[] = ['normal', 'night', 'thermal', 'scan', 'nav', 'diag'];
export const DIRECT: FlightMode[] = ['hover', 'assisted', 'highspeed', 'manual', 'vto', 'descent', 'freefall', 'emergency', 'autopilot'];
export const digits = new Set<string>(); // number keys pressed since the last frame
/** The usable thing in reach that the pilot faces most directly. */
export function nearest(): { i: Interactable; label: string } | null {
  if (S.phase === 'suiting' || S.workshop || S.menu) return null; const p = S.player.pos, fx = Math.sin(S.player.yaw), fz = Math.cos(S.player.yaw); let best: { i: Interactable; label: string } | null = null, bs = 1e9;
  for (const i of interactables) { const dx = i.pos.x - p.x, dz = i.pos.z - p.z, d = Math.hypot(dx, dz); if (d > i.radius || Math.abs(i.pos.y - p.y) > 2.5) continue; const label = i.label(); if (!label) continue; const s = d - 0.8 * ((dx * fx + dz * fz) / Math.max(0.3, d)); if (s < bs) { bs = s; best = { i, label }; } } return best;
}
export function setMenu(m: typeof S.menu) { S.menu = m; if (m) freePointer(); else if (!S.workshop) lockPointer(); emit('sound', { name: 'uiClick' }); emit('ui'); }
export function photoMode(on: boolean) { if (on) { G.cams.set('photo'); S.menu = 'photo'; freePointer(); } else { S.menu = null; G.cams.set(photoFrom as any); if (!S.workshop) lockPointer(); } emit('ui'); }
let photoFrom = 'first';

export function handleKeys(talk: () => void) {
  const nearSuit = S.phase === 'foot' && S.player.pos.y < -20 && Math.hypot(S.player.pos.x, S.player.pos.z) < 7, w = G.workshop, suited = S.phase === 'suited';
  if (pressed('pause')) { if (S.menu === 'photo') photoMode(false); else if (S.menu) setMenu(null); else if (S.workshop) { act.bench(false); lockPointer(); } else setMenu('pause'); }
  if (pressed('map') && S.menu !== 'pause') setMenu(S.menu === 'map' ? null : 'map'); if (pressed('perf')) { emit('ui'); perf.on = !perf.on; } if (pressed('talk') && S.menu !== 'pause') talk(); if (pressed('chat') && !S.menu) { setMenu('chat'); return; } if (pressed('photo') && (!S.menu || S.menu === 'photo')) { if (S.menu !== 'photo') photoFrom = S.camMode; photoMode(S.menu !== 'photo'); }
  if (S.menu) { digits.clear(); return; }
  if (pressed('camera') && !S.workshop) { if (S.phase === 'suiting') say({ ok: false, msg: 'The camera follows the sequence.' }); else { G.cams.next(); } }
  if (S.phase === 'suiting') { if (pressed('interact') || pressed('rebuild')) say(act.reverse()); if (pressed('up')) G.suitup.skip(); digits.clear(); return; }
  if (pressed('helmet')) say(act.helmet());
  if (S.workshop || nearSuit) {
    if (pressed('explode')) { const open = S.workshop && w.explode > 0; if (!S.workshop) freePointer(); say(act.explode(open ? 0 : 100)); } if (pressed('section')) { freePointer(); say(act.section(!w.section.on)); } if (pressed('rebuild')) { freePointer(); say(act.rebuild()); }
  } else if (pressed('rebuild') && suited && Math.hypot(S.player.pos.x, S.player.pos.z) < 2.6 && S.player.pos.y < -50) say(act.replay());
  if (suited) {
    if (pressed('flight')) say(act.toggleFlight()); if (pressed('hover')) say(act.hover()); if (pressed('stabilize')) say(act.stabilise()); if (pressed('vision')) say(act.vision(VISIONS[(VISIONS.indexOf(S.vision) + 1) % VISIONS.length]));
    if (pressed('mode')) say(act.fly(MODES[(MODES.indexOf(S.suit.mode) + 1) % MODES.length])); for (const d of digits) { const m = DIRECT[+d - 1]; if (m) say(m === 'autopilot' && !S.nav.target ? { ok: false, msg: 'Pick a destination on the map first.' } : act.fly(m)); }
  } else if (pressed('flight') || pressed('hover')) say(act.fly('hover'));
  digits.clear(); if (pressed('interact') && !S.workshop) nearest()?.i.act();
}
export const perf = { on: false };

/** Mouse and touch on the 3D view: capture for play, direct manipulation at the bench. */
export function bindView(el: HTMLElement) {
  addEventListener('keydown', (e) => { if (/^Digit[1-9]$/.test(e.code) && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)) digits.add(e.code.slice(5)); });
  el.addEventListener('pointerdown', (e) => { if (S.workshop && S.camMode !== 'photo') { el.setPointerCapture(e.pointerId); G.workshop.pointerDown(e.clientX, e.clientY, e.button, e.altKey, G.cam); } else if (!S.menu || S.menu === 'chat') { if (S.menu === 'chat') setMenu(null); lockPointer(); } });
  el.addEventListener('pointermove', (e) => { if (S.workshop && S.camMode !== 'photo') G.workshop.pointerMove(e.clientX, e.clientY, G.cam); }); el.addEventListener('pointerup', () => { if (S.workshop) G.workshop.pointerUp(); });
  el.addEventListener('dblclick', () => { if (S.workshop) G.workshop.focus(G.workshop.sel); });
  let was = false; document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement === el) was = true; else if (was) { was = false; if (!S.menu && !S.workshop && document.hasFocus() && S.ready) setMenu('pause'); } }); // the browser swallows Escape while the pointer is captured
}
export function registerSuitInteractions() {
  interactables.push({ id: 'suit', pos: WORLD.armor, radius: 3.1, label: () => (S.phase === 'foot' ? 'Put on the armour' : S.phase === 'suited' && !S.suit.flying && Math.hypot(S.player.pos.x, S.player.pos.z) < 2.2 ? 'Take off the armour' : null), act: () => say(S.phase === 'foot' ? act.suitUp() : act.suitDown()) });
}
void settings; void mouse;
