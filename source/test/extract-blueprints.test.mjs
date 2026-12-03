import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIni } from '../tools/extract/locations.js';
import { shapeBlueprint, shapePool, buildBlueprints, appBlueprints, isUnnamed } from '../tools/extract/blueprints.js';

const ini = parseIni('slot_frame=Frame\r\nitem_name=Test Pistol\r\n');
const names = { r1: 'ResourceType.Iron', e1: 'EntityClassDefinition.Gem_Item', c1: 'BlueprintCategoryRecord.FPSWeapons' };
const ctx = {
  ini, ref: (p) => names[p?.$ref] || '',
  resourceName: (n) => n.split('.')[1],
  itemName: () => 'Shiny Gem',
  product: () => ({ cls: 'test_pistol', name: 'Test Pistol', type: 'WeaponPersonal', sub: 'Small', size: 1, grade: 2, manufacturer: 'ACME' }),
  prop: (p) => (p?.$ref === 'p1' ? { key: 'Weapon FireRate', label: 'Fire Rate', unit: '%.2f RPM' } : null),
};
const bp = {
  category: { $ref: 'c1' }, blueprintName: '@LOC_PLACEHOLDER', processSpecificData: { entityClass: { $ref: 'x' } },
  tiers: [{ recipe: { costs: { craftTime: { days: 0, hours: 1, minutes: 2, seconds: 3 }, mandatoryCost: { count: 2, options: [
    { nameInfo: { displayName: '@slot_frame', debugName: 'FRAME' }, count: 1, context: [{ gameplayPropertyModifiers: { gameplayPropertyModifiers: [{ gameplayPropertyRecord: { $ref: 'p1' }, valueRanges: [{ startQuality: 0, endQuality: 1000, modifierAtStart: 0.88, modifierAtEnd: 1.12 }, null] }, { gameplayPropertyRecord: { $ref: 'unknown' }, valueRanges: [] }] } }, null],
      options: [{ resource: { $ref: 'r1' }, quantity: { standardCargoUnits: 0.0200000001 }, minQuality: 0 }, null] },
    { nameInfo: { debugName: 'LENS' }, count: 1, context: [], options: [{ entityClass: { $ref: 'e1' }, quantity: { count: 3 }, minQuality: 100 }] },
  ] } } } }],
};

test('shapeBlueprint: product, category, craft time, slots, resources and quality ranges', () => {
  const b = shapeBlueprint({ id: 'g1', name: 'CraftingBlueprintRecord.BP_CRAFT_test_pistol', bp }, ctx);
  assert.equal(b.name, 'Test Pistol'); assert.equal(b.key, 'BP_CRAFT_test_pistol'); assert.equal(b.cls, 'test_pistol');
  assert.equal(b.type, 'WeaponPersonal'); assert.equal(b.category, 'FPSWeapons'); assert.equal(b.sec, 3723);
  assert.equal(b.slots.length, 2);
  assert.deepEqual(b.slots[0].resources, [{ n: 'Iron', kind: 'resource', scu: 0.02, qty: null, minq: 0 }]);
  assert.deepEqual(b.slots[0].mods, [{ key: 'Weapon FireRate', label: 'Fire Rate', unit: '%.2f RPM', ranges: [{ q0: 0, q1: 1000, m0: 0.88, m1: 1.12 }] }]);
  assert.equal(b.slots[0].name, 'Frame', 'localized slot name'); assert.equal(b.slots[1].name, 'LENS', 'falls back to the debug name');
  assert.deepEqual(b.slots[1].resources, [{ n: 'Shiny Gem', kind: 'item', scu: null, qty: 3, minq: 100 }]);
});

test('shapeBlueprint survives empty and null-filled input', () => {
  const b = shapeBlueprint({ id: 'g2', name: 'CraftingBlueprintRecord.Empty', bp: { tiers: [null], category: null } }, { ...ctx, product: () => null });
  assert.equal(b.name, 'Empty'); assert.deepEqual(b.slots, []); assert.equal(b.sec, 0);
});

test('pools: weights are kept and every blueprint learns which pools can give it', () => {
  const byId = new Map([['a', { id: 'g1' }], ['b', { id: 'g2' }]]);
  const pool = shapePool({ name: 'BlueprintPoolRecord.POOL_1', data: { blueprintRewards: [{ weight: 1, blueprintRecord: { $ref: 'a' } }, { weight: 3, blueprintRecord: { $ref: 'b' } }, { weight: 1, blueprintRecord: { $ref: 'missing' } }, null] } }, byId);
  assert.deepEqual(pool, { key: 'POOL_1', items: [{ id: 'g1', w: 1 }, { id: 'g2', w: 3 }] });
  const all = buildBlueprints([{ id: 'g1', name: 'B', key: 'k1' }, { id: 'g2', name: 'A', key: 'k2' }, { id: 'g3', name: 'C', key: 'k3' }], [pool]);
  assert.deepEqual(all.map((x) => x.name), ['A', 'B', 'C']);
  assert.deepEqual(all[0].pools, [{ pool: 'POOL_1', w: 3, of: 4 }]); assert.deepEqual(all[2].pools, []);
});

import { siteBlueprints, siteMod, LOWER_IS_BETTER } from '../tools/extract/blueprints.js';
test('site shape: list item, detail groups with modifiers, piecewise curves, reward-pool unlocks', () => {
  const all = [
    { id: 'g1', key: 'BP_A', name: 'Alpha', cls: 'alpha', type: 'WeaponPersonal', sub: 'Small', grade: 2, sec: 90,
      slots: [{ name: 'Frame', need: 1, resources: [{ n: 'Iron', kind: 'resource', scu: 0.02, qty: null, minq: 0 }], mods: [
        { key: 'Weapon Recoil Kick', label: 'Recoil Kick', unit: '', ranges: [{ q0: 0, q1: 1000, m0: 1.4, m1: 0.6 }] },
        { key: 'Health MaxHealth', label: 'Integrity', unit: '', ranges: [{ q0: 0, q1: 500, m0: 0.8, m1: 1 }, { q0: 501, q1: 1000, m0: 1, m1: 1.2 }] },
        { key: 'Empty', label: 'No ranges', unit: '', ranges: [] }] }],
      pools: [{ pool: 'BP_MISSIONREWARD_Giver_Haul_Pyro', w: 1, of: 4 }, { pool: 'BP_REWARD_x_01', w: 1, of: 1 }] },
    { id: 'g0', key: 'GlobalGenericDismantle', name: 'GlobalGenericDismantle', cls: '', slots: [], pools: [] },
  ];
  const s = siteBlueprints(all, '4.10.2');
  assert.equal(s.list.length, 1); assert.equal(s.build, '4.10.2');
  assert.deepEqual(s.list[0], { id: 'g1', key: 'BP_A', name: 'Alpha', cls: 'alpha', type: 'WeaponPersonal', sub: 'Small', grade: '2', sec: 90, def: false, miss: 2, ing: [{ n: 'Iron', k: 'resource', scu: 0.02, q: null }] });
  const d = s.detail.g1;
  assert.equal(d.groups[0].key, 's0'); assert.equal(d.groups[0].mods.length, 2, 'a modifier with no ranges is dropped');
  assert.equal(d.groups[0].mods[0].better, 'lower'); assert.equal(d.groups[0].mods[0].curve, 'linear');
  assert.equal(d.groups[0].mods[1].curve, 'piecewise'); assert.equal(d.groups[0].mods[1].ranges.length, 2);
  assert.deepEqual(d.groups[0].kids, [{ kind: 'resource', name: 'Iron', scu: 0.02, qty: null, minq: 0 }]);
  assert.equal(d.missions[0].chance, 1); assert.equal(d.missions[0].list[0].title, 'Giver · Haul · Pyro'); assert.equal(d.missions[0].list.length, 2); assert.equal(s.list[0].miss, 2);
  assert.equal(siteMod({ key: 'k', label: 'k', ranges: [] }), null); assert.ok(LOWER_IS_BETTER.has('Weapon Spread'));
});

test('app file: one line per blueprint with its contracts, rank needs pointing at ladder ids', () => {
  const all = [{ name: 'Zed Gun', type: 'WeaponGun', grade: 2, cls: 'z', slots: [], pools: [{ pool: 'P1', w: 1, of: 4 }] }, { name: 'Alpha Armor', type: 'Armor', grade: null, cls: 'a', slots: [], pools: [] }, { name: 'generic', slots: [] }];
  const contracts = [
    { pool: 'P1', contractor: 'Acme', title: 'Haul', where: ['Pyro'], chance: 0.5, need: [{ fac: 'FactionReputation_A', scopeKey: 'Scope_S', rank: 'Senior' }, { fac: '', scopeKey: 'x', rank: 'ignored' }] },
    { pool: 'P1', contractor: 'Acme', title: 'Haul', where: ['Pyro'], chance: 0.5, need: [] },
  ];
  const app = appBlueprints(all, '4.10.2', contracts);
  assert.equal(app.build, '4.10.2'); assert.deepEqual(app.items.map((i) => i.n), ['Alpha Armor', 'Zed Gun']);
  const z = app.items[1];
  assert.equal(z.g, '2'); assert.equal(z.m.length, 1, 'the same contract is listed once');
  assert.deepEqual(z.m[0], { c: 'Acme', p: 0.125, t: 'Haul', w: 'Pyro', need: [{ l: 'FactionReputation_A|Scope_S', r: 'Senior' }] });
  assert.equal(app.items[0].g, '');
});

test('unnamed items (placeholder labels, raw class ids) are not listed, real names are kept', () => {
  assert.ok(isUnnamed('<= PLACEHOLDER =>')); assert.ok(isUnnamed('RADR_RSI_S04_Polaris')); assert.ok(isUnnamed(''));
  assert.ok(!isUnnamed("5MA 'Chimalli'")); assert.ok(!isUnnamed('Testudo Arms')); assert.ok(!isUnnamed('P6-LR Sniper Rifle'));
  const app = appBlueprints([{ name: '<= PLACEHOLDER =>', slots: [], cls: 'c', pools: [] }, { name: 'Real Gun', slots: [], cls: 'g', pools: [] }], '', []);
  assert.deepEqual(app.items.map((i) => i.n), ['Real Gun']);
});

test('app blueprints: tags are kept only when present, merged across duplicate contracts, and never leak the merge key', () => {
  const all = [{ id: 'g', key: 'k', name: 'Tagged Gun', cls: 'c', type: 'WeaponGun', grade: 1, slots: [], pools: [{ pool: 'P1', w: 1, of: 1 }] }];
  const base = { pool: 'P1', contractor: 'Acme', title: 'Haul', where: ['Pyro'], chance: 1, need: [] };
  const m = appBlueprints(all, '', [{ ...base, illegal: true }, { ...base, chain: true }, { ...base, title: 'Plain' }]).items[0].m;
  assert.deepEqual(m.find((x) => x.t === 'Haul').f, ['illegal', 'chain']);
  assert.equal('f' in m.find((x) => x.t === 'Plain'), false); assert.equal(m.some((x) => 'k' in x), false);
});
