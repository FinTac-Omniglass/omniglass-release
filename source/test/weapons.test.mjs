import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sequenceRate, shapeWeapon } from '../tools/extract/weapons.js';

const e = (delay, extra = {}) => ({ delay, unit: 'RPM', rep: 1, kind: 'Single', pellets: 1, fireRate: delay, ...extra });

test('three barrels at 750 RPM fire 750 shots a minute together, not 2250', () => {
  const s = sequenceRate([e(750), e(750), e(750)]);
  assert.equal(Math.round(s.fireRate), 750);
  assert.equal(s.barrels, 3);
  assert.equal(s.uneven, false);
});

test('unequal delays give the cycle rate: shots in the cycle over the cycle time', () => {
  const s = sequenceRate([e(800, { fireRate: 800 }), e(450, { fireRate: 750 }), e(450, { fireRate: 750 })]);
  assert.equal(Math.round(s.fireRate), 527);
  assert.equal(s.uneven, true);
});

test('an entry whose own fire rate disagrees with its delay is flagged and keeps the other reading', () => {
  const s = sequenceRate([e(900, { fireRate: 500 }), e(900, { fireRate: 500 })]);
  assert.equal(Math.round(s.fireRate), 900);
  assert.equal(Math.round(s.altRate), 500);
  assert.equal(s.uneven, true);
});

test('repetitions repeat the shot inside the cycle', () => {
  const s = sequenceRate([e(600, { rep: 2 }), e(300)]);
  assert.equal(Math.round(s.fireRate), 3 * 60 / (2 * 0.1 + 0.2));
});

test('rocket pods (seconds), bursts and zero delays are not shown a rate', () => {
  assert.equal(sequenceRate([{ delay: 0, unit: 'Seconds', rep: 1, kind: 'Single', pellets: 1, fireRate: 60 }]), null);
  assert.equal(sequenceRate([e(200, { kind: 'Burst' })]), null);
  assert.equal(sequenceRate([e(0)]), null);
  assert.equal(sequenceRate([]), null);
});

test('a sequence weapon is shaped like any other, with its barrel count and no uneven flag when the data agrees', () => {
  const w = shapeWeapon({ nameKey: 'item_NameX', descKey: 'item_DescX', type: 'WeaponGun', sub: 'Gun', size: 2, grade: 1, modes: [{ name: 'Sequence', fireRate: 750, pellets: 1, barrels: 3, uneven: false }], mag: 0, ammo: { speed: 1495, damage: { DamageEnergy: 26.244 } } });
  assert.equal(w.rpm, 750);
  assert.equal(w.barrels, 3);
  assert.equal(w.dps, 328);
  assert.equal(w.uneven, undefined);
});

test('an uneven sequence also reports the alternative rate and DPS', () => {
  const w = shapeWeapon({ nameKey: 'item_NameY', descKey: 'item_DescY', type: 'WeaponGun', sub: 'Gun', size: 1, grade: 1, modes: [{ name: 'Sequence', fireRate: 900, pellets: 1, barrels: 2, uneven: true, altRate: 500 }], mag: 0, ammo: { speed: 1000, damage: { DamagePhysical: 18 } } });
  assert.equal(w.uneven, true);
  assert.equal(w.rpm, 900);
  assert.equal(w.rpmAlt, 500);
  assert.equal(w.dps, 270);
  assert.equal(w.dpsAlt, 150);
});
