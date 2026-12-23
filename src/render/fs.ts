import * as THREE from 'three';
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const mesh = new THREE.Mesh(geo, undefined as unknown as THREE.Material);
mesh.frustumCulled = false;
/** Fullscreen triangle helper. */
export const FS = {
  vert: /* glsl */ `varying vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`,
  draw(r: THREE.WebGLRenderer, m: THREE.Material, target: THREE.WebGLRenderTarget | null) {
    mesh.material = m;
    const auto = r.autoClear, sh = r.shadowMap.autoUpdate;
    r.autoClear = false; r.shadowMap.autoUpdate = false;
    r.setRenderTarget(target); r.render(mesh, cam);
    r.autoClear = auto; r.shadowMap.autoUpdate = sh;
  },
};
