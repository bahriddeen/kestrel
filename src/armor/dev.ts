import * as THREE from 'three';
import { Suit } from './suit.ts';
import { Pilot } from './pilot.ts';
/** Studio view of the suit alone (dev.html?m=armor). */
export default async function (scene: THREE.Scene, K: any) {
  const suit = new Suit(); await suit.load(() => {}); scene.add(suit.root, suit.skin);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(6, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#2a2b2b', roughness: 0.35, metalness: 0.2 })); floor.receiveShadow = true; scene.add(floor);
  const env = new THREE.Scene(); env.background = new THREE.Color('#0d0f10');
  const soft = (x: number, y: number, z: number, w: number, h: number, c: string, i: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 1, 0); env.add(m); };
  soft(-4, 4, 4, 3, 4, '#fff4e4', 9); soft(5, 2.5, 1, 1.2, 5, '#dcefff', 8); soft(2, 3, -5, 4, 1.5, '#ffe2c0', 7); soft(-5, 1, -3, 1, 4, '#cfeee6', 6); soft(0, 7, 0, 5, 5, '#ffffff', 3); soft(0, -2, 0, 9, 9, '#3a3632', 0.6);
  scene.environment = new THREE.PMREMGenerator(K.r).fromScene(env, 0.02).texture;
  const [a, b] = K.lights.spots; a.position.set(-3, 4.2, 4); a.target.position.set(0, 1, 0); a.intensity = 160; a.angle = 0.45; b.position.set(3.5, 3, -3.5); b.target.position.set(0, 1.2, 0); b.color.set('#cfe6ff'); b.intensity = 140; b.angle = 0.5;
  suit.rig.j.upperarm_L.rotation.z = 0.2; suit.rig.j.upperarm_R.rotation.z = -0.2; suit.rig.j.shoulder_L.rotation.z = 0.12; suit.rig.j.shoulder_R.rotation.z = -0.12;
  K.view = (x: number, y: number, z: number, tx: number, ty: number, tz: number, fov = 40) => { K.cam.position.set(x, y, z); K.cam.lookAt(tx, ty, tz); K.cam.fov = fov; K.pipe.cut(); };
  const pilot = new Pilot(); await pilot.load(suit.rig); pilot.group.visible = false; scene.add(pilot.group); K.pilot = pilot; K.hide = (re: string, a = 0) => suit.comps.forEach((c) => (c.alphaTo = new RegExp(re).test(c.id) ? a : 1));
  return Object.assign(suit, { set: (s: number) => suit.comps.forEach((c) => (c.sep = s)) });
}
