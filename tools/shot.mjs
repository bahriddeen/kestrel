// Drives the real app in system Chrome and saves screenshots. Usage:
//   node tools/shot.mjs <url-path> <out-prefix> '<js expression or async body run in page>' [waitMs] [width] [height]
// Several shots: separate bodies with '|||'. The page exposes window.K (see src/main.ts).
import { chromium } from 'playwright-core';
import { tmpdir } from 'node:os';
const [path = '/', out = '/tmp/shot', js = '', wait = '1200', w = '1280', h = '800'] = process.argv.slice(2);
// A kept profile keeps the driver's shader cache, so later runs start in seconds. SLOT separates parallel runs, DPR=2 is a Retina screen.
const b = await chromium.launchPersistentContext(`${tmpdir()}/kestrel-shot-${process.env.SLOT ?? 0}`, { channel: 'chrome', headless: true, viewport: { width: +w, height: +h }, deviceScaleFactor: +(process.env.DPR ?? 1), args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
const p = b.pages()[0] ?? (await b.newPage()); if (!process.env.KEEP) await p.addInitScript(() => { if (!sessionStorage.kept) { localStorage.clear(); sessionStorage.kept = 1; } });
const errs = [];
p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errs.push(`[${m.type()}] ${m.text().slice(0, 600)}`); });
p.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('favicon')) errs.push(`[http ${r.status()}] ${r.url()}`); });
p.on('pageerror', (e) => errs.push('[pageerror] ' + String(e.stack ?? e).slice(0, 900)));
await p.goto((process.env.BASE ?? 'http://127.0.0.1:5173') + path);
try { await p.waitForFunction('window.K && window.K.ready', null, { timeout: 40000 }); } catch { errs.push('timeout waiting for window.K.ready'); console.log([...new Set(errs)].slice(0, 8).join('\n')); await b.close(); process.exit(1); }
if (path === '/') { await p.getByRole('button', { name: 'Enter the laboratory' }).click(); await p.waitForTimeout(150); }
const parts = js.split('|||');
for (let i = 0; i < parts.length; i++) {
  if (parts[i].trim()) try { const r = await p.evaluate(`(async()=>{${parts[i]}})()`); if (r !== undefined) console.log(JSON.stringify(r)); } catch (e) { errs.push('[eval] ' + e.message); }
  await p.waitForTimeout(+wait);
  await p.screenshot({ path: `${out}${parts.length > 1 ? '-' + i : ''}.png` });
}
console.log([...new Set(errs)].slice(0, 12).join('\n') || 'no console errors');
await b.close();
