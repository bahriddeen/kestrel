// One-step start: installs and builds when needed, then serves the app on this computer and opens it. Usage: node tools/launch.mjs
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)), [maj, min] = process.versions.node.split('.').map(Number); process.chdir(root);
if (maj < 22 || (maj === 22 && min < 12)) { console.error(`KESTREL needs Node.js 22.12 or newer; this is ${process.versions.node}. Get it from https://nodejs.org`); process.exit(1); }
const run = (args, what) => { console.log(what); const r = spawnSync('npm', args, { stdio: 'inherit', shell: process.platform === 'win32' }); if (r.status) { console.error(`npm ${args.join(' ')} failed.`); process.exit(r.status ?? 1); } };
const newest = (d) => existsSync(d) ? Math.max(0, ...readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => statSync(`${e.parentPath}/${e.name}`).mtimeMs)) : 0;
const port = process.env.PORT || '5173', url = `http://127.0.0.1:${port}`;
// Chrome first on a Mac: it is the browser the app was tested in, and Safari is often the default
const show = () => { if (process.env.NO_OPEN) return; const [c, a] = process.platform === 'darwin' ? ['open', existsSync('/Applications/Google Chrome.app') ? ['-a', 'Google Chrome', url] : [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]]; spawn(c, a, { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); };
const up = await fetch(`${url}/api/aegis/status`, { signal: AbortSignal.timeout(1500) }).then((x) => x.json()).catch(() => null);
if (typeof up?.voice === 'boolean') { console.log(`KESTREL is already running at ${url}`); show(); process.exit(0); } // only our own server answers like this; any other program on the port still gets the "in use" message
if (!existsSync('node_modules/three')) run(['ci'], 'Installing (first start only)...');
if (!existsSync('dist/index.html') || statSync('dist/index.html').mtimeMs < Math.max(newest('src'), newest('public'), newest('shared'), statSync('index.html').mtimeMs)) run(['run', 'build'], 'Building...');
const s = spawn(process.execPath, ['server/index.mjs'], { stdio: ['inherit', 'pipe', 'inherit'], env: { ...process.env, PORT: port } }); let opened = false;
s.stdout.on('data', (d) => { process.stdout.write(d); if (!opened) { opened = true; show(); } });
s.on('exit', (c) => process.exit(c ?? 0)); for (const k of ['SIGINT', 'SIGTERM']) process.on(k, () => s.kill(k));
