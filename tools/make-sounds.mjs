// Records the sound effects once with ElevenLabs into public/assets/sfx. Existing files are kept, so it can resume: npm run sounds
// Every new file costs ElevenLabs credits. Delete a file to record it again.
import { mkdirSync, existsSync, readdirSync, writeFileSync } from 'node:fs';
import { ElevenLabsClient } from '@elevenlabs/elevenlabs-js';
const dir = new URL('../public/assets/sfx/', import.meta.url), env = new URL('../.env', import.meta.url); if (existsSync(env)) process.loadEnvFile(env); mkdirSync(dir, { recursive: true });
// name (as in src/audio/synth.ts): seconds, prompt, loop
const L = {
  servo: [1, 'Single short precise robotic servo motor movement, close, dry, no music'], lock: [0.8, 'Heavy metal latch locking shut with a solid mechanical clunk, close, dry'], clamp: [1, 'Metal armor plate clamping into place, magnetic snap then heavy click, close, dry'],
  hydraulic: [1.3, 'Industrial hydraulic piston extending with pressure hiss, close'], pneumatic: [0.8, 'Short sharp pneumatic air release, close, dry'], helmetOpen: [1.4, 'Futuristic armored helmet faceplate unlocking and sliding up, servo and metal clicks, close, dry'], helmetClose: [1.4, 'Futuristic armored helmet faceplate sliding down and locking with an airtight seal, close, dry'],
  thrusterStart: [2, 'Small jet thruster igniting with a deep whoosh and roar'], thrusterStop: [2.2, 'Jet thruster shutting down, roar fading into a falling turbine whine'], boostKick: [2.2, 'Powerful rocket afterburner kick, deep boom then roar'],
  landing: [1.6, 'Very heavy armored metal boots landing hard on concrete, one single impact with debris'], impactHeavy: [1.8, 'Heavy metal body crashing into concrete, one single impact'], footSuit: [0.6, 'One single heavy metal boot footstep on concrete, dry'], splash: [2.2, 'Large heavy object plunging into deep water, big splash'],
  door: [1.6, 'Laboratory sliding door opening, smooth motor and soft stop'], thunder: [6, 'Very close loud thunder crack and long rolling rumble, no rain'], thunderFar: [7, 'Distant deep rolling thunder, no rain'],
  traffic: [12, 'City street ambience with steady distant traffic from a few floors up, no horns, no voices', true], river: [8, 'Wide calm river water lapping, steady ambience, no birds', true], rainGround: [8, 'Steady heavy rain on city pavement, no thunder', true], rainHelmet: [8, 'Rain drumming on a hard helmet, heard from inside, steady', true],
};
const N = { servo: 3, footSuit: 4, lock: 2, clamp: 2, pneumatic: 2 }; // variants, so repeated sounds do not repeat exactly
const client = new ElevenLabsClient({ timeoutInSeconds: 90 }), only = process.argv.slice(2), todo = Object.entries(L).filter(([n]) => !only.length || only.includes(n)).flatMap(([n, d]) => Array.from({ length: N[n] ?? 1 }, (_, i) => [n + (i ? '-' + i : ''), d])).filter(([f]) => !existsSync(new URL(f + '.mp3', dir))); let cost = 0, failed = 0;
const one = async ([n, [durationSeconds, text, loop = false]]) => {
  try {
    const r = await client.textToSoundEffects.convert({ text, durationSeconds, loop, promptInfluence: 0.5, modelId: 'eleven_text_to_sound_v3' }).withRawResponse(), parts = []; for await (const c of r.data) parts.push(c);
    writeFileSync(new URL(n + '.mp3', dir), Buffer.concat(parts)); const k = Number(r.rawResponse.headers.get('character-cost') ?? 0); cost += k; console.log('ok', n, k || '');
  } catch (e) { failed++; console.error('failed', n, e?.statusCode ?? '', String(e?.body?.detail?.message ?? e?.message).slice(0, 160)); if ([401, 402, 403].includes(e?.statusCode)) todo.length = 0; }
};
await Promise.all([0, 1, 2].map(async () => { while (todo.length) await one(todo.shift()); })); writeFileSync(new URL('index.json', dir), JSON.stringify(readdirSync(dir).filter((f) => f.endsWith('.mp3')).sort())); // what the app may load
console.log(`credits used: ${cost || 'not reported'}`); process.exitCode = failed ? 1 : 0;
