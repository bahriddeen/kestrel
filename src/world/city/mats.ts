// All city materials. Every one of them shares: far sun shadows and sky occlusion from a city-wide height map, wetness, and street glow at night.
import * as THREE from 'three';
import { NOISE, U, WORLD_V, WORLD_VEND, patch, type PatchOpts } from '../../render/shared.ts';
import { rng } from '../../core/math.ts';
import { HALF, prisms, ridgeY, inRidge } from './plan.ts';

export const CU = {
  uHM: { value: null as unknown as THREE.Texture }, // city height map, metres
  uNz: { value: null as unknown as THREE.Texture }, // baked tileable noise: r = fbm, g = one octave
  uLit: { value: 1 }, // share of rooms still lit (falls after midnight)
  uEye: { value: new THREE.Vector3() }, // streaming centre: detail fades relative to it, also inside shadow passes
  uFar: { value: new THREE.Vector4(220, 2050, 420, 0) }, // tree LOD switch, tree far limit, real traffic radius
};

/** Rasterises every prism into a 2048^2 half-float height map with mips (3.9 m per texel). */
export function buildHeightMap() {
  const N = 2048, S = (2 * HALF) / N, f = new Float32Array(N * N);
  for (let j = 0; j < N; j += 2) for (let i = 0; i < N; i += 2) { const x = -HALF + i * S + S, z = -HALF + j * S + S; if (inRidge(x, z)) { const h = ridgeY(x, z); f[j * N + i] = f[j * N + i + 1] = f[(j + 1) * N + i] = f[(j + 1) * N + i + 1] = h; } }
  for (const q of prisms) {
    const s = q.y0 < 1 ? 1 : (1 + q.top) / 2, h = q.y1 + q.rh * 0.6, n = q.p.length; if (q.r < 3) continue;
    const i0 = Math.max(0, Math.floor((q.cx - q.r + HALF) / S)), i1 = Math.min(N - 1, Math.ceil((q.cx + q.r + HALF) / S)), j0 = Math.max(0, Math.floor((q.cz - q.r + HALF) / S)), j1 = Math.min(N - 1, Math.ceil((q.cz + q.r + HALF) / S));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * N + i; if (f[k] >= h) continue; const X = (-HALF + (i + 0.5) * S - q.cx) / s + q.cx, Z = (-HALF + (j + 0.5) * S - q.cz) / s + q.cz; let ok = true;
      for (let a = 0; a < n && ok; a += 2) { const b = (a + 2) % n, ex = q.p[b] - q.p[a], ez = q.p[b + 1] - q.p[a + 1]; if (ex * (Z - q.p[a + 1]) - ez * (X - q.p[a]) < -1.2 * Math.hypot(ex, ez)) ok = false; } if (ok) f[k] = h;
    }
  }
  const h = new Uint16Array(N * N); for (let i = 0; i < h.length; i++) h[i] = f[i] ? THREE.DataUtils.toHalfFloat(f[i]) : 0;
  const t = new THREE.DataTexture(h, N, N, THREE.RedFormat, THREE.HalfFloatType); t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; CU.uHM.value = t;
}

/** Bakes fbm and value noise (64 noise units per tile, 16 texels per unit); a fetch replaces about 80 hashes per fbm. */
export function buildNoise() {
  const N = 1024, out = new Uint16Array(N * N * 2), sum = new Float32Array(N * N), one = new Float32Array(N * N), r = rng(77);
  for (let o = 0, a = 0.5; o < 5; o++, a *= 0.5) { const M = 64 << o, k = M / N, L = new Float32Array(M * M).map(() => r()); for (let y = 0; y < N; y++) { const v = y * k, j = v | 0, g = v - j, t = g * g * (3 - 2 * g), J = (o * 13 + j) % M * M, J1 = (o * 13 + j + 1) % M * M; for (let x = 0; x < N; x++) { const u = x * k, i = u | 0, f = u - i, s = f * f * (3 - 2 * f), i1 = (i + 1) % M, w = (L[J + i] * (1 - s) + L[J + i1] * s) * (1 - t) + (L[J1 + i] * (1 - s) + L[J1 + i1] * s) * t; sum[y * N + x] += w * a; if (!o) one[y * N + x] = w; } } }
  for (let i = 0; i < N * N; i++) { out[i * 2] = THREE.DataUtils.toHalfFloat(sum[i]); out[i * 2 + 1] = THREE.DataUtils.toHalfFloat(one[i]); }
  const t = new THREE.DataTexture(out, N, N, THREE.RGFormat, THREE.HalfFloatType); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; CU.uNz.value = t;
}

const HEAD = /* glsl */ `
uniform sampler2D uHM; uniform float uTime, uWet, uRain, uNight, uLit; uniform vec3 uEye; uniform vec4 uFar; uniform sampler2D uNz;
${NOISE.split('float vnoise(')[0]}
float vnoise(vec2 p){ return texture2D(uNz, p / 64.).g; }
float fbm(vec2 p){ return texture2D(uNz, p / 64.).r; }
float vnoise3(vec3 p){ return mix(vnoise(p.xz + p.y * 7.3), vnoise(p.zy + p.x * 5.1), .5); }
float hm(vec2 p, float l){ return textureLod(uHM, (p + 4000.) / 8000., l).r; }
float dith(){ return fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588 * mod(floor(uTime * 60.), 32.), vec2(.06711056, .00583715)))); }
float skyVis(vec3 P, vec3 N){ float h = hm(P.xz + N.xz * 20., 3.2) * .55 + hm(P.xz + N.xz * 46., 4.8) * .45; float o = max(h - P.y, 0.) / 34.; return 1. / (1. + o * (1. - .35 * max(N.y, 0.))); }
float farShadow(vec3 P, vec3 L){ float t = 5., s = 1., k = 1. + .42 * dith(); t *= k; for (int i = 0; i < 15; i++) { vec3 q = P + L * t; if (q.y > 430.) break; s = min(s, clamp((q.y - hm(q.xz, clamp(log2(t * .018), 0., 3.))) / (1.5 + t * .035) + .75, 0., 1.)); t *= 1.42; } return s; }
vec4 cityHit(vec3 P, vec3 R, float soft){ float t = 9., c = 0.; vec3 b = P + R * 99.; for (int i = 0; i < 9; i++) { vec3 q = P + R * t; float k = 1. - smoothstep(0., soft, (q.y - hm(q.xz, clamp(log2(t * .02), 0., 3.))) / t); if (k > c) { c = k; b = q; } if (c > .99) break; t *= 1.55; } return vec4(b, c); }
/** What a reflection sees when it hits the city instead of the sky. */
vec3 cityCol(vec3 q, vec3 sky, float avg){ vec2 c = vec2(q.x + q.z, q.y); float b = h21(floor(q.xz / 46.)); vec2 g = floor(c / vec2(3.4, 3.8)); float w = smoothstep(.2, .3, fract(c.y / 3.8)); 
  return sky * mix(.12, .42, b) * (1. - .45 * w) + uSunColor * .035 * max(uSunDir.y, 0.) + vec3(1., .74, .48) * (.004 + .075 * mix(step(1. - .24 * uLit, h21(g + b * 91.)) * w, .3 * uLit * exp(-q.y * .006), avg)) * uNight; }
/** Warm light spilling up from the streets. */
vec3 street(vec3 P){ return uNight < .01 ? vec3(0.) : vec3(1., .66, .36) * uNight * exp(-max(P.y, 0.) / 9.) * .1 * smoothstep(.6, 5., hm(P.xz, 5.)); }
float puddle(vec2 p){ return smoothstep(.52, .66, fbm(p * .11) + .12 * vnoise(p * .9)) * smoothstep(.15, .7, uWet); }
vec2 ripple(vec2 p){ vec2 n = vec2(0.); for (int k = 0; k < 2; k++) { vec2 q = p * (2.2 + float(k) * 1.3) + float(k) * 7.3, i = floor(q), f = fract(q) - .5; vec2 r = h22(i); float t = fract(uTime * (.9 + r.x * .5) + r.y); vec2 d = f - (r - .5) * .5; float l = length(d); n += d / (l + .01) * sin((l - t * .5) * 42.) * exp(-abs(l - t * .5) * 22.) * (1. - t); } return n * uRain; }
`;
type CityOpts = PatchOpts & { gloss?: string; soft?: string }; // gloss: reflect the surrounding city where this expression > 0
/** patch() plus the shared lighting model: far shadows, sky occlusion, bounce light, city reflections. */
export function cityMat<T extends THREE.Material>(m: T, o: CityOpts): T {
  patch(m, { ...o, uniforms: { ...CU, ...o.uniforms }, vHead: `${WORLD_V}\nuniform float uTime; uniform vec2 uWind; uniform vec3 uEye; uniform vec4 uFar;\n${o.vHead ?? ''}`, vEnd: `${WORLD_VEND}\n${o.vEnd ?? ''}`, fHead: WORLD_V });
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (s: any, r) => {
    base.call(m, s, r);
    // the helpers need uSunDir/uSunColor, which the fog chunk declares, so they go in right after it
    let f = (s.fragmentShader as string).replace('#include <fog_pars_fragment>', `#include <fog_pars_fragment>\n${HEAD}\n${o.fHead ?? ''}`);
    f = f.replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('getSunShadow( sunShadowMap[ i ], sunLightShadow, UNROLLED_LOOP_INDEX )', 'sunSh( getSunShadow( sunShadowMap[ i ], sunLightShadow, UNROLLED_LOOP_INDEX ), directLight.direction )'));
    f = f.replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n#if defined( USE_SHADOWMAP ) && NUM_SUN_LIGHT_SHADOWS > 0
      float sunSh(float s, vec3 l){ float k = smoothstep(sunShadowCascade[1].z * .9, sunShadowCascade[1].y * .96, vViewPosition.z); if (k <= 0. || dot(vWN, inverseTransformDirection(l, viewMatrix)) <= 0.) return s; return s * mix(1., farShadow(vW + vWN * 2., inverseTransformDirection(l, viewMatrix)), k); }
      #endif`);
    f = f.replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
      { float sv = skyVis(vW, vWN); irradiance = mix(vec3(dot(irradiance, vec3(.3,.55,.15))), irradiance, .62) * sv + (1. - sv) * (uSunColor * max(uSunDir.y, 0.) * .07 * (1. - uNight));
      ${o.gloss ? `float glK = ${o.gloss}; if (glK > .01) { vec3 rr = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix); vec4 ch = cityHit(vW, rr, ${o.soft ?? '.012'}); radiance = mix(radiance * mix(sv, 1., glK), cityCol(ch.xyz, irradiance * .32, ${o.soft ? '1.' : '0.'}), glK * ch.w); } else radiance = mix(vec3(dot(radiance, vec3(.3,.55,.15))), radiance, .7) * sv;` : 'radiance = mix(vec3(dot(radiance, vec3(.3,.55,.15))), radiance, .7) * sv;'} irradiance += street(vW) * 1.2; }`);
    if (/gF0/.test(o.fHead ?? '')) f = f.replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.specularColor = mix(material.specularColor, gF0, gG); material.specularColorBlended = mix(material.specularColorBlended, gF0, gG);');
    s.fragmentShader = f;
  };
  return m;
}

// ---------------------------------------------------------------- facades and roofs
const FACADE = /* glsl */ `
varying vec2 vF; flat varying vec4 vA, vB; varying vec3 vC;
vec3 gA = vec3(.5), gE = vec3(0.), gF0 = vec3(.04); float gR = .8, gM = 0., gG = 0.; vec3 gNw = vec3(0.); float gWetK = 0.;
const vec3 GL[6] = vec3[6](vec3(.30,.33,.34), vec3(.17,.29,.40), vec3(.18,.32,.28), vec3(.40,.29,.19), vec3(.13,.14,.16), vec3(.42,.48,.53));
float bx(float a, float b, float x, float w){ return clamp((min(x + w * .5, b) - max(x - w * .5, a)) / w, 0., 1.); }
vec3 room(vec2 q, vec3 rd, vec2 id, float seed, float home, out float glow){ // q in 0..1 on the glass, rd in room units, z into the room
  rd.z = max(rd.z, .05); vec3 iv = 1. / (rd + vec3(1e-5)); vec3 t3 = (step(vec3(0.), rd) - vec3(q, 0.)) * iv; float t = min(min(t3.x, t3.y), t3.z); vec3 h = vec3(q, 0.) + rd * t;
  float r1 = h21(id + seed), r2 = h21(id * 1.7 + seed + 9.), r3 = h21(id * 2.3 + seed + 4.); vec3 wall = mix(mix(vec3(.62,.6,.56), vec3(.5,.46,.4), r1), mix(vec3(.55,.6,.62), vec3(.72,.7,.66), r2), r3);
  vec3 c; glow = 0.;
  if (t == t3.z) { c = wall * (.75 + .25 * h.y); float pic = step(abs(h.x - .3 - .4 * r2), .13) * step(abs(h.y - .56), .13); c = mix(c, vec3(.18,.2,.24) + .3 * r3, pic * .8); c = mix(c, wall * .42, step(h.y, .5) * step(.72, h.x) * step(.5, r3)); }
  else if (t == t3.y) { if (rd.y > 0.) { c = vec3(.68); vec2 g = abs(fract(h.xz * vec2(2., 2.) + .5) - .5); glow = home > .5 ? smoothstep(.16, .08, length(h.xz - .5)) : step(g.x, .22) * step(g.y, .06); } else c = mix(vec3(.3,.22,.15), vec3(.2,.21,.23), step(.5, r2) * (1. - home)); }
  else c = wall * .82;
  float tf = (.42 + .2 * r1) / rd.z; vec3 k = vec3(q, 0.) + rd * tf; // one plane of furniture and people
  if (tf < t) { vec2 e = vec2(k.x * 5. + r2 * 7., k.y); float o = h11(floor(e.x) + r1 * 31.); float hh = o < .3 ? 0. : .22 + .22 * o; float m = step(e.y, hh) * step(abs(fract(e.x) - .5), .4); float pp = step(.86, o) * step(length((vec2(fract(e.x) - .5, e.y - .47)) * vec2(1.1, 1.)), .055); c = mix(c, mix(vec3(.13,.12,.12), vec3(.34,.27,.2), r3) * (.6 + o * .6), max(m, pp)); }
  return c * (1. - .45 * smoothstep(0., 1., h.z)); }
void facade(vec3 N, vec3 T, vec3 V){
  float st = vA.x, seed = vA.z; vec2 cs = vec2(vB.x / 20., vA.w / 12.), uv = vF, w = max(fwidth(uv), vec2(1e-4)), f = fract(uv), id = floor(uv), wm = w * cs, m = uv * cs;
  float lod = max(w.x, w.y), near = 1. - smoothstep(.12, .5, lod); vec3 col = vC; float big = fbm(vec2(m.x * .05 + seed, m.y * .035)), fine = near > 0. ? vnoise(m * 9.) : .5, streak = vnoise(vec2(m.x * 1.7 + seed, m.y * .12));
  vec4 o = vec4(.02, .98, .24, 1.); float rec = .06, piers = 0., home = 0., litP = .42, spand = 0., fr = .05; vec3 pc = col, wallC = col; int gi = int(vA.y); vec3 tint = GL[min(gi, 5)]; float f0 = .55, extra = 0.;
  if (st < .5) { o = vec4(.0, 1., .22, 1.); spand = 1.; fr = .055; }
  else if (st < 1.5) { o = vec4(.0, 1., .16, 1.); spand = 1.; piers = .2; fr = .05; rec = .25; }
  else if (st < 2.5) { o = vec4(.13, .87, .2, .88); rec = .42; f0 = .3; }
  else if (st < 3.5) { o = vec4(.26, .74, .26, .8); rec = .2; f0 = .16; home = step(.4, fract(seed * .37)); litP = .5; fr = .06; }
  else if (st < 4.5) { o = vec4(.2, .8, .16, .86); rec = .34; f0 = .2; fr = .07; }
  else if (st < 5.5) { o = vec4(.0, 1., .32, .88); rec = .16; f0 = .42; fr = .06; }
  else if (st < 6.5) { o = vec4(.07, .93, .05, .83); rec = .5; f0 = .17; home = 1.; litP = .36; fr = .06; }
  else if (st < 7.5) { o = vec4(.05, .95, .06, .72); rec = .3; f0 = .14; litP = .95; fr = .06; }
  else if (st < 8.5) { o = vec4(.12, .88, .68, .84); rec = .05; f0 = .16; litP = .22; if (h21(id + seed) < .45) o = vec4(2.); }
  else if (st < 9.5) { o = vec4(.3, .7, .34, .8); rec = .1; f0 = .12; home = 1.; litP = .5; fr = .05; if (h21(id + seed) < .24) o = vec4(2.); }
  else if (st < 10.5) o = vec4(2.);
  else { o = vec4(.0, 1., .34, .93); rec = 1.; f0 = 0.; litP = .9; }
  // wall surface
  wallC *= .86 + .28 * big; wallC *= mix(1., .82 + .18 * streak, smoothstep(.45, .8, big + .1)); gR = .82;
  float gy = m.y; wallC *= mix(.78, 1., smoothstep(0., 2.2, vW.y));
  if (st > 2.5 && st < 3.5 || (st > 8.5 && st < 9.5 && fract(seed * .13) < .3)) { vec2 b = m / vec2(.225, .075); b.x += .5 * mod(floor(b.y), 2.); vec2 g = fract(b), bw = max(fwidth(b), 1e-3); float mo = (1. - bx(.05, .95, g.x, bw.x) * bx(.12, .88, g.y, bw.y)); float kk = 1. - smoothstep(.4, 1.1, max(bw.x, bw.y)); wallC *= mix(1., .78 + .44 * h21(floor(b)), kk); wallC = mix(wallC, vec3(.42,.39,.35), mo * kk * .75); float ln = bx(o.y > 1.5 ? 2. : o.w, o.w + .07, f.y, w.y) * bx(o.x - .03, o.y + .03, f.x, w.x) + bx(o.z - .04, o.z, f.y, w.y) * bx(o.x - .04, o.y + .04, f.x, w.x); wallC = mix(wallC, vec3(.5,.47,.41), min(ln, 1.)); }
  else if (st > 7.5 && st < 8.5) { float r = fract(m.x / .3), rw = wm.x / .3; float k = 1. - smoothstep(.4, 1., rw); gNw += T * (smoothstep(.0, .12, r) * smoothstep(.36, .24, r) - smoothstep(.5, .62, r) * smoothstep(.86, .74, r)) * .5 * k; wallC *= mix(1., .82 + .25 * step(.4, r), k); gR = .48; gM = .35; }
  else if (st > 9.5 && st < 10.5 || st > 1.5 && st < 2.5) { vec2 g = m / vec2(2.4, 1.2); vec2 gw = max(fwidth(g), 1e-4), q = fract(g); float j = 1. - bx(.008, .992, q.x, gw.x) * bx(.016, .984, q.y, gw.y); wallC *= 1. - .35 * j * (1. - smoothstep(.2, .8, gw.y)); wallC *= .94 + .12 * h21(floor(g)); wallC *= .95 + .1 * fine; }
  else if (st > 3.5 && st < 4.5) { vec2 g = m / vec2(1.45, .6); g.x += .5 * mod(floor(g.y), 2.); vec2 gw = max(fwidth(g), 1e-4), q = fract(g); float j = 1. - bx(.012, .988, q.x, gw.x) * bx(.03, .97, q.y, gw.y); wallC *= (1. - .3 * j * (1. - smoothstep(.2, .8, gw.y))) * (.92 + .16 * h21(floor(g))); wallC *= .94 + .1 * fine; float lv = bx(.0, .05, f.y, w.y); wallC *= 1. + .12 * lv - .2 * bx(.05, .085, f.y, w.y); }
  else if (st > 5.5 && st < 6.5) { wallC = mix(wallC, vec3(.66,.65,.62), bx(.9, 1., f.y, w.y) * .8); }
  else if (st > 8.5 && st < 9.5) wallC *= .95 + .1 * fine;
  if (st > 2.5 && st < 3.5 || st > 8.5 && st < 9.5) wallC = mix(vec3(dot(wallC, vec3(.35,.5,.15))), wallC, .74);
  // openings
  float in0 = bx(o.x, o.y, f.x, w.x) * bx(o.z, o.w, f.y, w.y); float glassK = in0; vec2 par = vec2(dot(V, T), V.y) / max(-dot(V, N), .12) * rec / cs; vec2 fp = f + par * near; float inside = mix(1., step(o.x, fp.x) * step(fp.x, o.y) * step(o.z, fp.y) * step(fp.y, o.w), near * step(.1, rec) * step(st, 10.5)); if (o.x < .001 && o.y > .999) inside = mix(1., step(o.z, fp.y) * step(fp.y, o.w), near * step(.1, rec) * step(st, 10.5));
  vec3 reveal = wallC * .5; gA = wallC;
  if (in0 > .003) {
    vec2 rs = home > .5 || st > 6.5 ? vec2(1.) : vec2(max(1., floor(4.4 / cs.x + .5)), 1.); // rooms span several narrow bays
    vec2 ruv = uv / rs, rid = floor(ruv), q = fract(ruv); float depth = st > 6.5 && st < 7.5 ? 7. : home > .5 ? 4.2 : 6.; vec3 rd = vec3(dot(V, T) / (cs.x * rs.x), V.y / cs.y, -dot(V, N) / depth);
    vec2 sc = exp2(max(ceil(log2(max(w / rs, vec2(1e-3)) * 1.6)), 0.)); vec2 hid = floor(ruv / sc) * sc; float fl = h21(vec2(rid.y, seed)); float p = (home > .5 || st > 6.5) ? litP : litP * mix(.12, 1.7, fl * fl); p *= st > 6.5 && st < 7.5 ? mix(.55, 1., uLit) : uLit;
    float hh = h21(hid + seed * 3.1), on = smoothstep(p + .02, p - .02, hh), h2 = h21(hid * 1.3 + seed + 40.), h3 = h21(hid * 2.1 + seed + 17.);
    vec3 warm = home > .5 ? mix(vec3(1.,.56,.26), vec3(1.,.8,.56), h2) : mix(vec3(1.,.82,.6), vec3(.86,.95,1.), h2 * h2 * .9 + fract(seed * .71) * .3); if (home > .5 && h3 > .93) warm = vec3(.45,.6,1.); 
    float glow = 0., bl = 0.; vec3 rc = vec3(.34,.33,.31); if (near > .01) rc = mix(rc, room(q, rd, rid, seed, home, glow), near);
    float blind = home > .5 ? step(.55, h3) * (h3 - .5) * 1.7 : step(.72, h3) * (h3 - .7) * 2.2; float bv = (f.y - o.z) / (o.w - o.z); if (st < 6.5) { bl = smoothstep(1. - blind - .01, 1. - blind + .01, bv); if (home > .5) bl = max(bl, step(.7, h2) * step(abs(abs(q.x - .5) - .42), .1 + .1 * h3)); }
    vec3 fab = mix(vec3(.62,.6,.55), vec3(.5,.47,.42), h2) * (.9 + .1 * sin(m.y * 60.) * near); rc = mix(rc, fab, bl);
    vec3 amb = textureLod(uSky, skyUv(normalize(N + vec3(0., .5, 0.))), 0.).rgb; float level = (.55 + 1.5 * h3 * h3) * mix(1., 1.35, home);
    float bk = st < 1.5 || st > 4.5 && st < 5.5 ? .45 : 1.; vec3 inC = rc * amb * mix(.16, .4 * bk, bl) + rc * uSunColor * max(dot(N, uSunDir), 0.) * mix(.02, .1 * bk, bl) + (rc * warm * level * mix(1., .75, bl) + warm * glow * 4. * (1. - bl)) * on * (st > 6.5 && st < 7.5 ? mix(.4, .62, uNight) : mix(.13, .3, uNight));
    if (st > 10.5) { inC = mix(vec3(.1), vec3(.06), step(.5, f.x)) * (amb * .3 + vec3(.9,.95,1.) * uNight * .16 + .03); float car = step(f.y, .52) * step(.14, f.x) * step(f.x, .86) * step(.3, h21(id + seed)); inC = mix(inC, h21(id * 3. + seed) * amb * .3 * vec3(.8,.85,1.), car); }
    // frames and mullions
    float fw = fr / cs.x, fh = fr / cs.y, fm = 1. - bx(o.x + fw, o.y - fw, f.x, w.x) * bx(o.z + fh, o.w - fh, f.y, w.y); if (o.x < .001) fm = max(1. - bx(fw * .5, 1. - fw * .5, f.x, w.x), 1. - bx(o.z + fh, 1.01, f.y, w.y)); if (st > 1.5 && st < 4.5 || st > 8.5 && st < 9.5) { fm = max(fm, bx(.5 - fw * .5, .5 + fw * .5, f.x, w.x)); if (st < 3.5) fm = max(fm, bx(o.w - (o.w - o.z) * .4, o.w - (o.w - o.z) * .4 + fh, f.y, w.y)); } if (st > 5.5 && st < 6.5) fm = max(fm, max(bx(.38, .38 + fw, f.x, w.x), bx(.66, .66 + fw, f.x, w.x))); if (st > 6.5 && st < 7.5) fm = max(fm, max(bx(.33, .33 + fw, f.x, w.x), bx(.52, .52 + fh, f.y, w.y)));
    fm = st > 10.5 ? 0. : mix(fm, min(fm, .2), smoothstep(.3, 1.2, lod));
    vec2 pr = h22(id + seed) - .5; float gk = 1. - smoothstep(.6, 2.5, lod); vec3 nn = (T * (pr.x * .012 + (f.x - .5) * .012 * sin(id.x * 3. + id.y)) + vec3(0., 1., 0.) * (pr.y * .012 + (f.y - .6) * .014)) * gk;
    gA = mix(gA, vec3(.015), in0); gF0 = mix(vec3(.05), tint, f0 * 1.15) ; gG = in0 * (1. - fm) * inside; gR = mix(gR, .045 + .06 * smoothstep(.5, 3., lod), gG); gM *= 1. - in0; gNw = mix(gNw, nn, gG); gE += inC * gG * (1. - gF0) * step(.0, st);
    gA = mix(gA, reveal, in0 * (1. - inside)); vec3 frc = st < 1.5 || st > 4.5 && st < 5.5 ? vec3(.12,.125,.13) : st > 2.5 && st < 3.5 || st > 8.5 ? vec3(.55,.54,.5) : vec3(.09,.09,.095); gA = mix(gA, frc, in0 * fm * inside); if (st < 1.5) { gR = mix(gR, .35, in0 * fm); }
  }
  if (spand > .5) { float s = bx(0., o.z, f.y, w.y); vec3 sc = st < .5 ? tint * .35 : pc * .6; gA = mix(gA, sc * .5, s); gF0 = mix(gF0, tint * .75, s); gG = max(gG, s * (st < .5 ? .85 : .25)); gR = mix(gR, st < .5 ? .1 : .4, s); gE *= 1. - s; float ln = bx(o.z - .02, o.z + .008, f.y, w.y); gA = mix(gA, vec3(.2), ln * .6); }
  if (piers > 0.) { float pk = 1. - bx(piers * .5, 1. - piers * .5, f.x, w.x); gA = mix(gA, pc * (.8 + .2 * big), pk); gG *= 1. - pk; gE *= 1. - pk; gR = mix(gR, .42, pk); gM = pk * .3; }
  if (st > 6.5 && st < 7.5) { // shop signs
    float sg = bx(.8, .93, f.y, w.y) * bx(.1, .9, f.x, w.x), hs = h21(vec2(id.x, seed)); vec3 sc = .5 + .5 * cos(6.283 * (hs + vec3(0., .33, .67))); sc = mix(sc, vec3(1.,.9,.75), .45); float tx = step(.35, vnoise(vec2(m.x * 5., hs * 9.))) * step(.22, abs(f.x - .5) < .3 ? 1. : 0.) * bx(.835, .895, f.y, w.y); gA = mix(gA, sc * .16 + .02, sg); gE += (sc * .3 + tx * near * vec3(1.6,1.5,1.3)) * sg * (.12 + uNight * .75) * step(.25, hs); }
  if (st > 7.5 && st < 8.5) { float d = step(h21(vec2(id.x, seed + 3.)), .22) * bx(.1, .9, f.x, w.x) * step(m.y, 4.6); gA = mix(gA, vec3(.2,.22,.23) * (.8 + .3 * step(.5, fract(m.y * 3.))), d); }
  if (st > 8.5 && st < 9.5) { float d = step(h21(vec2(id.x, seed + 5.)), .3) * bx(.36, .64, f.x, w.x) * step(m.y, 2.15); float dh = h21(vec2(seed, id.x)); vec3 dc = dh < .25 ? vec3(.02,.045,.08) : dh < .5 ? vec3(.03,.07,.045) : dh < .72 ? vec3(.17,.035,.025) : vec3(.42,.4,.36); gA = mix(gA, max(dc, .03), d); gG *= 1. - d; gE *= 1. - d; }
  gE += gA * street(vW) * .55; gWetK = 0.;
}
void roofing(){
  float st = vA.x, seed = vA.z; vec2 m = vF; float wm = max(fwidth(m.x), fwidth(m.y)), nk = 1. - smoothstep(.15, .8, wm); vec3 c = vC; float b = fbm(m * .09 + seed), fi = nk > 0. ? vnoise(m * 14.) : .5; gR = .9;
  if (st < 20.5) { c *= .72 + .5 * b; c *= .9 + .2 * fi; vec2 g = m / vec2(1.6, 9.), gw = fwidth(g), q = fract(g); c *= 1. - .25 * (1. - bx(.02, .98, q.x, gw.x)) * (1. - smoothstep(.3, 1., gw.x)); c = mix(c, c * .55, smoothstep(.55, .75, fbm(m * .21 + seed * 2.)) * .5); gWetK = 1.; }
  else if (st < 21.5) { c = mix(vec3(dot(c, vec3(.35,.5,.15))), c, .75); vec2 g = m / vec2(.32, .36); g.x += .5 * mod(floor(g.y), 2.); float k = 1. - smoothstep(.3, .9, fwidth(g.y)); c *= mix(1., (.72 + .5 * h21(floor(g))) * (.7 + .3 * smoothstep(0., .25, fract(g.y))), k); c *= .8 + .4 * b; c = mix(c, vec3(.13,.16,.08), smoothstep(.6, .8, b) * .3); gR = .75; gWetK = .3; }
  else if (st < 22.5) { float r = length(m) / vB.x; c = mix(vec3(.052,.056,.06), vec3(.075), b) ; float aw = fwidth(r); float ring = bx(.8, .88, r, aw) ; vec2 q = abs(m) / vB.x; vec2 qw = fwidth(q); float H = bx(.2, .31, q.x, qw.x) * bx(-1., .42, q.y, qw.y) + bx(-1., .24, q.x, qw.x) * bx(-1., .055, q.y, qw.y); c = mix(c, vec3(.75,.73,.68), ring); c = mix(c, vec3(.8,.66,.12), min(H, 1.)); c *= .85 + .2 * fi; float a = atan(m.y, m.x) * 16. / 6.2831853; float l = smoothstep(max(.035, aw * 1.5), .012, length(vec2((fract(a) - .5) * 6.2831853 / 16. * r, r - .94))); gE += mix(vec3(.2,1.,.45), vec3(1.,.85,.4), step(.5, fract(a * .5))) * l * (.3 + uNight * 7.); gR = .7; gWetK = 1.; }
  else if (st < 23.5) { float p = smoothstep(.47, .5, fbm(m * .13 + seed)); vec3 gr = mix(vec3(.07,.11,.03), vec3(.13,.16,.05), b) * (.7 + .6 * fi); vec2 g = fract(m / .14); c = mix(vec3(.24,.17,.11) * (.8 + .3 * h11(floor(m.x / .14))), gr, p); gR = .95; gWetK = .5; }
  else { float g = m.x / .5; float k = 1. - smoothstep(.3, 1., fwidth(g)); float rr = bx(.46, .54, fract(g), fwidth(g)); c *= mix(1., 1. - .35 * rr, k); c *= .85 + .3 * b; gR = .5; gM = .4; gWetK = .3; }
  gA = c; }
`;
export const facadeMat = cityMat(new THREE.MeshStandardMaterial({ envMapIntensity: 1 }), {
  key: 'cityFacade', gloss: 'gG',
  vHead: 'attribute vec4 aCol, aA, aB; attribute vec2 aUv; varying vec2 vF; flat varying vec4 vA, vB; varying vec3 vC;', vEnd: 'vF = aUv; vA = aA; vB = aB; vC = pow(aCol.rgb, vec3(2.2));',
  fHead: FACADE,
  color: `{ vec3 N = normalize(vWN), V = normalize(vW - cameraPosition); if (vA.x > 19.5) roofing(); else { vec3 T = normalize(cross(vec3(0., 1., 0.), N)); facade(N, T, V); }
    if (gWetK > 0. && uWet > .01) { float pd = puddle(vW.xz) * step(.9, N.y) * step(.6, gWetK); gA *= mix(1., .55, uWet * gWetK); gR = mix(gR, mix(gR * .5, .05, pd), uWet * gWetK); gNw += vec3(ripple(vW.xz), 0.).xzy * .16 * pd; }
    diffuseColor.rgb = gA; }`,
  surface: 'roughnessFactor = gR; metalnessFactor = gM;',
  normal: 'normal = normalize(normal + mat3(viewMatrix) * gNw);',
  emissive: 'totalEmissiveRadiance += gE;',
});

// ---------------------------------------------------------------- kit: every merged or instanced hard-surface object
/** Flags in aA.w: 1 takes the instance paint, 2 emits at night only, 3 emits always, 4 slow red beacon, 5 head light, 6 tail light, 7 hedge, 8 glass, 9 boarded fence, 10-12 signal lenses, 13 walk sign, 15/16 indicators, 17 clear glass, person: 20 skin, 21 top, 22 legs, 23 hair, 24 shirt, 25 shoes, 26 bag. */
const KIT_V = `attribute vec4 aCol, aA; varying vec3 vC; flat varying vec4 vA;`;
export const kitMat = (key: string, o: Partial<CityOpts> & { inst?: string } = {}) => cityMat(new THREE.MeshStandardMaterial(), {
  key: 'cityKit' + key, gloss: o.gloss ?? 'step(7.5, vA.w) * step(vA.w, 8.5)', defines: o.defines, vertex: o.vertex,
  vHead: `${KIT_V}\n${o.vHead ?? ''}`, vEnd: `vC = pow(aCol.rgb, vec3(2.2)); vA = aA; ${o.vEnd ?? ''}`, uniforms: o.uniforms,
  fHead: `varying vec3 vC; flat varying vec4 vA; vec3 gF0 = vec3(.04); float gG = 0.; vec3 gK = vec3(0.);\n${o.fHead ?? ''}`,
  color: `{ float fl = floor(vA.w + .5); vec3 c = vC; float n = fbm(vW.xz * .7 + vW.y * .9); ${o.color ?? ''} if (fl < 1.5 || fl > 8.5) c *= .86 + .26 * n; if (fl == 9.) { float u = (vW.x + vW.z) / .15, k = 1. - smoothstep(.25, .9, fwidth(u)), f = fract(u); c *= mix(.92, (.35 + .65 * smoothstep(.0, .1, f) * smoothstep(1., .9, f)) * (.75 + .5 * h11(floor(u))), k) * (.8 + .3 * vnoise(vec2(u * 3., vW.y * .7))); } if (fl == 7.) c *= .45 + 1.1 * vnoise((vW.xz + vW.y * 1.3) * 11.) * vnoise((vW.zy + vW.x) * 9. + 4.) * 2.; diffuseColor.rgb = c;
    float e = vA.z / 255. * 16.; vec3 ec = vC; if (fl == 2.) e *= uNight; else if (fl == 4.) e *= smoothstep(.55, .95, sin(uTime * 2.6 + vW.x * .13)) * (.25 + .75 * uNight); else if (fl == 0. || fl == 1. || fl > 7.5) e = 0.; ${o.emissive ?? ''}
    gK = ec * e + c * street(vW) * .5; if (fl == 8.) { gG = 1.; gF0 = vec3(.09); } }`,
  surface: 'roughnessFactor = vA.x / 255.; metalnessFactor = vA.y / 255.; { float up = smoothstep(.5, .95, normalize(vWN).y) * uWet; roughnessFactor = mix(roughnessFactor, .12, up * .7); diffuseColor.rgb *= 1. - .35 * up; }',
  emissive: 'totalEmissiveRadiance += gK;',
});

// ---------------------------------------------------------------- ground
const GROUND = /* glsl */ `
varying vec2 vF; flat varying vec4 vG;
vec3 gA = vec3(.3), gE = vec3(0.); float gR = .9, gW = 1., gP = 0.; vec2 gN = vec2(0.);
float bx(float a, float b, float x, float w){ return clamp((min(x + w * .5, b) - max(x - w * .5, a)) / w, 0., 1.); }
float dashes(float x, float per, float on, float w){ float f = fract(x / per) * per; return mix(bx(0., on, f, w), on / per, smoothstep(per * .3, per, w)); }
float lamp(float al, float la){ float d2 = al * al + la * la; return pow(58. / (58. + d2), 1.6); } // pool under a lamp: along, lateral distance
float lampRow(float s, float la, float ph){ float x = mod(s - ph + 15., 30.) - 15.; return lamp(x, la) + lamp(30. - abs(x), la); }
vec3 asphalt(vec2 p, float wm){ float a = fbm(p * .045), b = fbm(p * .31 + 9.), f = 1. - smoothstep(.02, .12, wm); float g = f > 0. ? h21(floor(p * 90.)) : .5; vec3 c = mix(vec3(.036,.037,.039), vec3(.075,.073,.07), a * .8 + b * .35); c *= .86 + .28 * mix(.5, g, f); 
  float pt = step(.82, h21(floor(p / vec2(7., 5.) + a * .6))); c = mix(c, vec3(.03,.031,.033), pt * .55); vec2 q = p * .42 + vec2(fbm(p * .5), fbm(p * .5 + 40.)) * 1.3; float cr = abs(vnoise(q) - .5); float k = 1. - smoothstep(.03, .3, wm); c *= 1. - .3 * smoothstep(.007, .001, cr) * smoothstep(.5, .62, b) * k; return c; }
vec3 grass(vec2 p, float wm){ float a = fbm(p * .035), b = fbm(p * .6), f = 1. - smoothstep(.03, .25, wm); float g = f > 0. ? vnoise(p * vec2(31., 27.)) * .6 + vnoise(p * 71.) * .4 : .5; vec3 c = mix(vec3(.042,.075,.018), vec3(.085,.115,.032), a * 1.2); c = mix(c, vec3(.13,.115,.05), smoothstep(.55, .75, b) * .4); return c * mix(1., .45 + 1.1 * g, f) * (.85 + .3 * b); }
vec3 slabs(vec2 p, vec2 s, vec3 c, float wm){ vec2 g = p / s; vec2 q = fract(g), gw = max(fwidth(g), 1e-4); float k = 1. - smoothstep(.15, .7, max(gw.x, gw.y)); float j = 1. - bx(.012, .988, q.x, gw.x) * bx(.012, .988, q.y, gw.y); c *= mix(1., .88 + .24 * h21(floor(g)), k); c *= 1. - .45 * j * k; float d = fbm(p * .23); return c * (.8 + .4 * d); }
/** Tiny moving cars drawn by the road itself beyond the radius of the real traffic. */
void farCars(float s, float v, float hw, float art, float len, float seed){ float dE = distance(vW.xz, uEye.xz), k = smoothstep(uFar.z * .86, uFar.z * 1.1, dE); if (k <= 0.) return; float sd = v > 0. ? 1. : -1., av = abs(v); float ln = art > .5 ? (av < 4.7 ? 0. : 1.) : 0., lc = art > .5 ? 2.95 + ln * 3.5 : 1.75; if (av > lc + 1.75) { // parked rows
    float c = floor(s / 6.2); vec2 q = vec2(fract(s / 6.2) * 6.2 - 3.1, av - (hw - 1.15)); float m = step(abs(q.x), 2.1) * step(abs(q.y), .85) * step(.42, h21(vec2(c, seed * 91. + sd))) * step(6., s) * step(s, len - 6.) * step(art, .5); vec3 cc = mix(vec3(h11(c * 3.1)), .5 + .5 * cos(6.28 * (h11(c + 9.) + vec3(0., .33, .67))), .25) * .5 + .02; gA = mix(gA, cc, m * k); gR = mix(gR, .35, m * k); return; }
  float sp = (art > .5 ? 12.5 : 8.) + ln * 2., x = s * sd - uTime * sp + ln * 17. + seed * 300.; float gap = art > .5 ? 26. : 58., c = floor(x / gap), hh = h21(vec2(c, ln + sd * 7. + seed * 53.)); if (hh > .72) return; float o = (hh * 1.1 + .1) * gap * .6, y = fract(x / gap) * gap - o - 4.; float w = fwidth(s) + fwidth(v);
  float m = bx(-2.3, 2.3, y, w) * bx(-.95, .95, av - lc, w); vec3 cc = mix(vec3(h11(c * 7.7 + ln)), .5 + .5 * cos(6.28 * (h11(c * 1.3) + vec3(0., .33, .67))), .25) * .55 + .02; gA = mix(gA, cc, m * k); gR = mix(gR, .3, m * k);
  float hd = exp(-pow((y - 4.2) / 3., 2.)) * bx(-1.1, 1.1, av - lc, w), tl = bx(-2.9, -1.7, y, w) * bx(-.95, .95, av - lc, w); gE += (vec3(1., .93, .8) * hd * .9 + vec3(1., .04, .015) * tl * 2.2) * k * uNight * smoothstep(0., .2, uNight); }
void ground(){
  float t = vG.x; vec2 m = vF, P = vW.xz; float wm = max(fwidth(P.x), fwidth(P.y)); float nt = uNight; float L = 0.;
  if (t < 1.5 || t > 13.5 && t < 14.5 || t > 16.5) { // carriageway: m.x along, m.y across
    float art = t > .5 ? 1. : 0., hw = art > .5 ? 11. : 6., len = vG.y, ns = floor(mod(vG.w, 2.)), cr = floor(vG.w / 2.), av = abs(m.y), wx = fwidth(m.x), wy = fwidth(m.y), sd = vG.z; vec3 c = asphalt(P, wm);
    float ln = art > .5 ? min(abs(av - 2.95), abs(av - 6.45)) : abs(av - 1.75); c *= 1. - .22 * exp(-pow((ln - .85) / .35, 2.)) + .1 * exp(-ln * ln * 3.) * .0; c = mix(c, vec3(.028), exp(-ln * ln * 9.) * .3 * fbm(P * .4));
    float pa = 0.; float e0 = m.x, e1 = len - m.x; float inn = smoothstep(6., 6.5, min(mod(cr, 2.) > .5 ? e0 : 99., cr > 1.5 ? e1 : 99.));
    if (art > .5) { pa += (bx(.92, 1.06, av, wy) + dashes(m.x, 9., 3., wx) * bx(4.63, 4.77, av, wy)) * inn + bx(8.16, 8.28, av, wy) * inn; float hx = step(av, .9) * inn; pa += hx * dashes(m.x + m.y * 1.2, 3., .5, wx) * .6; }
    else pa += dashes(m.x, 7., 3., wx) * bx(-.06, .06, m.y, wy) * inn + bx(3.52, 3.6, av, wy) * inn * dashes(m.x, 6.2, .5, wx);
    for (int i = 0; i < 2; i++) { float e = i == 0 ? e0 : e1; bool on = i == 0 ? mod(cr, 2.) > .5 : cr > 1.5; if (!on) continue; float side = i == 0 ? -m.y : m.y; pa += bx(1.1, 4.1, e, wx) * dashes(m.y + hw, 1., .52, wy) * step(av, hw - .4); pa += bx(5.1, 5.55, e, wx) * step(.12, side) * step(side, hw - 2.6);
      if (art > .5 && side > .9 && side < 8.) { vec2 q = vec2(side < 4.7 ? side - 2.95 : side - 6.45, e - 11.); float ar = bx(-.08, .08, q.x, wy) * bx(-1.6, 1.4, q.y, wx) + step(abs(q.x), (q.y + 2.3) * .5) * bx(-2.3, -1.4, q.y, wx); pa += ar; } }
    float wear = smoothstep(.25, .6, fbm(P * .9) + .22); c = mix(c, vec3(.52,.51,.47), min(pa, 1.) * wear * .85); if (art > .5) { float bl = bx(8.4, 10.4, av, wy); c = mix(c, vec3(.05,.075,.06), bl * .5 * step(.4, fract(sd * 7.))); }
    vec2 mh = vec2(m.x - (floor(m.x / 37.) + .3 + .4 * h11(floor(m.x / 37.) + sd * 40.)) * 37., m.y - (h11(floor(m.x / 37.) * 3. + sd) - .5) * hw); float r = length(mh); if (r < .5) { float k = 1. - smoothstep(.01, .08, wm); c = mix(c, vec3(.05,.047,.045) * (1. + .8 * k * step(.5, fract(mh.x * 9.)) * step(.5, fract(mh.y * 9.))), smoothstep(.36, .34, r)); c *= 1. - .5 * smoothstep(.04, .0, abs(r - .38)); }
    c *= 1. - .35 * smoothstep(hw - .7, hw, av); gA = c; gR = .86 - .1 * exp(-ln * ln * 4.);
    if (t < 1.5 || t > 13.5 && t < 14.5) { float s = ns > .5 ? P.y : P.x, sg = ns > .5 ? -m.y : m.y; L = lampRow(s, hw + .9 - sg, 0.) + lampRow(s, hw + .9 + sg, 15.); }
    if (t < 16.5) farCars(m.x, m.y, hw, art, len, sd); else { L = .9 + .5 * sin(m.x * .3); }
  } else if (t < 2.5) { vec3 c = asphalt(P, wm); vec2 q = m; c *= 1. - .2 * exp(-pow(abs(length(q) - 5.) - .8, 2.) * 3.) * fbm(P * .3); gA = c; gR = .84; L = .55 * (lamp(vG.y - abs(q.x) + 8., vG.z - abs(q.y) + 1.) + .35); }
  else if (t < 4.5 || t > 4.5 && t < 6.5 || t > 11.5 && t < 13.5) { // blocks: m = metres from the block centre, vG.yz = half size
    vec2 h = vG.yz, e = h - abs(m); float d = min(e.x, e.y), sw = t > 3.5 && t < 4.5 ? 3.4 : 4.6; vec3 pav = slabs(P, vec2(.9, .6), vec3(.235,.226,.21), wm); vec3 c = pav, kb = vec3(.33,.325,.31) * (.85 + .3 * vnoise(P * 3.)); float in_ = smoothstep(sw - .02, sw + .02, d);
    if (t < 3.5) { vec3 a = slabs(P, vec2(1.8, .9), mix(vec3(.21,.2,.19), vec3(.27,.255,.23), step(.5, vG.w)), wm); float bd = bx(0., .5, mod(m.x, 9.), fwidth(m.x)) + bx(0., .5, mod(m.y, 9.), fwidth(m.y)); a = mix(a, vec3(.1,.1,.105), min(bd, 1.) * .7); c = mix(pav, a, in_); }
    else if (t < 4.5) { vec3 g = grass(P, wm); float fence = 0.; c = mix(pav, g, in_); }
    else if (t < 5.5) { vec3 g = grass(P, wm); vec2 q = m / h; float r = length(q * vec2(1., 1.)); float wv = .06 * sin(atan(q.y, q.x) * 5. + vG.w * 9.); float pd = min(abs(r - .66 - wv) * min(h.x, h.y), min(abs(q.x - .12 * sin(q.y * 4.)) * h.x, abs(q.y - .16 * sin(q.x * 3.)) * h.y)); float pk = smoothstep(1.75, 1.55, pd); vec3 gv = vec3(.3,.25,.18) * (.8 + .4 * fbm(P * 1.7)); g *= .9 + .13 * sign(sin((m.x + m.y) * .5)) * (1. - smoothstep(.4, 2., wm)); c = mix(pav, mix(g, gv, pk), in_); L += in_ * pk * .5; gR = .95; }
    else if (t < 6.5) { vec3 a = asphalt(P, wm); float bay = bx(0., .1, mod(m.x, 2.6), fwidth(m.x)) * step(abs(mod(m.y, 16.) - 8.), 4.8); c = mix(pav, mix(a, vec3(.45), bay * .8), in_); }
    else if (t < 12.5) { vec3 a = mix(vec3(.2,.15,.1), vec3(.13,.1,.07), fbm(P * .16)) * (.7 + .5 * fbm(P * 1.9)); float tr = smoothstep(.3, .1, abs(abs(m.x + 6. * sin(m.y * .06)) - 1.1)); c = mix(pav, a * (1. - .35 * tr), in_); gP = .4; }
    else { // Kestrel Point: radial stone around the launch shaft
      vec2 q = P - vec2(0., -44.); float r = length(q), a = atan(q.x, -q.y); float ring = floor(r / 3.); float n = floor(6.2831 * (ring + .5) * 3. / 2.4); vec2 g = vec2(a / 6.2831853 * n, r / 3.); vec2 gw = vec2(wm / 2.4, wm / 3.); vec2 f = fract(g); float j = 1. - bx(.012, .988, f.x, gw.x) * bx(.01, .99, f.y, gw.y), k = 1. - smoothstep(.15, .7, gw.x); vec3 a1 = mix(vec3(.25,.24,.22), vec3(.31,.295,.265), h21(vec2(floor(g.x), ring))); a1 = mix(a1, vec3(.095,.1,.105), step(3.5, mod(ring, 5.)) * .85); float sp = abs(mod(a + .3927, .7854) - .3927) * r; a1 = mix(a1, vec3(.36,.2,.11), bx(-.2, .2, sp, wm) * step(9., r) * step(r, 60.)); a1 *= 1. - .45 * j * k; a1 *= .84 + .3 * fbm(P * .3); c = a1; gR = .55; float li = smoothstep(.12, .05, abs(r - 10.5)) * step(.5, fract(a * 12.)); gE += vec3(1.,.72,.42) * li * (.1 + 2.6 * nt); }
    c = mix(kb, c, smoothstep(.27, .3, d)); gA = c; if (gR > .89) gR = .82;
    L += lampRow(P.y, m.x + h.x - .9, 0.) + lampRow(P.y, h.x - m.x - .9, 15.) + lampRow(P.x, m.y + h.y - .9, 0.) + lampRow(P.x, h.y - m.y - .9, 15.); }
  else if (t < 7.5) { // open country
    vec2 g = P / vec2(210., 150.) + vec2(.3 * fbm(P * .002)); float h = h21(floor(g)); vec2 q = abs(fract(g) - .5); vec3 a = mix(vec3(.075,.1,.03), vec3(.19,.16,.065), h); a = mix(a, vec3(.12,.085,.05), step(.75, h)); a *= .85 + .3 * sin((h > .5 ? P.x : P.y) * 1.3) * (1. - smoothstep(.8, 3., wm)) * .5 + .15 * fbm(P * .03); a = mix(a, vec3(.03,.05,.014), smoothstep(.475, .488, max(q.x, q.y))); gA = a * (.75 + .5 * fbm(P * .05)); if (vG.w > .5) gA = grass(P, wm) * (.92 + .1 * sign(sin(P.y * .35)) * (1. - smoothstep(1., 5., wm))) * vec3(1.15, 1.02, 1.05); gR = .95; }
  else if (t < 9.5) { // runway, taxiways, apron
    vec3 c = mix(vec3(.16,.158,.15), vec3(.2,.195,.185), fbm(P * .05)); if (t < 8.5) c = asphalt(P, wm) * 1.25; else c = slabs(P, vec2(6.), c, wm); float len = vG.y, hw = vG.z, wx = fwidth(m.x), wy = fwidth(m.y), av = abs(m.y), e = min(m.x, len - m.x); float pa = 0.; vec3 pc = vec3(.62);
    if (t < 8.5) { pa += dashes(m.x, 60., 36., wx) * bx(-.45, .45, m.y, wy) * step(190., e) + bx(hw - 1.4, hw - .5, av, wy); pa += bx(8., 40., e, wx) * dashes(m.y + hw, 3.6, 1.8, wy) * step(av, hw - 3.) * step(1.8, av); pa += bx(300., 345., e, wx) * bx(6., 12., av, wy); pa += (bx(150., 172., e, wx) + bx(450., 472., e, wx)) * dashes(av - 6., 3., 1.8, wy) * step(6., av) * step(av, 14.);
      vec2 q = vec2(m.x < len * .5 ? m.y : -m.y, e - 70.); pa += bx(0., 14., q.y, wx) * (bx(3., 4.6, abs(q.x), wy) + bx(-4.6, 4.6, q.x, wy) * (bx(0., 1.8, q.y, wx) + bx(6., 7.8, q.y, wx))); c *= 1. - .5 * exp(-pow((e - 380.) / 170., 2.)) * exp(-pow((av - 4.) / 4., 2.)); }
    else { pc = vec3(.6,.42,.05); pa += bx(-.12, .12, m.y, wy) * step(.5, vG.w); }
    gA = mix(c, pc, min(pa, 1.) * .8); gR = .85; float s = mod(m.x, 30.) - 15.; float el = smoothstep(.5, .15, length(vec2(s, av - hw + .3))); gE += (t < 8.5 ? vec3(1.,.93,.75) : vec3(.1,.3,1.)) * el * (.2 + 8. * nt) * step(.5, vG.w + step(t, 8.5)); if (t < 8.5) { float cl = smoothstep(.4, .1, length(vec2(mod(m.x, 15.) - 7.5, m.y))); gE += vec3(1.,.95,.85) * cl * (.2 + 7. * nt); float th = smoothstep(.5, .15, length(vec2(e - 6., mod(m.y, 3.) - 1.5))); gE += (m.x < len * .5 ? vec3(.1,1.,.3) : vec3(1.,.1,.05)) * th * (.3 + 8. * nt); }
    if (t > 8.5 && vG.w < .5) L = .55; }
  else if (t < 10.5) { // river banks: m.x = distance to the quay edge
    float d = m.x; vec3 g = grass(P, wm), p = slabs(P, vec2(1.2, .8), vec3(.26,.235,.2), wm), c = mix(p, g, smoothstep(9., 9.1, d)); float pth = smoothstep(1.6, 1.4, min(abs(d - 19. - 4. * sin(P.x * .03)), min(abs(d - 64. - 14. * sin(P.x * .011)), max(abs(mod(P.x + d * .6, 120.) - 60.) * .86, 19. - d)))); g = mix(g, g * vec3(1.5, 1.22, .9), smoothstep(.5, .62, fbm(P * .021)) * .6); c = mix(c, vec3(.3,.25,.18) * (.8 + .4 * fbm(P)), pth); c = mix(c, vec3(.36,.35,.33), smoothstep(.62, .58, d)); gA = c; gR = .85; L = lampRow(P.x, d - 8., 7.) * smoothstep(40., 10., d); }
  else if (t < 11.5) { gA = vec3(.3,.295,.28) * (.75 + .4 * vnoise(vW.xz * 2.3)); }
  else if (t < 15.5) { vec2 q = vec2(vW.x + vW.z, vW.y); vec3 c = slabs(q, vec2(1.6, .7), vec3(.24,.225,.2), wm); c *= mix(.35, 1., smoothstep(-4., -2.2, vW.y)); c = mix(c, vec3(.05,.07,.03), smoothstep(-2.6, -3.6, vW.y) * .7); gA = c; gR = .7; }
  else { gA = slabs(P, vec2(1.2, .6), vec3(.2,.19,.18), wm); gR = .85; }
  gE += gA * vec3(1., .69, .38) * min(L, 1.6) * nt * .42 + gA * street(vW) * .4;
}`;
export const groundMat = cityMat(new THREE.MeshStandardMaterial(), {
  key: 'cityGround', vHead: 'attribute vec2 aUv; attribute vec4 aG; varying vec2 vF; flat varying vec4 vG;', vEnd: 'vF = aUv; vG = aG;', fHead: GROUND,
  color: `ground(); if (uWet > .01) { float up = step(.9, normalize(vWN).y) * step(vG.x, 16.5); float soft = (vG.x > 3.5 && vG.x < 5.5 || vG.x > 6.5 && vG.x < 7.5) ? .35 : 1.; gP = puddle(vW.xz) * up * soft; gA *= mix(1., mix(.62, .4, gP), uWet * up); gR = mix(gR, mix(mix(.55, .26, soft), .035, gP), uWet * up); gN = ripple(vW.xz) * .12 * (.25 + gP) * up; } diffuseColor.rgb = gA;`,
  surface: 'roughnessFactor = gR; metalnessFactor = 0.;', normal: 'normal = normalize(normal + mat3(viewMatrix) * vec3(gN.x, 0., gN.y));', emissive: 'totalEmissiveRadiance += gE;',
  ssr: 'uWet < .01 ? 0. : uWet * mix(.42, 1., gP) * (.06 + .94 * pow(1. - abs(dot(normal, normalize(vViewPosition))), 4.)) * step(.9, vWN.y)',
});

// ---------------------------------------------------------------- water
export const waterMat = cityMat(new THREE.MeshStandardMaterial({ color: 0x0a1a1c, roughness: 0.06 }), {
  key: 'cityWater', gloss: '1.', soft: '.22', fHead: `vec2 gN = vec2(0.); float gT = 0.;
  vec2 wave(vec2 p, float s){ vec2 e = vec2(.35, 0.); float a = fbm(p + uTime * vec2(.11, .05) * s), b = fbm(p + e.xy + uTime * vec2(.11, .05) * s), c = fbm(p + e.yx + uTime * vec2(.11, .05) * s); return vec2(a - b, a - c) / .35; }`,
  color: `{ vec2 p = vW.xz; float d = distance(vW, cameraPosition), k = exp(-d / 900.); gN = wave(p * .16, 3.) * .16 + wave(vec2(p.x * .5 + p.y * .1, p.y * .62), 5.) * .11 * exp(-d / 160.) + wave(p * vec2(1.1, 1.5), 9.) * .05 * exp(-d / 45.) + wave(p * .028, 1.) * .1; gN *= mix(.35, 1., k); gN += ripple(p * .8) * .22 * exp(-d / 60.); float tb = fbm(p * .012); diffuseColor.rgb = mix(vec3(.028,.062,.062), vec3(.055,.088,.07), tb); }`,
  surface: 'roughnessFactor = .05 + .1 * (1. - exp(-distance(vW, cameraPosition) / 1500.));', normal: 'normal = normalize(mat3(viewMatrix) * normalize(vec3(gN.x, 1., gN.y)));',
  ssr: '.92 * (.03 + .97 * pow(1. - abs(dot(normal, normalize(vViewPosition))), 4.))',
});

// ---------------------------------------------------------------- hills, countryside, mountains
export const terrainMat = cityMat(new THREE.MeshStandardMaterial({ roughness: 0.95 }), {
  key: 'cityTerrain', fHead: 'float gRg = .95; vec3 gB = vec3(0.);',
  color: `{ vec3 N = normalize(vWN), P = vW; float wm = max(fwidth(P.x), fwidth(P.z)), sl = N.y, n = fbm(P.xz * .004), n2 = fbm(P.xz * .021 + P.y * .01), n3 = fbm(P.xz * .13 + P.y * .05); 
    float r = max(abs(P.x), abs(P.z)); vec2 g = P.xz / vec2(230., 170.) + .5 * vec2(fbm(P.xz * .0016), fbm(P.zx * .0016)); float h = h21(floor(g)); vec2 q = abs(fract(g) - .5); vec3 fld = mix(vec3(.07,.095,.03), vec3(.18,.155,.065), h); fld = mix(fld, vec3(.11,.08,.05), step(.78, h)); fld = mix(fld, vec3(.028,.045,.014), smoothstep(.47, .49, max(q.x, q.y)));
    vec3 wood = mix(vec3(.018,.034,.011), vec3(.045,.062,.02), n3) * (.7 + .6 * n2), rock = mix(vec3(.13,.12,.11), vec3(.24,.225,.205), n3) * (.7 + .6 * n2), snow = vec3(.78,.81,.86), moor = mix(vec3(.09,.095,.04), vec3(.15,.125,.065), n2);
    vec3 c = r > 4000. ? mix(fld, wood, smoothstep(.46, .56, n + .12 * smoothstep(5200., 7600., length(P.xz)))) : mix(moor * .75, wood * 1.2, smoothstep(.4, .6, n2)); c = mix(c, moor, smoothstep(420., 800., P.y + 300. * (n2 - .5))); c = mix(c, rock, smoothstep(.86, .7, sl + .12 * (n3 - .5)) * smoothstep(20., 160., P.y)); float sn = smoothstep(1050., 1420., P.y + 520. * (n2 - .5) + 260. * (n3 - .5)) * smoothstep(.52, .74, sl + .1 * n3); c = mix(c, snow, sn); gRg = mix(.95, .6, sn);
    gB = (vec3(n2, n3, fbm(P.zx * .13)) - .47) * mix(.5, .9, smoothstep(300., 900., P.y)); { float nr = 1. - smoothstep(.03, .3, wm); if (nr > 0.) c *= mix(1., (.55 + .9 * (vnoise(P.xz * vec2(29., 25.)) * .6 + vnoise(P.xz * 67.) * .4)) * (.75 + .5 * fbm(P.xz * .9)), nr * (1. - sn)); } diffuseColor.rgb = c * (.86 + .3 * n3); diffuseColor.rgb *= 1. - .3 * uWet * (1. - sn); }`,
  surface: 'roughnessFactor = gRg;', normal: 'normal = normalize(normal + mat3(viewMatrix) * vec3(gB.x, 0., gB.y) * .9);',
});
