import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIni } from '../tools/extract/locations.js';
import { effectsOf, shapeLaser, shapeModule, shapeShip, laserFallbackName, moduleFallbackName } from '../tools/extract/mininggear.js';

const ini = parseIni('n_ok=Hofstede-S1 Mining Laser\r\nn_mod=Rime Module\r\nn_bad=S0 Helix\r\n');
test('effects: only the stats a record sets, zero and null dropped, rounded', () => {
  assert.deepEqual(effectsOf({ laserInstability: 10, resistanceModifier: -30.004, optimalChargeWindowSizeModifier: null, shatterdamageModifier: 0, filter: 30 }), { instability: 10, resistance: -30, filter: 30 });
  assert.deepEqual(effectsOf(null), {});
});
test('laser: localized name, fallback name for placeholders, stand-ins dropped', () => {
  const fx = { laserInstability: 10, resistanceModifier: -30 };
  assert.deepEqual(shapeLaser({ key: 'Mining_Laser_SHIN_Hofstede_S1', nameKey: '@n_ok', size: 1, slots: 2, fx }, ini), { key: 'Mining_Laser_SHIN_Hofstede_S1', name: 'Hofstede-S1 Mining Laser', size: 1, slots: 2, fx: { instability: 10, resistance: -30 } });
  assert.equal(shapeLaser({ key: 'Mining_Laser_THCN_Helix_S0', nameKey: '@n_bad', size: 0, slots: 3, fx }, ini).name, 'Helix-S0 Mining Laser');
  assert.equal(shapeLaser({ key: 'Mining_Laser_TEST', nameKey: '@n_ok', size: 2, slots: 4, fx }, ini), null);
  assert.equal(shapeLaser({ key: 'Mining_Laser_S1_Template', nameKey: '@n_ok', size: 1, slots: 3, fx }, ini), null);
  assert.equal(shapeLaser({ key: 'Mining_Laser_MPUV_Arm', nameKey: '@n_ok', size: 1, slots: 2, fx: {} }, ini), null); // changes nothing
  assert.equal(laserFallbackName('Mining_Laser_SHIN_Klein_S2'), 'Klein-S2 Mining Laser');
});
test('module: passive on attach, active with charges, template dropped, " Module" trimmed', () => {
  assert.deepEqual(shapeModule({ key: 'Mining_Modules_Active_Rime', nameKey: '@n_mod', charges: 10, activation: 'ActivateOnDemand', fx: { resistanceModifier: -24.8 } }, ini),
    { key: 'Mining_Modules_Active_Rime', name: 'Rime', kind: 'active', charges: 10, vehicle: false, fx: { resistance: -24.8 } });
  const p = shapeModule({ key: 'Mining_Modules_Passive_Focus_MK1', nameKey: '@missing', charges: 1, activation: 'ActivateOnAttach', fx: { optimalChargeWindowSizeModifier: 30 } }, ini);
  assert.equal(p.kind, 'passive'); assert.equal(p.charges, 0); assert.equal(p.name, 'Focus MK1');
  assert.equal(shapeModule({ key: 'Mining_Modules', charges: 3, activation: 'ActivateOnDemand', fx: {} }, ini), null);
  assert.equal(shapeModule({ key: 'Mining_Modules_VehicleMod_ROCds', charges: 0, activation: 'ActivateOnDemand', fx: { optimalChargeWindowRateModifier: 20 } }, ini).vehicle, true);
  assert.equal(moduleFallbackName('Mining_Modules_Active_Brandt'), 'Brandt');
});
test('ship: counts lasers per size and key, none means no row', () => {
  const s = shapeShip({ key: 'ARGO_MOLE', name: 'Argo MOLE', lasers: [{ key: 'A2', size: 2 }, { key: 'A2', size: 2 }, { key: 'H2', size: 2 }] });
  assert.deepEqual(s, { key: 'ARGO_MOLE', name: 'Argo MOLE', size: 2, lasers: [{ size: 2, key: 'A2', count: 2 }, { size: 2, key: 'H2', count: 1 }] });
  assert.equal(shapeShip({ key: 'X', name: 'X', lasers: [] }), null);
});
