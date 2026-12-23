// Microphone in, voice out, both from the browser. Every failure is reported so the caller can fall back to typing.
import { settings } from '../core/settings.ts';
import { audio } from '../audio/audio.ts';
import { voiceLevel } from '../ui/hud.ts';

const Rec: any = typeof window === 'undefined' ? null : (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition ?? null;
export const canListen = () => !!Rec, canSpeak = () => 'speechSynthesis' in window;
let rec: any = null, meter: { stop(): void } | null = null;
export const listening = () => !!rec;

/** The level line in the visor follows the real microphone. */
async function startMeter() {
  try { const st = await navigator.mediaDevices.getUserMedia({ audio: true }); const ac = new AudioContext(), an = ac.createAnalyser(), d = new Float32Array(512); an.fftSize = 512; ac.createMediaStreamSource(st).connect(an); let on = true; const f = () => { if (!on) return; an.getFloatTimeDomainData(d); let e = 0; for (const v of d) e += v * v; voiceLevel.v = Math.min(1, Math.sqrt(e / d.length) * 9); requestAnimationFrame(f); }; f(); const m = { stop() { on = false; st.getTracks().forEach((t) => t.stop()); void ac.close(); voiceLevel.v = 0; } }; if (rec) meter = m; else m.stop(); } catch { /* recognition reports the permission problem itself */ }
}
export function listen(h: { part(t: string): void; done(t: string): void; fail(why: string): void }) {
  if (!Rec) return h.fail('unsupported'); if (rec) return stopListening(); shutUp(); const r = (rec = new Rec()); r.lang = 'en-US'; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1; let text = '', err = ''; voiceLevel.mode = 'listening'; audio.duck(true); void startMeter();
  r.onresult = (e: any) => { text = Array.from(e.results as any[]).map((x: any) => x[0].transcript).join(' ').trim(); h.part(text); }; r.onerror = (e: any) => { err = e.error; };
  r.onend = () => { if (rec === r) rec = null; meter?.stop(); meter = null; voiceLevel.mode = 'idle'; audio.duck(false); if (text) h.done(text); else h.fail(err || 'no-speech'); };
  try { r.start(); } catch { r.onend(); }
}
export const stopListening = () => rec?.stop();

const voices = () => (canSpeak() ? speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en')) : []);
export const voiceList = () => voices().map((v) => v.name);
const pick = () => { const v = voices(); return v.find((x) => x.name === settings.audio.voiceName) ?? ['Daniel (Enhanced)', 'Serena (Premium)', 'Daniel', 'Google UK English Male', 'Samantha'].map((n) => v.find((x) => x.name === n)).find(Boolean) ?? v[0] ?? null; };
let ahead = 0, line = Promise.resolve(), turn = 0, node: AudioBufferSourceNode | null = null;
/** ElevenLabs through the local server; set by the status check in assistant.ts. */
export const cloud = { on: false };
const done = () => { ahead = Math.max(0, ahead - 1); if (!ahead) { if (voiceLevel.mode === 'speaking') { voiceLevel.mode = 'idle'; voiceLevel.v = 0; } audio.duck(false); } };
/** Plays one line; false when it could not, so the system voice takes over. */
async function playCloud(t: string, my: number) {
  const ac = audio._ctx, out = audio._out; if (!ac || !out || ac.state !== 'running') return false;
  try {
    const r = await fetch('/api/aegis/speech', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: t.slice(0, 700) }), signal: AbortSignal.timeout(14e3) }); if (!r.ok) { if (r.status !== 429) cloud.on = false; return false; } // no credits or no key: stop asking until the next check
    const buf = await ac.decodeAudioData(await r.arrayBuffer()); if (my !== turn) return true;
    const s = (node = ac.createBufferSource()), an = ac.createAnalyser(), g = ac.createGain(), d = new Float32Array(512); an.fftSize = 512; g.gain.value = 1.15; s.buffer = buf; s.connect(g); g.connect(an); an.connect(out); voiceLevel.mode = 'speaking'; audio.duck(true);
    await new Promise<void>((ok) => { let on = true; const f = () => { if (!on) return; an.getFloatTimeDomainData(d); let e = 0; for (const v of d) e += v * v; voiceLevel.v = Math.min(1, Math.sqrt(e / d.length) * 6); requestAnimationFrame(f); }; s.onended = () => { on = false; an.disconnect(); ok(); }; s.start(); f(); }); return true;
  } catch { return false; }
}
function system(t: string, my: number) {
  if (!canSpeak()) return done(); const u = new SpeechSynthesisUtterance(t), v = pick(); if (v) { u.voice = v; u.lang = v.lang; } u.rate = 1.06; u.pitch = 0.92; u.volume = Math.min(1, settings.audio.master + 0.15);
  u.onstart = () => { voiceLevel.mode = 'speaking'; voiceLevel.v = 0.5; audio.duck(true); }; u.onboundary = () => { voiceLevel.v = 1; }; u.onend = u.onerror = () => { if (my === turn) done(); }; // a cancelled line ends late speechSynthesis.speak(u);
}
export function speak(t: string, urgent = false) {
  if (!settings.audio.voice || !t) return; if (urgent) shutUp(); t = t.replace(/\bAEGIS\b/g, 'Aegis').replace(/\bKESTREL\b/g, 'Kestrel').replace(/(\d) %/g, '$1 percent'); ahead++; const my = turn;
  if (!cloud.on || settings.audio.voiceName) return system(t, my); // a system voice was chosen by hand
  line = line.then(async () => { if (my !== turn) return; if (await playCloud(t, my)) { if (my === turn) done(); } else if (my === turn) system(t, my); });
}
export function shutUp() { turn++; if (canSpeak()) speechSynthesis.cancel(); try { node?.stop(); } catch { /* already over */ } node = null; ahead = 0; audio.duck(false); if (voiceLevel.mode === 'speaking') voiceLevel.mode = 'idle'; }
export const speaking = () => ahead > 0;
