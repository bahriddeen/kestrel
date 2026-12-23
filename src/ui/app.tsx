// Start screen, in-play overlay (prompts, messages, captions, key hints) and the switch between panels.
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/b612/latin-400.css';
import '@fontsource/b612/latin-700.css';
import '@fontsource/b612-mono/latin-400.css';
import '@fontsource/b612-mono/latin-700.css';
import './style.css';
import { S, on } from '../core/state.ts';
import { progress, settings, type Action } from '../core/settings.ts';
import { lockPointer } from '../core/input.ts';
import { nearest, perf, setMenu } from '../core/loop-keys.ts';
import { act } from '../core/actions.ts';
import { audio } from '../audio/audio.ts';
import { assistant } from '../ai/assistant.ts';
import { voiceLevel } from './hud.ts';
import { Guard, Key, useLive } from './kit.tsx';
import { Bench } from './bench.tsx';
import { Terminal } from './terminal.tsx';
import { CityMap } from './map.tsx';
import { Chat, Pause, Perf, Photo } from './menus.tsx';

const state = { k: 0, text: 'Loading', error: '' }; let redraw = () => {};
/** Start-up progress: k 0..1, -1 for a failure. */
export function boot(k: number, text: string) { if (k < 0) state.error = text; else { state.k = k; state.text = text; } redraw(); }
export function mountUI() { createRoot(document.getElementById('ui')!).render(<App />); }

function App() {
  const [, set] = useState(0), [inside, enter] = useState(false); redraw = () => set((n) => n + 1);
  return <>{inside ? <Play /> : <Start onEnter={() => { audio.start(); lockPointer(); enter(true); assistant.say(progress ? 'Welcome back. Everything is where you left it.' : 'Welcome to Kestrel Works. The armour is ready on its platform.'); }} />}</>;
}
function Start({ onEnter }: { onEnter: () => void }) {
  const { k, text, error } = state, ready = k >= 1; return <main className={`start${ready ? ' ready' : ''}`}><svg viewBox="0 0 60 100" aria-hidden="true"><path d="M30 3 53 50 30 97 7 50z" className="rim" /><path d="M30 3 53 50 30 97 7 50z" className="fill" pathLength={1} style={{ strokeDashoffset: 1 - Math.max(0, k) }} /><path d="M30 27 41 50 30 73 19 50z" className="heart" style={{ opacity: Math.max(0.12, k) }} /></svg>
    <h1>KESTREL</h1>{error ? <div role="alert"><p>The simulator could not start: {error}</p><p className="note">It needs a current desktop browser with WebGL 2 and hardware graphics switched on. Chrome works best.</p></div> : ready ? <>{!matchMedia('(any-pointer: fine)').matches && <p>KESTREL needs a keyboard and a mouse. Please open it on a computer.</p>}<button type="button" className="btn main big" autoFocus onClick={onEnter}>Enter the laboratory</button><p className="note">Sound is on. The mouse is captured while you play; <Key code="Escape" /> gives it back.</p></> : <p role="status">{text}</p>}</main>;
}

type Hint = [Action | Action[], string];
function hints(): Hint[] {
  if (S.phase === 'suiting') return [['interact', 'Reverse or resume'], ['up', 'Skip ahead']]; if (S.camMode === 'free') return [[['forward', 'left', 'back', 'right'], 'Move the camera'], ['boost', 'Faster'], ['camera', 'Next camera']];
  if (S.phase === 'foot') return [[['forward', 'left', 'back', 'right'], 'Walk'], ['boost', 'Run'], ...(S.player.pos.y < -20 && Math.hypot(S.player.pos.x, S.player.pos.z) < 7 ? ([['explode', 'Take the armour apart'], ['section', 'Cross-section']] as Hint[]) : []), ['talk', 'Talk to AEGIS'], ['chat', 'Type'], ['pause', 'Menu']];
  if (!S.suit.flying) return [['flight', 'Take off'], ['map', 'Map'], ['helmet', 'Helmet'], ['vision', 'Vision'], ['camera', 'Camera'], ['talk', 'Talk'], ['pause', 'Menu']];
  return [[['forward', 'left', 'back', 'right'], 'Fly'], [['up', 'down'], 'Up, down'], ['boost', 'Boost'], ['mode', 'Flight mode'], ['hover', 'Hover'], ['flight', 'Land'], ['map', 'Map'], ['camera', 'Camera']];
}
function Play() {
  useLive(8); const [toasts, setT] = useState<{ id: number; text: string }[]>([]), [term, setTerm] = useState('finish');
  useEffect(() => { let id = 0; const off = on('toast', (text) => { const n = ++id; setT((t) => [...t.filter((x) => x.text !== text), { id: n, text }].slice(-3)); setTimeout(() => setT((t) => t.filter((x) => x.id !== n)), 2600 + text.length * 45); }), f = (e: Event) => setTerm((e as CustomEvent).detail); addEventListener('terminal', f); return () => { off(); removeEventListener('terminal', f); }; }, []);
  const m = S.menu, use = m || S.workshop ? null : nearest(), c = assistant.caption, cap = performance.now() < c.until && m !== 'chat' && m !== 'photo', talk = assistant.listening && m !== 'chat';
  return <>
    {!m && !S.workshop && S.phase !== 'suiting' && S.camMode === 'first' && !S.suit.flying && <i className="dot" aria-hidden="true" />}
    {settings.ui.hints && !m && !S.workshop && S.camMode !== 'cinematic' && <ul className={`hints${S.phase === 'suited' ? ' row' : ''}`} aria-label="Keys">{hints().map(([a, t]) => <li key={t}>{(Array.isArray(a) ? a : [a]).map((x) => <Key key={x} code={settings.keys[x]} />)}<span>{t}</span></li>)}</ul>}
    <div className={`low${S.workshop && !m ? ' up' : S.phase === 'suited' && !m ? ' suit' : ''}`}><div role="status" className="toasts">{toasts.filter((t) => !(cap && t.text === c.text)).map((t) => <p key={t.id}>{t.text}</p>)}</div>{use && <p className="use"><Key code={settings.keys.interact} />{use.label}</p>}{talk && <p className="cap you"><Mic />{assistant.heard || 'Listening'}</p>}{!talk && cap && <p className={`cap ${c.who}`} aria-live="polite">{c.text}</p>}</div>
    {S.workshop && !m && <Guard onFail={() => act.bench(false)}><Bench /></Guard>}<Guard key={m ?? ''} onFail={() => setMenu(null)}>{m === 'terminal' && <Terminal start={term} key={term} />}{m === 'map' && <CityMap />}{m === 'chat' && <Chat />}{m === 'pause' && <Pause />}{m === 'photo' && <Photo />}</Guard>{perf.on && <Perf />}</>;
}
const Mic = () => <i className="mic" aria-hidden="true" style={{ transform: `scale(${1 + voiceLevel.v * 0.9})` }} />;
