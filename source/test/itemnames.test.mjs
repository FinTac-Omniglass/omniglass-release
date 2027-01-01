import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { componentTag, missileTag, oneTagPerKey, whereIllegal } from '../tools/extract/names.js';
import { itemNames, parseNames } from '../src/fieldnotes/itemNames.js';
import { countTag } from '../src/fieldnotes/blueprintMarks.js';
import { untagName, untagTitle } from '../src/fieldnotes/untag.js';
import { createParser, parseContractTitle } from '../src/parser/gamelog.js';
import { ownedNames, norm } from '../src/blueprints/model.js';
import { parseOwned, fromEvents } from '../src/blueprints/owned.js';
import { rewardTitle } from '../src/rewards/model.js';
import { cargoFrom, cleanTitle } from '../src/screens/contract.js';
import { autoDue, signature, written } from '../src/fieldnotes/auto.js';
import { OPTIONAL_FILES, FILES, emptyFile, checkFile } from '../src/data/sync.js';
import { parseWeapons } from '../src/fieldnotes/weaponStats.js';

const D = 'Item Type: Cooler\\nManufacturer: Aegis\\nSize: 1\\nGrade: D\\nClass: Military\\n\\nText';
test('component tag: class, size and grade, only when the record and the description agree', () => {
  assert.equal(componentTag({ size: 1, grade: 4, desc: D }), 'Mil S1 D');
  assert.equal(componentTag({ size: 1, grade: 4, desc: D.replace('Military', 'Competition ') }), 'Cmp S1 D'); // the game leaves spaces at the end
  assert.equal(componentTag({ size: 2, grade: 4, desc: D }), ''); assert.equal(componentTag({ size: 1, grade: 1, desc: D }), '');
  assert.equal(componentTag({ size: 1, grade: 1, desc: D.replace('Grade: D', 'Grade: Bespoke') }), ''); assert.equal(componentTag({ size: 1, grade: 4, desc: '' }), '');
});
test('missile tag: what it tracks, only when both places agree; one name with two answers gets none', () => {
  assert.equal(missileTag({ signal: 'Electromagnetic', desc: 'Tracking Signal: Electromagnetic\\nSize: 2' }), 'EM');
  assert.equal(missileTag({ signal: 'CrossSection', desc: 'Manufacturer: X\\nTracking Signal: Cross Section' }), 'CS');
  assert.equal(missileTag({ signal: 'Infrared', desc: 'Tracking Signal: Cross Section' }), ''); assert.equal(missileTag({}), '');
  assert.deepEqual(oneTagPerKey([['a', 'EM'], ['a', 'EM'], ['b', 'EM'], ['b', 'IR'], ['c', 'EM'], ['c', ''], ['d', '']]), { a: 'EM' });
});
test('illegal goods: a UEE law covers every area under it, otherwise the areas are named', () => {
  const w = whereIllegal([{ name: 'microTech', base: false, goods: ['g', 'x'] }, { name: 'UEE', base: true, goods: ['x'] }, { name: 'ArcCorp', base: false, goods: ['g'] }]);
  assert.deepEqual(w.get('g'), ['ArcCorp', 'microTech']); assert.deepEqual(w.get('x'), ['UEE space']);
});
test('item names: tag in front, where it is illegal in the description, and junk is dropped', () => {
  const names = parseNames(JSON.stringify({ names: { item_A: 'Mil S1 D', item_M: 'EM', 'bad key': 'EM', item_X: '<EM4>' }, illegal: { com_A: { d: 'com_A_desc', w: ['ArcCorp', '{}'] }, com_B: { d: '', w: ['UEE space'] }, com_C: { w: [] } } }));
  assert.deepEqual(Object.fromEntries(itemNames({ names })), { item_A: '[Mil S1 D] {}', item_M: '[EM] {}', com_A: '[!] {}', com_A_desc: '{}\\n\\n--- Field Notes ---\\nIllegal in: ArcCorp', com_B: '[!] {}' });
  assert.deepEqual(parseNames('nope'), { names: {}, illegal: {} }); assert.deepEqual(itemNames({}), []);
});
test('the count goes into the blueprint tag, also a renamed one', () => {
  assert.equal(countTag('[BP new]', 2), '[BP 2 new]'); assert.equal(countTag('[Todo]', 3), '[Todo 3]'); assert.equal(countTag('wanted', 1), 'wanted 1');
});
test('tags come off names and titles again, ours and other text packs\'; real names stay', () => {
  for (const [a, b] of [['[Mil S1 D] Tundra', 'Tundra'], ['[EM] Dominator II Missile', 'Dominator II Missile'], ['[!] SLAM', 'SLAM'], ['Mil/1/D Tundra', 'Tundra']]) assert.equal(untagName(a), b);
  for (const n of ['7MA "Lorica"', 'Tundra', 'ADP-mk4 Core Red', 'CS Pistol', 'EM Grenade']) assert.equal(untagName(n), n);
  for (const t of ['Haul <EM4>[BP 2 new]*</EM4> <EM4>[100/300 REP]</EM4>', 'Haul [BP owned] [50 REP]', 'Haul <EM4>[BP]</EM4>* <EM4>[4,000-8,000 Rep]</EM4>', 'Haul [REP by rank in details]', 'Haul <EM4>[My tag]</EM4>']) assert.equal(untagTitle(t).trim(), 'Haul', t);
  assert.equal(untagTitle('Rookie <EM4>[50 REP]</EM4> Rank - Small Haul'), 'Rookie Rank - Small Haul'); assert.equal(untagTitle('Delivery [Urgent]'), 'Delivery [Urgent]');
});
test('a tagged name in Game.log still counts as the same blueprint, and old saved names are repaired', () => {
  const p = createParser(), line = (n) => `<2026-12-30T10:00:00.000Z> [Notice] <SHUDEvent_OnNotification> Added notification "Received Blueprint: ${n}: " [12] to queue. New queue size: 1, MissionId: [00000000-0000-0000-0000-000000000000], ObjectiveId: []`;
  const [e] = p.feed(line('[Mil S1 D] Tundra'));
  assert.equal(e.name, 'Tundra'); assert.ok(ownedNames([e]).has(norm('Tundra'))); assert.deepEqual([...fromEvents([{ type: 'blueprint', name: 'Mil/1/D Tundra' }]).keys()], ['tundra']);
  assert.deepEqual([...parseOwned('{"names":["[Mil S1 D] Tundra","Tundra"]}')], [['tundra', 'Tundra']]);
});
test('a tagged contract title in Game.log keeps its plain title, so its payout is found', () => {
  const c = parseContractTitle('Contract Accepted:  Salvager Needed <EM4>[BP 2 new]</EM4> <EM4>[100 REP]</EM4>: ');
  assert.deepEqual(c, { title: 'Salvager Needed', blueprint: true, rep: '100' });
  assert.equal(parseContractTitle('Contract Accepted:  Salvager Needed [100/150 REP]: ').title, 'Salvager Needed'); // colours off
  assert.equal(parseContractTitle('Contract Accepted:  X <EM4>[BP]</EM4> <EM4>[4,000-8,000 Rep]</EM4>: ').rep, '4,000-8,000');
  assert.equal(rewardTitle('Salvager Needed [BP owned] [100 REP]'), 'Salvager Needed');
});
test('screenshots: cargo and titles read without the tags', () => {
  const l = cargoFrom(['Deliver 0/4 SCU of [!] Neon to Area18.', 'Collect Neon from Baijini Point.']);
  assert.equal(l.length, 1); assert.equal(l[0].item, 'Neon'); assert.equal(cleanTitle('Haul [BP 2 new]* [100 REP]'), 'Haul');
});
test('automatic updates: rewritten after a game patch, never over another tool\'s text', () => {
  const adds = [['k', '{} x']], sig = signature(adds), base = { on: true, auto: true, dir: 'x', known: true, adds, applied: true };
  assert.equal(autoDue({ ...base, last: written(sig, '100'), game: '100' }).why, 'same');
  assert.equal(autoDue({ ...base, last: written(sig, '100'), game: '101' }).why, 'patched');
  assert.equal(autoDue({ ...base, last: sig, game: '101' }).why, 'patched');           // written by a version that did not note the build
  assert.equal(autoDue({ ...base, last: written(sig, '100'), game: '' }).why, 'same');  // the launcher log no longer says
  assert.deepEqual(autoDue({ ...base, last: '', game: '101', foreign: true }), { go: false, why: 'other-text' });
});
test('the stats file downloads for everyone; a channel without it gets an empty one', () => {
  assert.deepEqual(OPTIONAL_FILES, ['weapons.json']); assert.ok(!FILES.includes('weapons.json'));
  assert.equal(checkFile(emptyFile('5.0.0'), '5.0.0').build, '5.0.0'); assert.deepEqual(parseWeapons(emptyFile('5.0.0')).items, []);
  const panel = readFileSync(new URL('../src/data/panel.js', import.meta.url), 'utf8'), js = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(panel, /for \(const f of OPTIONAL_FILES\)/); assert.match(js, /await fnApi\?\.reload\(\)/);
});
import { shapeWeapon } from '../tools/extract/weapons.js';
import { buildAdditions } from '../src/fieldnotes/model.js';
test('weapon damage counts the explosion, and alternating barrels use the first rate, as in the Avionics Lab', () => {
  const base = { nameKey: 'n', descKey: 'item_DescG', type: 'WeaponGun', sub: 'Gun', size: 1, grade: 1, mag: 0 };
  const r = shapeWeapon({ ...base, ammo: { damage: { DamageEnergy: 68.6 }, explosion: { DamageEnergy: 12 } }, modes: [{ fireRate: 150, first: 100 }] });
  assert.equal(r.perShot, 80.6); assert.equal(r.blast, 12); assert.equal(r.rpmFirst, 100);
  assert.equal(shapeWeapon({ ...base, ammo: { damage: null, explosion: { DamageDistortion: 90 } }, modes: [{ fireRate: 60 }] }).perShot, 90);
  const [w] = parseWeapons(JSON.stringify({ items: [{ ...r, rec: 'G' }] })).items; assert.equal(w.rpm, 100); assert.equal(w.dps, 134.3); assert.ok(w.blast);
});
test('one text, several versions: the gun the text is named after wins, otherwise no numbers', () => {
  const g = (rec, perShot, desc) => ({ rec, desc, perShot, rpm: 60, dps: perShot, mag: 0 });
  const w = parseWeapons(JSON.stringify({ items: [g('X_Gun_S1_Turret', 40, 'item_DescX_Gun_S1'), g('X_Gun_S1', 83, 'item_DescX_Gun_S1'), g('a', 1, 'item_DescY'), g('b', 2, 'item_DescY'), g('c', 5, 'item_DescZ'), g('d', 5, 'item_DescZ')] })).items;
  assert.deepEqual(w.map((x) => [x.desc, x.perShot]), [['item_DescX_Gun_S1', 83], ['item_DescZ', 5]]);
});
test('the game\'s stand-in texts are never changed', () => { assert.deepEqual(buildAdditions({}, [() => [['LOC_EMPTY', '{} x'], ['a', '{} x']]]), [['a', '{} x']]); });
import { missionDetail } from '../src/fieldnotes/missionDetail.js';
test('a contract that uses its title as its description keeps a one-line title', () => {
  assert.deepEqual(missionDetail({ items: [], titleRep: { T: '100' }, spawns: { T: { h: { CQC: 2 } }, D: { h: { CQC: 2 } } } }).map((x) => x[0]), ['D']);
});
