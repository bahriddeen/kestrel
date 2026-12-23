// The ElevenLabs endpoint against a stand-in (no key, no credits), and the clean-up of recordings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { fit, loud } from '../../src/audio/recorded.ts';
const listen = async (f) => { const s = createServer(f); s.listen(0, '127.0.0.1'); await once(s, 'listening'); return [s, `http://127.0.0.1:${s.address().port}`]; };
let seen = [], status = 200; const [fake, fakeUrl] = await listen(async (q, r) => { let b = ''; for await (const c of q) b += c; seen.push({ url: q.url, key: q.headers['xi-api-key'], body: JSON.parse(b) }); r.writeHead(status, { 'content-type': status === 200 ? 'audio/mpeg' : 'application/json' }); r.end(status === 200 ? Buffer.from([1, 2, 3]) : '{"detail":{"message":"secret detail"}}'); });
process.env.ELEVENLABS_API_KEY = 'test-key-not-real'; process.env.ELEVENLABS_BASE_URL = fakeUrl; process.env.AEGIS_AI = '0'; delete process.env.AEGIS_VOICE_ID;
const { aiMiddleware } = await import('../../server/ai.mjs'), mw = aiMiddleware(), [app, url] = await listen((q, r) => mw(q, r, () => { r.writeHead(404); r.end(); }));
const say = (text, h = {}) => fetch(url + '/api/aegis/speech', { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify({ text }) });
test.after(() => { app.close(); fake.close(); app.closeAllConnections(); fake.closeAllConnections(); });

test('a line comes back as audio, once per wording', async () => {
  const r = await say('Helmet open.'); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'audio/mpeg'); assert.deepEqual([...new Uint8Array(await r.arrayBuffer())], [1, 2, 3]); await say('Helmet open.');
  assert.equal(seen.length, 1); assert.equal(seen[0].key, 'test-key-not-real'); assert.equal(seen[0].body.text, 'Helmet open.'); assert.match(seen[0].url, /text-to-speech\/JBFqnCBsd6RMkjVDRZzb\/stream/);
});
test('status tells the page there is a voice, never the key', async () => { const t = await (await fetch(url + '/api/aegis/status')).text(); assert.equal(JSON.parse(t).voice, true); assert.ok(!t.includes('test-key')); });
test('other sites, empty and endless lines are turned away', async () => { const n = seen.length; assert.equal((await say('x', { origin: 'https://evil.example' })).status, 403); assert.equal((await say(' ')).status, 400); assert.equal((await say('x'.repeat(701))).status, 400); assert.equal(seen.length, n); });
test('provider errors stay on the server', async () => { status = 401; const r = await say('Another line.'), t = await r.text(); status = 200; assert.equal(r.status, 502); assert.ok(!/secret|test-key/.test(t)); });
test('recordings are trimmed, matched in loudness and loop without a step', () => {
  const sr = 8000, hit = new Float32Array(sr); for (let i = 2000; i < 4000; i++) hit[i] = 0.5 * Math.sin(i); const [o] = fit([hit], sr, 0.1, false); assert.ok(o.length < sr - 1990 && o.length > sr - 2010); assert.ok(Math.abs(loud([o], sr) - 0.1) < 0.01);
  const amb = new Float32Array(sr * 4).map((_, i) => (i < 300 || i > sr * 4 - 300 ? 0 : 0.3 * Math.sin(i * 0.05))), [l] = fit([amb], sr, 0.2, true); assert.ok(Math.abs(l[0] - l[l.length - 1]) < 0.05); assert.deepEqual(fit([new Float32Array(sr)], sr, 0.1, false), []);
});
