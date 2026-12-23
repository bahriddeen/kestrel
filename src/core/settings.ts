// Customisation, key bindings, graphics and progress, saved in localStorage between sessions.
import { S, on, emit } from './state.ts';

export type Preset = 'low' | 'medium' | 'high' | 'ultra' | 'cinematic';
export const DEFAULT_KEYS = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', up: 'Space', down: 'ControlLeft', boost: 'ShiftLeft',
  flight: 'KeyF', hover: 'KeyH', interact: 'KeyE', camera: 'KeyV', map: 'KeyM', talk: 'KeyT', rebuild: 'KeyR', explode: 'KeyX',
  section: 'KeyC', helmet: 'KeyB', photo: 'KeyP', pause: 'Escape', mode: 'KeyG', vision: 'KeyN', stabilize: 'KeyJ', rollLeft: 'KeyQ', rollRight: 'KeyZ', chat: 'Enter', perf: 'F3',
};
export type Action = keyof typeof DEFAULT_KEYS;

export const DEFAULTS = {
  look: {
    primary: '#2f4358', secondary: '#8a4322', accent: '#b9a88a', metalness: 0.9, roughness: 0.34, clearcoat: 0.7,
    core: '#ffb454', corePulse: 1, thruster: '#ffd9a0', eyes: '#ffc46b', hud: '#8fe3d2',
  },
  flight: { responsiveness: 1, stabilization: 1 },
  gfx: { preset: 'auto' as Preset | 'auto', dynamicRes: true, shake: 0.6, fov: 70, motionBlur: true },
  audio: { master: 0.8, voice: true, voiceName: '' },
  input: { sensitivity: 1, invertY: false },
  ui: { hints: true },
  keys: { ...DEFAULT_KEYS } as Record<Action, string>,
};
export type Settings = typeof DEFAULTS;
const KEY = 'kestrel.save.v1';

const merge = (base: any, over: any): any => {
  if (typeof base !== 'object' || base === null) return typeof over === typeof base ? over : base;
  const out: any = Array.isArray(base) ? over ?? base : { ...base };
  if (!Array.isArray(base) && over && typeof over === 'object') for (const k of Object.keys(base)) if (k in over) out[k] = merge(base[k], over[k]);
  return out;
};
let saved: any = {};
try { saved = JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { /* a corrupt save falls back to defaults */ }
// a save still holding an earlier release's untouched finish never chose it, so it gets the current one
{ const l = saved.settings?.look; if (['#1d4a4f #cfc9ba', '#6c0a0e #b78a45'].includes(`${l?.primary} ${l?.secondary}`)) delete saved.settings.look; }
export const settings: Settings = merge(DEFAULTS, saved.settings);
export const progress: any = saved.progress ?? null;
if (progress?.stats) S.stats = merge(S.stats, progress.stats);

/** Other systems add what they want persisted (energy, component condition, chat history...). */
export const savers: Record<string, () => unknown> = { stats: () => S.stats };
export function save() {
  if (wiped) return false;
  const p = Object.fromEntries(Object.entries(savers).map(([k, f]) => [k, f()]));
  try { localStorage.setItem(KEY, JSON.stringify({ settings, progress: p, at: Date.now() })); return true; } catch { return false; }
}
/** Erases the save and restarts with factory settings. */
export function wipe() { for (const k of Object.keys(savers)) delete savers[k]; wiped = true; localStorage.removeItem(KEY); location.reload(); }
let timer = 0, wiped = false;
export function changed() { emit('ui'); clearTimeout(timer); timer = window.setTimeout(save, 400); }
on('save', () => void save());
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => save());
