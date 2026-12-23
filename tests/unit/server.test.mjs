// The backend against a stand-in for the AI service: no key, no network, no cost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
const listen = async (f) => { const s = createServer(f); s.listen(0, '127.0.0.1'); await once(s, 'listening'); return [s, `http://127.0.0.1:${s.address().port}`]; };
const seen = []; let script = [];
const [fake, fakeUrl] = await listen(async (req, res) => { let b = ''; for await (const c of req) b += c; seen.push({ url: req.url, headers: req.headers, body: JSON.parse(b) }); const r = script.shift(); res.writeHead(r.status ?? 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(r.status ? { type: 'error', error: { type: 'x', message: 'secret detail' } } : { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', usage: { input_tokens: 1, output_tokens: 1 }, stop_sequence: null, ...r })); });
process.env.ANTHROPIC_BASE_URL = fakeUrl; process.env.ANTHROPIC_API_KEY = 'test-key-not-real'; process.env.AEGIS_AI = '1';
const { aiMiddleware } = await import('../../server/ai.mjs'); const mw = aiMiddleware(), [app, url] = await listen((q, r) => mw(q, r, () => { r.writeHead(404); r.end(); }));
const post = async (b, h = {}) => { const r = await fetch(url + '/api/aegis/chat', { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: typeof b === 'string' ? b : JSON.stringify(b) }); return [r.status, await r.json()]; };
test.after(() => { app.close(); fake.close(); app.closeAllConnections(); fake.closeAllConnections(); });

test('a tool round trip keeps the history intact and append-only', async () => {
  const first = [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'tool_use', id: 'tu_1', name: 'helmet', input: { open: true } }]; script = [{ stop_reason: 'tool_use', content: first }, { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Helmet open.' }] }];
  const [s1, a] = await post({ text: 'open up', telemetry: { flying: false } }); assert.equal(s1, 200); assert.deepEqual(a.calls, [{ id: 'tu_1', name: 'helmet', input: { open: true } }]);
  const [s2, b] = await post({ session: a.session, results: [{ id: 'tu_1', ok: true, text: 'Helmet open.' }] }); assert.equal(s2, 200); assert.equal(b.text, 'Helmet open.'); assert.equal(b.calls.length, 0);
  const [q1, q2] = seen.map((x) => x.body); assert.deepEqual(q2.messages.slice(0, 1), q1.messages); assert.deepEqual(q2.messages[1].content, first); assert.equal(q2.messages[2].content[0].tool_use_id, 'tu_1'); assert.equal(q1.model, 'claude-opus-5-6'); assert.ok(q1.tools.length > 25); assert.equal(q1.tool_choice, undefined); assert.equal(q1.thinking, undefined);
});
test('a refused or missing tool result is reported as an error', async () => { script = [{ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'a', name: 'launch', input: {} }, { type: 'tool_use', id: 'b', name: 'save', input: {} }] }, { stop_reason: 'end_turn', content: [{ type: 'text', text: 'No.' }] }]; const [, a] = await post({ text: 'go' }); await post({ session: a.session, results: [{ id: 'a', ok: false, text: 'Not worn.' }] }); const c = seen.at(-1).body.messages.at(-1).content; assert.equal(c[0].is_error, true); assert.match(c[0].content, /^refused: Not worn/); assert.equal(c[1].tool_use_id, 'b'); assert.equal(c[1].is_error, true); });
test('refusals and cut-off answers run no tools', async () => { script = [{ stop_reason: 'refusal', content: [] }, { stop_reason: 'max_tokens', content: [{ type: 'tool_use', id: 'z', name: 'save', input: {} }] }]; const [, a] = await post({ text: 'x' }); assert.equal(a.calls.length, 0); const [s, b] = await post({ text: 'y' }); assert.equal(s, 502); assert.ok(!b.calls); });
test('provider errors never leak details or the key', async () => { script = [{ status: 401 }]; const [s, b] = await post({ text: 'x' }); assert.equal(s, 502); assert.ok(!/secret|test-key/.test(JSON.stringify(b))); const st = await (await fetch(url + '/api/aegis/status')).text(); assert.ok(!/test-key/.test(st)); });
test('other sites and odd input are turned away', async () => {
  const n = seen.length; assert.equal((await post({ text: 'x' }, { origin: 'https://evil.example' }))[0], 403); assert.equal((await post({ text: 'x' }, { 'sec-fetch-site': 'cross-site' }))[0], 403); assert.equal((await post('{'))[0], 400); assert.equal((await post({ text: ' ' }))[0], 400); assert.equal((await post({ text: 'x' }, { 'content-type': 'text/plain' }))[0], 415); assert.equal((await post({ text: 'x'.repeat(70000) }))[0], 413); assert.equal((await post({ results: [] }))[0], 409); assert.equal(seen.length, n);
});
