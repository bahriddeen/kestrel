// All sound in KESTREL: positioned one-shot voices, continuous beds driven by S, and the mix.
// engine | fx | ambience -> helmet low-pass -\
// body | suit (inside the shell: not muffled) -> limiter -> world (duck, pause) -> soft clip -> master
// ui --------------------------------------------------------------------------/
import { Vector3, type Camera } from 'three';
import { S, WORLD, on, type NozzleId } from '../core/state.ts';
import { settings } from '../core/settings.ts';
import { clamp, damp, lerp, smooth } from '../core/math.ts';
import { EXTRAS, SOUNDS, SR, impulse, render, renderLoop, spec } from './synth.ts';
import { fit, loud } from './recorded.ts';

const VOICES = 32, PER_NAME = 6;
const MIX = { engine: 0.7, fx: 1, ambience: 0.75, ui: 1.9 };
const MAKEUP = 0.85; // after the compressor's built-in +3.7 dB: quiet sounds end 2.3 dB up, the loudest just reach the soft clip
const DUCK = 0.355; // -9 dB
const finite = (v: number, or = 0) => (Number.isFinite(v) ? v : or);

/** A smoothed AudioParam: only talks to the audio thread when the value really moved, and never passes NaN or Infinity on. */
class Ramp {
  p: AudioParam; v: number; tc: number; eps: number;
  constructor(p: AudioParam, tc = 0.05, eps = 0) { this.p = p; this.v = p.value; this.tc = tc; this.eps = eps; }
  to(v: number, now: number, tc = this.tc) {
    if (!Number.isFinite(v) || Math.abs(v - this.v) <= (this.eps || Math.abs(this.v) * 0.002 + 1e-5)) return;
    this.v = v;
    this.p.setTargetAtTime(v, now, tc);
  }
}
interface Voice { name: string; src: AudioBufferSourceNode | null; gain: GainNode | null; pan: PannerNode | null; end: number; level: number; follow: boolean; off: Vector3 }

// pitch, rumble, jet, whine per nozzle pair; the pairs are separate sound sources
const GROUPS: { l: NozzleId; r: NozzleId; pitch: number; rumble: number; jet: number; whine: number }[] = [
  { l: 'palmL', r: 'palmR', pitch: 1.55, rumble: 0.35, jet: 0.5, whine: 0.16 },
  { l: 'bootL', r: 'bootR', pitch: 0.82, rumble: 1.5, jet: 0.85, whine: 0.13 },
  { l: 'backL', r: 'backR', pitch: 1.12, rumble: 0.8, jet: 0.7, whine: 0.15 },
];
const LAB_LIFE = ['ratchet', 'servoLong', 'pneumatic', 'clank', 'arm', 'screw', 'hydraulic'];

export class Engine {
  c: BaseAudioContext;
  master: GainNode;
  private bank = new Map<string, AudioBuffer[]>();
  private loops = new Map<string, AudioBuffer>(); private spins: { name: string; src: AudioBufferSourceNode; to: AudioNode; rate: number }[] = []; private real = new Set<string>();
  private jobs: string[];
  private voices: Voice[] = [];
  private bus: Record<'engine' | 'fx' | 'ambience' | 'ui' | 'body' | 'suit', GainNode>;
  private r: Record<string, Ramp> = {};
  private jets: { lv: number; sp: number; rumble: Ramp; rumbleF: Ramp; crackle: Ramp; jet: Ramp; jetF: Ramp; whine: Ramp; rate: Ramp; burn: Ramp; air: Ramp; x: Ramp; y: Ramp; z: Ramp }[] = [];
  private listen: Ramp[] = [];
  private ducked = false;
  private k = { t: 0, city: 0, lab: 1, shaft: 0, storm: 0, rain: 0, suited: 0, muffle: 0, speed: 0, dop: 1, boost: 0, hiss: 0, river: 0, park: 0, charge: 0, acoustics: 1 };
  private next = { lab: 5, horn: 6, siren: 35, bird: 1, energy: 1, alarm: 0, scan: 0 };
  private cam = new Vector3(); private camV = new Vector3(); private p = new Vector3(); private seen = false;
  private wet = new Vector3(1e6, 0, 1e6); // where open water was last below us
  private bolts = new Float32Array(6 * 5); // pending thunder: seconds left, distance, direction

  constructor(c: BaseAudioContext) {
    this.c = c;
    const gain = (v: number, to?: AudioNode) => { const g = c.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
    const filter = (type: BiquadFilterType, f: number, q = 0.7, to?: AudioNode) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; if (to) b.connect(to); return b; };
    const ramp = (name: string, p: AudioParam, tc?: number, eps?: number) => (this.r[name] = new Ramp(p, tc, eps));

    // --- mix ---
    this.master = gain(0, c.destination);
    ramp('master', this.master.gain, 0.08);
    const clip = c.createWaveShaper(), curve = new Float32Array(4097); // input is halved, so the curve spans +-2; output never exceeds 0.97
    for (let i = 0; i < curve.length; i++) { const x = (i / 2048 - 1) * 2, a = Math.abs(x); curve[i] = Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.27 * Math.tanh((a - 0.7) / 0.27)); }
    clip.curve = curve; clip.connect(this.master);
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -9; comp.knee.value = 6; comp.ratio.value = 10; comp.attack.value = 0.003; comp.release.value = 0.2;
    const out = gain(0.5, clip), world = gain(1, out); ramp('world', world.gain, 0.09);
    comp.connect(gain(MAKEUP, world));
    const sub = filter('highpass', 22, 0.7, comp); // infrasound only eats headroom
    const helmet = filter('lowpass', 19000, 0.6), shell = filter('peaking', 280, 0.9, helmet), ext = gain(1, shell);
    helmet.connect(sub); ramp('helmet', helmet.frequency, 0.07); ramp('shell', shell.gain, 0.07); ramp('ext', ext.gain, 0.07);
    this.bus = { engine: gain(MIX.engine, ext), fx: gain(MIX.fx, ext), ambience: gain(MIX.ambience, ext), ui: gain(MIX.ui, out), body: gain(MIX.fx, sub), suit: gain(MIX.ambience, sub) };

    // --- spaces: concrete hall below ground, slap echo between towers ---
    const hall = c.createConvolver(); hall.buffer = this.buffer(impulse());
    const send = gain(0, hall); hall.connect(ext); ramp('hall', send.gain, 0.3);
    const slap = gain(0); ramp('slap', slap.gain, 0.3);
    for (const b of [this.bus.engine, this.bus.fx, this.bus.body]) { b.connect(send); if (b !== this.bus.body) b.connect(slap); }
    const wideL = c.createStereoPanner(), wideR = c.createStereoPanner(); wideL.pan.value = -0.8; wideR.pan.value = 0.8; wideL.connect(ext); wideR.connect(ext);
    const air = filter('lowpass', 1700, 0.6), dl = c.createDelay(1), dr = c.createDelay(1); dl.delayTime.value = 0.173; dr.delayTime.value = 0.291;
    slap.connect(air); air.connect(dl); dl.connect(wideL); dl.connect(dr); dr.connect(wideR); dr.connect(gain(0.28, air));

    // --- continuous beds ---
    const loop = (name: string, to: AudioNode, rate = 1) => {
      let b = this.loops.get(name); if (!b) this.loops.set(name, (b = this.buffer(renderLoop(name))));
      const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.playbackRate.value = rate; s.connect(to); s.start(0, Math.random() * b.duration); this.spins.push({ name, src: s, to, rate });
      return s;
    };
    const bed = (id: string, name: string, to: AudioNode, ...chain: BiquadFilterNode[]) => {
      const g = gain(0, to); ramp(id, g.gain, 0.12);
      chain.reduce<AudioNode>((a, b) => { b.connect(a); return b; }, g); // chain is listed output first
      return loop(name, chain[chain.length - 1] ?? g);
    };
    const { ambience, suit } = this.bus;
    const swept = (id: string, type: BiquadFilterType, f: number, q: number) => { const b = filter(type, f, q); ramp(id, b.frequency, 0.12); return b; };
    bed('vent', 'pink', ambience, filter('lowpass', 420), filter('peaking', 172, 5)); bed('mains', 'mains', ambience);
    bed('traffic', 'traffic', ambience, swept('trafficF', 'lowpass', 4000, 0.5)); bed('river', 'river', ambience, filter('lowpass', 4200)); bed('rain', 'rainGround', ambience);
    bed('windMid', 'pink', ambience, swept('windMidF', 'bandpass', 500, 0.5)); bed('windHigh', 'pink', ambience, filter('highpass', 2900)); bed('howl', 'pink', ambience, swept('howlF', 'bandpass', 520, 13));
    const buffet = gain(1); bed('windLow', 'brown', buffet, filter('lowpass', 130)); buffet.connect(ambience); // turbulence: slow noise modulates the low band at audio rate
    const flutter = gain(3.2), slow = filter('lowpass', 7, 0.7, flutter); loop('brown', slow, 1.31); flutter.connect(buffet.gain);
    bed('drops', 'rainHelmet', suit); bed('hiss', 'pink', suit, filter('highpass', 3000)); bed('hum', 'core', suit);
    ramp('heartRate', bed('heart', 'heart', suit).playbackRate, 0.4); ramp('chargeRate', bed('charge', 'chargeLoop', suit).playbackRate, 0.3);

    for (const g of GROUPS) {
      const pan = c.createPanner(); pan.panningModel = 'equalpower'; pan.refDistance = 5; pan.rolloffFactor = 0.9; pan.connect(this.bus.engine);
      const far = filter('lowpass', 16000, 0.5, pan), lvl = () => gain(0, far);
      const rumble = lvl(), crackle = lvl(), jet = lvl(), whine = lvl(), burn = lvl();
      const rumbleF = filter('lowpass', 120, 0.8, rumble), jetF = filter('bandpass', 600, 0.45, jet);
      const fire = loop('combustion', rumbleF, g.pitch ** 0.4); fire.connect(filter('bandpass', 1300, 0.6, crackle));
      loop('white', jetF); loop('boost', burn, g.pitch ** 0.5);
      const spin = loop('turbine', whine, 0.4);
      const at = (p: AudioParam) => new Ramp(p, 0.02, 0.004);
      this.jets.push({ lv: 0, sp: 0, rumble: new Ramp(rumble.gain), rumbleF: new Ramp(rumbleF.frequency), crackle: new Ramp(crackle.gain), jet: new Ramp(jet.gain), jetF: new Ramp(jetF.frequency), whine: new Ramp(whine.gain, 0.08), rate: new Ramp(spin.playbackRate, 0.06), burn: new Ramp(burn.gain, 0.06), air: new Ramp(far.frequency, 0.08), x: at(pan.positionX), y: at(pan.positionY), z: at(pan.positionZ) });
    }
    const L = c.listener;
    if (L.positionX) this.listen = [L.positionX, L.positionY, L.positionZ].map((p) => new Ramp(p, 0.02, 0.004)).concat([L.forwardX, L.forwardY, L.forwardZ, L.upX, L.upY, L.upZ].map((p) => new Ramp(p, 0.02, 0.0005)));
    for (let i = 0; i < VOICES; i++) this.voices.push({ name: '', src: null, gain: null, pan: null, end: 0, level: 0, follow: false, off: new Vector3() });
    c.createPanner().panningModel = 'HRTF'; // makes the browser load its HRTF set now, not at the first sound
    const all = Object.entries({ ...SOUNDS, ...EXTRAS }).sort((a, b) => +!!b[1].st - +!!a[1].st); // the long stereo ones first, while the start screen is still up
    this.jobs = all.flatMap(([n, s]) => Array.from({ length: s.n ?? 1 }, () => n));
  }
  private buffer(chs: Float32Array<ArrayBuffer>[]) { const b = this.c.createBuffer(chs.length, chs[0].length, SR); chs.forEach((d, i) => b.copyToChannel(d, i)); return b; }
  private variants(name: string) { let a = this.bank.get(name); if (!a) this.bank.set(name, (a = [this.buffer(render(name, 0))])); return a; }
  /** Render one more one-shot variant; false when the bank is complete. */
  renderNext() {
    const n = this.jobs.shift(); if (!n) return false;
    if (this.real.has(n)) return true; const a = this.bank.get(n);
    if (!a) this.variants(n); else if (a.length < (spec(n)!.n ?? 1)) a.push(this.buffer(render(n, a.length)));
    return true;
  }

  /** Swaps in the recordings of public/assets/sfx, at the loudness of the synthesised versions. Without them the synthesis simply stays. */
  async record() {
    const base = `${import.meta.env.BASE_URL}assets/sfx/`, files: string[] = await fetch(base + 'index.json').then((r) => (r.ok && r.headers.get('content-type')?.includes('json') ? r.json() : [])).catch(() => []), got = new Map<string, AudioBuffer[]>();
    await Promise.all(files.map(async (f) => {
      try {
        const name = f.replace(/(-\d+)?\.mp3$/, ''), old = this.spins.find((x) => x.name === name), ref = old ? this.loops.get(name) : spec(name) && this.variants(name)[0]; if (!ref) return;
        const b = await this.c.decodeAudioData(await fetch(base + f).then((r) => r.arrayBuffer())), ch = (x: AudioBuffer) => Array.from({ length: x.numberOfChannels }, (_, i) => x.getChannelData(i)), o = fit(ch(b), b.sampleRate, loud(ch(ref), ref.sampleRate), !!old); if (!o.length) return;
        const buf = this.buffer(o); if (old) { const s = this.c.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = old.rate; s.connect(old.to); s.start(0, Math.random() * buf.duration); old.src.stop(); old.src.disconnect(); old.src = s; } else got.set(name, [...(got.get(name) ?? []), buf]);
      } catch (e) { console.warn('[audio] recording not usable:', f, e); }
    }));
    for (const [n, b] of got) { this.real.add(n); this.bank.set(n, b); }
  }
  play(name: string, pos?: Vector3, gain = 1, rate = 1) {
    if (pos && !Number.isFinite(pos.x + pos.y + pos.z)) pos = undefined;
    if (name === 'thunder' && pos) { this.strike(pos.distanceTo(this.cam), pos.x - this.cam.x, pos.y - this.cam.y, pos.z - this.cam.z, gain, rate); return; }
    this.voice(name, pos, gain, rate);
  }
  private strike(d: number, x: number, y: number, z: number, gain = 1, rate = 1) {
    const l = Math.hypot(x, y, z) || 1, far = d > 1100; // the sky is kilometres away: keep the direction, compute the level here
    this.p.set(this.cam.x + (x / l) * 25, this.cam.y + (y / l) * 25, this.cam.z + (z / l) * 25);
    this.voice(far ? 'thunderFar' : 'thunder', this.p, gain * clamp(1.15 - d / 6500, 0.15, 1), rate * lerp(1.06, 0.82, clamp(d / 5000)));
  }
  private voice(name: string, pos: Vector3 | undefined, gain: number, rate: number) {
    const s = spec(name), c = this.c, now = c.currentTime;
    if (!s) { if (!warned.has(name)) { warned.add(name); console.warn(`[audio] unknown sound "${name}"`); } return; }
    const ref = s.ref ?? 2.5, dist = pos && !s.ui ? pos.distanceTo(this.cam) : 0;
    gain = clamp(finite(gain, 1), 0, 4) * s.g;
    const level = (gain * ref) / Math.max(ref, dist);
    if (level < 0.002) return;
    // a free slot, else the oldest of the same name when it is crowded, else the quietest voice
    let slot: Voice | null = null, same: Voice | null = null, weak = this.voices[0], count = 0;
    for (const v of this.voices) {
      if (v.end <= now) { slot ??= v; continue; }
      if (v.name === name) { count++; if (!same || v.end < same.end) same = v; }
      if (weak.end > now && v.level < weak.level) weak = v;
    }
    if (count >= PER_NAME) slot = same;
    slot ??= weak;
    if (slot.end > now && slot.gain && slot.src) { slot.gain.gain.setTargetAtTime(0, now, 0.004); slot.src.stop(now + 0.03); }

    const bufs = this.variants(name), spread = s.v ?? 0.04, src = c.createBufferSource(), g = c.createGain();
    src.buffer = bufs[(Math.random() * bufs.length) | 0];
    const speed = clamp(finite(rate, 1) * (1 + (Math.random() * 2 - 1) * spread), 0.25, 4);
    src.playbackRate.value = speed;
    g.gain.value = gain * (s.ui ? 1 : 0.9 + Math.random() * 0.2);
    src.connect(g);
    let pan: PannerNode | null = null;
    if (s.ui) g.connect(this.bus.ui);
    else if (!pos) g.connect(this.bus.body);
    else {
      pan = c.createPanner(); pan.panningModel = 'HRTF'; pan.refDistance = ref; pan.rolloffFactor = 1; // inverse distance law
      pan.positionX.value = pos.x; pan.positionY.value = pos.y; pan.positionZ.value = pos.z;
      g.connect(pan); pan.connect(this.bus.fx);
      slot.off.subVectors(pos, S.player.pos);
    }
    slot.name = name; slot.src = src; slot.gain = g; slot.pan = pan; slot.level = level; slot.end = now + src.buffer!.duration / speed;
    slot.follow = !!pan && S.phase === 'suited' && !name.startsWith('foot') && name !== 'landing' && slot.off.length() < 3; // our own machinery flies with us
    src.onended = () => { (pan ?? g).disconnect(); };
    src.start(now);
  }
  lightning(pos: Vector3, distance: number) {
    const b = this.bolts;
    for (let i = 0; i < b.length; i += 5) if (b[i] <= 0) {
      const d = finite(distance, pos.distanceTo(this.cam));
      b[i] = Math.max(0.001, d / 343); b[i + 1] = d; b[i + 2] = finite(pos.x - this.cam.x); b[i + 3] = finite(pos.y - this.cam.y, 1); b[i + 4] = finite(pos.z - this.cam.z);
      return;
    }
  }
  duck(on: boolean) { this.ducked = on; this.applyWorld(); }
  private applyWorld() { this.r.world.to((this.ducked ? DUCK : 1) * (S.paused ? 0.015 : 1), this.c.currentTime); }
  applyMaster() { this.r.master.to(clamp(finite(settings.audio.master, 0.8)), this.c.currentTime); }
  /** A sound somewhere around the listener, for ambient life. */
  private around(name: string, near: number, far: number, up: number, gain: number) {
    const a = Math.random() * Math.PI * 2, d = near + Math.random() * (far - near);
    this.p.set(this.cam.x + Math.cos(a) * d, this.cam.y + up, this.cam.z + Math.sin(a) * d);
    this.voice(name, this.p, gain, 1);
  }

  update(dt: number, cam: Camera) {
    const { r, k, next } = this, now = this.c.currentTime, pl = S.player, su = S.suit, env = S.env;
    dt = clamp(finite(dt, 0.016), 0.001, 0.1);
    k.t += dt;
    this.applyWorld(); this.applyMaster();

    // --- listener ---
    const e = cam.matrixWorld.elements, x = e[12], y = e[13], z = e[14];
    if (Number.isFinite(x + y + z + e[4] + e[5] + e[6] + e[8] + e[9] + e[10])) {
      const jump = !this.seen || Math.hypot(x - this.cam.x, y - this.cam.y, z - this.cam.z) > 40;
      if (!jump) this.camV.set((x - this.cam.x) / dt, (y - this.cam.y) / dt, (z - this.cam.z) / dt);
      this.seen = true; this.cam.set(x, y, z);
      const l = this.listen, tc = jump ? 0.001 : 0.02;
      if (l.length) { l[0].to(x, now, tc); l[1].to(y, now, tc); l[2].to(z, now, tc); l[3].to(-e[8], now, tc); l[4].to(-e[9], now, tc); l[5].to(-e[10], now, tc); l[6].to(e[4], now, tc); l[7].to(e[5], now, tc); l[8].to(e[6], now, tc); }
      else { const o = this.c.listener as any; o.setPosition?.(x, y, z); o.setOrientation?.(-e[8], -e[9], -e[10], e[4], e[5], e[6]); }
    }
    for (const v of this.voices) if (v.follow && v.end > now && v.pan) {
      const p = v.pan;
      if (Number.isFinite(pl.pos.x + pl.pos.y + pl.pos.z)) { p.positionX.setTargetAtTime(pl.pos.x + v.off.x, now, 0.02); p.positionY.setTargetAtTime(pl.pos.y + v.off.y, now, 0.02); p.positionZ.setTargetAtTime(pl.pos.z + v.off.z, now, 0.02); }
    }

    // --- where we are, eased so zones and weather crossfade ---
    const ease = (a: number, b: number, rate: number) => damp(a, finite(b, a), rate, dt);
    const suited = S.phase === 'suited', first = S.camMode === 'first', alt = finite(pl.altitude), agl = finite(pl.agl);
    k.city = ease(k.city, +(S.zone === 'city'), 2); k.lab = ease(k.lab, +(S.zone === 'lab'), 2); k.shaft = ease(k.shaft, +(S.zone === 'shaft'), 2);
    k.storm = ease(k.storm, +(env.weather === 'storm'), 0.5); k.rain = ease(k.rain, clamp(env.rain), 2);
    k.suited = ease(k.suited, +suited, 3); k.muffle = ease(k.muffle, suited && first ? 1 - smooth(0.02, 0.5, S.helmet) : 0, 10);
    k.speed = ease(k.speed, Math.min(pl.speed, 700), 8);
    const outside = k.city + 0.12 * k.shaft;
    r.helmet.to(19000 * (1050 / 19000) ** k.muffle, now); r.shell.to(4 * k.muffle, now); r.ext.to(1 - 0.28 * k.muffle, now);
    r.hall.to(0.32 * k.lab + 0.6 * k.shaft, now); r.slap.to(0.2 * k.city * (1 - smooth(50, 320, agl)), now);

    // --- thrusters ---
    // only a detached camera moves relative to the suit
    let ratio = 1;
    if (S.camMode === 'cinematic' || S.camMode === 'free' || S.camMode === 'photo') {
      const dx = pl.pos.x - x, dy = pl.pos.y - y, dz = pl.pos.z - z, d = Math.hypot(dx, dy, dz) || 1;
      ratio = 343 / clamp(343 + ((pl.vel.x - this.camV.x) * dx + (pl.vel.y - this.camV.y) * dy + (pl.vel.z - this.camV.z) * dz) / d, 230, 620);
    }
    k.dop = ease(k.dop, ratio, 9); k.boost = ease(k.boost, clamp(su.boost), 7);
    for (let i = 0; i < 3; i++) {
      const g = GROUPS[i], j = this.jets[i], a = su.nozzles[g.l], b = su.nozzles[g.r], cap = a.max + b.max;
      const load = cap > 1 ? clamp((a.thrust + b.thrust) / cap, 0, 1.3) : 0;
      j.lv = ease(j.lv, load, 16); j.sp = ease(j.sp, load, load > j.sp ? 4 : 1.3); // the shaft spins up faster than it runs down
      const lv = j.lv < 0.002 ? 0 : j.lv, amp = lv ** 0.62, sp = j.sp < 0.002 ? 0 : j.sp;
      j.rumble.to(amp * g.rumble, now); j.rumbleF.to((95 + 260 * lv) * k.dop, now); j.crackle.to(lv ** 1.4 * 0.75 * g.jet, now);
      j.jet.to(amp * (0.35 + 0.75 * lv + 0.4 * k.boost) * g.jet, now); j.jetF.to((480 + 3300 * lv) * k.dop * (1 - 0.3 * clamp(k.speed / 320)), now); // less shear noise at speed
      j.whine.to(sp ** 0.7 * g.whine * (1 - 0.35 * lv), now); j.rate.to(g.pitch * (0.34 + 0.85 * sp ** 0.55) * k.dop, now);
      j.burn.to(k.boost * amp * g.jet * 1.25, now); j.air.to(clamp(17000 * Math.min(1, k.dop ** 3) * (1 - 0.35 * k.city * smooth(20, 200, this.cam.distanceTo(pl.pos))), 900, 17000), now);
      const mx = (a.pos.x + b.pos.x) / 2, my = (a.pos.y + b.pos.y) / 2, mz = (a.pos.z + b.pos.z) / 2;
      const near = Math.abs(mx - pl.pos.x) + Math.abs(my - pl.pos.y) + Math.abs(mz - pl.pos.z) < 8; // before the rig reports positions, use the pilot
      j.x.to(near ? mx : pl.pos.x, now); j.y.to(near ? my : pl.pos.y + 1, now); j.z.to(near ? mz : pl.pos.z, now);
    }

    // --- wind ---
    const gust = 0.6 * (0.5 + 0.5 * Math.sin(k.t * 0.41 + 1.6 * Math.sin(k.t * 0.13))) + 0.4 * (0.5 + 0.5 * Math.sin(k.t * 1.9 + 2 * Math.sin(k.t * 0.47)));
    const air = clamp((k.speed - 4) / 150) ** 1.15, breeze = outside * clamp(Math.hypot(env.wind.x, env.wind.y, env.wind.z) / 22) * (0.35 + 0.65 * smooth(0, 260, alt)) * (0.5 + gust);
    const w = clamp(air + 0.4 * breeze + 0.35 * k.storm * outside * gust, 0, 1.3), open = suited ? lerp(0.6, 1, clamp(S.helmet)) : 1;
    r.windLow.to(w * 0.75 * open, now); r.windMid.to(w * 0.95 * open, now); r.windMidF.to(330 + 1500 * air + 260 * gust * (breeze + k.storm), now);
    r.windHigh.to((air * 0.5 + 0.1 * breeze) * open * (0.4 + 0.6 * clamp(S.helmet + +!suited)), now);
    r.howl.to(outside * (0.9 * k.storm * gust ** 2 + 0.25 * breeze * smooth(80, 400, alt)) + 0.12 * air, now); r.howlF.to(380 + 420 * gust + 500 * air, now);

    // --- rain, city, river, rooms ---
    const inShell = suited && first ? 1 - smooth(0.05, 0.6, S.helmet) : 0, low = 1 - smooth(20, 500, alt), low2 = 1 - smooth(60, 900, alt);
    r.rain.to(k.rain * outside * lerp(1, 0.55, inShell) * lerp(0.5, 1, low) * 0.6, now); r.drops.to(k.rain * k.city * inShell * (1.1 + 0.5 * clamp(k.speed / 80)), now);
    r.traffic.to(k.city * low2 * low2 * lerp(0.36, 0.17, clamp(env.night)) * (1 - 0.35 * k.rain), now); r.trafficF.to(lerp(700, 4200, low), now);
    if ((next.scan -= dt) <= 0) { // slow geography, twice a second
      next.scan = 0.5;
      let water = 1e6, park = 1e6;
      if (S.zone === 'city') {
        if (pl.inWater || Math.abs(alt - agl - WORLD.water) < 1.2) this.wet.set(pl.pos.x, WORLD.water, pl.pos.z);
        water = this.wet.distanceTo(pl.pos);
        for (const m of S.landmarks) {
          const d = m.pos.distanceTo(pl.pos);
          if ((m.kind === 'waterfront' || m.kind === 'bridge') && d < water) water = d;
          if (m.kind === 'park' && d < park) park = d;
        }
      }
      k.river = 1 - smooth(15, 260, water); k.park = 1 - smooth(60, 260, park);
    }
    r.river.to(k.city * k.river * 0.4, now, 0.5);
    r.vent.to(0.2 * k.lab + 0.16 * k.shaft, now); r.mains.to(0.05 * k.lab + 0.03 * k.shaft, now);

    // --- the suit itself ---
    const load = clamp(finite(su.draw) / 4e6), inside = k.suited * (first ? 1 : 0.4);
    r.hum.to(inside * (0.16 + 0.12 * load), now); r.heart.to(inside * 0.3, now); r.heartRate.to(0.85 + 0.6 * load, now);
    let hot = smooth(78, 120, su.coreTemp), critical = false;
    for (let i = 0; i < S.warnings.length; i++) { const m = S.warnings[i]; if (m.level === 3) critical = true; if (/heat|temp/i.test(m.id)) hot = Math.max(hot, 0.6); }
    k.hiss = ease(k.hiss, hot, 1.5); r.hiss.to(k.hiss * inside * (0.35 + 0.15 * gust), now);
    const bay = suited ? 0.45 : 0.45 / (1 + (this.cam.distanceTo(WORLD.armor) / 5) ** 2); // docked suit charging on its platform
    k.charge = ease(k.charge, su.charging ? bay : 0, 3); r.charge.to(k.charge, now);
    const fill = clamp(finite(su.energy / su.capacity, 1)); r.chargeRate.to(0.8 + 0.7 * fill, now);

    // --- occasional things; frozen while paused ---
    if (S.paused) return;
    for (let i = 0; i < this.bolts.length; i += 5) if (this.bolts[i] > 0 && (this.bolts[i] -= dt) <= 0) this.strike(this.bolts[i + 1], this.bolts[i + 2], this.bolts[i + 3], this.bolts[i + 4]);
    if (S.zone === 'lab' && (next.lab -= dt) <= 0) { next.lab = 5 + Math.random() * 11; this.around(LAB_LIFE[(Math.random() * LAB_LIFE.length) | 0], 16, 30, 2, 0.7); }
    if (S.zone === 'city') {
      const busy = low2 * (1 - 0.6 * clamp(env.night));
      if ((next.horn -= dt) <= 0) { next.horn = 7 + Math.random() * 22; if (Math.random() < busy) this.around('horn', 90, 260, -Math.min(alt, 60), 0.9); }
      if ((next.siren -= dt) <= 0) { next.siren = 50 + Math.random() * 80; this.around('siren', 200, 420, -Math.min(alt, 60), low2); }
      if ((next.bird -= dt) <= 0) { next.bird = 0.5 + Math.random() * 3.2; const g = k.park * (1 - smooth(25, 90, agl)) * (1 - smooth(0.15, 0.5, env.night)) * (1 - k.rain); if (g > 0.05) this.around('bird', 9, 35, 5, g); }
    }
    if (critical) { if ((next.alarm -= dt) <= 0) { next.alarm = 2.8; this.voice('alarm', undefined, 0.8, 1); } } else {
      next.alarm = 0;
      if (suited && fill < 0.15) { if ((next.energy -= dt) <= 0) { next.energy = lerp(2.4, 9, fill / 0.15); this.voice('warn', undefined, 0.8, 1); } } else next.energy = 0.5;
    }
  }
}
const warned = new Set<string>();

let ctx: AudioContext | null = null, engine: Engine | null = null;
const resume = async () => { if (ctx && ctx.state !== 'running' && ctx.state !== 'closed' && !document.hidden) await ctx.resume().catch(() => {}); };
export const audio = {
  /** Call from a user gesture. Safe to call again. */
  async start() {
    if (ctx) return void resume();
    let playing: Promise<void>;
    try {
      ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: SR });
      playing = resume(); // inside the gesture, before the heavy work
      engine = new Engine(ctx);
      engine.applyMaster();
    } catch (err) { console.warn('[audio] no sound output:', err); engine = null; return; }
    const e = engine, more = () => { if (e.renderNext()) setTimeout(more, 12); };
    setTimeout(more, 0); void e.record();
    for (const k of ['pointerdown', 'keydown']) addEventListener(k, resume); // the browser may have held or interrupted playback
    document.addEventListener('visibilitychange', () => { if (document.hidden) void ctx!.suspend(); else void resume(); }); // the game loop stops in a hidden tab
    await Promise.race([playing, new Promise((r) => setTimeout(r, 500))]); // so a sound played right after start() is heard; resume() never settles without a gesture
  },
  update(dt: number, cam: Camera) { if (engine && ctx!.state === 'running') engine.update(dt, cam); },
  play(name: string, o?: { pos?: Vector3; gain?: number; rate?: number }) { if (engine && ctx!.state === 'running') engine.play(name, o?.pos, o?.gain, o?.rate); },
  setMaster(v: number) { settings.audio.master = clamp(finite(v, 0.8)); engine?.applyMaster(); },
  duck(on: boolean) { engine?.duck(on); },
  get running() { return ctx?.state === 'running' && !!engine; },
  get _ctx() { return ctx; },
  get _out() { return engine?.master ?? null; },
  _names: Object.keys(SOUNDS), get _real() { return engine ? [...(engine as any).real].length : 0; },
};

on('sound', (s) => audio.play(s.name, s));
on('impact', ({ speed, pos, what }) => {
  if (!(speed > 0.8)) return;
  const heavy = speed > 9;
  audio.play(heavy ? 'impactHeavy' : 'impactLight', { pos, gain: heavy ? clamp(speed / 28, 0.45, 1.15) : clamp(speed / 7, 0.2, 1), rate: heavy ? 1 : 1.1 - speed * 0.012 });
  if (/water/i.test(what)) audio.play('splash', { pos, gain: clamp(speed / 18, 0.25, 1.2) });
  else if (/glass/i.test(what)) audio.play('footGlass', { pos, gain: clamp(speed / 8, 0.4, 1.8), rate: 0.8 });
});
on('footstep', ({ suited, pos, surface }) => {
  const glass = /glass/i.test(surface), metal = /metal|steel|grate|platform/i.test(surface), soft = /grass|soil|park|sand|dirt/i.test(surface);
  if (/water/i.test(surface)) audio.play('splash', { pos, gain: 0.18, rate: 1.5 });
  audio.play(suited ? 'footSuit' : glass ? 'footGlass' : 'footShoe', { pos, gain: (soft ? 0.55 : 1) * (glass && !suited ? 0.5 : 1), rate: soft ? 0.82 : metal ? 1.12 : 1 });
  if (suited && glass) audio.play('footGlass', { pos, gain: 0.7, rate: 0.85 });
});
on('landed', ({ speed }) => audio.play('landing', { pos: S.player.pos, gain: clamp(0.3 + speed / 14, 0.3, 1.2), rate: 1.05 - clamp(speed / 60, 0, 0.15) }));
on('lightning', ({ pos, distance }) => engine?.lightning(pos, distance));
