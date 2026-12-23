// Every procedural sound, checked as samples: no browser needed. Run: node --test tests/unit/
import test from 'node:test';
import assert from 'node:assert/strict';
import { EXTRAS, LOOPS, SOUNDS, SR, impulse, render, renderLoop } from '../../src/audio/synth.ts';

const REQUIRED = `servo servoLong clank lock unlock clamp hydraulic pneumatic screw ratchet magnet scrape slide helmetOpen helmetClose visorSeal boot bootStep
diagTick diagOk diagFail uiHover uiClick uiConfirm uiError chimeListen chimeReply warn alarm thrusterStart thrusterStop thrusterPop boostKick sonic impactLight impactHeavy
landing footSuit footShoe footGlass splash door liftStart liftStop liftDing platform arm shutter teststand thunder charge powerDown`.split(/\s+/);

function measure(chs) {
  let peak = 0, sum = 0, mean = 0, n = 0;
  for (const c of chs) for (const x of c) {
    if (!Number.isFinite(x)) assert.fail('sample is not finite');
    peak = Math.max(peak, Math.abs(x)); sum += x * x; mean += x; n++;
  }
  return { peak, rms: Math.sqrt(sum / n), dc: Math.abs(mean / n) };
}

test('the contract names all exist', () => assert.deepEqual(REQUIRED.filter((n) => !SOUNDS[n]), []));

test('one-shots: finite, audible, no clipping, no DC, clean edges, every variant different', () => {
  for (const [name, s] of Object.entries({ ...SOUNDS, ...EXTRAS })) {
    let before = null;
    for (let v = 0; v < (s.n ?? 1); v++) {
      const chs = render(name, v), m = measure(chs), at = `${name}#${v} ${JSON.stringify(m)}`;
      assert.equal(chs.length, s.st ? 2 : 1, at);
      assert.ok(chs[0].length / SR >= 0.05 && chs[0].length / SR <= 8, at);
      assert.ok(m.peak > 0.8 && m.peak < 0.9, at);
      assert.ok(m.rms > 0.03 && m.dc < 0.006, at);
      for (const c of chs) assert.ok(Math.abs(c[0]) < 1e-3 && Math.abs(c.at(-1)) < 1e-3, `${at} would click`);
      if (before) assert.ok(chs[0].some((x, i) => Math.abs(x - before[i]) > 0.01), `${at} repeats the previous variant`);
      before = chs[0];
    }
  }
});

test('loops: equal loudness and no jump where they wrap', () => {
  for (const name of Object.keys(LOOPS)) {
    const chs = renderLoop(name), m = measure(chs), at = `${name} ${JSON.stringify(m)}`;
    assert.ok(m.peak < 1 && m.dc < 1e-4 && m.rms > 0.08 && m.rms < 0.21, at);
    for (const c of chs) {
      let step = 0;
      for (let i = 1; i < c.length; i++) step = Math.max(step, Math.abs(c[i] - c[i - 1]));
      assert.ok(Math.abs(c[0] - c.at(-1)) <= step, `${at} clicks at the seam`);
    }
  }
});

test('the hall impulse decays', () => {
  for (const c of impulse()) { const n = c.length >> 2; assert.ok(measure([c.subarray(0, n)]).rms > 8 * measure([c.subarray(3 * n)]).rms); }
});
