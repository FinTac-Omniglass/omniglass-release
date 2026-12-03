import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLadders, status, cleanChoices } from '../src/reputation/model.js';

const file = JSON.stringify({ build: '4.10.2', ladders: [
  { id: 'A|S', faction: 'Acme', scope: 'Standing', ceiling: 100, standings: [{ name: 'Sr', min: 50, gated: false }, { name: 'Jr', min: 10, gated: false }, { name: 'Applicant', min: 0, gated: false }, { name: 'Elite', min: 90, gated: true }], used: ['Elite', 'Jr', 'Sr'] },
  { id: 'B|S', faction: 'Beta', scope: 'Hauling', standings: [{ name: 'Master', min: 5 }], used: ['Master'] },
  { nope: true }, null,
] });

test('ladders: read, standings sorted by minimum, junk skipped', () => {
  const d = parseLadders(file);
  assert.equal(d.build, '4.10.2'); assert.equal(d.ladders.length, 2);
  assert.deepEqual(d.ladders[0].standings.map((s) => s.name), ['Applicant', 'Jr', 'Sr', 'Elite']);
  assert.equal(d.ladders[1].ceiling, null);
});
test('ladders: a bad file gives a plain message', () => {
  assert.throws(() => parseLadders('not json'), /not valid JSON/);
  assert.throws(() => parseLadders('{"v":1}'), /no ladders/);
});
test('status: which ranks are open at the chosen rank, and what comes next', () => {
  const l = parseLadders(file).ladders[0];
  const s = status(l, 'Jr');
  assert.deepEqual(s.rows.map((r) => [r.name, r.ok]), [['Jr', true], ['Sr', false], ['Elite', false]]);
  assert.equal(s.next.name, 'Sr');
  const top = status(l, 'Elite'); assert.ok(top.rows.every((r) => r.ok)); assert.equal(top.next, null);
});
test('status: nothing chosen means nothing is claimed open', () => {
  const l = parseLadders(file).ladders[0];
  const s = status(l, ''); assert.equal(s.set, false); assert.ok(s.rows.every((r) => !r.ok)); assert.equal(s.next, null);
  assert.equal(status(l, 'Renamed Rank').set, false);
});
test('choices: dropped when the ladder or the rank no longer exists', () => {
  const { ladders } = parseLadders(file);
  assert.deepEqual(cleanChoices({ 'A|S': 'Jr', 'A|S2': 'Jr', 'B|S': 'Gone', 'C': 5 }, ladders), { 'A|S': 'Jr' });
  assert.deepEqual(cleanChoices(null, ladders), {});
});
