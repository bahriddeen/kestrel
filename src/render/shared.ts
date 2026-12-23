// Uniforms and shader hooks shared by every material in the game.
import * as THREE from 'three';

/** Render layers. 0 = opaque, 1 = transparent/additive (drawn after AO, reflections and clouds), 3 = hot objects for thermal vision. */
export const LAYER = { OPAQUE: 0, FX: 1, HOT: 3 } as const;

const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
black.needsUpdate = true;

export const U = {
  uTime: { value: 0 },
  uWet: { value: 0 }, // 0 dry .. 1 soaked (outdoors)
  uRain: { value: 0 },
  uNight: { value: 0 }, // 0 day .. 1 night: drives windows, lamps, headlights
  uFlash: { value: 0 },
  uWind: { value: new THREE.Vector2(1, 0) },
  uSunDir: { value: new THREE.Vector3(0.4, 0.6, 0.3) },
  uSunColor: { value: new THREE.Color(1, 1, 1) },
  uSky: { value: black as THREE.Texture },
  uFog: { value: new THREE.Vector4(0, 180, 0, 0) }, // ground density, scale height, uniform aerial density, enabled
};

export const SKY_UV = /* glsl */ `
vec2 skyUv(vec3 d){ return vec2(atan(d.x, d.z) * 0.15915494 + 0.5, 0.5 + 0.5 * sign(d.y) * sqrt(abs(d.y))); }
`;
export const NOISE = /* glsl */ `
float h11(float p){ p = fract(p * .1031); p *= p + 33.33; return fract(p * (p + p)); }
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float h31(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec2 h22(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + 1.), f.x), f.y); }
float vnoise3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + 1.), f.x), f.y), f.z); }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
`;

// --- global chunk patches: aerial perspective from the live sky, height fog, reflectivity mask in alpha ---
const C = THREE.ShaderChunk as Record<string, string>;
C.fog_pars_vertex = `#ifdef USE_FOG\n varying vec3 vFogW;\n#endif`;
C.fog_vertex = `#ifdef USE_FOG\n vFogW = transpose(mat3(viewMatrix)) * mvPosition.xyz;\n#endif`;
C.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
varying vec3 vFogW;
uniform sampler2D uSky; uniform vec4 uFog; uniform vec3 uSunDir; uniform vec3 uSunColor;
${SKY_UV}
vec3 applyFog(vec3 col){
  if (uFog.w < .5) return col;
  float dist = length(vFogW); vec3 d = vFogW / max(dist, 1e-4);
  float k = d.y / uFog.y, y0 = max(cameraPosition.y, 0.);
  float od = uFog.x * exp(-y0 / uFog.y) * (abs(k * dist) < 1e-3 ? dist : (1. - exp(-dist * k)) / k) + uFog.z * dist * exp(-y0 / 2500.);
  vec3 ins = textureLod(uSky, skyUv(normalize(vec3(d.x, max(d.y, .0) + .035, d.z))), 0.).rgb;
  return mix(ins, col, exp(-max(od, 0.)));
}
#endif`;
C.fog_fragment = `#ifdef USE_FOG\n gl_FragColor.rgb = applyFog(gl_FragColor.rgb);\n#endif`;
C.dithering_fragment += `\n#ifdef SSR_MASK\n gl_FragColor.a = 1. - clamp(ssrMask, 0., 1.);\n#endif\n gl_FragColor = clamp(gl_FragColor, 0., 6e4);`;

// Every material without its own hook receives the shared uniforms.
THREE.Material.prototype.onBeforeCompile = function (shader: any) { Object.assign(shader.uniforms, U); };

export interface PatchOpts {
  uniforms?: Record<string, { value: any }>;
  defines?: Record<string, string | number>;
  /** GLSL before main() */
  vHead?: string; fHead?: string;
  /** after <begin_vertex>: edit \`transformed\` (object space) */
  vertex?: string;
  /** after <project_vertex>: read mvPosition, write varyings */
  vEnd?: string;
  /** after <color_fragment>: edit \`diffuseColor\` */
  color?: string;
  /** after <roughnessmap_fragment>+<metalnessmap_fragment>: edit roughnessFactor / metalnessFactor */
  surface?: string;
  /** after <normal_fragment_maps>: edit \`normal\` (view space) */
  normal?: string;
  /** after <emissivemap_fragment>: edit totalEmissiveRadiance */
  emissive?: string;
  /** after <aomap_fragment>: scale reflectedLight.* */
  ao?: string;
  /** float expression 0..1; the pixel receives screen-space reflections with this strength (opaque only) */
  ssr?: string;
  /** cache key: must differ when the GLSL differs */
  key: string;
}
/** Extends a built-in three material with custom GLSL while keeping lights, shadows, fog and PBR. */
export function patch<T extends THREE.Material>(m: T, o: PatchOpts): T {
  if (o.defines) m.defines = { ...(m.defines ?? {}), ...o.defines };
  if (o.ssr) m.defines = { ...(m.defines ?? {}), SSR_MASK: '' };
  m.onBeforeCompile = (s: any) => {
    Object.assign(s.uniforms, U, o.uniforms);
    const rep = (src: string, at: string, add?: string) => (add ? src.replace(at, `${at}\n${add}`) : src);
    let v = s.vertexShader as string, f = s.fragmentShader as string;
    v = rep(v, '#include <common>', o.vHead);
    v = rep(v, '#include <begin_vertex>', o.vertex);
    v = rep(v, '#include <project_vertex>', o.vEnd);
    f = rep(f, '#include <common>', (o.ssr ? 'float ssrMask = 0.;\n' : '') + (o.fHead ?? ''));
    f = rep(f, '#include <color_fragment>', o.color);
    f = rep(f, f.includes('#include <metalnessmap_fragment>') ? '#include <metalnessmap_fragment>' : '#include <roughnessmap_fragment>', o.surface);
    f = rep(f, '#include <normal_fragment_maps>', o.normal);
    f = rep(f, '#include <emissivemap_fragment>', o.emissive);
    f = rep(f, '#include <aomap_fragment>', o.ao);
    if (o.ssr) f = f.replace('#include <dithering_fragment>', `ssrMask = ${o.ssr};\n#include <dithering_fragment>`);
    s.vertexShader = v; s.fragmentShader = f;
  };
  m.customProgramCacheKey = () => o.key;
  return m;
}

/** GLSL for vHead/vEnd/fHead: world position + world normal varyings (instancing aware). */
export const WORLD_V = `varying vec3 vW; varying vec3 vWN;`;
export const WORLD_VEND = `{ vec4 w_ = vec4(transformed, 1.); vec3 n_ = objectNormal;
#ifdef USE_INSTANCING
 w_ = instanceMatrix * w_; n_ = mat3(instanceMatrix) * n_;
#endif
 vW = (modelMatrix * w_).xyz; vWN = normalize(mat3(modelMatrix) * n_); }`;

/** Puts transparent meshes on the FX layer. Call once after building any group. */
export function sortLayers(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!m) return;
    if ((Array.isArray(m) ? m[0] : m).transparent) o.layers.set(LAYER.FX);
  });
}
export const hot = (o: THREE.Object3D) => o.traverse((c) => c.layers.enable(LAYER.HOT));
