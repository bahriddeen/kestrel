// Live handles to the running systems. Filled once at boot by main.ts.
import type * as THREE from 'three';
import type { Suit } from '../armor/suit.ts';
import type { Pilot } from '../armor/pilot.ts';
import type { Workshop } from '../armor/workshop.ts';
import type { SuitUp } from '../armor/suitup.ts';
import type { Player } from '../player/player.ts';
import type { Cameras } from '../player/camera.ts';
import type { City } from '../world/city.ts';
import type { Lab } from '../world/lab.ts';
import type { Pipeline } from '../render/pipeline.ts';
import type { Sky } from '../render/sky.ts';
import type { Lights } from '../render/lights.ts';
import type { Effects } from '../fx/effects.ts';

export const G = {} as {
  r: THREE.WebGLRenderer; scene: THREE.Scene; cam: THREE.PerspectiveCamera; pipe: Pipeline; sky: Sky; lights: Lights;
  suit: Suit; pilot: Pilot; workshop: Workshop; suitup: SuitUp; player: Player; cams: Cameras; city: City; lab: Lab; fx: Effects;
  setPreset(p: string): void;
};
