// Time of day, weather blending, single-scattering atmosphere baked to a small lookup, and the visible sky dome.
import * as THREE from 'three';
import { S, emit } from '../core/state.ts';
import { clamp, damp, lerp, smooth } from '../core/math.ts';
import { NOISE, SKY_UV, U } from './shared.ts';
import { FS } from './fs.ts';

const LUT_FRAG = /* glsl */ `
uniform vec3 uSun; uniform float uCloud, uHazeK, uFlash; varying vec2 vUv;
const float RE = 6371e3, RA = 6471e3; const vec3 BR = vec3(5.8e-6, 13.5e-6, 33.1e-6); const float BM = 4.2e-6; const vec3 BO = vec3(.65e-6, 1.88e-6, .085e-6);
float hit(vec3 o, vec3 d, float r){ float b = dot(o, d), c = dot(o, o) - r * r, h = b * b - c; return h < 0. ? -1. : -b + sqrt(h); }
vec3 dens(float h){ return vec3(exp(-h / 8e3), exp(-h / 1200.) * uHazeK, max(0., 1. - abs(h - 25e3) / 15e3)); }
vec3 ext(vec3 o){ return exp(-(BR * o.x + BM * 1.1 * o.y + BO * o.z)); }
vec3 sky(vec3 d){
  vec3 o = vec3(0, RE + 60., 0); float L = hit(o, d, RA);
  float g = dot(o, d); if (d.y < 0.) { float b = g, c = dot(o, o) - RE * RE, h = b * b - c; if (h > 0.) L = max(0., -b - sqrt(h)); }
  float mu = dot(d, uSun), pr = .0597 * (1. + mu * mu), G = .78, pm = .0796 * (1. - G * G) / pow(1. + G * G - 2. * G * mu, 1.5);
  vec3 od = vec3(0), R = vec3(0), M = vec3(0), MS = vec3(0); float t = 0.;
  for (int i = 0; i < 24; i++) {
    float a = float(i) / 24., b = float(i + 1) / 24.; a *= a; b *= b; float dt = (b - a) * L; t = (a + b) * .5 * L;
    vec3 p = o + d * t; float h = length(p) - RE; vec3 dn = dens(h) * dt; od += dn;
    vec3 ol = vec3(0); float LL = hit(p, uSun, RA), dl = LL / 8.; bool sh = false;
    for (int j = 0; j < 8; j++) { vec3 q = p + uSun * (float(j) + .5) * dl; float hq = length(q) - RE; if (hq < -200.) { sh = true; break; } ol += dens(hq) * dl; }
    vec3 Tv = ext(od); if (!sh) { vec3 T = Tv * ext(ol); R += T * dn.x; M += T * dn.y; }
    MS += Tv * (dn.x * BR + dn.y * BM) * smoothstep(-.12, .25, uSun.y);
  }
  return 20. * (R * BR * pr + M * BM * pm) + MS * vec3(.55, .66, .82) * .55;
}
void main(){
  float v = vUv.y * 2. - 1., y = sign(v) * v * v, a = (vUv.x - .5) * 6.2831853, r = sqrt(max(0., 1. - y * y));
  vec3 d = vec3(sin(a) * r, y, cos(a) * r);
  vec3 c = sky(normalize(vec3(d.x, max(d.y, -.02), d.z)));
  float day = smoothstep(-.1, .2, uSun.y), lum = dot(c, vec3(.3, .5, .2));
  vec3 over = mix(vec3(.012, .014, .02), vec3(.52, .56, .62) * (.35 + .65 * day), day) * mix(1.1, .72, abs(d.y));
  c = mix(c, over + lum * .15, uCloud * .82);
  c += vec3(.0035, .0055, .011) * (1. - day) + vec3(.02, .012, .006) * exp(-abs(d.y) * 9.) * (1. - day);
  c += vec3(.5, .6, .8) * uFlash * .6;
  if (d.y < -.02) c = mix(c, vec3(.09, .095, .1) * (lum + .05) * 2.2, smoothstep(-.02, -.3, d.y));
  gl_FragColor = vec4(c, 1.);
}`;

const DOME_FRAG = /* glsl */ `
varying vec3 vD; uniform sampler2D uSky; uniform vec3 uSunDir, uSunColor; uniform float uNight, uTime, uCover;
${NOISE}${SKY_UV}
void main(){
  vec3 d = normalize(vD), c = textureLod(uSky, skyUv(d), 0.).rgb;
  float mu = dot(d, uSunDir), clear = 1. - uCover;
  c += uSunColor * (smoothstep(.99996, .999975, mu) * 60. + pow(max(mu, 0.), 1800.) * 1.2) * clear * step(-.01, d.y);
  if (uNight > .01 && d.y > 0.) {
    vec3 q = d * 260.; vec3 i = floor(q); float s = h31(i); vec3 o = fract(q) - .5;
    float star = smoothstep(.985, 1., s) * smoothstep(.32, .0, length(o)) * (.6 + .4 * sin(uTime * 2. + s * 900.));
    float band = pow(max(0., 1. - abs(dot(d, normalize(vec3(.5, .35, -.8))))), 5.) * vnoise3(d * 9.) ;
    vec3 md = normalize(vec3(-uSunDir.x, max(.25, -uSunDir.y), -uSunDir.z)); float mm = dot(d, md);
    float disc = smoothstep(.99985, .9999, mm);
    c += (star * vec3(.9, .95, 1.1) * .9 + band * vec3(.012, .014, .022)) * uNight * clear * smoothstep(0., .25, d.y) * (1. - disc);
    c += disc * vec3(1.1, 1.08, 1.) * (.55 + .45 * vnoise3(d * 160.)) * uNight * clear + pow(max(mm, 0.), 600.) * .06 * uNight * clear;
  }
  gl_FragColor = vec4(c, 1.);
}`;

export class Sky {
  sun = new THREE.Vector3(0, 1, 0);
  light = new THREE.Color(); // direct light colour * intensity of the brighter body (sun or moon)
  lightDir = new THREE.Vector3(0, 1, 0);
  lut = new THREE.WebGLRenderTarget(256, 128, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping });
  dome: THREE.Mesh;
  env: THREE.WebGLRenderTarget | null = null;
  private envScene = new THREE.Scene();
  private pmrem: THREE.PMREMGenerator;
  private lutMat = new THREE.ShaderMaterial({ fragmentShader: LUT_FRAG, vertexShader: FS.vert, depthTest: false, depthWrite: false, uniforms: { uSun: { value: this.sun }, uCloud: { value: 0 }, uHazeK: { value: 1 }, uFlash: { value: 0 } } });
  private key = '';
  private envAt = -9;
  private envKey = '';
  private nextBolt = 6;
  private cover = { value: 0 };

  private r: THREE.WebGLRenderer;
  constructor(r: THREE.WebGLRenderer) {
    this.r = r;
    this.pmrem = new THREE.PMREMGenerator(r);
    U.uSky.value = this.lut.texture;
    const mat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fragmentShader: DOME_FRAG, uniforms: { ...U, uCover: this.cover },
      vertexShader: `varying vec3 vD; void main(){ vD = mat3(modelMatrix) * position; gl_Position = projectionMatrix * viewMatrix * vec4(vD + cameraPosition, 1.); }` });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(36000, 48, 24), mat);
    this.dome.frustumCulled = false; this.dome.renderOrder = 99;
    // Reflection environment: the live sky above a soft procedural skyline, so glass and metal always have structure to reflect.
    const em = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { ...U },
      vertexShader: `varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); }`,
      fragmentShader: `varying vec3 vD; uniform sampler2D uSky; uniform vec3 uSunDir, uSunColor; uniform float uNight; ${NOISE}${SKY_UV}
      void main(){ vec3 d = normalize(vD); vec3 c = textureLod(uSky, skyUv(d), 0.).rgb;
        c += uSunColor * pow(max(dot(d, uSunDir), 0.), 220.) * 1.6;
        float a = atan(d.x, d.z) * 9.; float b = floor(a), h = .05 + .3 * pow(h11(b + 7.), 2.2) + .06 * h11(floor(a * 3.));
        float m = smoothstep(h + .012, h - .012, d.y) * smoothstep(-.12, 0., d.y);
        vec3 wall = c * .35 + textureLod(uSky, skyUv(vec3(d.x, .12, d.z)), 0.).rgb * (.2 + .35 * h11(b)) + vec3(1., .72, .42) * uNight * .35 * step(.62, h21(floor(vec2(a * 14., d.y * 120.))));
        c = mix(c, wall, m); gl_FragColor = vec4(min(c, vec3(40.)), 1.); }` });
    this.envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), em));
  }

  /** Optical-depth based colour of direct sunlight for a given elevation (Kasten-Young air mass). */
  private sunTint(y: number, out: THREE.Color) {
    const deg = (Math.asin(clamp(y, -1, 1)) * 180) / Math.PI;
    const am = 1 / (Math.max(y, 0.0) + 0.50572 * Math.pow(Math.max(deg, -1) + 6.07995, -1.6364));
    const vis = smooth(-0.035, 0.03, y);
    return out.setRGB(Math.exp(-0.055 * am) * vis, Math.exp(-0.135 * am) * vis, Math.exp(-0.3 * am) * vis);
  }

  update(dt: number) {
    const e = S.env;
    e.hour = (e.hour + dt * e.timeRate + 24) % 24;
    const W = { clear: [0.28, 0, 0], cloudy: [0.72, 0, 0.12], rain: [0.9, 0.7, 0.3], storm: [1, 1, 0.4], fog: [0.55, 0, 1] }[e.weather];
    e.cloud = damp(e.cloud, W[0], 0.25, dt); e.rain = damp(e.rain, W[1], 0.35, dt); e.fog = damp(e.fog, W[2], 0.25, dt);
    e.wet = e.rain > e.wet ? damp(e.wet, 1, e.rain * 0.12, dt) : damp(e.wet, 0, 0.02, dt);
    const g = e.weather === 'storm' ? 14 : e.weather === 'rain' ? 8 : 3.2, t = S.t;
    const gust = 1 + 0.45 * Math.sin(t * 0.31) * Math.sin(t * 0.117 + 1) + 0.2 * Math.sin(t * 1.7);
    e.wind.set(Math.cos(0.4 + 0.3 * Math.sin(t * 0.02)) * g * gust, 0, Math.sin(0.4 + 0.3 * Math.sin(t * 0.02)) * g * gust);
    e.airTemp = 11 + 9 * Math.sin(((e.hour - 9) / 24) * 2 * Math.PI) - e.rain * 5;

    // Lightning: real event with distance, so thunder can arrive late.
    e.flash = Math.max(0, e.flash - dt * 4.5);
    if (e.weather === 'storm' && e.rain > 0.5 && (this.nextBolt -= dt) < 0) {
      this.nextBolt = 5 + Math.random() * 11;
      const a = Math.random() * 6.28, d = 500 + Math.random() * 3200;
      const pos = new THREE.Vector3(S.player.pos.x + Math.sin(a) * d, 0, S.player.pos.z + Math.cos(a) * d);
      e.flash = 1; emit('lightning', { pos, distance: d });
    }
    if (e.flash > 0.25 && Math.random() < dt * 14) e.flash = Math.min(1, e.flash + 0.4);

    const ang = ((e.hour - 6) / 12) * Math.PI, tilt = 0.62;
    this.sun.set(Math.cos(ang), Math.sin(ang) * Math.cos(tilt), Math.sin(ang) * Math.sin(tilt)).normalize();
    e.night = smooth(0.08, -0.1, this.sun.y);
    const dim = lerp(1, 0.1, smooth(0.45, 0.95, e.cloud));
    if (this.sun.y > -0.06) { this.lightDir.copy(this.sun); this.sunTint(this.sun.y, this.light).multiplyScalar(5.2 * dim); }
    else { this.lightDir.set(-this.sun.x, Math.max(0.25, -this.sun.y), -this.sun.z).normalize(); this.light.setRGB(0.1, 0.13, 0.2).multiplyScalar(smooth(-0.06, -0.2, this.sun.y) * dim); }
    if (this.lightDir.y < 0.03) this.lightDir.setY(0.03).normalize();
    this.light.r += e.flash * 2.2; this.light.g += e.flash * 2.5; this.light.b += e.flash * 3.2;

    this.cover.value = smooth(0.5, 0.95, e.cloud);
    U.uSunDir.value.copy(this.sun); this.sunTint(this.sun.y, U.uSunColor.value).multiplyScalar(5.2);
    U.uNight.value = e.night; U.uRain.value = e.rain; U.uWet.value = e.wet; U.uFlash.value = e.flash;
    U.uWind.value.set(e.wind.x, e.wind.z);
    U.uFog.value.set(1.6e-4 + e.fog * 7e-3 + e.rain * 5e-4, lerp(190, 110, e.fog), 2.6e-5 + e.rain * 1.1e-4 + e.cloud * 1e-5, S.zone === 'lab' ? 0 : 1);

    const key = `${this.sun.y.toFixed(3)}${this.sun.x.toFixed(2)}${e.cloud.toFixed(2)}${e.flash.toFixed(1)}`;
    if (key !== this.key) {
      this.key = key;
      const u = this.lutMat.uniforms; u.uCloud.value = this.cover.value; u.uHazeK.value = 1 + e.fog * 3 + e.rain; u.uFlash.value = e.flash;
      FS.draw(this.r, this.lutMat, this.lut);
    }
    const ek = `${this.sun.y.toFixed(2)}${e.cloud.toFixed(1)}`;
    if (S.zone !== 'lab' && ek !== this.envKey && S.t - this.envAt > 1.5) this.bakeEnv(ek);
  }
  bakeEnv(key = '') {
    this.envKey = key; this.envAt = S.t;
    const old = this.env;
    this.env = this.pmrem.fromScene(this.envScene, 0, 0.1, 100, { size: 128 });
    old?.dispose();
  }
}
