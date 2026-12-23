// The one persistent simulation state. Every system reads and writes this object; UI and HUD only read it.
import { Quaternion, Vector3 } from 'three';

export type Zone = 'lab' | 'shaft' | 'city';
export type Phase = 'foot' | 'suiting' | 'suited';
export type FlightMode = 'grounded' | 'hover' | 'assisted' | 'manual' | 'highspeed' | 'vto' | 'descent' | 'freefall' | 'emergency' | 'autopilot';
export type Vision = 'normal' | 'night' | 'thermal' | 'scan' | 'nav' | 'diag';
export type CamMode = 'first' | 'third' | 'shoulder' | 'cinematic' | 'free' | 'inspect' | 'photo';
export type Weather = 'clear' | 'cloudy' | 'rain' | 'storm' | 'fog';
export type NozzleId = 'palmL' | 'palmR' | 'bootL' | 'bootR' | 'backL' | 'backR';

export interface Nozzle {
  installed: boolean;
  thrust: number; // N, measured this step
  max: number; // N, after damage and heat derating
  temp: number; // deg C
  pos: Vector3; // world position of the exit plane
  dir: Vector3; // world exhaust direction; the force on the suit is -dir * thrust
}
const nozzle = (max: number): Nozzle => ({ installed: true, thrust: 0, max, temp: 28, pos: new Vector3(), dir: new Vector3(0, -1, 0) });

export interface Landmark {
  id: string;
  name: string;
  kind: 'lab' | 'tower' | 'helipad' | 'rooftop' | 'park' | 'airport' | 'bridge' | 'site' | 'waterfront' | 'district';
  pos: Vector3; // landing point: standing height on the surface
  height: number;
}

/** Fixed world layout shared by the laboratory (underground) and the city (surface). Metres, Y up. */
export const WORLD = {
  labFloor: -60,
  armor: new Vector3(0, -60, 0), // centre of the assembly platform
  shaft: new Vector3(0, 0, -44), // vertical launch shaft axis
  shaftRadius: 6.5,
  elevator: new Vector3(21, 0, -4), // lift shaft axis; surface kiosk sits above it
  half: 4000, // the city spans [-half, half] on X and Z
  water: -4,
};

export const S = {
  ready: false,
  paused: false,
  t: 0,
  dt: 0,
  zone: 'lab' as Zone,
  phase: 'foot' as Phase,
  workshop: false, // inspecting / disassembling the armour
  helmet: 0, // 0 closed .. 1 open (animated)
  helmetTarget: 0,
  camMode: 'first' as CamMode,
  vision: 'normal' as Vision,
  hudBoot: 0, // 0 off .. 1 fully initialised
  menu: null as null | 'pause' | 'map' | 'chat' | 'terminal' | 'photo',

  player: {
    pos: new Vector3(3.6, -60, 7.5), // feet
    vel: new Vector3(),
    quat: new Quaternion(), // body attitude
    angVel: new Vector3(),
    acc: new Vector3(), // measured, m/s2
    yaw: Math.PI, // view yaw: forward = (sin yaw, 0, cos yaw)
    pitch: 0,
    onGround: true,
    inWater: false,
    altitude: 0, // above sea-level datum (street level)
    agl: 0, // above the surface below
    speed: 0,
    stepPhase: 0,
  },

  suit: {
    capacity: 3.6e9, // J (1000 kWh)
    energy: 3.6e9, // J
    draw: 0, // W, measured
    drawAvg: 4000, // W, smoothed for endurance estimates
    coreTemp: 41,
    mass: 0, // kg, sum of installed components (+ pilot when worn)
    integrity: 1,
    mode: 'grounded' as FlightMode,
    flying: false,
    stabilize: true,
    power: 1, // pilot thrust limiter 0.3..1.3
    boost: 0,
    gForce: 1,
    charging: false,
    holdAltitude: null as number | null,
    nozzles: {
      palmL: nozzle(2100), palmR: nozzle(2100), bootL: nozzle(6200), bootR: nozzle(6200), backL: nozzle(2600), backR: nozzle(2600),
    } as Record<NozzleId, Nozzle>,
    flaps: 0,
    stabilizerTorque: 0,
  },

  nav: {
    target: null as Landmark | null,
    path: [] as Vector3[],
    distance: 0,
    eta: 0,
    landing: false,
  },

  env: {
    hour: 17.4,
    timeRate: 1 / 60, // hours of game time per real second * 60 (1/60 => 1 game minute per second)
    weather: 'clear' as Weather,
    cloud: 0.35, rain: 0, wet: 0, fog: 0, // blended 0..1
    wind: new Vector3(3, 0, 1.5),
    flash: 0, // lightning light, 0..1
    night: 0, // 0 day .. 1 night
    airTemp: 18,
  },

  warnings: [] as { id: string; text: string; level: 1 | 2 | 3 }[],
  landmarks: [] as Landmark[],
  stats: { flightTime: 0, distance: 0, topSpeed: 0, maxAltitude: 0, landings: 0, photos: 0, visited: [] as string[] },
  perf: { fps: 60, cpu: 0, calls: 0, tris: 0, scale: 1, geometries: 0, textures: 0 },
};

type Events = {
  toast: string;
  ui: void;
  impact: { speed: number; pos: Vector3; what: string };
  footstep: { suited: boolean; pos: Vector3; surface: string };
  sound: { name: string; pos?: Vector3; gain?: number; rate?: number };
  lightning: { pos: Vector3; distance: number };
  zone: Zone;
  mode: FlightMode;
  landed: { speed: number };
  say: string; // the assistant speaks this line
  save: void;
};
const subs = new Map<string, Set<(p: any) => void>>();
export function on<K extends keyof Events>(k: K, fn: (p: Events[K]) => void) {
  let set = subs.get(k);
  if (!set) subs.set(k, (set = new Set()));
  set.add(fn);
  return () => void set!.delete(fn);
}
export function emit<K extends keyof Events>(k: K, ...p: Events[K] extends void ? [] : [Events[K]]) {
  subs.get(k)?.forEach((fn) => fn(p[0]));
}

/** Something the player can use with E when close to it. */
export interface Interactable {
  id: string;
  pos: Vector3;
  radius: number;
  label: () => string | null; // null = not available right now
  act: () => void;
}
export const interactables: Interactable[] = [];
