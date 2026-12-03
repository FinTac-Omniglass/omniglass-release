import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shapeHead, shapeModule, shapeShip } from '../tools/extract/salvagegear.js';

const ini = new Map([['item_h', 'Baler Salvage Head'], ['item_m', 'Trawler Scraper Module'], ['item_p', '<= PLACEHOLDER =>']]);

test('a head keeps its short name and slot count, templates and placeholders are dropped', () => {
  assert.deepEqual(shapeHead({ key: 'Salvage_Head_standard', nameKey: '@item_h', size: 2, slots: 2 }, ini), { key: 'Salvage_Head_standard', name: 'Baler', size: 2, slots: 2 });
  assert.equal(shapeHead({ key: 'Salvage_Head_Template', nameKey: '@item_h', size: 2, slots: 2 }, ini), null);
  assert.equal(shapeHead({ key: 'Salvage_Head_x', nameKey: '@item_p', size: 2, slots: 2 }, ini), null);
});

test('a scraper module reads its three numbers and sheds the word Module', () => {
  assert.deepEqual(shapeModule({ key: 'Salvage_Modifier_Scraper_Large', nameKey: '@item_m', speed: 0.05, radius: 6, eff: 0.6 }, ini), { key: 'Salvage_Modifier_Scraper_Large', name: 'Trawler', speed: 0.05, radius: 6, eff: 0.6 });
  assert.equal(shapeModule({ key: 'Salvage_Modifier_Scraper_Large', nameKey: '@item_m' }, ini), null);
});

test('a ship counts repeated heads and a ship with none is dropped', () => {
  assert.deepEqual(shapeShip({ key: 'v', name: 'Drake Vulture', heads: ['a', 'a'] }).heads, [{ key: 'a', count: 2 }]);
  assert.equal(shapeShip({ key: 'x', name: 'Cutlass', heads: [] }), null);
});
