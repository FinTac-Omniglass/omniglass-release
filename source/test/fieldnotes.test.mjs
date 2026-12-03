import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAdditions, parseOn, SOURCES } from '../src/fieldnotes/model.js';
import { LABELS } from '../src/fieldnotes/labels.js';
test('with no blueprint data nothing would change', () => { assert.equal(SOURCES.length, 4); assert.deepEqual(buildAdditions({}), []); assert.deepEqual(buildAdditions({ owned: new Map(), items: [] }), []); });
test('sources merge, later ones win, and malformed pairs are dropped', () => {
  const a = () => [['k1', 'one'], ['bad key', 'x'], ['k2', 'line\nbreak']];
  const b = () => [['k1', 'ONE'], ['k3', 'three']];
  assert.deepEqual(buildAdditions({}, [a, b]), [['k1', 'ONE'], ['k3', 'three']]);
  assert.deepEqual(buildAdditions({}, [() => null]), []);
});
test('Field Notes is off unless the stored value is exactly true; labels are plain text', () => {
  assert.equal(parseOn(null), false); assert.equal(parseOn('1'), false); assert.equal(parseOn('true'), true);
  assert.equal(LABELS.tags.owned, '[BP owned]'); assert.equal(LABELS.master, 'Apply Field Notes to my game');
});

import { blueprintMarks, contractBlueprints } from '../src/fieldnotes/blueprintMarks.js';
import { parseBlueprints, norm } from '../src/blueprints/model.js';
const data = JSON.stringify({ build: 'x', items: [
  { n: 'Alpha Rifle', t: 'w', g: '1', m: [{ c: 'A', p: 0.1, t: 'T1', w: '', need: [], tk: ['Con_T1_Title', 'Con_T1b_Title'] }] },
  { n: 'Beta Helmet', t: 'a', g: '1', m: [{ c: 'A', p: 0.1, t: 'T1', w: '', need: [], tk: ['Con_T1_Title'] }, { c: 'B', p: 0.2, t: 'T2', w: '', need: [], tk: ['Con_T2_Title', 'bad key', 5] }] },
  { n: 'Gamma Core', t: 'c', g: '1', m: [{ c: 'B', p: 0.2, t: 'T3', w: '', need: [] }] },
] });
test('blueprint data keeps only well-formed contract text keys', () => {
  const it = parseBlueprints(data).items;
  assert.deepEqual(it[1].m[1].tk, ['Con_T2_Title']); assert.deepEqual(it[2].m[0].tk, []);
});
test('the blueprint contracts of each title are known, and the title itself carries only reputation', () => {
  const items = parseBlueprints(data).items;
  assert.deepEqual([...contractBlueprints(items).get('Con_T1_Title')].sort(), [norm('Alpha Rifle'), norm('Beta Helmet')].sort());
  for (const [, v] of blueprintMarks({ owned: new Map(), items, titleRep: { Con_T1_Title: '200' } })) assert.ok(!v.includes(LABELS.tags.fresh) && !v.includes(LABELS.tags.owned) && !/ of /.test(v));
});
import { missionDetail } from '../src/fieldnotes/missionDetail.js';
import { enabledSources } from '../src/fieldnotes/model.js';
const dd = JSON.stringify({ build: 'x', items: [
  { n: 'Alpha Rifle', t: 'w', g: '1', m: [{ c: 'A', p: 0.14, t: 'T1', w: '', need: [{ l: 'F|S', r: 'Senior' }], f: ['illegal', 'bogus'], rp: 200, dk: ['Con_T1_Desc'] }] },
  { n: 'Beta Helmet', t: 'a', g: '1', m: [{ c: 'A', p: 0.004, t: 'T1', w: '', need: [], f: ['chain'], dk: ['Con_T1_Desc', 'bad key'] }, { c: 'B', p: 0.2, t: 'T2', w: '', need: [], dk: ['Con_T2_Desc'] }] },
] });
test('mission detail: rank, tags, full blueprint list with owned status and odds, no real line breaks', () => {
  const items = parseBlueprints(dd).items;
  const owned = new Map([[norm('Beta Helmet'), 'Beta Helmet']]);
  const rows = Object.fromEntries(missionDetail({ items, owned, ladders: [{ id: 'F|S', faction: 'Foxwell', scope: 'Patrol' }] }));
  assert.deepEqual(Object.keys(rows).sort(), ['Con_T1_Desc', 'Con_T2_Desc']);
  assert.equal(rows.Con_T1_Desc, '{}\\n\\n--- Field Notes ---\\nPotential blueprints: 2 (1 new, 1 owned)\\n- Alpha Rifle (new) · 14% chance\\n- Beta Helmet (owned) · <1% chance\\n\\nMission details\\nMission type: Illegal, Chain\\nNeeds: Senior (Foxwell, Patrol)');
  assert.equal(rows.Con_T2_Desc, '{}\\n\\n--- Field Notes ---\\nPotential blueprints: 1 (0 new, 1 owned)\\n- Beta Helmet (owned) · 20% chance');
  assert.ok(!/[\r\n]/.test(rows.Con_T1_Desc));
  assert.equal(missionDetail({ items, ladders: null })[0][1].includes('Needs: Senior'), true);
});
test('mission detail: reputation only when asked for and only where the data gives an amount', () => {
  const items = parseBlueprints(dd).items;
  const on = Object.fromEntries(missionDetail({ items, options: { reputation: true } }));
  assert.ok(on.Con_T1_Desc.includes('Reputation: +200')); assert.ok(!on.Con_T2_Desc.includes('Reputation'));
  assert.ok(!Object.fromEntries(missionDetail({ items })).Con_T1_Desc.includes('Reputation'));
});
test('mission detail: a long list is cut and says how many more', () => {
  const items = Array.from({ length: 45 }, (_, n) => ({ n: 'Item ' + n, key: 'item' + n, m: [{ p: 0.01, dk: ['K'], need: [] }] }));
  const v = missionDetail({ items })[0][1];
  assert.equal(v.split('\\n').filter((x) => x.startsWith('- ')).length, 40); assert.ok(v.endsWith('...and 5 more'));
});
test('sections can be switched off one by one', () => {
  assert.equal(enabledSources().length, 4); assert.equal(enabledSources({ missionDetail: false }).length, 3); assert.equal(enabledSources({ blueprintMarks: false, missionDetail: false, weaponStats: false, componentStats: false }).length, 0);
  const items = parseBlueprints(dd).items;
  assert.deepEqual(buildAdditions({ owned: new Map(), items }, enabledSources({ blueprintMarks: false })).map((x) => x[0]), ['Con_T1_Desc', 'Con_T2_Desc']);
});
import { weaponStats, parseWeapons } from '../src/fieldnotes/weaponStats.js';
import { shapeWeapon, damageOf } from '../tools/extract/weapons.js';
test('extractor: damage per shot adds the parts, pellets multiply, test-sized hits and unnamed records are dropped', () => {
  assert.deepEqual(damageOf({ DamagePhysical: 12, DamageEnergy: 0 }), { total: 12, parts: { physical: 12 } });
  const base = { nameKey: 'item_NameX', descKey: 'item_DescX', type: 'WeaponPersonal', sub: 'Medium', size: 2, grade: 1, mag: 40, ammo: { speed: 550, damage: { DamagePhysical: 11 } } };
  const r = shapeWeapon({ ...base, modes: [{ name: 'Single', fireRate: 90, pellets: 8 }] });
  assert.equal(r.perShot, 88); assert.equal(r.pellets, 8); assert.equal(r.dps, 132); assert.equal(r.mag, 40);
  const best = shapeWeapon({ ...base, ammo: { speed: 1, damage: { DamagePhysical: 12 } }, modes: [{ name: 'Single', fireRate: 100, pellets: 1 }, { name: 'Rapid', fireRate: 810, pellets: 1 }] });
  assert.equal(best.mode, 'Rapid'); assert.equal(best.dps, 162);
  assert.equal(shapeWeapon({ ...base, ammo: { damage: { DamagePhysical: 5000 } }, modes: [{ fireRate: 90 }] }), null);
  assert.equal(shapeWeapon({ ...base, nameKey: '', modes: [{ fireRate: 90 }] }), null);
  assert.equal(shapeWeapon({ ...base, modes: [{ fireRate: 0 }] }), null);
});
test('weapon stats: one line on the description, safe to parse from junk', () => {
  const w = parseWeapons(JSON.stringify({ build: '4.10.3', items: [
    { desc: 'item_DescA', perShot: 12, parts: { physical: 12 }, pellets: 1, rpm: 810, dps: 162, mag: 40 },
    { desc: 'item_DescB', perShot: 88, parts: { physical: 11, 'bad part': 1 }, pellets: 8, rpm: 90, dps: 132, mag: 1 },
    { desc: 'bad key', perShot: 1, rpm: 1 }, { desc: 'item_DescC', perShot: 0, rpm: 5 }, null, { desc: 'item_DescD', perShot: 3, rpm: 60, dps: 3, mag: 0 },
  ] }));
  assert.equal(w.items.length, 3);
  const rows = Object.fromEntries(weaponStats({ weapons: w }));
  assert.equal(rows.item_DescA, '{}\\n\\n--- Field Notes ---\\nFire rate: 810 RPM\\nAlpha dmg: 12 (Physical) | DPS: 162\\nAmmo: 40');
  assert.equal(rows.item_DescB, '{}\\n\\n--- Field Notes ---\\nFire rate: 90 RPM\\nAlpha dmg: 88 (8 × 11, Physical) | DPS: 132\\nAmmo: 1');
  assert.equal(rows.item_DescD, '{}\\n\\n--- Field Notes ---\\nFire rate: 60 RPM\\nAlpha dmg: 3 | DPS: 3');
  assert.deepEqual(parseWeapons('not json'), { build: '', items: [] }); assert.deepEqual(weaponStats({}), []);
});
import { repOf, repList } from '../tools/extract/missions.js';
test('extractor: one reputation payout per scope, a range when one scope has two amounts', () => {
  const ctx = { repAmount: (p) => ({ a: 200, b: 50, c: 100 })[p?.$ref] ?? null, ref: (p) => p?.$ref ? 'Scope.' + p.s : '', scopeName: (p) => 'Name ' + p?.s };
  const leg = (ref, s) => ({ _t: 'ContractResult_LegacyReputation', contractResultReputationAmounts: { reward: { $ref: ref }, reputationScope: { $ref: 'x', s } } });
  const c = (...r) => ({ contractResults: { contractResults: r } });
  assert.deepEqual(repList(c(leg('a', 'one'), leg('b', 'two')), ctx), [{ s: 'Name one', a: 200 }, { s: 'Name two', a: 50 }]);
  assert.deepEqual(repList(c(leg('b', 'one'), leg('c', 'one')), ctx), [{ s: 'Name one', a: 50, b: 100 }]);
  assert.deepEqual(repList(c(), ctx), []);
});
test('extractor: reputation when the data gives one amount', () => {
  const ctx = { repAmount: (p) => ({ a: 100, b: 50 })[p?.$ref] ?? null };
  const leg = (flags, ref) => ({ _t: 'ContractResult_LegacyReputation', missionResults: flags, contractResultReputationAmounts: { reward: { $ref: ref } } });
  const c = (...r) => ({ contractResults: { contractResults: r } });
  assert.equal(repOf(c(leg([false, false, false, false, false], 'a')), ctx), 100);
  assert.equal(repOf(c(leg([true, true, true, true, true], 'b')), ctx), 50);
  assert.equal(repOf(c(leg([false, true, false, false, false], 'a')), ctx), 100);
  assert.equal(repOf(c(leg([false, false], 'a'), leg([true, false], 'b')), ctx), null);
  assert.equal(repOf(c(leg([false, false], 'a'), leg([true, false], 'a')), ctx), 100);
  assert.equal(repOf(c(), ctx), null); assert.equal(repOf(c(leg([false], 'zzz')), ctx), null);
});
