// Prints how long each loading stage takes and any error. node tools/boot-check.mjs [seconds]
import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 800 } }), t0 = Date.now(), errs = [];
p.on('console', (m) => ['error', 'warning'].includes(m.type()) && errs.push(m.text().slice(0, 700))); p.on('pageerror', (e) => errs.push(String(e.stack ?? e).slice(0, 900)));
await p.goto((process.env.BASE ?? 'http://127.0.0.1:5173') + '/'); let last = '';
while (Date.now() - t0 < 1000 * (process.argv[2] ?? 40)) { const s = await p.evaluate('JSON.stringify([window.BOOT, !!window.K?.ready])').catch(() => ''); if (s !== last) { console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', s); last = s; } if (/true\]$/.test(s) || errs.length > 3 || /\[-1/.test(s)) break; await new Promise((r) => setTimeout(r, 150)); }
console.log([...new Set(errs)].slice(0, 6).join('\n') || 'no console errors'); await b.close();
