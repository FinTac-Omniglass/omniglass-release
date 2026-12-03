import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBlueprints, norm } from '../src/blueprints/model.js';
import { parseWatch, toggleWatch, watchSummary, MAX_WATCH } from '../src/blueprints/watch.js';

const bp = parseBlueprints(JSON.stringify({ build: '4.10.3', items: [
  { n: 'Pyro Core', t: 'Armor', g: '1', m: [{ c: 'HH', p: 0.2, t: 'Locked job', w: '', need: [{ l: 'A|S', r: 'Sr' }] }, { c: 'HH', p: 0.1, t: 'Open job', w: '', need: [] }] },
  { n: 'Arrow Gun', t: 'Weapon', g: '2', m: [] },
  { n: 'Rank Gun', t: 'Weapon', g: '2', m: [{ c: 'X', p: 0.5, t: 'Rank job', w: '', need: [{ l: 'A|S', r: 'Jr' }] }] },
] }));
const ladders = [{ id: 'A|S', faction: 'A', scope: 'S', standings: [{ name: 'Applicant', min: 0 }, { name: 'Jr', min: 10 }, { name: 'Sr', min: 50 }], used: ['Jr', 'Sr'] }];

test('watch list: parsed safely, toggled, and capped', () => {
  assert.deepEqual(parseWatch('nope'), []); assert.deepEqual(parseWatch('{"keys":["a",5,"b"]}'), ['a', 'b']);
  assert.deepEqual(toggleWatch(['a'], 'b'), ['a', 'b']); assert.deepEqual(toggleWatch(['a', 'b'], 'a'), ['b']);
  const full = Array.from({ length: MAX_WATCH }, (_, i) => 'k' + i); assert.deepEqual(toggleWatch(full, 'new'), full);
});
test('summary: received wins; otherwise the best contract at your ranks', () => {
  const ev = [{ type: 'blueprint', name: 'Arrow Gun' }];
  const s = watchSummary({ items: bp.items, watch: [norm('Pyro Core'), norm('Arrow Gun'), norm('Rank Gun'), 'missing'], events: ev, ladders, choices: { 'A|S': 'Jr' } });
  assert.equal(s.length, 3);
  assert.deepEqual([s[0].st, s[0].via, s[0].p], ['open', 'HH: Open job', 10]);   // the open contract beats the locked one
  assert.equal(s[1].got, true);
  assert.deepEqual([s[2].st, s[2].need], ['open', 'Jr']);
});
test('summary: locked and unset states, and a blueprint with no contract', () => {
  const only = (name, choices) => watchSummary({ items: bp.items, watch: [norm(name)], events: [], ladders, choices })[0];
  assert.equal(only('Rank Gun', { 'A|S': 'Applicant' }).st, 'locked'); assert.equal(only('Rank Gun', {}).st, 'unset');
  assert.equal(only('Arrow Gun', {}).st, 'none');
});
