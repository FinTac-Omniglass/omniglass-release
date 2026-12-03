import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBlueprints, ownedNames, contractState, search, contractsFor, typesOf, norm } from '../src/blueprints/model.js';
import { parseLadders } from '../src/reputation/model.js';

const ladders = parseLadders(JSON.stringify({ ladders: [{ id: 'A|S', faction: 'Acme', scope: 'Standing', standings: [{ name: 'Jr', min: 10 }, { name: 'Sr', min: 50 }], used: ['Jr', 'Sr'] }] })).ladders;
const file = JSON.stringify({ build: '4.10.2', items: [
  { n: "5MA 'Chimalli'", t: 'Shield', g: '3', m: [
    { c: 'Acme', p: 0.2, t: 'Open job', w: '', need: [] },
    { c: 'Acme', p: 0.1, t: 'Senior job', w: 'Pyro', need: [{ l: 'A|S', r: 'Sr' }] },
    { c: 'Acme', p: 0.3, t: 'Junior job', w: '', need: [{ l: 'A|S', r: 'Jr' }] } ] },
  { n: '10-Series Greatsword Cannon', t: 'WeaponGun', g: '1', m: [] }, { nope: 1 }, null,
] });

test('parse: items read, junk skipped, names normalised for matching', () => {
  const d = parseBlueprints(file);
  assert.equal(d.items.length, 2); assert.equal(d.items[0].key, norm("5MA 'Chimalli'"));
  assert.throws(() => parseBlueprints('x'), /not valid JSON/); assert.throws(() => parseBlueprints('{}'), /no items/);
});
test('owned: names from blueprint events, matched without punctuation or case', () => {
  const o = ownedNames([{ type: 'blueprint', name: "5ma chimalli" }, { type: 'mission', name: 'x' }, { type: 'blueprint' }]);
  assert.ok(o.has(norm("5MA 'Chimalli'"))); assert.equal(o.size, 1);
});
test('contract state: open with no need, unset until a rank is chosen, locked below, open at or above', () => {
  const [open, sr, jr] = parseBlueprints(file).items[0].m;
  assert.equal(contractState(open, ladders, {}), 'open');
  assert.equal(contractState(jr, ladders, {}), 'unset');
  assert.equal(contractState(jr, ladders, { 'A|S': 'Jr' }), 'open');
  assert.equal(contractState(sr, ladders, { 'A|S': 'Jr' }), 'locked');
  assert.equal(contractState(sr, ladders, { 'A|S': 'Sr' }), 'open');
  assert.equal(contractState({ need: [{ l: 'gone', r: 'x' }] }, ladders, {}), 'unset');
});
test('contracts: open first, then by chance', () => {
  const item = parseBlueprints(file).items[0];
  assert.deepEqual(contractsFor(item, ladders, { 'A|S': 'Jr' }).map((c) => [c.t, c.state]), [['Junior job', 'open'], ['Open job', 'open'], ['Senior job', 'locked']]);
});
test('search: every word, type, not-owned and contract-only filters', () => {
  const { items } = parseBlueprints(file);
  assert.equal(search(items, { q: 'chim 5ma' }).length, 1);
  assert.equal(search(items, { q: 'cannon' })[0].t, 'WeaponGun');
  assert.equal(search(items, { type: 'Shield' }).length, 1);
  assert.equal(search(items, { notOwned: true, owned: new Set([items[0].key]) }).length, 1);
  assert.equal(search(items, { onlyContracts: true }).length, 1);
  assert.deepEqual(typesOf(items), ['Shield', 'WeaponGun']);
});

test('owned only shows just the blueprints you own', async () => {
  const { search } = await import('../src/blueprints/model.js');
  const items = [{ key: 'a', n: 'Alpha', t: 'x', g: '1', m: [] }, { key: 'b', n: 'Beta', t: 'x', g: '1', m: [] }];
  const owned = new Set(['b']);
  assert.deepEqual(search(items, { onlyOwned: true, owned }).map((i) => i.key), ['b']);
  assert.deepEqual(search(items, { notOwned: true, owned }).map((i) => i.key), ['a']);
  assert.equal(search(items, { owned }).length, 2);
});
