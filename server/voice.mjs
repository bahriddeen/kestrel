// AEGIS's ElevenLabs voice. The key stays in this process; the browser sends one line of text and gets an MP3 back.
import { ElevenLabsClient } from '@elevenlabs/elevenlabs-js';

const VOICE = 'JBFqnCBsd6RMkjVDRZzb', MODEL = 'eleven_flash_v2_5'; // George; Flash answers fastest, and a cockpit voice must not lag
const cache = new Map(); let client, stamps = []; // repeated lines ("Helmet open.") are paid for once per run

export const voiceOn = () => !!process.env.ELEVENLABS_API_KEY;
/** Returns the spoken line as MP3 bytes. Throws { code, message } with nothing from the provider in it. */
export async function speech(j) {
  const text = typeof j.text === 'string' ? j.text.trim() : '', bad = (code, m) => Object.assign(new Error(m), { code });
  if (!voiceOn()) throw bad(503, 'The ElevenLabs voice is not set up.'); if (!text || text.length > 700) throw bad(400, 'One to 700 characters, please.');
  const voice = process.env.AEGIS_VOICE_ID || VOICE, key = voice + text; if (cache.has(key)) return cache.get(key);
  const now = Date.now(); stamps = stamps.filter((t) => now - t < 60e3); if (stamps.length >= 30) throw bad(429, 'Too many lines. Wait a minute.'); stamps.push(now);
  try {
    client ??= new ElevenLabsClient({ baseUrl: process.env.ELEVENLABS_BASE_URL || undefined, timeoutInSeconds: 12, maxRetries: 0 });
    const parts = []; for await (const c of await client.textToSpeech.stream(voice, { text, modelId: MODEL, outputFormat: 'mp3_44100_128' })) parts.push(c);
    const out = Buffer.concat(parts); if (cache.size >= 200) cache.delete(cache.keys().next().value); cache.set(key, out); return out;
  } catch (e) { console.error('[voice]', e?.statusCode ?? e?.name); throw bad(502, e?.statusCode === 401 ? 'ElevenLabs refused the key.' : e?.statusCode === 402 || e?.statusCode === 429 ? 'ElevenLabs is out of credits or busy.' : 'ElevenLabs did not answer.'); }
}
