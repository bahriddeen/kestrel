// Rebuilds the 3D models from their Blender scripts (about half a minute). Usage: npm run assets [-- <output folder>]. BLENDER=/path/to/blender if it is not found.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)), out = resolve(process.argv[2] ?? `${root}/public/assets`), exe = process.env.BLENDER ?? ['/Applications/Blender.app/Contents/MacOS/Blender', 'C:/Program Files/Blender Foundation/Blender 5.0/blender.exe'].find(existsSync) ?? 'blender'; mkdirSync(out, { recursive: true });
const one = (f) => new Promise((ok) => { const p = spawn(exe, ['-b', '-P', `${root}/assets/blender/${f}`, '--', out]); let t = ''; for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (t += d)); p.on('error', (e) => { console.error(`Blender did not start (${e.message}). Set BLENDER to its path.`); ok(1); }); p.on('exit', (c) => { const bad = c || /Traceback|Error: Python/.test(t); console.log(`${bad ? 'failed' : 'ok'} ${f}`); if (bad) console.error(t.slice(-2000)); ok(bad ? 1 : 0); }); }); // Blender exits with 0 even when the script failed
process.exit((await Promise.all(['build.py', 'pilot.py', 'cars.py', 'people.py'].map(one))).some(Boolean) ? 1 : 0);
