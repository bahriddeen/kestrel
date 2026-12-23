// GPU cost of each place at a fixed internal size: node tools/gpu-time.mjs "<setup js>" ... Prints ms per frame with the pipeline forced to finish.
import { chromium } from 'playwright-core';
import { tmpdir } from 'node:os';
const b = await chromium.launchPersistentContext(`${tmpdir()}/kestrel-shot-${process.env.SLOT ?? 0}`, { channel: 'chrome', headless: true, viewport: { width: 1512, height: 900 }, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const p = b.pages()[0]; await p.goto((process.env.BASE ?? 'http://127.0.0.1:5173') + '/'); await p.waitForFunction('window.K?.ready', null, { timeout: 45000 });
await p.evaluate(`K.settings.gfx.dynamicRes=false;K.G.pipe.dyn=1;K.G.pipe.resize();K.manual=true;window.T=(n=24)=>{const g=K.G.r.getContext(),x=new Uint8Array(4);K.step(6);g.readPixels(0,0,1,1,g.RGBA,g.UNSIGNED_BYTE,x);const t=performance.now();for(let i=0;i<n;i++){K.step(1)}g.readPixels(0,0,1,1,g.RGBA,g.UNSIGNED_BYTE,x);return +((performance.now()-t)/n).toFixed(1)}`);
for (const js of process.argv.slice(2)) console.log(JSON.stringify(await p.evaluate(`(async()=>{${js}})()`)), js.slice(0, 90));
await b.close();
