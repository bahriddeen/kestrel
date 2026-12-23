// Runs tool calls, from the offline parser or the online model, through the real command layer. The result text is what truly happened.
import defs from '../../shared/tools.json';
import { S } from '../core/state.ts';
import { act, describe, findPart, findPlace, mins, type Result } from '../core/actions.ts';
import { G } from '../core/game.ts';
import { endurance } from '../armor/systems.ts';
import { photoMode, setMenu } from '../core/loop-keys.ts';
import { LAB_MARK } from '../player/nav.ts';
import { invalid, type Call, type Tool } from './schema.ts';
import type { Ctx } from './parse.ts';

const tools = defs as unknown as Tool[], no = (msg: string): Result => ({ ok: false, msg }), ok = (msg: string): Result => ({ ok: true, msg });
export const memory: Pick<Ctx, 'part' | 'region' | 'place'> = {};
const clock = () => `${String(Math.floor(S.env.hour)).padStart(2, '0')}:${String(Math.floor((S.env.hour % 1) * 60)).padStart(2, '0')}`;
const part = (q: string, f: (c: NonNullable<ReturnType<typeof findPart>>) => Result): Result => { const c = findPart(q); if (!c) return no(`I found no component matching ${q}.`); memory.part = c.id; return f(c); };
const place = (q: string, f: (l: NonNullable<ReturnType<typeof findPlace>>) => Result): Result => { const l = findPlace(q); if (!l) return no(`I have no place called ${q} on the map.`); memory.place = l.name; return f(l); };
const gone = (m: number) => (m > 950 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);

const RUN: Record<string, (i: any) => Result> = {
  helmet: (i) => act.helmet(i.open), suit: (i) => ({ on: act.suitUp, off: act.suitDown, replay: act.replay, reverse: act.reverse })[i.action as 'on'](), workshop: (i) => act.bench(i.open), explode: (i) => act.explode(i.percent), view: (i) => act.view(i.mode), section: (i) => act.section(i.on, i.axis, i.position), panels: (i) => act.panels(i.open), layers: (i) => act.layers(i.hidden),
  disassemble: (i) => { memory.region = i.region; return act.strip(i.region); }, rebuild: (i) => { memory.region = i.region; return act.rebuild(i.region); }, remove_part: (i) => part(i.part, (c) => act.detach(c.id)), fit_part: (i) => part(i.part, (c) => act.attach(c.id)), inspect_part: (i) => part(i.part, (c) => act.inspect(c.id, !!i.isolate)),
  part_details: (i) => part(i.part, (c) => { const d = describe(c); return ok(`${d.name}. ${d.purpose} ${d.material}. ${d.massKg} kilograms, ${d.powerW} watts, ${d.temperatureC} degrees, condition ${d.condition}. ${d.fitted ? `Connected to ${d.connected.slice(0, 3).join(', ').toLowerCase()}.` : 'It is not fitted.'}`); }),
  repair: () => act.repair(), diagnostics: () => act.diagnostics(), finish: (i) => act.look(i.target, i.colour), flight_mode: (i) => act.fly(i.mode), launch: () => act.launch(), land: (i) => (i.where === 'looked_at' ? act.landThere() : act.land()), navigate: (i) => place(i.place, (l) => act.goto(l, i.land ?? true)), mark_place: (i) => place(i.place, (l) => act.mark(l)), cancel_route: () => act.cancelNav(),
  altitude: (i) => (i.action === 'release' ? act.hold(false) : i.action === 'hold' ? act.hold(true, i.metres) : i.metres === undefined ? no('How many metres?') : act.climb(i.action === 'set' ? i.metres - S.player.altitude : i.metres)),
  power: (i) => (i.percent === undefined && i.change === undefined ? no('How much power?') : act.power(i.percent ?? S.suit.power * 100 + i.change)), stabiliser: (i) => act.stabilise(i.on), vision: (i) => act.vision(i.mode),
  camera: (i) => { if (i.mode === 'photo') { if (S.menu !== 'photo') photoMode(true); return ok('Photo mode.'); } return act.camera(i.mode); }, map: (i) => { setMenu(i.open ? 'map' : null); return ok(i.open ? 'City map.' : 'Map closed.'); }, shutter: (i) => act.iris(i.open),
  environment: (i) => { const r = [i.weather && act.weather(i.weather), i.hour !== undefined && act.time(i.hour)].filter(Boolean) as Result[]; return r.length ? ok(r.map((x) => x.msg).join(' ')) : no('Tell me the weather or the hour.'); },
  report: (i) => { switch (i.topic) {
    case 'environment': return ok(`${{ clear: 'Clear', cloudy: 'Cloudy', rain: 'Rain', storm: 'Storm', fog: 'Fog' }[S.env.weather]}, ${clock()}, ${Math.round(S.env.airTemp)} degrees outside, wind ${S.env.wind.length().toFixed(0)} metres per second.`);
    case 'places': { const p = S.player.pos; return ok([LAB_MARK, ...S.landmarks].map((l) => `${l.name} (${l.kind}, ${gone(Math.hypot(l.pos.x - p.x, l.pos.z - p.z))})`).join(', ') + '.'); }
    case 'parts': return ok(G.suit.comps.map((c) => c.label + (c.attached ? '' : ' (off)')).join(', ') + '.');
    case 'location': return act.where(); default: return (act as any)[i.topic](); } },
  save: () => act.save(),
};
export function runTool(c: Call): Result { const bad = invalid(tools, c); if (bad) return no(bad); try { return RUN[c.name](c.input); } catch (e) { console.error(e); return no(`That failed: ${(e as Error).message}`); } }
export const toolNames = () => Object.keys(RUN);

/** Live state sent along with an online question. */
export function telemetry() {
  const s = S.suit, p = S.player; return { place: S.zone === 'lab' ? 'laboratory' : S.zone === 'shaft' ? 'launch shaft' : G.city.districtAt(p.pos.x, p.pos.z), suit: { foot: 'not worn', suiting: 'assembling', suited: 'worn' }[S.phase], benchOpen: S.workshop, selectedPart: G.workshop.sel?.label ?? null, looseParts: G.workshop.loose, helmet: S.helmetTarget > 0.5 ? 'open' : 'closed', mode: s.mode, flying: s.flying, speedKmh: Math.round(p.speed * 3.6), altitudeM: Math.round(p.altitude), aboveSurfaceM: Math.round(p.agl), verticalMs: +p.vel.y.toFixed(1), energyPct: +((s.energy / s.capacity) * 100).toFixed(1), flightTimeLeft: s.flying ? mins(endurance()) : null, coreC: Math.round(s.coreTemp), integrityPct: Math.round(s.integrity * 100), powerPct: Math.round(s.power * 100), stabiliser: s.stabilize, vision: S.vision, camera: S.camMode, destination: S.nav.target?.name ?? null, etaS: Math.round(S.nav.eta) || null, weather: S.env.weather, time: clock(), warnings: S.warnings.map((w) => w.text) };
}
