import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { digits, parse } from '../../src/ai/parse.ts';
import { invalid } from '../../src/ai/schema.ts';
const tools = JSON.parse(readFileSync(new URL('../../shared/tools.json', import.meta.url)));
const foot = { suited: false, flying: false, bench: false }, bench = { ...foot, bench: true }, worn = { ...foot, suited: true }, air = { ...worn, flying: true };
const T = (say, want, x = foot) => { const got = parse(say, x); assert.deepEqual(got.map((c) => [c.name, c.input]), want, `"${say}" -> ${JSON.stringify(got)}`); for (const c of got) assert.equal(invalid(tools, c), null, say); };

test('the example commands of the brief', () => {
  T('Open the helmet.', [['helmet', { open: true }]]);
  T('Show me the internal structure.', [['view', { mode: 'ghost' }]]);
  T('Disassemble the left arm.', [['disassemble', { region: 'left arm' }]]);
  T('Rebuild the entire suit.', [['rebuild', { region: 'suit' }]]);
  T('Run a complete system diagnostic.', [['diagnostics', {}]]);
  T('How much energy do we have left?', [['report', { topic: 'energy' }]]);
  T('Activate flight mode.', [['flight_mode', { mode: 'hover' }]], worn);
  T('Take me to the tallest building.', [['navigate', { place: 'tallest building' }]], air);
  T('Maintain this altitude.', [['altitude', { action: 'hold' }]], air);
  T('Land on that rooftop.', [['land', { where: 'looked_at' }]], air);
  T('Return to the laboratory.', [['navigate', { place: 'laboratory' }]], air);
  T('Show me the city map.', [['map', { open: true }]]);
  T('Switch to thermal vision.', [['vision', { mode: 'thermal' }]], worn);
  T('Increase propulsion power.', [['power', { change: 15 }]], air);
});
test('everyday variants', () => {
  T('hey aegis, could you close the visor please', [['helmet', { open: false }]], worn);
  T('take off the suit', [['suit', { action: 'off' }]], worn); T('take off', [['launch', {}]], worn); T('put the armor on', [['suit', { action: 'on' }]]); T('suit up', [['suit', { action: 'on' }]]);
  T('climb two hundred and fifty meters', [['altitude', { action: 'change', metres: 250 }]], air); T('descend to 80 metres', [['altitude', { action: 'set', metres: 80 }]], air); T('hold altitude at 1.2 km', [['altitude', { action: 'hold', metres: 1200 }]], air);
  T('set power to 80%', [['power', { percent: 80 }]], air); T('full power', [['power', { percent: 130 }]], air); T('explode it to 40 percent', [['explode', { percent: 40 }]], bench); T('close the exploded view', [['explode', { percent: 0 }]], bench);
  T('remove the left palm thruster', [['remove_part', { part: 'left palm thruster' }]], bench); T('inspect the core', [['inspect_part', { part: 'core' }]], bench); T('isolate the faceplate', [['inspect_part', { part: 'faceplate', isolate: true }]], bench); T('open the chest', [['panels', { open: true }]], bench); T('separate the fingers', [['disassemble', { region: 'hands' }]], bench);
  T('make it rain', [['environment', { weather: 'rain' }]]); T('what is the weather', [['report', { topic: 'environment' }]]); T('set the time to 6 pm', [['environment', { hour: 18 }]]); T('make it night', [['environment', { hour: 21.5 }]]);
  T('switch to third person', [['camera', { mode: 'third' }]]); T('paint the suit red', [['finish', { target: 'primary', colour: '#8c1f1c' }]]); T('engage high speed', [['flight_mode', { mode: 'highspeed' }]], air); T('land', [['land', { where: 'here' }]], air); T('land on the nearest helipad', [['navigate', { place: 'nearest helipad', land: true }]], air); T('fly to halden spire', [['navigate', { place: 'halden spire' }]], air); T('stop', [['flight_mode', { mode: 'hover' }]], air); T('mark the airport on the map', [['mark_place', { place: 'airport' }]]);
});
test('several orders in one sentence', () => {
  T('close the helmet and launch', [['helmet', { open: false }], ['launch', {}]], worn); T('rebuild the left arm and the right arm', [['rebuild', { region: 'left arm' }], ['rebuild', { region: 'right arm' }]], bench); T('Remove the faceplate, then put it back.', [['remove_part', { part: 'faceplate' }], ['fit_part', { part: 'faceplate' }]], bench);
});
test('context gives "it" and "there" a meaning', () => { T('put it back', [['fit_part', { part: 'left_forearm' }]], { ...bench, part: 'left_forearm' }); T('go there', [['navigate', { place: 'Halden Spire' }]], { ...air, place: 'Halden Spire' }); });
test('questions and chatter are not taken for orders', () => { for (const s of ['Why did you open the helmet?', 'should I land?', 'do you like flying', 'good morning', '', '...', 'how do I take off the suit']) T(s, []); });
test('number words', () => { assert.equal(digits('two thousand five hundred metres'), '2500 metres'); assert.equal(digits('one hundred and five'), '105'); });
test('bad tool input is refused', () => { const bad = (name, input) => assert.ok(invalid(tools, { name, input })); bad('nope', {}); bad('explode', {}); bad('explode', { percent: '50' }); bad('explode', { percent: 500 }); bad('explode', { percent: NaN }); bad('view', { mode: 'pink' }); bad('finish', { target: 'primary', colour: 'red;}' }); bad('helmet', { open: true, extra: 1 }); bad('helmet', { constructor: 1, open: true }); });
