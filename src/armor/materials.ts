// Suit materials. Wear, scratches, cavity dirt, heat tint, weave and brushing are procedural and driven by baked geometry data.
import * as THREE from 'three';
import { settings } from '../core/settings.ts';
import { LAYER, NOISE, patch } from '../render/shared.ts';

/** Shared by every suit material: per-component data, cross-section plane, ghosting. */
export const SU = {
  uComp: { value: null as THREE.DataTexture | null },
  uSection: { value: new THREE.Vector4(0, 0, 1, 1e6) }, // world plane: keep where dot(p, n) < w
  uFrame: { value: 0 },
  uHi: { value: new THREE.Color('#8fe3d2') },
  uCore: { value: new THREE.Color('#ffb454') },
  uEyes: { value: new THREE.Color('#ffc46b') },
  uJet: { value: new THREE.Color('#ffd9a0') },
  uPower: { value: 1 }, // core output shown by glow parts
  uEyeK: { value: 1 },
};

const VH = /* glsl */ `attribute vec3 bake; uniform highp sampler2D uComp; varying vec3 vObj, vObjN, vBake, vWp; varying vec2 vUvm; varying vec4 vC0, vC1;`;
const V1 = /* glsl */ `vObj = position; vObjN = normal; vBake = bake; vUvm = uv; { ivec2 q = ivec2(int(skinIndex.x), 0); vC0 = texelFetch(uComp, q, 0); vC1 = texelFetch(uComp, q + ivec2(0, 1), 0); }`;
const V2 = /* glsl */ `vWp = (modelMatrix * vec4(transformed, 1.)).xyz; if (vC0.z < .004) gl_Position = vec4(0., 0., -9., 1.);`;
const FH = /* glsl */ `uniform vec4 uSection; uniform float uFrame, uPower, uEyeK, uTime; uniform vec3 uHi, uCore, uEyes, uJet; varying vec3 vObj, vObjN, vBake, vWp; varying vec2 vUvm; varying vec4 vC0, vC1; ${NOISE}
float cut_ = 0., wear_ = 0.;
float ign_(vec2 p){ return fract(52.9829189 * fract(dot(p + 5.588238 * mod(uFrame, 64.), vec2(.06711056, .00583715)))); }
float tri(vec3 p, vec3 n, float s){ vec3 w = abs(n); w /= w.x + w.y + w.z; return vnoise(p.yz * s) * w.x + vnoise(p.xz * s + 7.) * w.y + vnoise(p.xy * s + 13.) * w.z; }
float scr(vec2 p, float a, float d){ float c = cos(a), s = sin(a); p = mat2(c, -s, s, c) * p; vec2 g = p * vec2(46., 2400.); vec2 i = floor(g); float r = h21(i + d); float l = fract(g.x + r * 7.); return step(.988, r) * smoothstep(.5, .1, abs(fract(g.y) - .5)) * smoothstep(0., .2, l) * smoothstep(1., .55, l); }
vec3 temper(float t){ vec3 a = mix(vec3(.60, .56, .50), vec3(.72, .52, .22), smoothstep(.05, .3, t)); a = mix(a, vec3(.46, .18, .22), smoothstep(.3, .5, t)); a = mix(a, vec3(.14, .18, .44), smoothstep(.5, .7, t)); return mix(a, vec3(.36, .44, .48), smoothstep(.72, 1., t)); }
vec3 black(float T){ float x = max(T - 480., 0.) / 1000.; return vec3(1., .26, .04) * x * x * 9. + vec3(1., .75, .4) * x * x * x * x * 14.; }`;
const COL = /* glsl */ `

#ifdef CUT
 { float al = vC0.z; if (dot(vWp, uSection.xyz) > uSection.w) discard; if (al < .996 && ign_(gl_FragCoord.xy) > al) discard; if (!gl_FrontFacing && uSection.w < 1e5) cut_ = 1.; }
#endif
 float low_ = tri(vObj, vObjN, 38.), mid_ = tri(vObj, vObjN, 170.), fin_ = tri(vObj, vObjN, 900.);`;
const EMI = /* glsl */ `
 totalEmissiveRadiance += uHi * vC0.y * (.10 + 1.5 * pow(1. - abs(dot(normal, normalize(vViewPosition))), 2.5));
 if (cut_ > .5) { float h = step(.5, fract((gl_FragCoord.x + gl_FragCoord.y) * .09)); totalEmissiveRadiance += diffuse * .10 + mix(uHi, vec3(1.), .1) * (.05 + .11 * h); diffuseColor.rgb = vec3(.03); roughnessFactor = .9; metalnessFactor = 0.; }`;
const AO = /* glsl */ `{ float a_ = mix(vBake.b, vBake.r, vC0.x); a_ = mix(a_, 1., cut_); reflectedLight.indirectDiffuse *= a_; float nv_ = saturate(dot(normal, normalize(vViewPosition))); reflectedLight.indirectSpecular *= saturate(pow(nv_ + a_, exp2(-14. * roughnessFactor - 1.)) - 1. + a_); reflectedLight.directDiffuse *= mix(1., a_, .55); reflectedLight.directSpecular *= mix(1., a_, .7);
#ifdef USE_CLEARCOAT
 clearcoatSpecularIndirect *= a_ * a_;
#endif
}`;
const bump = (h: string, k: string) => /* glsl */ `{ float h_ = ${h}; vec3 dx = dFdx(vViewPosition), dy = dFdy(vViewPosition), r1 = cross(dy, normal), r2 = cross(normal, dx); float det = dot(dx, r1); vec3 g = sign(det) * (dFdx(h_) * r1 + dFdy(h_) * r2); float fw_ = 1. - smoothstep(.0004, .003, length(dx) + length(dy)); normal = normalize(abs(det) * normal - g * ${k} * fw_); }`;

type Def = { p: THREE.MeshPhysicalMaterialParameters; color?: string; surface?: string; normal?: string; emissive?: string; fx?: boolean };
const PAINT = (metal: string) => ({
  // candy paint over metal: flakes sparkle close up; only sharp edges and rare hits are worn to bare metal; cavities collect grime
  color: /* glsl */ `float chip_ = smoothstep(.74, .88, vBake.g * .82 * smoothstep(15., 9., vViewPosition.z) + (mid_ - .5) * .7 + (low_ - .5) * .5 + vC1.y * .6); float hit_ = smoothstep(.86, .89, mid_ * .7 + fin_ * .3 + vC1.y * .32) * smoothstep(.62, .8, low_ + vC1.y * .4); wear_ = clamp(chip_ + hit_, 0., 1.);
    float s_ = scr(vUvm, .4, 1.) + scr(vUvm * .8, 2.2, 5.) + scr(vUvm * 1.3, 1.2, 9.); float grime_ = (1. - smoothstep(.25, .85, vBake.r)) * (.5 + .5 * low_);
    vec2 fk_ = floor(vUvm * 2600.); float flake_ = (h21(fk_) - .5) * (1. - smoothstep(.3, 1.1, fwidth(vUvm.x * 2600.) + fwidth(vUvm.y * 2600.)));
    diffuseColor.rgb *= .95 + .10 * low_ + flake_ * .35; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.020, .017, .015), grime_ * .7); diffuseColor.rgb = mix(diffuseColor.rgb, ${metal}, wear_ * .85); diffuseColor.rgb += s_ * .006; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.02), vC1.y * smoothstep(.45, .7, low_) * .7);`,
  surface: /* glsl */ `roughnessFactor = clamp(roughnessFactor + (low_ - .5) * .08 + (mid_ - .5) * .04 + flake_ * .16 + s_ * .07 + grime_ * .35, .05, 1.); metalnessFactor = mix(metalnessFactor, 1., wear_); roughnessFactor = mix(roughnessFactor, .34, wear_);`,
});
const L = settings.look;
const DEFS: Record<string, Def> = {
  primary: { p: { color: L.primary, metalness: L.metalness, roughness: L.roughness, clearcoat: L.clearcoat, clearcoatRoughness: 0.05 }, ...PAINT('vec3(.46, .45, .43)'), normal: bump('fin_ * .00004 + mid_ * .00003 + s_ * -.00003', '1.') },
  secondary: { p: { color: L.secondary, metalness: L.metalness, roughness: L.roughness, clearcoat: L.clearcoat, clearcoatRoughness: 0.07 }, ...PAINT('vec3(.46, .44, .40)'), normal: bump('fin_ * .00005 + s_ * -.00004', '1.') },
  ceramic: { p: { color: '#cfc4ae', metalness: 0, roughness: 0.36, clearcoat: 0.45, clearcoatRoughness: 0.16 }, ...PAINT('vec3(.34, .32, .29)'), normal: bump('fin_ * .00004 + s_ * -.00003', '1.') },
  shade: { p: { color: '#15191d', metalness: 0.75, roughness: 0.44, clearcoat: 0.3, clearcoatRoughness: 0.25 }, ...PAINT('vec3(.30, .30, .30)'), normal: bump('fin_ * .00005 + s_ * -.00004', '1.') },
  visor: { p: { color: '#07090c', metalness: 0.1, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02, iridescence: 0.35, iridescenceIOR: 1.6 } },
  accent: { p: { color: L.accent, metalness: 1, roughness: 0.27, anisotropy: 0.55 }, color: `float s_ = scr(vUvm, .1, 3.); diffuseColor.rgb *= .82 + .3 * low_; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.10, .055, .035), (1. - smoothstep(.3, .9, vBake.r)) * .8); diffuseColor.rgb *= 1. + vBake.g * .5;`, surface: `roughnessFactor = clamp(roughnessFactor + (mid_ - .5) * .16 + s_ * .2, .08, 1.);` },
  copper: { p: { color: '#c97a4e', metalness: 1, roughness: 0.22, anisotropy: 0.4 }, color: `diffuseColor.rgb *= .8 + .35 * low_; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.09, .05, .03), (1. - smoothstep(.3, .9, vBake.r)) * .7);` },
  frame: { p: { color: '#34393b', metalness: 1, roughness: 0.43 }, color: `float s_ = scr(vUvm, .7, 2.) + scr(vUvm, 1.9, 4.); diffuseColor.rgb *= .8 + .35 * low_; float w_ = smoothstep(.3, .7, vBake.g + (mid_ - .5) * .5); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.40, .39, .37), w_ * .8); diffuseColor.rgb += s_ * .08;`, surface: `roughnessFactor = clamp(roughnessFactor + (mid_ - .5) * .22 - w_ * .12, .12, 1.);`, normal: bump('fin_ * .00006', '1.') },
  titan: { p: { color: '#8f8a80', metalness: 1, roughness: 0.34, anisotropy: 0.65 }, color: `float b_ = vnoise(vec2(vUvm.x * 60., vUvm.y * 2600.)); diffuseColor.rgb *= .84 + .2 * low_ + .1 * b_; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.08, .075, .07), (1. - smoothstep(.3, .9, vBake.r)) * .7);`, surface: `roughnessFactor = clamp(roughnessFactor + (b_ - .5) * .16 + (low_ - .5) * .1, .1, 1.);`, normal: bump('b_ * .00002', '1.') },
  chrome: { p: { color: '#dcdedf', metalness: 1, roughness: 0.07 }, color: `diffuseColor.rgb *= .9 + .1 * mid_;`, surface: `roughnessFactor += smoothstep(.6, .8, low_) * .12;` },
  carbon: { p: { color: '#15171a', metalness: 0.25, roughness: 0.42, clearcoat: 0.9, clearcoatRoughness: 0.12 }, color: `vec2 c_ = vUvm * 420.; vec2 ci_ = floor(c_); float tw_ = mod(ci_.x + ci_.y, 4.) < 2. ? 1. : 0.; vec2 cf_ = fract(c_); float th_ = tw_ > .5 ? sin(cf_.x * 3.1416) : sin(cf_.y * 3.1416); float fade_ = 1. - smoothstep(.25, .9, fwidth(c_.x) + fwidth(c_.y)); diffuseColor.rgb *= mix(1., .55 + .5 * th_ + .35 * tw_, fade_);`, surface: `roughnessFactor = mix(roughnessFactor, mix(.32, .5, tw_), fade_);`, normal: bump('th_ * .00010', 'fade_') },
  rubber: { p: { color: '#0d0e0f', metalness: 0, roughness: 0.78 }, color: `diffuseColor.rgb *= .8 + .5 * low_; diffuseColor.rgb += (1. - vBake.r) * .012;`, normal: bump('fin_ * .0001', '1.') },
  pad: { p: { color: '#26221e', metalness: 0, roughness: 0.95, sheen: 0.6, sheenRoughness: 0.5, sheenColor: new THREE.Color('#5b5148') }, color: `vec2 k_ = fract(vUvm * 300. + vec2(floor(vUvm.y * 300.) * .5, 0.)) - .5; float kn_ = 1. - smoothstep(.12, .5, length(k_)); diffuseColor.rgb *= .75 + .4 * kn_;`, normal: bump('kn_ * .00016', '1.') },
  wireA: { p: { color: '#a8641c', metalness: 0, roughness: 0.42, clearcoat: 0.3 }, color: `diffuseColor.rgb *= .85 + .25 * step(.5, fract(vUvm.y * 55.)) * step(.94, fract(vUvm.y * 9.));` },
  wireB: { p: { color: '#1f5a57', metalness: 0, roughness: 0.42, clearcoat: 0.3 } },
  board: { p: { color: '#0f2f26', metalness: 0.1, roughness: 0.45, clearcoat: 0.6 }, color: `vec2 t_ = fract(vUvm * 900.) - .5; float tr_ = step(.36, max(abs(t_.x), abs(t_.y))) * step(.5, h21(floor(vUvm * 900.))); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.62, .45, .20), tr_);`, surface: `metalnessFactor = max(metalnessFactor, tr_);` },
  heat: { p: { color: '#8a8078', metalness: 1, roughness: 0.42, anisotropy: 0.3 }, color: `diffuseColor.rgb = temper(clamp(.25 + low_ * .7, 0., 1.)) * .55; diffuseColor.rgb *= .5 + .5 * vBake.r; vec2 hx_ = vUvm * 260.; float hm_ = smoothstep(.08, .16, abs(fract(hx_.y) - .5)); diffuseColor.rgb *= .45 + .55 * hm_;` },
  nozzle: { p: { color: '#9a948a', metalness: 1, roughness: 0.32, anisotropy: 0.4 }, color: `float hz_ = clamp(vUvm.y * 9. + (low_ - .5) * .35, 0., 1.); diffuseColor.rgb = temper(hz_) * (.55 + .4 * vBake.r) * (.85 + .25 * vnoise(vec2(vUvm.x * 300., vUvm.y * 20.)));`, emissive: `totalEmissiveRadiance += black(vC0.w) * (.35 + .65 * (1. - vBake.r));` },
  jet: { p: { color: '#050505', roughness: 0.6 }, emissive: `{ float r_ = length(vUvm); totalEmissiveRadiance += uJet * (vC1.x * (22. + 6. * vnoise(vec2(uTime * 60., vUvm.x * 90.))) + .05) + black(vC0.w) * .4; }` },
  glow: { p: { color: '#1a1208', roughness: 0.3 }, emissive: `{ float w_ = .82 + .18 * sin(uTime * 1.9 + vObj.y * 40.); float st_ = .75 + .25 * vnoise(vObj.xy * 700. + vec2(0., uTime * 1.5)); totalEmissiveRadiance += mix(uCore, vec3(1., .93, .80), .30) * uPower * w_ * st_ * 15.; }` },
  led: { p: { color: '#0a1210', roughness: 0.35 }, emissive: `totalEmissiveRadiance += uHi * uPower * 2.2;` },
  eyes: { p: { color: '#140e06', roughness: 0.2 }, emissive: `totalEmissiveRadiance += uEyes * uEyeK * 11.;` },
  glass: { p: { color: '#0b0c0c', metalness: 0, roughness: 0.05, transparent: true, opacity: 0.62, ior: 1.77, specularIntensity: 1 }, fx: true },
  coreglass: { p: { color: '#2a1a08', metalness: 0, roughness: 0.04, transparent: true, opacity: 0.22, ior: 1.6 }, fx: true },
  lens: { p: { color: '#120a18', metalness: 0, roughness: 0.02, transparent: true, opacity: 0.3, ior: 1.8, iridescence: 0.8, iridescenceIOR: 1.5 }, fx: true },
};

export const mats: Record<string, THREE.MeshPhysicalMaterial> = {};
export function buildMaterials() {
  for (const [k, d] of Object.entries(DEFS)) {
    const m = new THREE.MeshPhysicalMaterial({ side: d.fx ? THREE.FrontSide : THREE.DoubleSide, ...d.p });
    if (d.fx) m.depthWrite = false;
    mats[k] = patch(m, { key: 'suit-' + k, uniforms: SU, vHead: VH, vertex: V1, vEnd: V2, fHead: FH, color: COL + (d.color ?? ''), surface: d.surface, normal: d.normal, emissive: (d.emissive ?? '') + EMI, ao: AO });
    m.name = k; m.userData.layer = d.fx ? LAYER.FX : LAYER.OPAQUE;
  }
  applyLook(); return mats;
}
/** Ghosting and the section cut need `discard`, which stops the GPU skipping hidden internals; so that shader variant is used only while they show. */
let cut = false;
export function setCut(on: boolean) { if (on === cut) return; cut = on; for (const m of Object.values(mats)) { const d = { ...m.defines } as Record<string, string>; if (on) d.CUT = ''; else delete d.CUT; m.defines = d; m.needsUpdate = true; } }
/** Pushes the customisation panel's values into the live materials. */
export function applyLook() {
  const l = settings.look, m = mats; if (!m.primary) return;
  m.primary.color.set(l.primary); m.secondary.color.set(l.secondary); m.accent.color.set(l.accent);
  m.primary.metalness = l.metalness; m.primary.roughness = l.roughness; m.primary.clearcoat = Math.max(0.01, l.clearcoat);
  m.secondary.metalness = l.metalness; m.secondary.roughness = THREE.MathUtils.clamp(l.roughness - 0.02, 0.08, 1); m.secondary.clearcoat = Math.max(0.01, l.clearcoat * 0.7);
  SU.uCore.value.set(l.core); SU.uEyes.value.set(l.eyes); SU.uJet.value.set(l.thruster); SU.uHi.value.set(l.hud);
}
/** Shadow pass: same ghosting and section cut as the visible surface. */
export function depthMaterial() {
  const m = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, SU);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform highp sampler2D uComp; varying vec3 vWp;').replace('#include <project_vertex>', '#include <project_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.)).xyz; if (texelFetch(uComp, ivec2(int(skinIndex.x), 0), 0).z < .55) gl_Position = vec4(0., 0., -9., 1.);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 uSection; varying vec3 vWp;').replace('#include <map_fragment>', 'if (dot(vWp, uSection.xyz) > uSection.w) discard;\n#include <map_fragment>');
  };
  return m;
}
