// Small controls shared by all panels.
import { Component, useEffect, useId, useReducer, useRef, type ReactNode } from 'react';
import { emit, on } from '../core/state.ts';
import type { Result } from '../core/actions.ts';

/** Re-renders on every interface event, and hz times a second for live numbers. */
export function useLive(hz = 0) { const [, f] = useReducer((x: number) => x + 1, 0); useEffect(() => on('ui', f), []); useEffect(() => { if (!hz) return; const t = setInterval(f, 1000 / hz); return () => clearInterval(t); }, [hz]); }
export const run = (r: Result) => { if (!r.ok) emit('sound', { name: 'uiError' }); emit('toast', r.msg); return r.ok; };
const KEYS: Record<string, string> = { Space: 'Space', ControlLeft: 'Ctrl', ControlRight: 'Right Ctrl', ShiftLeft: 'Shift', ShiftRight: 'Right Shift', AltLeft: 'Alt', AltRight: 'Right Alt', MetaLeft: 'Cmd', Escape: 'Esc', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Enter: 'Enter', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\' };
export const keyName = (c: string) => KEYS[c] ?? c.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ');
export const Key = ({ code }: { code: string }) => <kbd>{keyName(code)}</kbd>;

export function Btn({ children, onClick, kind = '', off = false, label, pressed }: { children: ReactNode; onClick: () => void; kind?: '' | 'main' | 'quiet' | 'warn'; off?: boolean; label?: string; pressed?: boolean }) {
  return <button type="button" className={`btn ${kind}`} disabled={off} aria-label={label} aria-pressed={pressed} onMouseEnter={() => emit('sound', { name: 'uiHover', gain: 0.4 })} onClick={() => { emit('sound', { name: 'uiClick' }); onClick(); }}>{children}</button>;
}
export function Seg<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return <div className="field"><span className="lab" aria-hidden="true">{label}</span><div className="seg" role="group" aria-label={label}>{options.map(([v, t]) => <button type="button" key={String(v)} aria-pressed={v === value} onClick={() => { emit('sound', { name: 'uiClick' }); onChange(v); }}>{t}</button>)}</div></div>;
}
export function Range({ label, value, min, max, step = 1, show, onChange, off }: { label: string; value: number; min: number; max: number; step?: number; show?: string; onChange: (v: number) => void; off?: boolean }) {
  const id = useId(); return <div className="field range"><label className="lab" htmlFor={id}>{label}</label><output htmlFor={id}>{show ?? value}</output><input id={id} type="range" min={min} max={max} step={step} value={value} disabled={off} aria-valuetext={show} style={{ ['--k' as string]: `${((value - min) / (max - min)) * 100}%` }} onChange={(e) => onChange(+e.target.value)} /></div>;
}
export function Toggle({ label, on: v, onChange, note }: { label: string; on: boolean; onChange: (v: boolean) => void; note?: string }) {
  return <button type="button" role="switch" aria-checked={v} className="toggle" onClick={() => { emit('sound', { name: 'uiClick' }); onChange(!v); }}><span>{label}{note && <small>{note}</small>}</span><i aria-hidden="true" /></button>;
}
export function Swatch({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) { const id = useId(); return <div className="swatch"><label htmlFor={id}>{label}</label><input id={id} type="color" value={value} onChange={(e) => onChange(e.target.value)} /></div>; }
/** A modal panel: takes focus when it opens and gives it back to the view when it closes. */
export function Panel({ title, className = '', children, onClose, modal = true }: { title: string; className?: string; children: ReactNode; onClose: () => void; modal?: boolean }) {
  const r = useRef<HTMLElement>(null); useEffect(() => { r.current?.focus(); return () => document.getElementById('view')?.focus({ preventScroll: true }); }, []);
  return <section ref={r} tabIndex={-1} role="dialog" aria-modal={modal} aria-label={title} className={`panel ${className}`} onKeyDown={(e) => { // inputs swallow Escape before the game sees it; Tab stays inside a modal panel
    if (e.key === 'Escape' && e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) { e.stopPropagation(); onClose(); }
    if (e.key === 'Tab' && modal) { const f = [...r.current!.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select,textarea,a[href],summary')].filter((x) => x.offsetParent), i = f.indexOf(document.activeElement as HTMLElement); if (f.length && (e.shiftKey ? i <= 0 : i === f.length - 1)) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); } } }}>
    <header><h1>{title}</h1><Btn kind="quiet" label={`Close ${title}`} onClick={onClose}>Close</Btn></header>{children}</section>;
}
/** Keeps the rest of the interface alive when one panel fails. */
export class Guard extends Component<{ children: ReactNode; onFail: () => void }, { bad: boolean }> { state = { bad: false }; static getDerivedStateFromError() { return { bad: true }; } componentDidCatch(e: Error) { console.error(e); emit('toast', 'That panel failed and was closed.'); this.props.onFail(); } render() { return this.state.bad ? null : this.props.children; } }
