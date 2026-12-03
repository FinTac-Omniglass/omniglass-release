import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIni } from '../tools/extract/locations.js';
import { shapeElement, shapeComposition, shapeProvider } from '../tools/extract/mining.js';

const ini = parseIni('dep_iron=Iron (Ore)\r\nres_iron=Iron\r\n');
const names = { r1: 'ResourceType.Iron', e1: 'MineableElement.Iron_Ore', e2: 'MineableElement.Gold_Ore', h1: 'HarvestablePreset.Mining_Common_Iron', h2: 'HarvestablePreset.GroundVehicleMining_X' };
const ctx = { ini, ref: (p) => names[p?.$ref] || '', resourceName: (p) => (p?.$ref === 'r1' ? 'Iron' : ''), compositionOf: (p) => (p?.$ref === 'h1' ? 'CommonShipMineables_Iron' : '') };

test('element: instability, resistance, optimal window and rounding', () => {
  const e = shapeElement({ name: 'MineableElement.Iron_Ore' }, { resourceType: { $ref: 'r1' }, elementInstability: 50, elementResistance: -0.7000000001, elementOptimalWindowMidpoint: 0.6, elementOptimalWindowMidpointRandomness: 0.15, elementOptimalWindowThinness: -0.9, elementExplosionMultiplier: -20, elementClusterFactor: 0.6 }, ctx);
  assert.deepEqual(e, { key: 'Iron_Ore', name: 'Iron', instability: 50, resistance: -0.7, window: { mid: 0.6, jitter: 0.15, thin: -0.9 }, explosion: -20, cluster: 0.6 });
});

test('composition: localized deposit name and ore ranges; unknown elements and nulls are dropped', () => {
  const c = shapeComposition({ name: 'MineableComposition.CommonShipMineables_Iron' }, { depositName: '@dep_iron', minimumDistinctElements: 2, compositionArray: [
    { mineableElement: { $ref: 'e1' }, minPercentage: 9.7, maxPercentage: 15.7, probability: 1 }, { mineableElement: { $ref: 'nope' }, minPercentage: 1, maxPercentage: 2, probability: 1 }, null] }, ctx);
  assert.equal(c.deposit, 'Iron (Ore)'); assert.equal(c.minDistinct, 2);
  assert.deepEqual(c.elements, [{ el: 'Iron_Ore', min: 9.7, max: 15.7, p: 1 }]);
});

test('provider: body from the name, per-group shares add up to 1, composition attached', () => {
  const p = shapeProvider({ name: 'HarvestableProviderPreset.HPP_Stanton4a' }, { harvestableGroups: [
    { groupName: 'SpaceShip_Mineables', groupProbability: 6, harvestables: [{ harvestable: { $ref: 'h1' }, relativeProbability: 30 }, { harvestable: { $ref: 'h2' }, relativeProbability: 10 }, { harvestable: { $ref: 'gone' }, relativeProbability: 5 }] }, null] }, ctx);
  assert.equal(p.body, 'Stanton4a'); assert.equal(p.groups.length, 1);
  const g = p.groups[0];
  assert.equal(g.group, 'SpaceShip_Mineables'); assert.equal(g.weight, 6);
  assert.deepEqual(g.rocks, [{ rock: 'Mining_Common_Iron', comp: 'CommonShipMineables_Iron', share: 0.75 }, { rock: 'GroundVehicleMining_X', comp: '', share: 0.25 }]);
});

test('provider with nothing in it is survived', () => {
  assert.deepEqual(shapeProvider({ name: 'HarvestableProviderPreset.HPP_Empty' }, {}, ctx), { key: 'HPP_Empty', body: 'Empty', groups: [] });
});
