// Isolated harness for building one module with the real renderer: /dev.html?m=city|lab|armor
import * as THREE from 'three';
import { S, WORLD } from './core/state.ts';
import { initPhysics, world } from './core/physics.ts';
import { Pipeline } from './render/pipeline.ts';
import { Sky } from './render/sky.ts';
import { Lights } from './render/lights.ts';
import { U } from './render/shared.ts';

const mod = new URLSearchParams(location.search).get('m') ?? 'city';
const mods = import.meta.glob(['./world/city.ts', './world/lab.ts', './armor/dev.ts']) as Record<string, () => Promise<any>>;
const canvas = document.getElementById('view') as HTMLCanvasElement;
const r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', reversedDepthBuffer: true, stencil: false });
r.shadowMap.enabled = true; r.info.autoReset = false;
await initPhysics();
const scene = new THREE.Scene(); scene.fog = new THREE.FogExp2(0, 0.0001);
const cam = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 40000);
const pipe = new Pipeline(r), sky = new Sky(r), lights = new Lights(scene); lights.quality(pipe.q);
S.zone = mod === 'city' ? 'city' : 'lab';
scene.add(sky.dome);
let city: any, lab: any, extra: any;
const K: any = ((window as any).K = { S, THREE, scene, cam, pipe, sky, lights, r, world, ready: false, orbit: null });
if (mod === 'city') { await (await import('./world/city/street.ts')).loadStreet(); city = K.city = new (await mods['./world/city.ts']()).City({ density: pipe.q.density }); scene.add(city.group); city.prewarm(new THREE.Vector3(0, 0, WORLD.shaft.z)); cam.position.set(120, 90, 260); cam.lookAt(0, 60, -600); }
if (mod === 'lab') { lab = K.lab = new (await mods['./world/lab.ts']()).Lab(); scene.add(lab.group, lab.surface); cam.position.set(9, -57.5, 11); cam.lookAt(0, -58.8, 0); }
if (mod === 'armor') { extra = K.armor = await (await mods['./armor/dev.ts']()).default(scene, K); cam.position.set(1.6, 1.4, 3.4); cam.lookAt(0, 1, 0); cam.near = 0.02; }
if (lab) {
  lab.keyLight.forEach((l: any, i: number) => { const s = lights.spots[i]; s.position.copy(l.pos); s.target.position.copy(l.target); s.color.set(l.color); s.intensity = l.intensity; s.angle = l.angle; });
  lab.points.forEach((l: any, i: number) => { const s = lights.points[i]; s.position.copy(l.pos); s.color.set(l.color); s.intensity = l.intensity; s.distance = l.distance; });
}
sky.update(0.016); sky.bakeEnv();
if (lab) { // reflections come from the room itself
  const rt = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType }), cc = new THREE.CubeCamera(0.1, 200, rt); cc.position.set(0, -58, 3); cc.layers.enable(1); scene.add(cc);
  cc.update(r, scene); K.labEnv = new THREE.PMREMGenerator(r).fromCubemap(rt.texture); scene.environment = K.labEnv.texture;
}
let last = performance.now(); addEventListener('resize', () => { cam.aspect = innerWidth / innerHeight; pipe.resize(); });
const ft: number[] = [];
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); ft.push(now - last); if (ft.length > 60) ft.shift(); last = now; S.dt = dt; S.t += dt; U.uTime.value = S.t;
  S.perf.fps = 1000 / (ft.reduce((a, b) => a + b, 0) / ft.length);
  cam.aspect = innerWidth / innerHeight; cam.updateMatrixWorld();
  sky.update(dt);
  if (S.zone !== 'lab') { scene.environment = sky.env!.texture; lights.sun.color.copy(sky.light); lights.sun.intensity = 1; lights.sun.position.copy(sky.lightDir); pipe.lightW.copy(sky.lightDir); pipe.lightC.copy(sky.light); }
  else { lights.sun.intensity = 0; pipe.lightW.subVectors(lights.spots[0].position, lights.spots[0].target.position).normalize(); }
  city?.update(dt, S.player.pos, cam); lab?.update(dt, S.player.pos); extra?.update?.(dt); 
  pipe.render(scene, cam, dt); K.ready = true;
}
requestAnimationFrame(frame);
