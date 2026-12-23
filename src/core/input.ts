// Keyboard, mouse and gamepad, all reduced to named actions and three analogue axes.
import { settings, type Action } from './settings.ts';
import { S } from './state.ts';

const held = new Set<string>();
const hit = new Set<string>();
const padHeld = new Set<Action>();
const padHit = new Set<Action>();
export const mouse = { dx: 0, dy: 0, wheel: 0, x: 0, y: 0, buttons: 0, locked: false };
export const pad = { x: 0, y: 0, lx: 0, ly: 0, up: 0, down: 0, connected: false };
let canvas: HTMLElement, live = false; // keys do nothing until the player has entered

/** Standard-mapping gamepad buttons. */
const PAD: Partial<Record<number, Action>> = { 0: 'up', 1: 'down', 2: 'interact', 3: 'flight', 4: 'rollLeft', 5: 'rollRight', 8: 'map', 9: 'pause', 10: 'boost', 11: 'camera', 12: 'mode', 13: 'hover', 14: 'vision', 15: 'helmet' };
const typing = (e: Event) => e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));

export function initInput(el: HTMLElement) {
  canvas = el;
  addEventListener('keydown', (e) => {
    if (!live || typing(e) || (['Space', 'Enter', 'Tab'].includes(e.code) && e.target instanceof HTMLElement && e.target.closest('#ui'))) return; // a focused button keeps its own keys
    if (['Space', 'Tab', 'F3', 'ControlLeft'].includes(e.code) || (e.ctrlKey && !e.metaKey)) e.preventDefault();
    if (!e.repeat) { held.add(e.code); hit.add(e.code); }
  });
  addEventListener('keyup', (e) => held.delete(e.code));
  addEventListener('blur', () => held.clear());
  addEventListener('mousemove', (e) => {
    mouse.x = e.clientX; mouse.y = e.clientY;
    if (mouse.locked || mouse.buttons) { mouse.dx += e.movementX; mouse.dy += e.movementY; }
  });
  el.addEventListener('mousedown', (e) => { mouse.buttons = e.buttons; });
  addEventListener('mouseup', (e) => { mouse.buttons = e.buttons; });
  el.addEventListener('wheel', (e) => { mouse.wheel += e.deltaY; e.preventDefault(); }, { passive: false });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('pointerlockchange', () => { mouse.locked = document.pointerLockElement === canvas; });
}
export const lockPointer = () => { live = true; if (!mouse.locked) (canvas.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {}); };
export const freePointer = () => { if (document.pointerLockElement) document.exitPointerLock(); };

export const down = (a: Action) => held.has(settings.keys[a]) || padHeld.has(a);
export const pressed = (a: Action) => hit.has(settings.keys[a]) || padHit.has(a);
export const axis = (neg: Action, pos: Action) => (down(pos) ? 1 : 0) - (down(neg) ? 1 : 0);
/** Used by tests and on-screen buttons: behaves exactly like a key press. */
export const tap = (a: Action) => void hit.add(settings.keys[a]);
export const hold = (a: Action, on: boolean) => void (on ? held.add(settings.keys[a]) : held.delete(settings.keys[a]));

const dead = (v: number) => (Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86);
export function pollInput() {
  const g = navigator.getGamepads?.().find((p) => p?.mapping === 'standard');
  pad.connected = !!g;
  if (!g) { padHeld.clear(); return; }
  pad.x = dead(g.axes[0]); pad.y = dead(g.axes[1]); pad.lx = dead(g.axes[2]); pad.ly = dead(g.axes[3]);
  pad.down = g.buttons[6]?.value ?? 0; pad.up = g.buttons[7]?.value ?? 0;
  mouse.dx += pad.lx * 900 * S.dt; mouse.dy += pad.ly * 620 * S.dt;
  for (const [i, a] of Object.entries(PAD)) {
    const on = !!g.buttons[+i]?.pressed;
    if (on && !padHeld.has(a!)) padHit.add(a!);
    if (on) padHeld.add(a!); else padHeld.delete(a!);
  }
}
export function endInput() { hit.clear(); padHit.clear(); mouse.dx = mouse.dy = mouse.wheel = 0; }
