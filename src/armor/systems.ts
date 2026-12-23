// Energy, heat, condition and warnings. Everything the HUD, inspector and assistant report is computed here from the running simulation.
import { Vector3 } from 'three';
import { S, WORLD, emit, on, type NozzleId } from '../core/state.ts';
import { clamp, damp } from '../core/math.ts';
import { cast } from '../core/physics.ts';
import { progress, savers } from '../core/settings.ts';
import type { Component, Suit } from './suit.ts';

/** Which component is which engine. */
export const NOZZLE: Record<NozzleId, { comp: string; max: number; local: Vector3; dir: Vector3 }> = {
  palmL: { comp: 'palm_thruster_L', max: 2100, local: new Vector3(-0.024, -0.052, 0), dir: new Vector3(-1, 0, 0) },
  palmR: { comp: 'palm_thruster_R', max: 2100, local: new Vector3(0.024, -0.052, 0), dir: new Vector3(1, 0, 0) },
  bootL: { comp: 'boot_thruster_L', max: 6200, local: new Vector3(0, -0.092, -0.005), dir: new Vector3(0, -1, 0) },
  bootR: { comp: 'boot_thruster_R', max: 6200, local: new Vector3(0, -0.092, -0.005), dir: new Vector3(0, -1, 0) },
  backL: { comp: 'back_thruster_L', max: 2600, local: new Vector3(0.054, -0.036, -0.187), dir: new Vector3(-0.105, -0.894, -0.436).normalize() },
  backR: { comp: 'back_thruster_R', max: 2600, local: new Vector3(-0.054, -0.036, -0.187), dir: new Vector3(0.105, -0.894, -0.436).normalize() },
};
const dir = new Vector3();
export const NIDS = Object.keys(NOZZLE) as NozzleId[];
/** Jet power for a given thrust: half the exhaust velocity over the drive efficiency. */
export const EXHAUST_V = 520, EFFICIENCY = 0.82;
export const jetPower = (thrust: number) => (thrust * EXHAUST_V) / (2 * EFFICIENCY);
/** Parts without which the suit refuses to close around a pilot. */
export const ESSENTIAL = /^(core|core_housing|chest_frame|pelvis_frame|abdomen_frame|helmet_shell|helmet_liner|faceplate|neck_bellows|neck_ring|chest|pack|femur_frame|tibia_frame|humerus_frame|forearm_frame|palm|palm_thruster|boot_sole|boot_thruster|ankle|knee_joint|shoulder_joint|elbow_joint|wrist)(_[LR])?$/;

export class Systems {
  suit: Suit; scanned = 0; repairing = false; lastAlert = 0; private flare = 0; private t = 0;
  constructor(suit: Suit) {
    this.suit = suit; const p = progress?.suit;
    if (p) { S.suit.energy = clamp(p.energy ?? S.suit.energy, 0, S.suit.capacity); for (const [id, c] of Object.entries(p.condition ?? {})) if (suit.by[id]) suit.by[id].condition = clamp(c as number); }
    savers.suit = () => ({ energy: S.suit.energy, condition: Object.fromEntries(suit.comps.filter((c) => c.condition < 0.999).map((c) => [c.id, +c.condition.toFixed(3)])) });
    on('impact', (e) => this.impact(e.speed, e.pos));
  }
  /** Kinetic damage lands on the parts nearest the contact point; armour plates shield what is behind them. */
  impact(speed: number, pos: Vector3) {
    if (S.phase !== 'suited' || speed < 9) return; const k = clamp((speed - 9) / 70) * 0.55, w = new Vector3();
    for (const c of this.suit.comps) { if (!c.attached) continue; const d = this.suit.worldCenter(c, w).distanceTo(pos), f = Math.exp(-((d / 0.45) ** 2)) * (c.meta.layer === 0 ? 1 : c.meta.layer === 1 ? 0.45 : 0.2); c.condition = clamp(c.condition - k * f, 0.02, 1); }
    this.flare = Math.min(1, this.flare + k);
  }
  missing() { return this.suit.comps.filter((c) => !c.attached); }
  repair() { for (const c of this.suit.comps) c.condition = 1; }

  update(dt: number) {
    const s = S.suit, by = this.suit.by, live = S.phase === 'suited', lab = S.zone === 'lab', amb = lab ? 21 : S.env.airTemp, core = by.core, powered = core.attached && by.core_housing.attached && s.energy > 0; this.t += dt;
    // ---- power: housekeeping by component, then propulsion
    let draw = 0; const speed = S.player.speed, gait = live && !s.flying ? clamp(speed / 6) : 0, load = live ? clamp(Math.abs(s.gForce - 1) / 4) : 0;
    for (const c of this.suit.comps) {
      const m = c.meta; let w = 0; if (powered && c.attached && m.power) { const act = !live ? 0.06 : m.layer >= 2 && m.id !== 'core' && m.id !== 'core_housing' ? 0.12 + 1.4 * gait + 1.1 * load : m.id === 'helmet_liner' || m.id === 'eye' ? 0.3 + 0.7 * S.hudBoot * (1 - S.helmet) + (S.vision === 'normal' ? 0 : 0.6) : m.id === 'core' ? 0.4 : /vane|fin|flap/.test(m.id) ? 0.1 + 2 * s.flaps : 0.55; w = m.power * act; }
      c.watts = w; draw += w;
    }
    for (const id of NIDS) { const n = s.nozzles[id], c = by[NOZZLE[id].comp]; n.installed = c.attached && powered; const w = jetPower(n.thrust); c.watts = w; draw += w; c.throttle = n.thrust / NOZZLE[id].max; }
    s.draw = draw; s.drawAvg = damp(s.drawAvg, draw, 0.35, dt);
    const pad = lab && s.charging; if (powered || pad) s.energy = clamp(s.energy + ((pad ? 9e6 : 0) - draw) * dt, 0, s.capacity);
    if (pad && s.energy >= s.capacity * 0.9995) s.energy = s.capacity;
    if (pad && this.repairing) { let left = 0; for (const c of this.suit.comps) if (c.condition < 1) { c.condition = Math.min(1, c.condition + dt * 0.05); left++; } if (!left) { this.repairing = false; emit('toast', 'Repair complete. All components at 100 %.'); } }
    // ---- heat: each part is one thermal mass, warmed by its losses and its neighbours, cooled by airflow
    const wind = live ? S.player.vel.length() : 0, rho = Math.exp(-Math.max(0, S.player.altitude) / 8500), cool = (4 + 1.9 * Math.sqrt(wind)) * rho, wet = 1 + S.env.rain * 0.5 + (S.player.inWater ? 14 : 0), aero = live && wind > 180 ? ((wind * wind) / 2010) * 0.8 : 0;
    for (const c of this.suit.comps) {
      const m = c.meta, jet = /thruster/.test(m.id), mc = jet ? 420 : Math.max(60, c.mass * 520), area = Math.max(0.004, 2 * (m.size[0] * m.size[1] + m.size[1] * m.size[2]) * 0.5), q = jet ? c.watts * 0.011 : c.watts * 0.32;
      const t0 = amb + (m.layer === 0 ? aero : aero * 0.3), hA = (jet ? 0.09 : area) * (jet ? 26 + cool * 3 : cool + 5) * wet, rad = jet ? 5.67e-8 * 0.8 * 0.05 * ((c.temp + 273) ** 4 - (amb + 273) ** 4) : 0;
      c.temp = clamp(c.temp + ((q - rad) / mc) * dt, -40, 1900); c.temp = t0 + (c.temp - t0) * Math.exp((-hA / mc) * dt);
    }
    const target = amb * 0.3 + 34 + (powered ? Math.min(90, (draw / 1e6) * 9.5) : 0) - Math.min(16, wind * 0.05); s.coreTemp = powered ? damp(s.coreTemp, target, 0.12, dt) : damp(s.coreTemp, amb, 0.02, dt); core.temp = s.coreTemp; by.core_housing.temp = damp(by.core_housing.temp, s.coreTemp * 0.8, 0.3, dt);
    // ---- derived limits
    let sum = 0, mass = 0; for (const c of this.suit.comps) { sum += c.attached ? c.condition * c.mass : 0; mass += c.mass; } s.integrity = sum / mass; s.mass = this.suit.dry + (live ? 82 : 0);
    const hot = 1 - 0.55 * clamp((s.coreTemp - 105) / 25), low = s.energy <= 0 ? 0 : s.energy / s.capacity < 0.03 ? 0.55 : 1;
    for (const id of NIDS) { const n = s.nozzles[id], c = by[NOZZLE[id].comp]; n.temp = c.temp; n.max = n.installed ? NOZZLE[id].max * clamp(0.15 + 0.85 * c.condition) * (1 - 0.5 * clamp((c.temp - 1250) / 350)) * hot * low : 0; }
    this.flare = damp(this.flare, 0, 0.5, dt); this.warn();
  }

  private warn() {
    const w: typeof S.warnings = [], s = S.suit, p = S.player, add = (id: string, text: string, level: 1 | 2 | 3) => w.push({ id, text, level }), pct = s.energy / s.capacity;
    if (S.phase === 'suited') {
      if (pct <= 0) add('energy', 'Power exhausted', 3); else if (pct < 0.05) add('energy', 'Energy critical', 3); else if (pct < 0.15) add('energy', 'Energy low', 2);
      if (s.coreTemp > 115) add('core', 'Core overheating', 3); else if (s.coreTemp > 98) add('core', 'Core temperature high', 2);
      const v = -p.vel.y; if (s.flying && v > 12 && p.agl < v * 3.2 && s.mode !== 'descent') add('sink', p.agl < v * 1.7 ? 'Pull up' : 'Sink rate', p.agl < v * 1.7 ? 3 : 2);
      if (s.flying && p.speed > 40 && s.mode !== 'autopilot') { const h = cast(p.pos, dir.copy(p.vel).normalize(), p.speed * 3.5); if (h && Math.abs(h.normal.y) < 0.7) add('wall', `Obstacle ahead, ${Math.round(h.dist)} m`, h.dist < p.speed * 1.6 ? 3 : 2); }
      if (s.gForce > 7) add('g', `High load ${s.gForce.toFixed(1)} g`, 2);
      for (const id of NIDS) { const n = s.nozzles[id]; if (!n.installed) add('noz' + id, `${this.suit.by[NOZZLE[id].comp].label} offline`, 2); else if (n.temp > 1300) add('hot' + id, `${this.suit.by[NOZZLE[id].comp].label} overtemperature`, 2); }
      const bad = this.suit.comps.filter((c) => c.attached && c.condition < 0.35); if (bad.length) add('dmg', bad.length === 1 ? `${bad[0].label} damaged` : `${bad.length} components damaged`, bad.length > 6 ? 3 : 2);
      if (S.helmet > 0.4 && s.flying && p.speed > 60) add('helmet', 'Helmet open at speed', 2);
      if (Math.max(Math.abs(p.pos.x), Math.abs(p.pos.z)) > WORLD.half * 1.6) add('range', 'Leaving Meridian airspace', 1);
      if (S.env.weather === 'storm' && p.altitude > 900) add('storm', 'Lightning risk', 1);
    }
    S.warnings = w;
  }
  /** Real-time findings for the diagnostic routine, worst first. */
  report() {
    const comps = this.suit.comps, bad = comps.filter((c) => c.attached && c.condition < 0.9).sort((a, b) => a.condition - b.condition), off = this.missing(), hot = comps.filter((c) => c.temp > (/thruster/.test(c.meta.id) ? 900 : 90)).sort((a, b) => b.temp - a.temp);
    return { total: comps.length, attached: comps.length - off.length, off, bad, hot, energy: S.suit.energy / S.suit.capacity, draw: S.suit.drawAvg, coreTemp: S.suit.coreTemp, integrity: S.suit.integrity };
  }
}
export const endurance = () => S.suit.energy / Math.max(1500, S.suit.drawAvg); // seconds
export const condWord = (c: Component) => (c.condition > 0.97 ? 'Nominal' : c.condition > 0.8 ? 'Scuffed' : c.condition > 0.5 ? 'Worn' : c.condition > 0.25 ? 'Damaged' : 'Critical');
