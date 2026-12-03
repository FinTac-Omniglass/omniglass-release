import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gunRates } from '../tools/extract/weapons.js';

const ini = new Map([['item_NameA', 'CF-227 Badger Repeater'], ['item_NameB', 'Test Cannon'], ['item_NameC', '@LOC_PLACEHOLDER']]);
const items = [
  { key: 'item_NameA', type: 'WeaponGun', size: 2, rpm: 750, dps: 328, perShot: 26.24, barrels: 3 },
  { key: 'item_NameB', type: 'WeaponGun', size: 3, rpm: 900, dps: 270, perShot: 18, barrels: 2, uneven: true, rpmAlt: 500, dpsAlt: 150 },
  { key: 'item_NameC', type: 'WeaponGun', size: 1, rpm: 100, dps: 50, perShot: 30 },
  { key: 'item_NameD', type: 'WeaponGun', size: 1, rpm: 100, dps: 50, perShot: 30 },
  { key: 'item_NameA', type: 'WeaponPersonal', size: 1, rpm: 100, dps: 50, perShot: 30 }
];

test('only ship guns with a readable name and a DPS are written, with barrels and the second reading when uneven', () => {
  const r = gunRates(items, ini, '4.10.3');
  assert.equal(r.build, '4.10.3');
  assert.deepEqual(r.guns.map((g) => g.n), ['CF-227 Badger Repeater', 'Test Cannon']);
  assert.equal(r.guns[0].barrels, 3);
  assert.equal(r.guns[0].uneven, undefined);
  assert.equal(r.guns[1].dpsAlt, 150);
});
