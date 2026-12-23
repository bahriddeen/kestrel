// Boot and frame loop. Order inside a frame: input -> commands -> world -> body -> armour -> camera -> effects -> interface -> picture.
import * as THREE from 'three';
import { S, WORLD, emit } from './core/state.ts';
import { G } from './core/game.ts';
import { addCylinder, initPhysics, removeCollider, world, type RAPIER } from './core/physics.ts';
import { progress, savers, settings, type Preset } from './core/settings.ts';
import { damp } from './core/math.ts';
import { endInput, hold, initInput, mouse, pollInput, tap } from './core/input.ts';
import { act, aimPoint, sys, updateDiag } from './core/actions.ts';
import { bindView, handleKeys, nearest, registerSuitInteractions, setMenu } from './core/loop-keys.ts';
import { Pipeline, detectPreset } from './render/pipeline.ts';
import { Sky } from './render/sky.ts';
import { Lights } from './render/lights.ts';
import { U } from './render/shared.ts';
import { Suit } from './armor/suit.ts';
import { Pilot } from './armor/pilot.ts';
import { Systems } from './armor/systems.ts';
import { Workshop } from './armor/workshop.ts';
import { SuitUp } from './armor/suitup.ts';
import { SU, setCut } from './armor/materials.ts';
import { Player } from './player/player.ts';
import { Cameras } from './player/camera.ts';
import { Effects } from './fx/effects.ts';
import { Lab, labActions } from './world/lab.ts';
import { loadStreet } from './world/city/street.ts';
import { City } from './world/city.ts';
import { audio } from './audio/audio.ts';
import { Hud } from './ui/hud.ts';
import { mountUI, boot } from './ui/app.tsx';
import { assistant } from './ai/assistant.ts';

const canvas = document.getElementById('view') as HTMLCanvasElement, next = () => new Promise<void>((r) => setTimeout(r, 0));
async function start() {
  mountUI(); const step = async (k: number, t: string) => { boot(k, t); await next(); await next(); };
  await step(0.02, 'Starting the renderer');
  const r = (G.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', reversedDepthBuffer: true, stencil: false, preserveDrawingBuffer: false }));
  r.shadowMap.enabled = true; r.info.autoReset = false; await initPhysics();
  const scene = (G.scene = new THREE.Scene()); scene.fog = new THREE.FogExp2(0, 0.0001); const cam = (G.cam = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.08, 40000));
  const pipe = (G.pipe = new Pipeline(r)), lights = (G.lights = new Lights(scene)); if (progress?.env) { S.env.hour = progress.env.hour ?? S.env.hour; S.env.weather = progress.env.weather ?? S.env.weather; } savers.env = () => ({ hour: S.env.hour, weather: S.env.weather }); if (progress?.stats) Object.assign(S.stats, progress.stats);
  const sky = (G.sky = new Sky(r)); G.setPreset = (p) => { settings.gfx.preset = p as Preset | 'auto'; const q = p === 'auto' ? detectPreset(r) : (p as Preset); pipe.setPreset(q); lights.quality(pipe.q); }; const pq = settings.gfx.preset === 'auto' ? detectPreset(r) : settings.gfx.preset; pipe.setPreset(pq); lights.quality(pipe.q); scene.add(sky.dome);
  await step(0.08, 'Building the laboratory'); const lab = (G.lab = new Lab()); scene.add(lab.group, lab.surface);
  await step(0.2, 'Loading the armour'); const suit = (G.suit = new Suit()); await suit.load((k) => boot(0.2 + 0.18 * Math.min(1, k), 'Loading the armour')); scene.add(suit.root, suit.skin); suit.root.position.copy(WORLD.armor);
  await step(0.4, 'Fitting the undersuit'); const joints = await fetch('/assets/kestrel.json').then((x) => x.json()).then((d) => d.joints), player = (G.player = new Player(suit, joints)), pilot = (G.pilot = new Pilot()); await pilot.load(player.pilotRig); scene.add(player.pilotRig.root, pilot.group);
  await step(0.52, 'Raising the city'); await loadStreet(); const city = (G.city = new City({ density: pipe.q.density })); scene.add(city.group); S.landmarks = city.landmarks;
  await step(0.72, 'Streets and traffic'); city.prewarm(new THREE.Vector3(WORLD.shaft.x, 0, WORLD.shaft.z));
  await step(0.82, 'Connecting systems'); sys.systems = new Systems(suit); const ws = (G.workshop = new Workshop(suit)); scene.add(ws.group); G.suitup = new SuitUp(); G.suitup.build(); G.cams = new Cameras(cam); const fx = (G.fx = new Effects()); scene.add(fx.group); const hud = new Hud(pipe);
  labActions.diagnostics = () => void act.diagnostics(); labActions.environment = () => { setMenu('terminal'); terminalTab('environment'); }; labActions.missions = () => setMenu('map'); labActions.customize = () => { setMenu('terminal'); terminalTab('finish'); };
  registerSuitInteractions(); initInput(canvas); bindView(canvas); assistant.init();
  // ---- reflections: the room captured once, the sky re-captured as it changes
  await step(0.88, 'Lighting'); S.zone = 'lab' as typeof S.zone; aim(); suit.update(0.016); sky.update(0.016); sky.bakeEnv(); suit.skin.visible = pilot.group.visible = city.group.visible = lab.surface.visible = false;
  const rt = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType }), cc = new THREE.CubeCamera(0.1, 200, rt); cc.position.set(0, -58, 3); cc.layers.enable(1); scene.add(cc); cc.update(r, scene); const labEnv = new THREE.PMREMGenerator(r).fromCubemap(rt.texture).texture; rt.dispose(); scene.remove(cc); suit.skin.visible = pilot.group.visible = true;

  // ---- zone handling
  let armorBody: RAPIER.Collider | null = null; const zoneOf = (): typeof S.zone => { const p = S.camMode === 'free' || S.camMode === 'photo' ? cam.position : S.player.pos, d = Math.hypot(p.x - WORLD.shaft.x, p.z - WORLD.shaft.z); return p.y > -6 ? 'city' : p.y > -56 && d < WORLD.shaftRadius + 2 || (d < 13 && lab.irisOpen > 0.03) ? 'shaft' : 'lab'; };
  function applyZone(force = false) {
    const z = zoneOf(); if (z === S.zone && !force) return showParts(); const was = S.zone; S.zone = z; const lb = z === 'lab'; lights.sun.shadow.autoUpdate = !lb; lights.spots.forEach((s) => (s.shadow.autoUpdate = lb)); scene.environment = lb ? labEnv : sky.env!.texture; if (was !== z) { emit('zone', z); pipe.cut(); } if (!lb && was === 'lab') city.prewarm(S.player.pos); showParts();
  }
  function showParts() { const lb = S.zone === 'lab', p = cam.position, d = Math.hypot(p.x - WORLD.shaft.x, p.z - WORLD.shaft.z); city.group.visible = lab.surface.visible = !lb; lab.group.visible = S.zone !== 'city' || (d < 90 && lab.irisOpen > 0.01) || (p.y < 6 && Math.hypot(p.x - WORLD.elevator.x, p.z - WORLD.elevator.z) < 8); if (lab.lift.riding) lab.surface.visible = lab.group.visible = true; }
  function aim() { // the fixed light rig follows whichever place we are in
    const lb = S.zone === 'lab', sp = lights.spots; if (lb) { lab.keyLight.forEach((l, i) => { sp[i].position.copy(l.pos); sp[i].target.position.copy(l.target); sp[i].color.set(l.color); sp[i].intensity = l.intensity; sp[i].angle = l.angle; }); lights.sun.intensity = 0; pipe.lightW.subVectors(sp[0].position, sp[0].target.position).normalize(); pipe.lightC.set(0.2, 0.2, 0.2); }
    else { sp.forEach((s) => (s.intensity = 0)); lights.sun.color.copy(sky.light); lights.sun.intensity = 1; lights.sun.position.copy(sky.lightDir); pipe.lightW.copy(sky.lightDir); pipe.lightC.copy(sky.light); scene.environment = sky.env!.texture; }
    lab.points.forEach((l, i) => { const s = lights.points[i]; s.position.copy(l.pos); s.color.set(l.color); s.intensity = lb || (S.zone === 'shaft' && i > 3) ? l.intensity : 0; s.distance = l.distance; });
    const N = S.suit.nozzles; [[2, 'bootL', 'bootR'], [3, 'palmL', 'palmR']].forEach(([i, a, b]) => { const p = N[a as 'bootL'], q = N[b as 'bootR'], k = (p.thrust + q.thrust) / (i === 2 ? 9000 : 3200); if (k < 0.02) return; const s = lights.points[i as number]; s.position.addVectors(p.pos, q.pos).multiplyScalar(0.5).addScaledVector(p.dir, 0.45); s.color.copy(SU.uJet.value); s.intensity = Math.min(1.4, k) * 60 * (0.93 + 0.07 * Math.sin(S.t * 61)); s.distance = 16; }); // jets light what they pass
  }
  const warm = async () => { cam.layers.enableAll(); scene.traverse((o) => { if ((o as any).isMesh) o.updateMatrixWorld(); }); await r.compileAsync(scene, cam); cam.layers.set(0); }; // the driver compiles these side by side
  // ---- one hidden frame in each place compiles every shader before play starts
  await step(0.92, 'Compiling shaders'); { const p0 = S.player.pos.clone(); cam.position.set(4, -58, 6); cam.lookAt(0, -59, 0); applyZone(true); setCut(true); await warm(); pipe.render(scene, cam, 0.016); setCut(false); await warm(); pipe.render(scene, cam, 0.016); await next(); S.player.pos.set(0, 30, -44); cam.position.set(0, 40, 0); cam.lookAt(0, 20, -300); S.zone = 'lab'; const v = S.vision; applyZone(true); aim(); await warm(); S.vision = 'thermal'; pipe.render(scene, cam, 0.016); S.vision = v; S.player.pos.copy(p0); S.zone = 'city'; applyZone(true); player.place(p0, Math.PI); }

  let last = performance.now(), cpu = 0; const ft: number[] = []; G.cams.cut(); addEventListener('resize', () => { cam.aspect = innerWidth / innerHeight; pipe.resize(); hud.resize(); });
  function tick(dt: number) {
    S.dt = dt; pollInput(); const frozen = S.menu === 'pause' || S.menu === 'photo'; S.paused = frozen; handleKeys(() => assistant.talk()); if (S.workshop && mouse.wheel) G.workshop.wheel(mouse.wheel); const sd = frozen ? 0 : dt; S.t += sd; U.uTime.value = S.t;
    sky.update(sd); applyZone(); lab.update(sd, S.player.pos); aim(); if (S.zone !== 'lab') city.update(sd, S.player.pos, cam); if (lab.lift.riding) player.place(S.player.pos.clone(), player.bodyYaw);
    const want = S.phase === 'foot'; if (want !== !!armorBody) { if (armorBody) { removeCollider(armorBody); armorBody = null; } else armorBody = addCylinder(0, WORLD.labFloor + 1, 0, 0.46, 2, { tag: 'metal' }); }
    if (!frozen) { G.suitup.update(sd); player.update(sd); }
    if (S.phase === 'foot') { const w = G.workshop; suit.root.position.set(0, WORLD.labFloor + w.lift, 0); suit.root.quaternion.identity(); suitIdle(sd); lab.setPlatform(0, 0); }
    G.workshop.update(sd, cam, S.workshop); if (S.phase !== 'suiting') S.helmet = damp(S.helmet, S.helmetTarget, 7, sd); if (Math.abs(S.helmet - S.helmetTarget) < 0.002) S.helmet = S.helmetTarget; for (const c of suit.comps) if (c.meta.hinge) c.open = !c.attached ? 0 : c.meta.group === 'head' ? S.helmet : S.phase === 'foot' ? damp(c.open, S.workshop && G.workshop.panels ? 1 : 0, 4, sd) : 0;
    suit.root.updateMatrixWorld(true); player.pilotRig.root.updateMatrixWorld(true); suit.update(dt); suit.root.updateMatrixWorld(true); player.readNozzles(); if (!frozen) sys.systems.update(sd); updateDiag(sd);
    if (S.phase === 'suited') { S.hudBoot = Math.min(1, S.hudBoot + sd * 0.4); if (S.helmet > 0.5 && S.vision !== 'normal') S.vision = 'normal'; }
    SU.uPower.value = suit.by.core.attached && S.suit.energy > 0 ? 0.55 + 0.45 * Math.min(1, S.suit.draw / 5e6) + (S.phase === 'suiting' ? S.hudBoot * 0.4 : 0) + settings.look.corePulse * 0.09 * Math.sin(S.t * 2.6) : 0;
    G.cams.update(dt); suit.detail((cam.position.distanceTo(suit.root.position) * Math.tan((cam.fov * Math.PI) / 360)) / 0.6 - 0.4); player.pilotRig.root.updateMatrixWorld(true); fx.update(sd, cam); hud.update(dt, nearest()); assistant.update(dt); audio.update(dt, cam);
  }
  /** The empty suit stands ready on its platform. */
  function suitIdle(dt: number) { const p = player.pose; p.ground = 1; p.vx = p.vz = 0; p.arms = 0; p.lookYaw = p.lookPitch = 0; p.drop = 0; p.fly = p.fall = p.brace = p.vanes = p.flaps = 0; p.footY[0] = p.footY[1] = 0; p.t = 0; player.poser.update(p, dt); }
  function frame(now: number) {
    if (!K.manual) requestAnimationFrame(frame); const raw = now - last; last = now; ft.push(raw); if (ft.length > 45) ft.shift(); S.perf.fps = 1000 / (ft.reduce((a, b) => a + b, 0) / ft.length); const t0 = performance.now(), dt = Math.min(0.05, Math.max(0.001, raw / 1000)); if (S.ready) pipe.adapt(raw);
    cam.aspect = innerWidth / innerHeight; tick(dt); pipe.render(scene, cam, dt); endInput(); cpu = damp(cpu, performance.now() - t0, 3, dt); S.perf.cpu = cpu; K.frames++;
  }
  const K: any = ((window as any).K = { S, G, THREE, act, tap, hold, mouse, settings, sys, world, hud, assistant, setMenu, aimPoint, ready: false, manual: false, frames: 0, step: (n: number, dt = 1 / 60, draw = true) => { for (let i = 0; i < n; i++) { tick(dt); if (draw && i === n - 1) pipe.render(scene, cam, dt); endInput(); K.frames++; } } });
  await step(0.98, 'Ready'); requestAnimationFrame((t) => { last = t; frame(t); }); pipe.fade = 0; const f = () => { pipe.fade = Math.min(1, pipe.fade + 0.02); if (pipe.fade < 1) requestAnimationFrame(f); }; f(); setTimeout(() => { S.ready = K.ready = true; boot(1, ''); }, 300);
}
function terminalTab(t: string) { dispatchEvent(new CustomEvent('terminal', { detail: t })); }
start().catch((e) => { console.error(e); boot(-1, String(e?.message ?? e)); });
