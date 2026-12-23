import type * as THREE from 'three';
import type { Mesher } from './kit.ts';
import type { Decals } from './decals.ts';

/** Shared builders. Each Mesher ends up as one draw call. */
export interface Ctx {
  A: Mesher; // hall shell
  B: Mesher; // casts shadows: gantry, platform surround, arm rails
  D: Mesher; // hall floor
  E: Mesher; // furniture, terminals, benches
  T: Mesher; // test cell
  L: Mesher; // corridor and launch bay
  H: Mesher; // launch shaft
  O: Mesher; // outdoors: rim, kiosk (daylight material)
  G: Mesher; // glass indoors
  GO: Mesher; // glass outdoors
  text: Decals; launchText: Decals; outText: Decals;
  group: THREE.Group; surface: THREE.Group;
  mat: THREE.MeshStandardMaterial; matOut: THREE.MeshStandardMaterial; glass: THREE.Material;
}
