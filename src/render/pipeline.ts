// HDR frame pipeline. Order: opaque -> depth copy -> AO/contact shadows, reflections, clouds -> composite -> transparents
// -> temporal upsampling to the screen's own resolution -> motion blur / depth of field -> bloom -> auto exposure -> tone map, vision modes and helmet HUD.
import * as THREE from 'three';
import { S } from '../core/state.ts';
import { settings, type Preset } from '../core/settings.ts';
import { clamp, damp } from '../core/math.ts';
import { LAYER, NOISE, SKY_UV, U } from './shared.ts';
import { FS } from './fs.ts';

/** scale: drawn pixels per CSS pixel; out: most output pixels per CSS pixel. */
export interface Quality { scale: number; out: number; ao: boolean; ssr: number; clouds: number; dof: boolean; shadow: number; shadowFar: number; density: number; anisotropy: number; mblur: number }
export const PRESETS: Record<Preset, Quality> = {
  low: { scale: 0.6, out: 1, ao: false, ssr: 0, clouds: 0, dof: false, shadow: 1024, shadowFar: 260, density: 0.35, anisotropy: 2, mblur: 0 },
  medium: { scale: 0.75, out: 1.5, ao: true, ssr: 20, clouds: 14, dof: true, shadow: 1536, shadowFar: 420, density: 0.6, anisotropy: 4, mblur: 6 },
  high: { scale: 1, out: 2, ao: true, ssr: 32, clouds: 22, dof: true, shadow: 2048, shadowFar: 650, density: 1, anisotropy: 8, mblur: 8 },
  ultra: { scale: 1.3, out: 2, ao: true, ssr: 48, clouds: 32, dof: true, shadow: 3072, shadowFar: 900, density: 1.3, anisotropy: 16, mblur: 12 },
  cinematic: { scale: 1.8, out: 2, ao: true, ssr: 64, clouds: 48, dof: true, shadow: 4096, shadowFar: 1100, density: 1.5, anisotropy: 16, mblur: 16 },
};
export function detectPreset(r: THREE.WebGLRenderer): Preset {
  const gl = r.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info');
  const n = String(x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : '');
  if (/SwiftShader|llvmpipe|Intel.*(HD|UHD)/i.test(n)) return 'low';
  if (/M[1-9]\d? (Max|Ultra)|RTX (30[78]|40[789]|50[789])|RX (69|79|90)/i.test(n)) return 'ultra';
  if (/Apple M|RTX|RX 6|RX 7/i.test(n)) return 'high';
  return 'medium';
}

const COMMON = /* glsl */ `
uniform sampler2D tDepth; uniform vec4 uProj; uniform vec2 uNF, uRes; uniform float uFrame; varying vec2 vUv;
float vz(float d){
#ifdef REV
  return uNF.x * uNF.y / (uNF.x + d * (uNF.y - uNF.x));
#else
  return uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x));
#endif
}
vec2 unjit(vec2 uv){ return uv - uProj.zw * .5; } // where a point of the steady output picture sits in this frame's jittered buffers
float linZ(vec2 uv){ return vz(textureLod(tDepth, uv, 0.).r); }
vec3 vpos(vec2 uv, float z){ return vec3((uv * 2. - 1. + uProj.zw) * z / uProj.xy, -z); }
vec2 snap(vec2 u){ vec2 s = vec2(textureSize(tDepth, 0)); return (floor(u * s) + .5) / s; } // depth is point-sampled: rebuild positions at the texel centre, or grazing floors band
vec2 vproj(vec3 p){ return (uProj.xy * p.xy / -p.z - uProj.zw) * .5 + .5; }
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p + 5.588238 * mod(uFrame, 64.), vec2(.06711056, .00583715)))); }
vec3 vnormal(vec2 uv, vec3 p){ vec2 e = 1. / uRes;
  vec3 l = vpos(uv - vec2(e.x, 0), linZ(uv - vec2(e.x, 0))), r = vpos(uv + vec2(e.x, 0), linZ(uv + vec2(e.x, 0)));
  vec3 b = vpos(uv - vec2(0, e.y), linZ(uv - vec2(0, e.y))), t = vpos(uv + vec2(0, e.y), linZ(uv + vec2(0, e.y)));
  vec3 dx = abs(l.z - p.z) < abs(r.z - p.z) ? p - l : r - p, dy = abs(b.z - p.z) < abs(t.z - p.z) ? p - b : t - p;
  return normalize(cross(dx, dy)); }
`;

const AO = COMMON + /* glsl */ `
uniform vec3 uLightV;
void main(){
  vec2 uv = snap(vUv); float z = linZ(uv); if (z > uNF.y * .7) { gl_FragColor = vec4(1.); return; }
  vec3 p = vpos(uv, z), n = vnormal(uv, p); float R = mix(.28, 5., clamp(z / 160., 0., 1.)); float rn = ign(gl_FragCoord.xy);
  float sr = min(R * uProj.y * .5 / z, .16), occ = 0.;
  for (int i = 0; i < 12; i++) {
    float a = (float(i) + rn) / 12., th = a * 6.2831853 * 5. + rn * 6.2831853; vec2 o = vec2(cos(th) * uRes.y / uRes.x, sin(th)) * a * sr;
    vec2 u = snap(uv + o); if (u.x < 0. || u.y < 0. || u.x > 1. || u.y > 1.) continue; vec3 v = vpos(u, linZ(u)) - p; float vv = dot(v, v), vn = dot(v, n) - .004 * z * .25;
    float f = max(R * R - vv, 0.) / (R * R); occ += f * f * max(vn, 0.) / sqrt(vv + 1e-5);
  }
  float ao = clamp(1. - occ * .32, 0., 1.);
  float cs = 1.; float L = clamp(z * .035, .05, 1.6); float nl = dot(n, uLightV);
  if (nl > 0. && z < 220.) for (int i = 1; i <= 9; i++) {
    float t = (float(i) - rn * .8) / 9.; vec3 q = p + n * .0015 * z + uLightV * L * t * t; vec2 u = vproj(q);
    if (u.x < 0. || u.y < 0. || u.x > 1. || u.y > 1.) break; float dz = -q.z - linZ(u);
    if (dz > .0025 * z && dz < L * .55) { cs = .25 + .75 * t; break; }
  }
  gl_FragColor = vec4(ao, cs, 0., 1.);
}`;

const SSR = COMMON + /* glsl */ `
uniform sampler2D tColor;
void main(){
  vec4 c = textureLod(tColor, vUv, 0.); float m = 1. - c.a; gl_FragColor = vec4(0.);
  if (m < .02) return;
  vec2 uv = snap(vUv); float z = linZ(uv); vec3 p = vpos(uv, z), n = vnormal(uv, p), v = normalize(p); float rn = ign(gl_FragCoord.xy + 17.);
  vec3 r = normalize(reflect(v, n) + (vec3(rn, fract(rn * 7.1), fract(rn * 13.7)) - .5) * .018); if (dot(r, n) < 0.) return;
  float t = .02 * z + .02, st = t, hit = 0.; vec2 u = vUv; vec3 q;
  float g = pow(max(200., z * 4.) / t, 1. / float(STEPS));
  for (int i = 0; i < STEPS; i++) {
    float t0 = t; t *= mix(1., g, .75 + .5 * rn); q = p + r * t; if (q.z > -uNF.x) break; u = vproj(q);
    if (u.x < 0. || u.x > 1. || u.y < 0. || u.y > 1.) break;
    float dz = -q.z - linZ(u);
    if (dz > 0. && dz < (t - t0) * 2.2 + .05) {
      float a = t0, b = t; for (int j = 0; j < 5; j++) { float h = (a + b) * .5; q = p + r * h; u = vproj(q); if (-q.z - linZ(u) > 0.) b = h; else a = h; }
      hit = 1.; t = b; break;
    }
  }
  if (hit < .5) return;
  float zh = linZ(u); if (abs(-q.z - zh) > .04 + zh * .012 || dot(vnormal(snap(u), vpos(snap(u), zh)), r) > .1) return; // passed behind an edge, or met a surface from its back
  vec2 e = smoothstep(vec2(0.), vec2(.1), u) * smoothstep(vec2(0.), vec2(.1), 1. - u); hit = e.x * e.y;
  gl_FragColor = vec4(min(textureLod(tColor, u, 0.).rgb, vec3(24.)) , hit * m);
}`;

const CLOUDS = COMMON + /* glsl */ `
uniform mat4 uCamW; uniform vec3 uCamP, uLightW, uLightC; uniform highp sampler3D tNoise; uniform float uCover, uTime, uRainK, uFlash; uniform vec2 uSunUv; uniform float uShaft;
uniform sampler2D uSky; ${SKY_UV}
const float B0 = 1150., B1 = 2050.;
float dens(vec3 p, bool fine){
  float h = (p.y - B0) / (B1 - B0); if (h < 0. || h > 1.) return 0.;
  vec3 q = p * .00016 + vec3(uTime * .0011, 0., uTime * .0006);
  float w = textureLod(tNoise, q * vec3(.35, 0., .35) + .13, 0.).g; float s = textureLod(tNoise, q, 0.).r;
  float shape = smoothstep(0., .16, h) * smoothstep(1., .45, h); float cov = mix(.62, .22, uCover);
  float d = clamp((s * .72 + w * .4) * shape - cov, 0., 1.); if (fine && d > 0.) d -= (1. - textureLod(tNoise, q * 6.3, 0.).b) * .16;
  return max(d, 0.) * 2.4;
}
void main(){
  vec4 o = vec4(0., 0., 0., 1.); float d0 = textureLod(tDepth, vUv, 0.).r, z = vz(d0); bool sky = z > uNF.y * .7;
  vec3 dv = vpos(vUv, 1.), dw = mat3(uCamW) * dv; float len = length(dw); dw /= len; float tmax = sky ? 24000. : z * len;
  #if STEPS > 0
  float a = (B0 - uCamP.y) / dw.y, b = (B1 - uCamP.y) / dw.y; if (abs(dw.y) < 1e-4) { a = -1e9; b = 1e9; if (uCamP.y < B0 || uCamP.y > B1) b = -1.; }
  float t0 = max(min(a, b), 0.), t1 = min(max(a, b), tmax); 
  if (t1 > t0 && t0 < 22000.) {
    t1 = min(t1, t0 + 5200.); float st = (t1 - t0) / float(STEPS), t = t0 + st * ign(gl_FragCoord.xy); vec3 L = vec3(0.); float T = 1.;
    float mu = dot(dw, uLightW), ph = mix(.35 + .4 * pow(max(mu, 0.), 6.) , 1., .3) + 1.6 * pow(max(mu, 0.), 60.);
    vec3 amb = textureLod(uSky, skyUv(vec3(.1, .97, .1)), 0.).rgb * 1.5 + vec3(.5, .55, .7) * uFlash;
    for (int i = 0; i < STEPS; i++) {
      vec3 p = uCamP + dw * t; float d = dens(p, true);
      if (d > .004) {
        float ls = 0.; for (int j = 1; j <= 4; j++) ls += dens(p + uLightW * float(j * j) * 34., false) * float(j) * 34.;
        float h = (p.y - B0) / (B1 - B0); vec3 sc = uLightC * ph * (exp(-ls * .016) * .8 + .2 * exp(-ls * .003)) * .55 + amb * (.35 + .75 * h);
        float e = exp(-d * st * .011); L += T * (1. - e) * sc * mix(1., .45, uRainK); T *= e; if (T < .02) break;
      }
      t += st;
    }
    float f = exp(-t0 * 7e-5); vec3 hz = textureLod(uSky, skyUv(normalize(vec3(dw.x, max(dw.y, 0.) + .03, dw.z))), 0.).rgb;
    o = vec4(mix(hz * (1. - T), L, f), T);
  }
  #endif
  if (uShaft > .001) { vec2 u = vUv, s = (uSunUv - vUv) / 14.; float k = 0.; u += s * ign(gl_FragCoord.xy + 31.);
    for (int i = 0; i < 14; i++) { k += (vz(textureLod(tDepth, clamp(u, 0., 1.), 0.).r) > uNF.y * .7 ? 1. : 0.) * (1. - float(i) / 18.); u += s; }
    float r = length((uSunUv - vUv) * vec2(uRes.x / uRes.y, 1.)); o.rgb += uLightC * k / 14. * uShaft * exp(-r * 2.6) * .16; }
  gl_FragColor = o;
}`;

const APPLY = COMMON + /* glsl */ `
uniform sampler2D tAO, tSSR, tCloud; uniform vec2 uHalf; uniform float uUse; uniform bool uBlurR;
void main(){
  float z = linZ(vUv); vec2 e = 1. / uHalf; vec4 cl = textureLod(tCloud, vUv, 0.), ss = textureLod(tSSR, vUv, 0.);
  vec2 ao = vec2(0.); float w = 0.; vec2 b = (floor(vUv * uHalf - .5) + .5) * e;
  for (int i = 0; i < 9; i++) { vec2 u = b + (vec2(float(i % 3), float(i / 3)) - .5) * e; float k = 1. / (.002 + abs(linZ(u) - z) / z); ao += textureLod(tAO, u, 0.).rg * k; w += k; }
  ao = mix(vec2(1.), ao / w, uUse);
  if (uBlurR) { ss = vec4(0.); w = 0.; for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) { vec2 u = b + (vec2(i, j) + .5) * e; float q = 1. / (.004 + abs(linZ(u) - z) / z); vec4 t = textureLod(tSSR, u, 0.); ss += vec4(min(t.rgb, 4.) * t.a, t.a) * q; w += q; } ss /= w; ss.rgb /= max(ss.a, 1e-4); } // one ray per half-res pixel is grainy on its own
  float k = ss.a;
  gl_FragColor = vec4(ss.rgb * k * cl.a + cl.rgb, ao.x * mix(ao.y, 1., .35) * (1. - k) * cl.a);
}`;

/** Temporal upsampling: every frame is drawn small with a different sub-pixel offset, and the samples are gathered on a grid as fine as the screen. History alpha = how much evidence a pixel already holds. */
const TAA = COMMON + /* glsl */ `
uniform sampler2D tColor, tHist; uniform mat4 uReproj; uniform float uReset, uNearCut; uniform vec3 uSuitMove; uniform vec2 uOut;
vec3 tm(vec3 c){ return c / (1. + max(c.r, max(c.g, c.b))); } vec3 itm(vec3 c){ return c / max(1. - max(c.r, max(c.g, c.b)), 1e-4); }
vec3 yc(vec3 c){ return vec3(dot(c, vec3(.25, .5, .25)), dot(c, vec3(.5, 0., -.5)), dot(c, vec3(-.25, .5, -.25))); }
vec3 cy(vec3 c){ return vec3(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z); }
vec3 hist(vec2 uv){ vec2 sz = uOut, p = uv * sz, c = floor(p - .5) + .5, f = p - c, w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f), w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f), w12 = w1 + w2;
  vec2 a = (c - 1.) / sz, b = (c + 2.) / sz, m = (c + w2 / w12) / sz;
  vec4 r = vec4(textureLod(tHist, vec2(m.x, a.y), 0.).rgb, 1.) * w12.x * w0.y + vec4(textureLod(tHist, vec2(a.x, m.y), 0.).rgb, 1.) * w0.x * w12.y + vec4(textureLod(tHist, m, 0.).rgb, 1.) * w12.x * w12.y + vec4(textureLod(tHist, vec2(b.x, m.y), 0.).rgb, 1.) * w3.x * w12.y + vec4(textureLod(tHist, vec2(m.x, b.y), 0.).rgb, 1.) * w12.x * w3.y;
  return max(r.rgb / r.a, 0.); }
void main(){
  vec2 e = 1. / uRes, ju = unjit(vUv), p = ju * uRes, c0 = floor(p) + .5, up = uOut / uRes; vec3 m1 = vec3(0.), m2 = vec3(0.), cur = vec3(0.); float zc = 1e9, sw = 0., best = 0.; vec2 zu = ju;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 t = c0 + vec2(x, y), u = t * e, d = (t - p) * up; vec3 c = yc(tm(textureLod(tColor, u, 0.).rgb)); m1 += c; m2 += c * c; float w = exp(-dot(d, d) * 1.9); cur += c * w; sw += w; best = max(best, w); float z = linZ(u); if (z < zc) { zc = z; zu = u; } }
  cur /= sw; m1 /= 9.; vec3 sd = sqrt(max(m2 / 9. - m1 * m1, 0.));
  vec4 q = uReproj * vec4(vpos(zu, zc) - (zc < uNearCut ? uSuitMove : vec3(0.)), 1.); vec2 pu = q.xy / q.w * .5 + .5 + (ju - zu); // the suit carries its own motion
  bool off = pu.x < 0. || pu.y < 0. || pu.x > 1. || pu.y > 1. || q.w <= 0. || uReset > .5;
  float mv = clamp(length((pu - vUv) * uRes) / 20., 0., 1.), n = off ? 0. : textureLod(tHist, pu, 0.).a; vec3 h = off ? cur : yc(tm(hist(pu))), hw = sd * mix(1.5, .9, mv) + 1e-4;
  vec3 dv = abs(h - m1) / hw; float over = max(dv.x, max(dv.y, dv.z)); vec3 hc = over > 1. ? m1 + (h - m1) / over : h; // clip towards the mean keeps the hue
  n = min(n * (1. - .75 * smoothstep(1., 4., over)), mix(9., 5., mv)); float k = off ? 1. : max(best / (n + best), .012); // a pixel that no sample hit this frame mostly keeps what it knows
  gl_FragColor = vec4(itm(clamp(cy(mix(hc, cur, k)), 0., .9999)), n + best);
}`;

const LENS = COMMON + /* glsl */ `
uniform sampler2D tColor; uniform mat4 uReproj; uniform float uBlur, uFocus, uAper, uNearCut;
void main(){
  vec3 c = textureLod(tColor, vUv, 0.).rgb; vec2 ju = unjit(vUv); float z = linZ(ju), ml = 0.;
  if (uBlur > .001 && z > uNearCut) {
    vec4 q = uReproj * vec4(vpos(ju, z), 1.); vec2 v = (vUv - (q.xy / q.w * .5 + .5)) * uBlur; float l = length(v * uRes);
    if (l > 1.) { ml = l / uRes.y; v *= min(1., uRes.y * .045 / l); vec3 s = c; float w = 1.; float r = ign(gl_FragCoord.xy) - .5;
      for (int i = 0; i < MB; i++) { vec2 u = vUv + v * ((float(i) + r + .5) / float(MB) - .5); float k = linZ(u) > uNearCut ? 1. : 0.; s += textureLod(tColor, u, 0.).rgb * k; w += k; } c = s / w; }
  }
  float blurR = 0.; if (uAper > .0001) {
    float coc = clamp(abs(z - uFocus) / z * uAper, 0., .022), R = coc; vec2 as_ = vec2(uRes.y / uRes.x, 1.);
    for (int i = 0; i < 12; i++) { float r = i < 5 ? .008 : .018, a = float(i) * 2.39996; float zz = linZ(vUv + vec2(cos(a), sin(a)) * as_ * r), cc = clamp(abs(zz - uFocus) / zz * uAper, 0., .022); if (zz < z && cc > r * .8) R = max(R, cc); } // blurred things in front spill over this pixel
    vec3 s = c; float w = 1.; if (R * uRes.y > .6) for (int i = 0; i < 36; i++) { // taps packed inside the real blur circle, so no per-pixel jitter is needed
      float r = sqrt((float(i) + .5) / 36.) * R, a = float(i) * 2.39996; vec2 u = vUv + vec2(cos(a), sin(a)) * as_ * r; float zz = linZ(u), cc = clamp(abs(zz - uFocus) / zz * uAper, 0., .022); if (zz > z + .02 * z) cc = min(cc, coc);
      float k = smoothstep(r - .003, r + .001, cc); vec3 t = textureLod(tColor, u, 0.).rgb; k *= 1. + min(dot(t, vec3(.33)), 8.) * .25; s += t * k; w += k; }
    c = s / w; blurR = R;
  }
  gl_FragColor = vec4(c, blurR > 0. ? max(blurR, ml * .5) : -ml * .5); // alpha: blur radius, negative when only motion made it
}`;
/** Closes the gaps between the depth-of-field taps, and lays the small blurred picture over the full-size sharp one only where something is really blurred. */
const FILL = COMMON + /* glsl */ `
uniform sampler2D tColor, tSharp; uniform vec2 uOut;
void main(){ vec4 c = textureLod(tColor, vUv, 0.); float px = abs(c.a) * uOut.y, w = 1.; vec3 s = c.rgb, hi = textureLod(tSharp, vUv, 0.).rgb; if (px < .6) { gl_FragColor = vec4(hi, 1.); return; }
  if (c.a * uRes.y > 1.5) for (int i = 0; i < 14; i++) { float r = sqrt((float(i) + .5) / 14.) * c.a * .21, a = float(i) * 2.39996 + 1.; vec4 t = textureLod(tColor, vUv + vec2(cos(a) * uRes.y / uRes.x, sin(a)) * r, 0.); float k = smoothstep(.35, .8, t.a / c.a); s += t.rgb * k; w += k; }
  gl_FragColor = vec4(mix(hi, s / w, smoothstep(.6, 2.2, px)), 1.); }`;

const DOWN = /* glsl */ `uniform sampler2D tColor; uniform vec2 uTexel; uniform float uFirst; varying vec2 vUv;
vec3 s(float x, float y){ vec3 c = min(textureLod(tColor, vUv + vec2(x, y) * uTexel, 0.).rgb, vec3(300.)); if (uFirst > .5) c /= 1. + dot(c, vec3(.2, .7, .1)) * .1; return c; }
void main(){ vec3 a = s(-1., -1.) + s(1., -1.) + s(-1., 1.) + s(1., 1.); vec3 b = s(-2., -2.) + s(2., -2.) + s(-2., 2.) + s(2., 2.); vec3 c = s(-2., 0.) + s(2., 0.) + s(0., -2.) + s(0., 2.);
 gl_FragColor = vec4(a * .125 + b * .03125 + c * .0625 + s(0., 0.) * .125, 1.); }`;
const UP = /* glsl */ `uniform sampler2D tColor, tBase; uniform vec2 uTexel; uniform float uMix; varying vec2 vUv;
vec3 s(float x, float y){ return textureLod(tColor, vUv + vec2(x, y) * uTexel, 0.).rgb; }
void main(){ vec3 c = (s(-1., -1.) + s(1., -1.) + s(-1., 1.) + s(1., 1.) + 2. * (s(0., 1.) + s(0., -1.) + s(1., 0.) + s(-1., 0.)) + 4. * s(0., 0.)) / 16.; gl_FragColor = vec4(mix(textureLod(tBase, vUv, 0.).rgb, c, uMix), 1.); }`;
const EXPO = /* glsl */ `uniform sampler2D tColor, tPrev; uniform float uK; varying vec2 vUv;
void main(){ float s = 0., w = 0.; for (int y = 0; y < 8; y++) for (int x = 0; x < 8; x++) { vec2 u = (vec2(x, y) + .5) / 8.; float k = 1.2 - length(u - .5); s += log(max(dot(textureLod(tColor, u, 0.).rgb, vec3(.2126, .7152, .0722)), 1e-4)) * k; w += k; }
 float l = exp(s / w), p = textureLod(tPrev, vec2(.5), 0.).r; if (!(p > 0.)) p = l; gl_FragColor = vec4(mix(p, l, uK), 0., 0., 1.); }`;
const HEAT = /* glsl */ `uniform sampler2D tDepth; uniform vec2 uRes2, uNF; varying vec3 vN, vP;
void main(){ float d = texture2D(tDepth, gl_FragCoord.xy / uRes2).r;
#ifdef REV
 float z = uNF.x * uNF.y / (uNF.x + d * (uNF.y - uNF.x));
#else
 float z = uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x));
#endif
 if (-vP.z > z * 1.004 + .05) discard; gl_FragColor = vec4(.55 + .45 * abs(dot(normalize(vN), normalize(vP))), 0., 0., 1.); }`;

const FINAL = COMMON + NOISE + /* glsl */ `
uniform sampler2D tColor, tBloom, tStreak, tExp, tHud, tHeat; uniform float uTime, uExpo, uBloom, uAb, uGrain, uVig, uHud, uRainLens, uFade, uSharp, uAlertK, uRim; uniform int uVision; uniform vec2 uHudShift, uOut; uniform vec4 uHaze[4]; uniform mat4 uCamW; uniform vec3 uCamP, uHudTint; uniform float uScan;
vec3 agx(vec3 v){
  v = mat3(.842479062253094, .0423282422610123, .0423756549057051, .0784335999999992, .878468636469772, .0784336, .0792237451477643, .0791661274605434, .879142973793104) * v;
  v = clamp((log2(max(v, 1e-10)) + 12.47393) / 16.5, 0., 1.); vec3 x2 = v * v, x4 = x2 * x2;
  v = 15.5 * x4 * x2 - 40.14 * x4 * v + 31.96 * x4 - 6.868 * x2 * v + .4298 * x2 + .1191 * v - .00232;
  float l = dot(v, vec3(.2126, .7152, .0722)); v = pow(max(v, 0.), vec3(1.24)) * 1.06; v = l + (v - l) * 1.28;
  v = mat3(1.19687900512017, -.0528968517574562, -.0529716355144438, -.0980208811401368, 1.15190312990417, -.0980434501171241, -.0990297440797205, -.0989611768448433, 1.15107367264116) * v;
  return pow(max(v, 0.), vec3(2.2)); }
vec3 sq(vec3 c){ return sqrt(c / (1. + c)); }
vec3 srgb(vec3 c){ return mix(c * 12.92, 1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, step(.0031308, c)); }
vec3 therm(float t){ t = clamp(t, 0., 1.); return mix(mix(mix(vec3(.02, .01, .09), vec3(.28, .02, .42), smoothstep(0., .3, t)), vec3(.92, .3, .1), smoothstep(.3, .62, t)), mix(vec3(1., .78, .2), vec3(1.), smoothstep(.8, 1., t)), smoothstep(.62, .8, t)); }
void main(){
  vec2 uv = vUv, q = uv - .5; float asp = uRes.x / uRes.y;
  { float zz = linZ(vUv); vec2 uh = uv; for (int i = 0; i < 4; i++) { vec4 h = uHaze[i]; if (h.w > .001) { float hd = .5 / h.z; vec2 d = (uv - h.xy) * vec2(asp, 1.); float k = exp(-dot(d, d) / (h.z * h.z)) * h.w * smoothstep(hd - .2, hd + .8, zz); vec2 nu = d / h.z * 5. + h.xy * 40.; // hot air bends only what lies behind it
    uh += (vec2(vnoise(nu + vec2(0., -uTime * 9.)), vnoise(nu + vec2(40., -uTime * 11.))) - .5) * k * min(.007, h.z * .055); } } uv = uh; }
  float drops = 0.;
  if (uRainLens > .01) for (int L = 0; L < 2; L++) { float sc = L == 0 ? 9. : 17.; vec2 g = uv * vec2(asp, 1.) * sc; g.y += uTime * (.25 + .5 * h11(floor(g.x))) ; vec2 id = floor(g), f = fract(g) - .5; vec2 r = h22(id + float(L) * 31.); float life = fract(r.x + uTime * .17);
    vec2 d = f - (r - .5) * .55; d.y *= .72; float m = smoothstep(.2 * r.y + .04, 0., length(d)) * step(1. - uRainLens * .6, r.x) * (1. - life); uv -= d * m * .22; drops += m; }
  float ex = uExpo * .16 / clamp(textureLod(tExp, vec2(.5), 0.).r, .02, 2.2); ex = clamp(ex, .12, 4.5);
  vec3 c; if (uAb > 0.) { vec2 a = q * dot(q, q) * uAb; c = vec3(textureLod(tColor, uv - a, 0.).r, textureLod(tColor, uv, 0.).g, textureLod(tColor, uv + a, 0.).b); } else c = textureLod(tColor, uv, 0.).rgb;
  if (uSharp > 0.) { vec2 e = 1. / uOut; vec3 t = sq(c * ex), a = sq(textureLod(tColor, uv + vec2(e.x, 0.), 0.).rgb * ex), b = sq(textureLod(tColor, uv - vec2(e.x, 0.), 0.).rgb * ex), d = sq(textureLod(tColor, uv + vec2(0., e.y), 0.).rgb * ex), f = sq(textureLod(tColor, uv - vec2(0., e.y), 0.).rgb * ex);
    vec3 lo = min(min(a, b), min(d, f)), hi = max(max(a, b), max(d, f)), l3 = max(-min(lo, t) / (4. * hi + 1e-4), (1. - max(hi, t)) / (4. * lo - 4. - 1e-4)); float lb = clamp(max(l3.r, max(l3.g, l3.b)), -.1875, 0.) * uSharp; // strongest sharpening that cannot ring
    t = clamp((t + (a + b + d + f) * lb) / (1. + 4. * lb), 0., .999); c = t * t / (1. - t * t) / ex; }
  vec3 bl = textureLod(tBloom, uv, 0.).rgb; vec3 st = vec3(0.); for (int i = -6; i <= 6; i++) st += max(textureLod(tStreak, uv + vec2(float(i) * .021, 0.), 0.).rgb - 2.2 / ex, 0.) * exp(-abs(float(i)) * .42);
  c = mix(c, bl, uBloom) + st * vec3(.5, .72, 1.) * .012;
  float z = linZ(vUv); bool sky = z > uNF.y * .7; vec3 col;
  if (uVision == 1) { float l = dot(c, vec3(.3, .55, .15)) * ex * 5.5; l = l / (1. + l); l = pow(l, .72); float n = h21(gl_FragCoord.xy + fract(uTime) * 311.); col = vec3(.36, 1., .72) * (l + (n - .5) * .085) ; col *= .94 + .06 * sin(gl_FragCoord.y * 1.6); }
  else if (uVision == 2) { float l = dot(c, vec3(.33)) * ex; float h = textureLod(tHeat, vUv, 0.).r; float t = sky ? .04 : .1 + .22 * l / (1. + l) + .06 * exp(-z * .004); t = max(t, h * mix(.95, .7, clamp(z / 500., 0., 1.))); t += smoothstep(3., 14., dot(c, vec3(.33))) * .5; col = therm(t + (h21(gl_FragCoord.xy + uTime) - .5) * .02); }
  else { col = agx(c * ex); col = mix(col, col * vec3(1.03, 1., .96), .6); }
  if (uVision == 3) {
    vec3 P = uCamP + mat3(uCamW) * vpos(vUv, z); vec2 e = 1.4 / uRes; float zx = linZ(vUv + vec2(e.x, 0.)) + linZ(vUv - vec2(e.x, 0.)) - 2. * z, zy = linZ(vUv + vec2(0., e.y)) + linZ(vUv - vec2(0., e.y)) - 2. * z;
    float ed = sky ? 0. : smoothstep(.004, .03, (abs(zx) + abs(zy)) / z); float d = distance(P, uCamP), wv = uScan * 900.; float ring = exp(-pow((d - wv) / (6. + wv * .03), 2.));
    float ct = sky ? 0. : smoothstep(.94, 1., abs(fract(P.y / 10.) * 2. - 1.)) * .35; float near = sky ? 0. : exp(-d / 700.);
    col = col * .32 + uHudTint * (ed * (.35 + .65 * near) + ct * near + ring * .55 * (sky ? 0. : 1.)); }
  if (uVision == 4 || uVision == 5) col = mix(vec3(dot(col, vec3(.3, .6, .1))), col, .45) * .72;
  float vg = 1. - uVig * smoothstep(.25, .95, dot(q * vec2(1.05, 1.15), q * vec2(1.05, 1.15)) * 2.2); col *= vg;
  if (uHud > .001) {
    vec2 hu = q * (1. + .11 * dot(q, q) * 4.) + .5 + uHudShift; vec2 px = 1. / vec2(textureSize(tHud, 0)); vec2 ca = q * .0022;
    vec4 h0 = texture2D(tHud, hu); float r = texture2D(tHud, hu + ca).a, b = texture2D(tHud, hu - ca).a; vec3 hc = h0.rgb; hc = mix(hc, hc * vec3(r, h0.a, b) / max(h0.a, .05), .35) * 1.0;
    vec3 gl = vec3(0.); for (int i = 0; i < 4; i++) { vec2 o = vec2(i < 2 ? -1. : 1., (i & 1) == 0 ? -1. : 1.) * px; gl += textureLod(tHud, hu + o * 2., 2.).rgb * .5 + textureLod(tHud, hu + o * 8., 4.).rgb * .5; } gl *= .25; // light bleeding inside the visor glass
    float bg = dot(col, vec3(.3, .55, .15)); float fl = .965 + .035 * h11(floor(uTime * 24.)); float sl = .95 + .05 * sin(hu.y * uOut.y * 1.4);
    col = col * (1. - h0.a * .5 * uHud) + (hc * (.9 + bg * .5) + gl * .5) * uHud * fl * sl;
    float rim = uRim * smoothstep(.62, .98, length(q * vec2(1.28, 1.5))); col *= 1. - rim * .82 * uHud; col += uHudTint * .012 * uHud * smoothstep(.45, .62, length(q * vec2(1.28, 1.5))) * (1. - rim); col += vec3(.7, .16, .06) * rim * uAlertK * .12 * uHud;
  }
  gl_FragColor = vec4(srgb(clamp(col * uFade, 0., 1.)) + (h21(gl_FragCoord.xy + fract(uTime) * 91.7) - .5) * uGrain, 1.);
}`;

/** Tileable cloud noise: R = billowy low frequency, G = coverage, B = fine Worley detail. */
function cloudNoise(n = 48) {
  const d = new Uint8Array(n * n * n * 4), W = (f: number, seed: number) => {
    const p = new Float32Array(f * f * f * 3); let s = seed; for (let i = 0; i < p.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) | 0; p[i] = (s >>> 0) / 4294967296; }
    return (x: number, y: number, z: number) => { const X = x * f, Y = y * f, Z = z * f, ix = X | 0, iy = Y | 0, iz = Z | 0; let m = 9;
      for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) { const i = ((((iz + c + f) % f) * f + ((iy + b + f) % f)) * f + ((ix + a + f) % f)) * 3; const u = ix + a + p[i] - X, v = iy + b + p[i + 1] - Y, w = iz + c + p[i + 2] - Z, q = u * u + v * v + w * w; if (q < m) m = q; }
      return 1 - Math.min(1, Math.sqrt(m)); }; };
  const a = W(4, 7), b = W(8, 19), c = W(16, 33), g = W(3, 51);
  for (let z = 0, i = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, i += 4) { const u = x / n, v = y / n, w = z / n, A = a(u, v, w), B = b(u, v, w), F = c(u, v, w); d[i] = 255 * (A * 0.6 + B * 0.28 + F * 0.12); d[i + 1] = 255 * g(u, v, w); d[i + 2] = 255 * (B * 0.45 + F * 0.55); d[i + 3] = 255; }
  const t = new THREE.Data3DTexture(d, n, n, n); t.format = THREE.RGBAFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.needsUpdate = true; return t;
}

/** Mirrors the HUD lens distortion in FINAL: screen uv -> HUD canvas uv. */
export const hudWarp = (u: number, v: number, shift: THREE.Vector2) => { const x = u - 0.5, y = v - 0.5, k = 1 + 0.11 * (x * x + y * y) * 4; return [x * k + 0.5 + shift.x, y * k + 0.5 + shift.y]; };

const HT = THREE.HalfFloatType;
export class Pipeline {
  q!: Quality; preset: Preset = 'high';
  focus = 5; aperture = 0; expo = 1; fade = 1; alert = 0; scan = 0; nearCut = 0.6; blurAmount = 0; ssaa = 1;
  haze = [0, 1, 2, 3].map(() => new THREE.Vector4());
  hudTex: THREE.Texture = new THREE.Texture(); hud = 0; hudRim = 1; hudShift = new THREE.Vector2(); hudTint = new THREE.Color(); suitMove = new THREE.Vector3(); /* the suit's step this frame, view space */
  lightV = new THREE.Vector3(); lightW = new THREE.Vector3(0, 1, 0); lightC = new THREE.Color();
  w = 0; h = 0; W = 0; H0 = 0; // internal and output size
  private A!: THREE.WebGLRenderTarget; private D2!: THREE.WebGLRenderTarget; private half: Record<string, THREE.WebGLRenderTarget> = {}; private H: THREE.WebGLRenderTarget[] = []; private L!: THREE.WebGLRenderTarget; private L2!: THREE.WebGLRenderTarget; private heat!: THREE.WebGLRenderTarget;
  private bd: THREE.WebGLRenderTarget[] = []; private bu: THREE.WebGLRenderTarget[] = []; private ex: THREE.WebGLRenderTarget[] = [];
  private m: Record<string, THREE.ShaderMaterial> = {}; private c: Record<string, { value: any }>; private frame = 0; private reset = true; private out = new THREE.Vector2();
  private prevVP = new THREE.Matrix4(); private reproj = new THREE.Matrix4(); private dyn = 1; private avg = 16.7; private since = 0; private wait = 5; private rose = false; private noise = cloudNoise();
  readonly rev: boolean;

  readonly r: THREE.WebGLRenderer;
  constructor(r: THREE.WebGLRenderer) {
    this.r = r;
    this.rev = r.capabilities.reversedDepthBuffer;
    this.c = { tDepth: { value: null }, uProj: { value: new THREE.Vector4() }, uNF: { value: new THREE.Vector2() }, uRes: { value: new THREE.Vector2() }, uFrame: { value: 0 }, uTime: U.uTime, uCamW: { value: new THREE.Matrix4() }, uCamP: { value: new THREE.Vector3() }, uReproj: { value: this.reproj } };
    this.ex = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType, format: THREE.RedFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));
    this.setPreset(settings.gfx.preset === 'auto' ? detectPreset(r) : settings.gfx.preset);
  }
  private mk(name: string, frag: string, u: Record<string, any> = {}, defines: Record<string, any> = {}, extra: Partial<THREE.ShaderMaterialParameters> = {}) {
    this.m[name]?.dispose();
    this.m[name] = new THREE.ShaderMaterial({ vertexShader: FS.vert, fragmentShader: frag, depthTest: false, depthWrite: false, defines: { ...(this.rev ? { REV: '' } : {}), ...defines }, uniforms: { ...this.c, ...Object.fromEntries(Object.entries(u).map(([k, v]) => [k, v?.value !== undefined ? v : { value: v }])) }, ...extra });
    this.m[name].toneMapped = false;
  }
  setPreset(p: Preset) {
    this.preset = p; const q = (this.q = PRESETS[p]);
    this.mk('ao', AO, { uLightV: this.lightV });
    this.mk('ssr', SSR, { tColor: null }, { STEPS: Math.max(1, q.ssr) });
    this.mk('clouds', CLOUDS, { uLightW: this.lightW, uLightC: this.lightC, tNoise: this.noise, uCover: 0, uRainK: 0, uFlash: U.uFlash, uSky: U.uSky, uSunUv: new THREE.Vector2(), uShaft: 0 }, { STEPS: q.clouds });
    this.mk('apply', APPLY, { tAO: null, tSSR: null, tCloud: null, uHalf: new THREE.Vector2(), uUse: 1, uBlurR: q.ssr > 0 }, {}, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, transparent: true });
    this.mk('taa', TAA, { tColor: null, tHist: null, uReset: 0, uNearCut: 0, uSuitMove: this.suitMove, uOut: this.out });
    this.mk('lens', LENS, { tColor: null, uBlur: 0, uFocus: 5, uAper: 0, uNearCut: 0.6 }, { MB: Math.max(1, q.mblur) });
    this.mk('fill', FILL, { tColor: null, tSharp: null, uOut: this.out });
    this.mk('down', DOWN, { tColor: null, uTexel: new THREE.Vector2(), uFirst: 0 }); this.mk('up', UP, { tColor: null, tBase: null, uTexel: new THREE.Vector2(), uMix: 0.6 });
    this.mk('expo', EXPO, { tColor: null, tPrev: null, uK: 1 });
    this.mk('final', FINAL, { tColor: null, tBloom: null, tStreak: null, tExp: null, tHud: null, tHeat: null, uExpo: 1, uBloom: 0.06, uAb: 0.0018, uGrain: 0.018, uVig: 0.3, uHud: 0, uRim: 1, uRainLens: 0, uFade: 1, uSharp: 0.8, uAlertK: 0, uVision: 0, uHudShift: this.hudShift, uOut: this.out, uHaze: { value: this.haze }, uHudTint: this.hudTint, uScan: 0 });
    this.mk('heat', HEAT, { uRes2: new THREE.Vector2() }, {}, { depthTest: true, depthWrite: true, vertexShader: `varying vec3 vN, vP; void main(){ vec4 p = vec4(position, 1.); vec3 n = normal;
#ifdef USE_INSTANCING
 p = instanceMatrix * p; n = mat3(instanceMatrix) * n;
#endif
 p = modelViewMatrix * p; vP = p.xyz; vN = normalMatrix * n; gl_Position = projectionMatrix * p; }` });
    this.dyn = 1; this.resize();
  }
  /** The output follows the screen; the size things are drawn at follows the preset and dynamic resolution. */
  resize() {
    const cw = innerWidth, ch = innerHeight; this.r.setPixelRatio(Math.min(devicePixelRatio, this.q.out) * this.ssaa); this.r.setSize(cw, ch, true);
    const W = this.r.domElement.width, H = this.r.domElement.height, k = Math.min(this.q.scale * this.dyn * this.ssaa, 4096 / Math.max(cw, ch)), w = Math.max(320, Math.round(cw * k)), h = Math.max(200, Math.round(ch * k));
    const rt = (x: number, y: number, o: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(Math.max(1, x | 0), Math.max(1, y | 0), { type: HT, depthBuffer: false, ...o });
    if (W !== this.W || H !== this.H0) { this.W = W; this.H0 = H; this.out.set(W, H); this.reset = true; for (const t of [this.L2, ...this.H]) t?.dispose(); this.H = [rt(W, H), rt(W, H)]; this.L2 = rt(W, H); }
    if (w === this.w && h === this.h) return; this.w = w; this.h = h; S.perf.scale = k; // the gathered picture survives a change of the drawing size, so dynamic resolution never flashes
    for (const t of [this.A, this.D2, this.L, this.heat, ...this.bd, ...this.bu, ...Object.values(this.half)]) { t?.depthTexture?.dispose(); t?.dispose(); }
    const depth = () => { const d = new THREE.DepthTexture(w, h, THREE.FloatType); d.format = THREE.DepthFormat; return d; };
    this.A = rt(w, h, { depthBuffer: true, depthTexture: depth() }); this.D2 = rt(w, h, { depthBuffer: true, depthTexture: depth(), type: THREE.UnsignedByteType });
    this.r.initRenderTarget(this.A); this.r.initRenderTarget(this.D2);
    this.L = rt(w, h); this.heat = rt(w / 2, h / 2, { depthBuffer: true });
    this.half = { ao: rt(w / 2, h / 2, { type: THREE.UnsignedByteType }), ssr: rt(w / 2, h / 2), clouds: rt(w / 2, h / 2) };
    this.bd = []; this.bu = []; for (let i = 1; i <= 6; i++) { this.bd.push(rt(w >> i, h >> i)); if (i < 6) this.bu.push(rt(w >> i, h >> i)); }
  }
  /** Keeps frame time near the budget by nudging internal resolution; never below 60 % of the preset. */
  adapt(ms: number) {
    if (!settings.gfx.dynamicRes || this.preset === 'cinematic' || document.hidden) return;
    this.avg = damp(this.avg, Math.min(ms, 80), 2, ms / 1000); this.since += ms / 1000; // the average, because a 60 Hz screen only ever shows 16.7 or 33.3 ms
    if (this.avg > 17.9 && this.since > 1 && this.dyn > 0.6) { if (this.rose) this.wait = Math.min(120, this.wait * 2); this.rose = false; this.dyn = Math.max(0.6, this.dyn - (this.avg > 23 ? 0.2 : 0.1)); this.since = 0; this.avg = 16.7; this.resize(); }
    else if (this.avg < 17.1 && this.since > this.wait && this.dyn < 1) { this.rose = true; this.dyn = Math.min(1, this.dyn + 0.1); this.since = 0; this.resize(); } // each failed attempt doubles the pause before the next
  }
  cut() { this.reset = true; }
  /** One still at up to twice the window resolution, from a dozen accumulated frames. */
  async capture(scene: THREE.Scene, cam: THREE.PerspectiveCamera): Promise<Blob> {
    const hud = this.hud, rim = this.hudRim, dyn = this.dyn; this.dyn = 1; this.ssaa = Math.min(2, 3840 / (innerWidth * this.q.scale), 3840 / (innerWidth * Math.min(devicePixelRatio, this.q.out))); this.hud = this.hudRim = 0; this.resize();
    try { for (let i = 0; i < 12; i++) this.render(scene, cam, i ? 1 / 60 : 0.5); return await new Promise<Blob>((ok, no) => this.r.domElement.toBlob((b) => (b ? ok(b) : no(new Error('The picture could not be encoded.'))), 'image/png')); }
    finally { this.ssaa = 1; this.dyn = dyn; this.hud = hud; this.hudRim = rim; this.resize(); }
  }

  render(scene: THREE.Scene, cam: THREE.PerspectiveCamera, dt: number) {
    const { r, m, c, w, h, q } = this, u = (n: string) => m[n].uniforms, city = S.zone !== 'lab';
    this.frame++;
    // unjittered matrices for reprojection, then a Halton sub-pixel jitter
    cam.clearViewOffset(); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    const VP = cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse);
    if (this.reset) this.prevVP.copy(VP);
    this.reproj.multiplyMatrices(this.prevVP, cam.matrixWorld); this.prevVP.copy(VP);
    const hal = (i: number, b: number) => { let f = 1, s = 0; while (i > 0) { f /= b; s += f * (i % b); i = Math.floor(i / b); } return s; };
    const j = (this.frame % 16) + 1; cam.setViewOffset(w, h, hal(j, 2) - 0.5, hal(j, 3) - 0.5, w, h);
    const P = cam.projectionMatrix.elements;
    c.uProj.value.set(P[0], P[5], P[8], P[9]); c.uNF.value.set(cam.near, cam.far); c.uRes.value.set(w, h); c.uFrame.value = this.frame; c.uCamW.value.copy(cam.matrixWorld); c.uCamP.value.setFromMatrixPosition(cam.matrixWorld); c.tDepth.value = this.D2.depthTexture;

    r.info.reset(); r.setRenderTarget(this.A); r.setClearColor(0x000000, 1); r.clear();
    cam.layers.set(LAYER.OPAQUE); r.render(scene, cam);
    r.copyTextureToTexture(this.A.depthTexture!, this.D2.depthTexture!);
    if (q.ao) { this.lightV.copy(this.lightW).transformDirection(cam.matrixWorldInverse); FS.draw(r, m.ao, this.half.ao); }
    if (q.ssr) { u('ssr').tColor.value = this.A.texture; FS.draw(r, m.ssr, this.half.ssr); }
    else { r.setRenderTarget(this.half.ssr); r.setClearColor(0, 0); r.clear(); }
    if (city) {
      const s = this.lightW.clone().multiplyScalar(1000).add(cam.position).project(cam), v = u('clouds'), front = this.lightW.dot(new THREE.Vector3(0, 0, -1).transformDirection(cam.matrixWorld)) > 0;
      v.uSunUv.value.set(s.x * 0.5 + 0.5, s.y * 0.5 + 0.5); v.uShaft.value = front && q.clouds ? clamp(1.6 - Math.max(Math.abs(s.x), Math.abs(s.y))) * (0.35 + S.env.fog) * (1 - S.env.rain * 0.8) : 0;
      v.uCover.value = S.env.cloud; v.uRainK.value = S.env.rain; FS.draw(r, m.clouds, this.half.clouds);
    } else { r.setRenderTarget(this.half.clouds); r.setClearColor(0, 1); r.clear(); }
    { const v = u('apply'); v.tAO.value = this.half.ao.texture; v.tSSR.value = this.half.ssr.texture; v.tCloud.value = this.half.clouds.texture; v.uHalf.value.set(w >> 1, h >> 1); v.uUse.value = q.ao ? 1 : 0; FS.draw(r, m.apply, this.A); }
    const auto = r.autoClear, sh = r.shadowMap.autoUpdate; r.autoClear = false; r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.A); cam.layers.set(LAYER.FX); r.render(scene, cam);
    if (S.vision === 'thermal') { u('heat').uRes2.value.set(w >> 1, h >> 1); r.setRenderTarget(this.heat); r.setClearColor(0, 1); r.clear(); cam.layers.set(LAYER.HOT); scene.overrideMaterial = m.heat; r.render(scene, cam); scene.overrideMaterial = null; }
    r.autoClear = auto; r.shadowMap.autoUpdate = sh; cam.layers.set(LAYER.OPAQUE);

    const cur = this.H[this.frame & 1], old = this.H[(this.frame + 1) & 1];
    { const v = u('taa'); v.tColor.value = this.A.texture; v.tHist.value = old.texture; v.uReset.value = this.reset ? 1 : 0; v.uNearCut.value = this.nearCut; FS.draw(r, m.taa, cur); }
    let img = cur; const blur = settings.gfx.motionBlur && q.mblur ? this.blurAmount : 0, ap = q.dof ? this.aperture : 0;
    if (blur > 0.01 || ap > 0.0002) { const v = u('lens'); v.tColor.value = cur.texture; v.uBlur.value = clamp((blur * (1 / 60)) / Math.max(dt, 1 / 240), 0, 1.5); v.uFocus.value = this.focus; v.uAper.value = ap; v.uNearCut.value = this.nearCut; FS.draw(r, m.lens, this.L); const f = u('fill'); f.tColor.value = this.L.texture; f.tSharp.value = cur.texture; FS.draw(r, m.fill, this.L2); img = this.L2; }

    let src = img; { const v = u('down'); this.bd.forEach((t, i) => { v.tColor.value = src.texture; v.uTexel.value.set(0.5 / t.width, 0.5 / t.height); v.uFirst.value = i ? 0 : 1; FS.draw(r, m.down, t); src = t; }); }
    { const v = u('up'); let lo: THREE.WebGLRenderTarget = this.bd[5]; for (let i = 4; i >= 0; i--) { v.tColor.value = lo.texture; v.tBase.value = this.bd[i].texture; v.uTexel.value.set(1 / lo.width, 1 / lo.height); FS.draw(r, m.up, this.bu[i]); lo = this.bu[i]; } }
    const e1 = this.ex[this.frame & 1], e0 = this.ex[(this.frame + 1) & 1]; { const v = u('expo'); v.tColor.value = this.bd[4].texture; v.tPrev.value = e0.texture; v.uK.value = this.reset ? 1 : 1 - Math.exp(-dt * 1.8); FS.draw(r, m.expo, e1); }
    { const v = u('final'); v.tColor.value = img.texture; v.tBloom.value = this.bu[0].texture; v.tStreak.value = this.bu[2].texture; v.tExp.value = e1.texture; v.tHud.value = this.hudTex; v.tHeat.value = this.heat.texture; v.uExpo.value = this.expo; v.uHud.value = this.hud; v.uRim.value = this.hudRim; v.uFade.value = this.fade; v.uAlertK.value = this.alert; v.uScan.value = this.scan;
      v.uVision.value = { normal: 0, night: 1, thermal: 2, scan: 3, nav: 4, diag: 5 }[S.vision]; v.uRainLens.value = city ? S.env.rain * (this.hud > 0.5 ? 1 : 0.25) : 0; FS.draw(r, m.final, null); }
    this.reset = false; cam.clearViewOffset(); cam.updateProjectionMatrix();
    S.perf.calls = r.info.render.calls; S.perf.tris = r.info.render.triangles; S.perf.geometries = r.info.memory.geometries; S.perf.textures = r.info.memory.textures;
  }
}
