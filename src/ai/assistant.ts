// AEGIS: hears, understands, acts through the command layer, answers and warns. Works offline; an optional online model joins through the local server.
import { S, WORLD, emit, on } from '../core/state.ts';
import { progress, savers } from '../core/settings.ts';
import { mins } from '../core/actions.ts';
import { endurance } from '../armor/systems.ts';
import { setMenu } from '../core/loop-keys.ts';
import { voiceLevel } from '../ui/hud.ts';
import { parse } from './parse.ts';
import { memory, runTool, telemetry } from './tools.ts';
import { canListen, cloud, listen, listening, speak, speaking, stopListening } from './speech.ts';

export interface Line { who: 'you' | 'aegis' | 'note'; text: string; ok?: boolean }
const HELP = 'Try: open the helmet, show me the internal structure, take me to the tallest building, hold this altitude, how much energy is left, or run a diagnostic.';
const small: [RegExp, () => string][] = [
  [/^(hi|hello|hey|good (morning|evening|afternoon))\b/, () => `Hello. ${S.phase === 'suited' ? 'All channels are open.' : 'The armour is on its platform when you want it.'}`], [/\b(thanks|thank you|well done|nice work|good job)\b/, () => 'You are welcome.'], [/\bwho are you\b|\byour name\b/, () => 'AEGIS, the assistant of Kestrel Works. I run the armour with you.'], [/\b(help|what can (you|i) (do|say)|commands)\b/, () => HELP], [/\bhow are you\b/, () => runTool({ name: 'report', input: { topic: 'status' } }).msg],
];

class Assistant {
  log: Line[] = (progress?.chat as Line[] | undefined)?.slice(-40) ?? []; caption = { text: '', until: 0, who: 'aegis' as Line['who'] }; heard = ''; busy = false; online: { on: boolean; model: string; why: string } = { on: false, model: '', why: 'checking' };
  private session = ''; private recent: string[] = []; private said = new Map<string, number>(); private known = new Set<string>(); private t = 0; private marks = new Set<number>(); private queue: { text: string; urgent: boolean }[] = [];
  init() {
    savers.chat = () => this.log.slice(-40); on('say', (t) => this.say(t)); on('landed', (e) => { if (S.suit.mode === 'grounded' && e.speed > 7) this.say(`Hard landing, ${e.speed.toFixed(0)} metres per second.`); });
    on('zone', (z) => { if (z === 'city' && S.suit.flying && !this.known.has('out')) { this.known.add('out'); this.say('Clear of the shaft. Hover is holding for you; G changes the flight mode.'); } }); void this.check();
  }
  /** Asks the local server whether an online model is configured. The browser never sees the key. */
  async check() { if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) { this.online = { on: false, model: '', why: 'This is the web version. Download KESTREL to connect an AI service or an ElevenLabs voice.' }; emit('ui'); return; } // our server only ever runs on the player's own computer
    try { const r = await fetch('/api/aegis/status'), j = r.ok && r.headers.get('content-type')?.includes('json') ? await r.json() : null; cloud.on = !!j?.voice; this.online = j ? { on: !!j.on, model: j.model ?? '', why: j.why ?? '' } : { on: false, model: '', why: 'The local server is not running.' }; } catch { this.online = { on: false, model: '', why: 'The local server is not reachable.' }; } emit('ui'); }
  private add(who: Line['who'], text: string, ok = true) { this.log.push({ who, text, ok }); if (this.log.length > 200) this.log.splice(0, 80); emit('ui'); }
  /** Speaks and captions one line. */
  say(text: string, urgent = false, record = true) { if (record) this.add('aegis', text); this.caption = { text, until: performance.now() + 1800 + text.length * 62, who: 'aegis' }; speak(text, urgent); emit('ui'); }

  /** The talk key: start or stop listening; without a microphone it opens the text panel. */
  talk() {
    if (listening()) return stopListening(); if (!canListen()) { this.type('This browser has no speech recognition. Type to me instead.'); return; } this.heard = ''; emit('sound', { name: 'uiConfirm' });
    listen({ part: (t) => { this.heard = t; emit('ui'); }, done: (t) => { this.heard = ''; emit('sound', { name: 'uiClick' }); void this.ask(t); }, fail: (why) => { this.heard = ''; emit('sound', { name: 'uiClick' }); if (why === 'aborted') return emit('ui'); if (why === 'no-speech') { emit('toast', 'I did not hear anything.'); return emit('ui'); } this.type(why === 'not-allowed' || why === 'service-not-allowed' ? 'Microphone access is blocked for this page. Type to me instead.' : why === 'audio-capture' ? 'No microphone was found. Type to me instead.' : 'Speech recognition is not reachable. Type to me instead.'); } }); emit('ui');
  }
  type(note?: string) { if (note) this.add('note', note); setMenu('chat'); }
  get listening() { return listening(); }

  async ask(text: string) {
    text = text.trim().slice(0, 600); if (!text || this.busy) return; this.add('you', text); this.caption = { text, until: performance.now() + 2500, who: 'you' }; const ctx = { suited: S.phase === 'suited', flying: S.suit.flying, bench: S.workshop, ...memory }, calls = parse(text, ctx);
    // clear short orders run at once, without waiting for a network; the online model gets everything else
    if (calls.length && (!this.online.on || text.split(/\s+/).length <= 9)) { const r = calls.map(runTool), msg = [...new Set(r.map((x) => x.msg))].join(' '), ok = r.every((x) => x.ok); emit('sound', { name: ok ? 'uiConfirm' : 'uiError' }); this.add('aegis', msg, ok); this.say(msg, true, false); this.recent.push(`"${text}" -> ${msg}`); if (this.recent.length > 6) this.recent.shift(); return; }
    if (this.online.on) return this.remote(text); const s = small.find(([r]) => r.test(text.toLowerCase())); this.say(s ? s[1]() : `I did not recognise a command in that. ${HELP}`, true);
  }
  private async remote(text: string) {
    this.busy = true; voiceLevel.mode = 'thinking'; emit('ui'); const post = async (b: object) => { const r = await fetch('/api/aegis/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session: this.session, ...b }), signal: AbortSignal.timeout(45000) }), j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? `The local server answered ${r.status}.`); this.session = j.session; return j as { text: string; calls: { id: string; name: string; input: Record<string, unknown> }[] }; };
    try { let j = await post({ text, telemetry: telemetry(), recent: this.recent.splice(0) }); for (let i = 0; i < 8 && j.calls.length; i++) { const results = j.calls.map((c) => { const r = runTool(c); return { id: c.id, ok: r.ok, text: r.msg }; }); j = await post({ results, telemetry: telemetry() }); } if (voiceLevel.mode === 'thinking') voiceLevel.mode = 'idle'; this.say(j.text || 'Done.', true); }
    catch (e) { this.session = ''; if (voiceLevel.mode === 'thinking') voiceLevel.mode = 'idle'; this.add('note', `Online model: ${(e as Error).message} Direct commands still work.`); this.say('The online model did not answer. Direct commands still work.', true, false); }
    finally { this.busy = false; emit('ui'); }
  }

  update(dt: number) {
    if (voiceLevel.mode === 'speaking') voiceLevel.v += (0.35 - voiceLevel.v) * Math.min(1, dt * 7); this.t += dt; if (this.t < 0.25 || S.paused || !S.ready) return; this.t = 0; const now = performance.now(), live = new Set(S.warnings.map((w) => w.id));
    for (const w of S.warnings) { if (this.known.has(w.id)) continue; this.known.add(w.id); if (now - (this.said.get(w.id) ?? -1e9) < 25000 || w.level < 2) continue; this.said.set(w.id, now); this.queue.push({ text: w.id === 'energy' ? this.reserve(w.text) : `${w.text}.`, urgent: w.level === 3 }); }
    for (const id of this.known) if (id !== 'out' && !live.has(id)) this.known.delete(id);
    if (S.phase === 'suited') { const p = (S.suit.energy / S.suit.capacity) * 100; for (const m of [50, 25]) { if (p < m && !this.marks.has(m)) { this.marks.add(m); if (p > m - 2) this.queue.push({ text: this.reserve(`Energy at ${m} percent`), urgent: false }); } else if (p > m + 5) this.marks.delete(m); } }
    this.queue.sort((a, b) => +b.urgent - +a.urgent); if (this.queue.length && (this.queue[0].urgent || (!speaking() && !listening() && !this.busy))) { const q = this.queue.shift()!; this.say(q.text, q.urgent); }
  }
  /** Energy advice worked out from the measured draw and the distance home. */
  private reserve(head: string) { if (!S.suit.flying) return `${head}.`; const d = Math.hypot(S.player.pos.x - WORLD.shaft.x, S.player.pos.z - WORLD.shaft.z), left = endurance(), home = d / 60 + 40; return `${head}. That is ${mins(left)} of flight; the laboratory is ${mins(home)} away.${left < home * 1.6 ? ' Turn back now.' : ''}`; }
}
export const assistant = new Assistant();
