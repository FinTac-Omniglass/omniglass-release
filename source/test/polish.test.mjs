import test from 'node:test';
import assert from 'node:assert/strict';
import { slotLabel, chanceStep } from '../src/blueprints/model.js';
import { pipsFor, withUnlocks } from '../src/reputation/model.js';

test('a blueprint class becomes a short slot label', () => {
  assert.equal(slotLabel('Char_Armor_Torso'), 'Torso');
  assert.equal(slotLabel('Char_Armor_Helmet'), 'Helmet');
  assert.equal(slotLabel('WeaponAttachment'), 'Attachment');
  assert.equal(slotLabel('WeaponPersonal'), 'FPS weapon');
  assert.equal(slotLabel('Char_Armor_Hands'), 'Hands');
  assert.equal(slotLabel('SomeNewThing'), 'Some new thing');
  assert.equal(slotLabel(''), '');
});

test('drop chance maps to a 0-10 bar and any real chance shows at least one step', () => {
  assert.equal(chanceStep(0), 0);
  assert.equal(chanceStep(0.02), 1);
  assert.equal(chanceStep(0.143), 1);
  assert.equal(chanceStep(0.5), 5);
  assert.equal(chanceStep(1), 10);
  assert.equal(chanceStep(7), 10);
  assert.equal(chanceStep(NaN), 0);
});

const ladder = (id, names, used = []) => ({ id, faction: id, scope: 'Standing', standings: names.map((n, i) => ({ name: n, min: i * 100, gated: false })), used });

test('pips fill up to the chosen rank and stay empty when none is set', () => {
  const l = ladder('a', ['Neutral', 'Jr', 'Sr']);
  assert.deepEqual(pipsFor(l, 'Jr').map((p) => p.on), [true, true, false]);
  assert.deepEqual(pipsFor(l, '').map((p) => p.on), [false, false, false]);
  assert.deepEqual(pipsFor(l, 'Gone').map((p) => p.on), [false, false, false]);
});

test('the unlock filter keeps only ladders a blueprint contract asks a rank on', () => {
  const ls = [ladder('a', ['x'], ['x']), ladder('b', ['y'], [])];
  assert.deepEqual(withUnlocks(ls).map((l) => l.id), ['a']);
});
