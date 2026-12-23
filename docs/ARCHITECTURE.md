# KESTREL architecture and module contract

KESTREL is an **original** powered-armour simulator. Everything in it is our own design: the KESTREL suit (slate-blue
metal shells with rust-copper and cream ceramic plates, a dark visor and an amber core; no film model is used or traced), the
AEGIS assistant, Kestrel Works (the laboratory) and the fictional city of Meridian, its cars and people included. Do not add names, logos, likenesses, liveries,
buildings, sounds or interface designs from any film, comic, game or brand. Real-world landmarks are also out: invent.

## Stack
three 0.188 (WebGL2, reversed depth, `src/render/pipeline.ts`), Rapier 3D compat, React 19 for panels, Vite 8, TypeScript
(strict, `erasableSyntaxOnly`: no enums, no parameter properties, no namespaces; import paths end in `.ts`/`.tsx`).

## Conventions
- Metres, kilograms, seconds, Y up. Street level is y = 0, water y = -4, laboratory floor y = -60. North is -Z, east is +X.
- Models face +Z. View yaw 0 looks along +Z: forward = (sin yaw, 0, cos yaw).
- `S` (`src/core/state.ts`) is the single simulation state. Read it freely; write only what your module owns.
- Events: `on(...)` / `emit(...)`. Things usable with E: push to `interactables`.
- Colliders: `addBox/addCylinder/addMesh/removeCollider` from `src/core/physics.ts` (static, tagged by surface name).
- `WORLD` in state.ts holds the fixed layout shared by the lab (underground) and the city (surface).

## Rendering rules
- HDR linear. Emissive values may exceed 1 (lamps 4-20). Bloom and auto exposure do the rest.
- Opaque meshes on layer 0, transparent/additive on layer 1 (`sortLayers(root)` does it). Transparent materials: `depthWrite: false`. Never use `transmission`.
- Extend built-in materials with `patch(material, {...})` from `src/render/shared.ts`. It injects the shared uniforms `U`
  (uTime, uWet, uRain, uNight, uFlash, uWind, uSunDir, uSunColor). Declare the ones you use in `fHead`/`vHead`
  (note: `uSky, uFog, uSunDir, uSunColor` are already declared in fragment shaders because `scene.fog` is on).
- Screen-space reflections: pass `ssr: '<0..1 expression>'` (include fresnel, e.g. `.9 * pow(1. - abs(dot(normal, normalize(vViewPosition))), 3.)`).
- `hot(object)` marks heat sources (people, engines, boilers) for thermal vision.
- Light count is fixed: do NOT add three lights in modules. Fake local light with emissive surfaces, light cones and shader terms.
  The engine owns: 1 cascaded sun, 2 shadowed spots, 6 point lights, 1 hemisphere light.
- MAX 16 texture units per material. Prefer procedural GLSL to textures.
- Budget at the `high` preset on an Apple M3 Pro at 1512x982: 60 fps; city about 350 draw calls and 2.5 M triangles in view; lab about 250 calls. Merge and instance aggressively.
- Per-frame code allocates nothing.

## Modules
| File | Owner of |
| --- | --- |
| `src/main.ts` | boot, zones, game loop |
| `src/armor/*` | suit asset, rig, components, disassembly, suit-up; `gait.ts` holds the walking and running numbers, `pose.ts` puts them on the body |
| `src/player/*` | walking, flight physics, cameras |
| `src/world/lab.ts` | laboratory, robot arms, lift, doors, launch shaft |
| `src/world/city.ts` (+ `city/*`) | city, streaming, traffic, people, airport, mountains, map; `street.ts` draws cars and people, `walk.ts` holds how people move |
| `src/audio/*` | all sound: synthesis, the mix, and `recorded.ts` for the ElevenLabs recordings in `public/assets/sfx` |
| `src/ai/*` | AEGIS assistant, commands, speech |
| `src/ui/*` | HUD canvas, React panels |
| `src/core/actions.ts` | `act.*`, the one path every command takes |
| `shared/tools.json` | commands AEGIS may run, shared by the parser and the online model |
| `.github/workflows/pages.yml` | tests, builds and publishes the web version on every push to `main` |
| `server/*` | local server, not part of the web version: static files, Claude chat (`ai.mjs`), ElevenLabs speech (`voice.mjs`) |

### Models
`npm run assets` runs four Blender scripts in `assets/blender` and writes to `public/assets`. `kit.py` is shared by all, `street.py` by the last two.

| Script | Makes | Content |
| --- | --- | --- |
| `build.py` | `kestrel.glb`, `kestrel.json` | the suit, 152 parts |
| `pilot.py` | `pilot.glb` | the pilot under it |
| `cars.py` | `cars.bin` | sedan, SUV, hatchback, taxi, van, truck, bus: `<name>0` close (about 30,000 triangles, bus 52,000), `1` middle (4,000 to 5,000), `2` far and shadow (about 400), `0g` glass |
| `people.py` | `people.bin` | eight dressed people: `p<n>0` (about 16,000), `1` (2,500), `2` (400) |

A `.bin` file is a 4-byte length, a JSON list of meshes (`name -> attribute -> [byte offset, count]`), then the raw arrays. `cars.py -- <folder> 0 4` builds only those types.

### Cars and people
- `Fleet` and `Crowd` in `street.ts` sort everything into instanced pools every frame. Cars change model at 18 and 70 m, people at 11 and 36 m; only the light stand-ins cast shadows.
- People have 13 joints. `walk.ts` bakes one step cycle and one standing loop from the suit's own `gait.ts` into a small texture; the vertex shader reads it. The joint positions there and in `people.py` must match (a unit test checks it).
- A walker's phase advances with the distance covered, so feet do not slide. `sidestep()` leads people round the player.

### City API (`src/world/city.ts`)
```ts
export class City {
  group: THREE.Group;                       // add to scene; main toggles .visible
  landmarks: Landmark[];                    // at least 14, varied kinds, exact landing points
  constructor(quality: { density: number });
  prewarm(p: Vector3): void;                // synchronously build everything needed around p (loading screen / teleport)
  update(dt: number, p: Vector3, cam: THREE.PerspectiveCamera): void; // streaming, traffic, people, signals
  groundHeight(x: number, z: number): number;      // walkable/water surface at street level (river = WORLD.water)
  roofHeight(x: number, z: number): number;        // highest solid surface at x,z
  maxHeight(ax: number, az: number, bx: number, bz: number, width: number): number; // tallest solid in a corridor (autopilot)
  isWater(x: number, z: number): boolean;
  mapCanvas: HTMLCanvasElement;              // 1024x1024 top-down map of [-4000,4000]^2, north up, dark cartographic style
  districtAt(x: number, z: number): string;  // display name
}
```
### Lab API (`src/world/lab.ts`)
```ts
export class Lab {
  group: THREE.Group;                        // everything underground plus shaft and surface kiosk
  surface: THREE.Group;                      // the parts visible outdoors (shaft rim, iris door, kiosk); stays visible in the city
  platform: THREE.Group;                     // turntable; the suit stands at its origin. World (0,-60,0)
  keyLight: { pos: Vector3; target: Vector3; color: number; intensity: number; angle: number }[]; // 2 entries for the engine's shadowed spots
  points: { pos: Vector3; color: number; intensity: number; distance: number }[]; // up to 6
  rects: { pos: Vector3; look: Vector3; w: number; h: number; color: number; intensity: number }[]; // glowing soft boxes, not three lights
  update(dt: number, p: Vector3): void;
  setPlatform(height: number, angle: number): void;      // metres above floor (0..0.6), radians
  armTarget(i: number, p: Vector3 | null, grip: number): void; // robot arm i (0..5) reaches p (world) with IK; null = return home
  setIris(open: number): void;               // surface shutter 0..1 (colliders follow)
  setMood(k: number): void;                  // 0 normal .. 1 dimmed dramatic lighting for suit-up
  irisOpen: number;
}
```
### Audio API (`src/audio/audio.ts`)
```ts
export const audio: {
  start(): Promise<void>;                    // call from a user gesture
  update(dt: number, cam: THREE.Camera): void; // reads S: engines, wind, rain, city, lab hum, alarms
  play(name: string, o?: { pos?: Vector3; gain?: number; rate?: number }): void;
  setMaster(v: number): void;
  duck(on: boolean): void;                   // lower everything while AEGIS speaks
  readonly running: boolean;
};
```
