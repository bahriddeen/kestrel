// The laboratory materials. One procedural PBR shader covers every opaque part (pattern chosen per vertex), lit by the
// engine's lights plus a baked irradiance volume so rooms far from the fixed light rig are still lit by their own fixtures.
import * as THREE from 'three';
import { NOISE, patch, U } from '../../render/shared.ts';
import { VOL } from './bake.ts';

/** Emissive channel levels: fixtures, accents, shaft chase, warnings, charging, stage ring, thruster test, tool lights. */
export const levels = [1, 1, 1, 1, 0.25, 1, 0, 1];
export const LU = {
  uVA: { value: null as THREE.Data3DTexture | null }, uVB: { value: null as THREE.Data3DTexture | null },
  uLv: { value: levels }, uAmb: { value: 1 }, uFire: { value: new THREE.Vector4(-14.6, -58.6, -5, 0) }, uChase: { value: 0 },
};
const v3 = (a: number[]) => `vec3(${a.map((x) => x.toFixed(4)).join(',')})`;

export const LAB_LIGHT = /* glsl */ `
uniform highp sampler3D uVA, uVB; uniform float uLv[8]; uniform float uAmb, uChase; uniform vec4 uFire;
float ringLv(float y){ float f = fract(y * .2 + .5), d = (f - .5) * 5.; float k = fract((y + 60.) / 60. - uTime * .55); return (.55 + uChase * 3. * pow(k, 6.)) * exp(-abs(d) * .85); }
vec3 labE(vec3 p, vec3 n, out vec3 dir, out float foc){
  dir = vec3(0., 1., 0.); foc = 0.; vec3 e;
  if (p.x > 19.2) { e = vec3(1., .82, .6) * (.5 + 1.6 * exp(-abs(fract(p.y * .25) - .5) * 5.)); }
  else {
    vec3 q = (p + n * .4 - ${v3(VOL.min)}) / ${v3(VOL.size)}; vec3 a = texture(uVA, q).rgb, b = texture(uVB, q).xyz; float r = min(length(b), .98); dir = b / max(r, 1e-4); foc = r;
    float qd = .5 * (1. + dot(n, dir)), pw = 1. + 2. * r, aa = (1. - r) / (1. + r); e = a * (aa + (1. - aa) * (pw + 1.) * pow(max(qd, 1e-4), pw)) * uAmb;
    float up = smoothstep(-51.2, -48.5, p.y); if (up > 0.) { vec3 c = vec3(p.x, 0., p.z + 44.); float face = .45 + .55 * max(0., -dot(n, normalize(c + 1e-4))); e = mix(e, vec3(.86, 1., .9) * ringLv(p.y) * 5.5 * face * uLv[2] + vec3(.75, .88, 1.) * uChase * (1. - uNight * .95) * 2.6 * exp(p.y * .07) * (.4 + .6 * face), up); foc *= 1. - up; } // rings, plus daylight down the open shaft
  }
  if (uFire.w > .001) { vec3 f = uFire.xyz - p; float d2 = dot(f, f); e += vec3(1., .62, .34) * uFire.w * 9. * (.35 + .65 * max(0., dot(n, f / sqrt(d2)))) / (.6 + d2); }
  return e;
}`;

const HEAD = (out: boolean) => /* glsl */ `
varying vec3 vW, vWN, vO, vON; varying vec4 vC, vPm;
uniform float uTime, uNight${out ? ', uWet' : ''};
${NOISE}
${LAB_LIGHT}
int gP; float gR, gM; vec3 gEm = vec3(0.), gT = vec3(0.);
vec3 sdir(float q, vec3 N){ vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), a = cross(sy, N), b = cross(N, sx); float d = dot(sx, a); vec3 g = (a * dFdx(q) + b * dFdy(q)) * sign(d); return g / max(length(g), 1e-9); }
float ln(float d, float w, float px){ return 1. - smoothstep(w, w + px * 1.2, abs(d)); }
`;

const COLOR = (out: boolean) => /* glsl */ `
{
  gP = int(vC.a * 255. + .5); vec3 base = vC.rgb * vC.rgb; gM = vPm.x; gR = vPm.y; float em = vPm.z * vPm.z * 32.; int ax = int(vPm.w * 255. + .5); bool bx = ax >= 4; ax = ax >= 4 ? ax - 4 : ax;
  vec3 ci = floor(vC.rgb * 255. + .5); vec3 Q = vO, N = normalize(vON), aN = abs(N), vN_ = normalize(vNormal); vec2 uv = aN.y > .6 ? Q.xz : (aN.x > aN.z ? Q.zy : Q.xy); float px = max(length(dFdx(Q)), length(dFdy(Q)));
  float edge = bx ? smoothstep(.985, .84, length(vON)) : 0.; float nearK = smoothstep(.012, .0015, px);
  if (gP >= 20) {
    float lv = uLv[gP - 20]; float ndv = abs(dot(vN_, normalize(vViewPosition)));
    if (gP == 22) lv *= ringLv(Q.y) * 1.5; if (gP == 23) lv *= .25 + .75 * smoothstep(-.2, .4, sin(uTime * 4.2)); if (gP == 24) lv *= .7 + .3 * sin(uTime * 5. - Q.y * 9.);
    gEm = base * em * lv * (.55 + .45 * ndv); base *= .3; gR = .35; gM = 0.;
  } else if (gP == 0) { // powder coat / polished: orange peel, handling smudges, bare edges
    float s = fbm(uv * 2.6); base *= .86 + .28 * s; gR *= .82 + .36 * fbm(uv * 7. + 3.); float w = edge * smoothstep(.62, .9, vnoise(uv * 34.) * .5 + fbm(uv * 5.) * .6) * .38 * (1. - step(.95, gM)); base *= 1. + edge * .35; base = mix(base, vec3(.5, .48, .44), w); gM = mix(gM, 1., w); gR = mix(gR, .3, w);
    gT += vec3(vnoise(uv * 700.) - .5, vnoise(uv * 700. + 9.) - .5, 0.) * .03 * nearK * (1. - step(.95, gM));
  } else if (gP == 1) { // directional brushing
    float al = ax == 0 ? Q.x : ax == 1 ? Q.y : Q.z; vec2 cr = ax == 0 ? Q.yz : ax == 1 ? Q.xz : Q.xy; float s = cr.x + cr.y * 1.31;
    float f1 = vnoise(vec2(al * 5., s * 1400.)), f2 = vnoise(vec2(al * 1.7 + 4., s * 260.)), k1 = smoothstep(.0012, .0002, px), k2 = smoothstep(.007, .001, px), b = (f1 - .5) * k1 + (f2 - .5) * k2;
    gR += b * .16 + (fbm(uv * 4.) - .5) * .14; base *= .93 + .14 * fbm(uv * 1.7 + 5.); gT += sdir(s, vN_) * b * .11; gR = mix(gR, .2, edge * .6);
  } else if (gP == 2) { // honed basalt, each slab with its own veining
    float sd = (ci.r + ci.g * 3. + ci.b * 7.) * 7.31; vec3 q = Q + vec3(sd, sd * .37, -sd * .71); vec2 u = aN.y > .6 ? q.xz : (aN.x > aN.z ? q.zy : q.xy);
    float w = fbm(u * 1.3), w2 = fbm(u * 3.1 + 7.); float v = abs(vnoise(vec2(u.x * .5 + u.y * .33, u.y * .24 - u.x * .12) + w * .55) - .5), v2 = abs(vnoise(vec2(u.x * .9 - u.y * 1.3, u.y * .5 + u.x * .3) + w2 * .5) - .5);
    float vein = smoothstep(.007 + px * .6, 0., v) * smoothstep(.36, .66, w2) * .5 + .2 * smoothstep(.008 + px * .6, 0., v2) * smoothstep(.5, .72, w);
    base *= .5 + .95 * w2 * (.5 + .95 * w); base = mix(base, vec3(.15, .19, .165), vein * .55); base += vec3(.22, .2, .15) * step(.9965, h21(floor(u * 420.))) * nearK * .5; gR *= .84 + .5 * w2; gR = mix(gR, .26, edge); base *= 1. + edge * .5;
    gT += vec3(vnoise(u * 160.) - .5, vnoise(u * 160. + 5.) - .5, 0.) * .035 * nearK;
  } else if (gP == 3) { // oiled oak
    float al = ax == 0 ? Q.x : ax == 1 ? Q.y : Q.z; vec2 cr = ax == 0 ? Q.yz : ax == 1 ? Q.xz : Q.xy; float sd = mod(ci.r + ci.g * 3. + ci.b * 7., 97.); cr += fract(sd * .618) * 3.; float wv = vnoise(vec2(al * .55 + sd * 3.1, dot(cr, vec2(4., 3.)))) + .22 * vnoise(vec2(al * 1.6, dot(cr, vec2(15., 11.))));
    float r = length(cr * vec2(1., .8) + vec2(.31, .7)) * 88. + wv * 4.2; float g = fract(r); g = smoothstep(0., .72, g) * smoothstep(1., .9, g); float fi = vnoise(vec2(al * 9., dot(cr, vec2(610., 470.)))), po = smoothstep(.72, .95, vnoise(vec2(al * 26., dot(cr, vec2(900., 760.))))) * smoothstep(.004, .0006, px);
    base *= mix(1.07, .8, g) * (.8 + .4 * fract(sd * .381)) * (.86 + .28 * fi * smoothstep(.006, .001, px)); base *= 1. - .5 * po; gR += .1 * g + .12 * po - .05; gT += sdir(cr.x + cr.y, vN_) * (fi - .5) * .06 * nearK; base *= 1. + edge * .35;
  } else if (gP == 4) { base *= .8 + .4 * fbm(uv * 9.); gR += .1 * (vnoise(uv * 60.) - .5); gT += vec3(vnoise(uv * 420.) - .5, vnoise(uv * 420. + 3.) - .5, 0.) * .16 * nearK; }
  else if (gP == 5) { // bone ceramic glaze
    float s = fbm(uv * 1.6 + 2.); base *= .93 + .12 * s; base = mix(base, base * vec3(.7, .6, .46), smoothstep(.62, .8, vnoise(uv * 150.)) * .22 * nearK); gR += (s - .5) * .12; gT += vec3(vnoise(uv * 24.) - .5, vnoise(uv * 24. + 7.) - .5, 0.) * .012; gR = mix(gR, .16, edge);
  } else if (gP == 6) { // perforated sheet: staggered round holes, 26 mm pitch
    vec2 h = uv / .026; h.x += step(1., mod(h.y, 2.)) * .5; vec2 f = fract(h) - .5; float d = length(f), aa = clamp(px / .026, .02, .5), o = 1. - smoothstep(.3 - aa * .5, .3 + aa * .5, d), k = smoothstep(.02, .006, px); o = mix(.28, o, k) * step(.95, max(aN.x, max(aN.y, aN.z)));
    base *= 1. - .93 * o; gM *= 1. - o; gR = mix(gR + .1 * (fbm(uv * 5.) - .5), 1., o); gT += sdir(d, vN_) * smoothstep(.06, 0., abs(d - .32)) * .5 * k;
  } else if (gP == 7) { // terrazzo with brass inlay and the dial around the platform
    float r = length(Q.xz), th = atan(Q.x, Q.z); vec3 b0 = base * (.75 + .5 * fbm(uv * 1.1)); float ck = smoothstep(.02, .003, px);
    if (ck > 0.) { vec2 g = uv * 34., id = floor(g), f = fract(g); vec3 cc = vec3(0.); float cm = 0.;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(x, y), hh = h22(id + o), c = o + hh * .8 + .1 - f; float s = .08 + .34 * hh.y * hh.x, d = max(abs(c.x * (1. + hh.y) + c.y * .4), abs(c.y - c.x * .3 * hh.x)), k = 1. - smoothstep(s - .05, s + .03, d); if (k > cm) { cm = k; float t = h21(id + o + 40.); cc = t < .45 ? vec3(.075, .105, .09) : t < .72 ? vec3(.16, .15, .125) : t < .9 ? vec3(.012, .016, .015) : vec3(.2, .13, .075); } }
      b0 = mix(mix(b0, vec3(.06, .068, .058), .3 * (1. - ck)), cc, cm * ck * .85); }
    else b0 = mix(b0, vec3(.06, .068, .058), .3);
    float br = 0.; vec2 j = abs(fract(Q.xz / 3. + .5) - .5) * 3.; if (r > 5.24) br = max(ln(j.x, .004, px), ln(j.y, .004, px));
    br = max(br, max(ln(r - 5.2, .012, px), max(ln(r - 4.62, .005, px), ln(r - 2.66, .012, px)))); float n60 = th * 19.0985932 , f60 = (fract(n60 + .5) - .5) / 19.0985932 * r; bool mj = mod(floor(n60 + .5) + 600., 10.) < .5;
    if (r > 4.66 && r < 5.16) br = max(br, mj ? ln(f60, .022, px) : ln(f60, .004, px) * step(4.86, r)); base = mix(b0, vec3(.62, .43, .2), br); gM = br; float sm = fbm(uv * 1.9 + 11.); gR = mix(gR * (.75 + .6 * sm), .28, br); gR += .05 * smoothstep(.6, .9, vnoise(vec2(dot(uv, vec2(.8, .6)) * 3., dot(uv, vec2(-.6, .8)) * 240.))) * nearK; gR += edge * .1;
  } else if (gP == 8 || gP == 13) { // face-turned metal; 13 adds engraved graduations
    float r = length(Q.xz), s = aN.y > .7 ? r : Q.y; float k1 = smoothstep(.0014, .0002, px), k2 = smoothstep(.008, .001, px), b = (vnoise(vec2(s * 1500., 1.)) - .5) * k1 + (vnoise(vec2(s * 240., 4.)) - .5) * k2; gT += sdir(s, vN_) * b * .16; gR += b * .1 + (fbm(uv * 3.) - .5) * .1; base *= .92 + .16 * vnoise(vec2(s * 30., 2.));
    if (gP == 13) { float th = atan(Q.x, Q.z) * 57.2957795, dg = (fract(th + .5) - .5) / 57.29578 * r; float n = floor(th + .5); float L = mod(n + 720., 10.) < .5 ? .1 : mod(n + 720., 5.) < .5 ? .07 : .04; float t = ln(dg, .0016, px) * step(1.77 - L, r) * step(r, 1.77); base = mix(base, vec3(.01), t * .92); gM *= 1. - t; gR = mix(gR, .8, t); }
  } else if (gP == 9) { float s = fract((uv.x + uv.y) * 3.2), a = clamp(px * 6., .01, .5), k = smoothstep(.5 - a, .5 + a, abs(s - .5) * 2.), w = smoothstep(.56, .72, fbm(uv * 6.) * .6 + .4 * vnoise(uv * 40.)); base = mix(base * .82, vec3(.012, .014, .014), k); base = mix(base, vec3(.12, .125, .12), w * .8); gR += .2 * w; }
  else if (gP == 10) { // board-marked cast concrete
    float s = fbm(uv * .8), t = fbm(uv * 5.); base *= .66 + .5 * s + .22 * t; float jy = aN.y > .6 ? 1. : abs(fract(Q.y / 2.4) - .5) * 2.4; base *= 1. - .5 * ln(jy - 1.2, .008, px); vec2 th_ = abs(fract(uv / vec2(1.2, 1.2)) - .5) * 1.2; if (aN.y < .6) { float d = length(th_ - .3); base *= 1. - .7 * smoothstep(.03, .02, d); }
    base *= 1. - .22 * smoothstep(.45, .8, vnoise(vec2(uv.x * 5., uv.y * .35))) * step(aN.y, .6); gR += .14 * (t - .5); gT += vec3(vnoise(uv * 90.) - .5, vnoise(uv * 90. + 5.) - .5, 0.) * .14 * nearK;
  } else if (gP == 11) { vec2 g = abs(fract(uv / vec2(.034, .1)) - .5) * vec2(.034, .1); float k = smoothstep(.016, .005, px), b = max(1. - smoothstep(.003, .003 + px, .017 - g.x), 1. - smoothstep(.003, .003 + px, .05 - g.y)); b = mix(.38, b, k) ; base *= mix(.05, 1., b); gM *= b; gR = mix(1., gR, b); }
  else if (gP == 12) { vec2 g = aN.y > .7 ? vec2(atan(Q.x, Q.z) * length(Q.xz), length(Q.xz)) : vec2(uv.x, uv.y); vec2 d = abs(fract(vec2(g.x + g.y, g.x - g.y) / .006) - .5); float k = smoothstep(.003, .0006, px); gT += (sdir(uv.x + uv.y, vN_) * (d.x - .25) + sdir(uv.x - uv.y, vN_) * (d.y - .25)) * 1.4 * k; base *= mix(.8, .55 + (d.x + d.y) * .7, k); }
  ${out ? 'float wt = uWet * smoothstep(-.2, .6, vWN.y + .5); if (gP < 20) { base *= 1. - .35 * wt * (1. - gM); gR = mix(gR, .1, wt * .7); }' : ''}
  gR = clamp(gR, .05, 1.); diffuseColor.rgb = base;
}`;

export interface LabMatOpts { outdoor?: boolean; vHead?: string; vNormal?: string; vertex?: string; key?: string }
export function labMaterial(o: LabMatOpts = {}): THREE.MeshStandardMaterial {
  const out = !!o.outdoor, m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 1 });
  patch(m, {
    key: 'lab' + (out ? 'O' : '') + (o.key ?? ''), uniforms: LU,
    vHead: `attribute vec4 aC, aP; varying vec3 vW, vWN, vO, vON; varying vec4 vC, vPm;\n${o.vHead ?? ''}`,
    vertex: o.vertex,
    vEnd: `{ vec4 w_ = vec4(transformed, 1.); vec3 n_ = objectNormal; vO = w_.xyz; vON = n_; vC = aC; vPm = aP;
#ifdef USE_INSTANCING
 w_ = instanceMatrix * w_; n_ = mat3(instanceMatrix) * n_;
#endif
 vW = (modelMatrix * w_).xyz; vWN = normalize(mat3(modelMatrix) * n_); }`,
    fHead: HEAD(out), color: COLOR(out), surface: 'roughnessFactor = gR; metalnessFactor = gM;', normal: 'normal = normalize(normal + gT);', emissive: 'totalEmissiveRadiance = gEm;',
    ssr: '(gP == 7 ? .42 : .2) * smoothstep(.4, .16, gR) * mix(.04 + .96 * pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 5.), .72, gM)',
  });
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (s: any, r) => {
    base.call(m, s, r);
    if (o.vNormal) s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', o.vNormal);
    // Reflections of the room are parallax-corrected to the hall's walls; baked irradiance replaces the uniform ambient term.
    s.fragmentShader = s.fragmentShader.replace('#include <envmap_physical_pars_fragment>', THREE.ShaderChunk.envmap_physical_pars_fragment.replace('reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );', `reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );
      ${out ? '' : `if (vW.x > -18.4 && vW.x < 18.4 && vW.z > -18.4 && vW.z < 18.4 && vW.y < -50.4) { vec3 a_ = (vec3(18., -51., 18.) - vW) / reflectVec, b_ = (vec3(-18., -60., -18.) - vW) / reflectVec, t_ = max(a_, b_); float d_ = max(0., min(t_.x, min(t_.y, t_.z))); reflectVec = normalize(vW + reflectVec * d_ - vec3(0., -58., 3.)); }`}`))
      .replace('#include <aomap_fragment>', /* glsl */ `
      ${out ? 'float ug = smoothstep(.02, -.3, vW.y);' : 'const float ug = 1.; if (gP == 7) reflectedLight.directSpecular *= .05; else if (gP == 13) reflectedLight.directSpecular *= .4;'}
      if (ug > 0.) { vec3 wn = transformNormalByInverseViewMatrix(normal, viewMatrix), ld; float fo; vec3 E = labE(vW, wn, ld, fo) * ug; float le = dot(E, vec3(.25, .6, .15));
        reflectedLight.indirectDiffuse *= mix(1., .06, ug); reflectedLight.indirectSpecular *= mix(1., clamp(le * .42, .06, 1.15), ug);
        reflectedLight.indirectDiffuse += E * diffuseColor.rgb * (1. - gM) * RECIPROCAL_PI;
        vec3 vw = transformDirectionByInverseViewMatrix(geometryViewDir, viewMatrix), hv = normalize(vw + ld); float a2 = max(gR * gR, .02); a2 *= a2; float nh = max(dot(wn, hv), 0.), dd = nh * nh * (a2 - 1.) + 1.;
        reflectedLight.indirectSpecular += E * fo * mix(vec3(.04), diffuseColor.rgb, gM) * min(a2 / (dd * dd), 14.) * .12 * max(dot(wn, ld), 0.); }`);
  };
  return m;
}

/** Clear glazing: near-invisible head on, mirror-like at grazing angles. Drawn on the FX layer. */
export function glassMaterial(tint = 0x9fc4b4, body = 0.07, frost = ''): THREE.Material {
  const m = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.04, metalness: 0, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  return patch(m, {
    key: 'labGlass' + body + frost, uniforms: LU, vHead: 'varying vec3 vW;', vEnd: `{ vec4 w_ = vec4(transformed, 1.);
#ifdef USE_INSTANCING
 w_ = instanceMatrix * w_;
#endif
 vW = (modelMatrix * w_).xyz; }`, fHead: `varying vec3 vW; uniform float uAmb; ${NOISE}`, ao: 'reflectedLight.indirectSpecular *= mix(.1, 1., uAmb);',
    color: `float gf = pow(1. - abs(dot(normalize(vNormal), normalize(vViewPosition))), 5.); float gb = ${body.toFixed(3)}; ${frost} diffuseColor.rgb *= gb * .12; diffuseColor.a = clamp(gb + gf * .9, 0., 1.);`,
    surface: 'roughnessFactor = .13 + .1 * smoothstep(.55, .8, vnoise(vW.zy * 3. + vW.x * 2.));',
  });
}

/** Additive custom shader on the FX layer (light cones, dust, holograms, flames). */
export function fx(vert: string, frag: string, uniforms: Record<string, { value: any }> = {}, side: THREE.Side = THREE.DoubleSide) {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side, uniforms: { ...U, ...LU, ...uniforms }, vertexShader: vert, fragmentShader: `uniform float uTime; uniform float uLv[8]; ${NOISE}\n${frag}` });
}
