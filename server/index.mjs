// Serves the built app and the AEGIS backend on this computer only. Usage: npm run build && npm start
import { createServer } from 'node:http';
import { createReadStream, existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { aiMiddleware } from './ai.mjs';

const dist = fileURLToPath(new URL('../dist', import.meta.url)), port = Number(process.env.PORT) || 5173, api = aiMiddleware();
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml' };
if (!existsSync(join(dist, 'index.html'))) { console.error('The app is not built yet. Run: npm run build'); process.exit(1); }
const server = createServer((req, res) => api(req, res, async () => {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
  try {
    const p = decodeURIComponent((req.url ?? '/').split('?')[0]), file = normalize(join(dist, p.endsWith('/') ? p + 'index.html' : p)); if (p.includes('\0') || !file.startsWith(dist + sep)) { res.writeHead(404).end(); return; } const s = await stat(file); if (!s.isFile()) throw 0;
    res.writeHead(200, { 'content-type': TYPE[extname(file)] ?? 'application/octet-stream', 'content-length': s.size, 'x-content-type-options': 'nosniff', 'cache-control': /-[\w-]{8}\.\w+$/.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache' }); if (req.method === 'HEAD') return void res.end(); createReadStream(file).on('error', () => res.destroy()).pipe(res);
  } catch { res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found'); }
}));
server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is in use. Start with another one: PORT=${port + 1} npm start` : e.message); process.exit(1); });
server.listen(port, '127.0.0.1', () => console.log(`KESTREL is running at http://127.0.0.1:${port}\nPress Ctrl+C to stop.`));
