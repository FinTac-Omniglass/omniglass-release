import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classify, shipCount, npcCount, rosterOf, mergeMax } from '../tools/extract/spawns.js';
import { parseBlueprints } from '../src/blueprints/model.js';
import { missionDetail } from '../src/fieldnotes/missionDetail.js';
const P = (t, name, groups) => ({ missionVariableName: name, value: { _t: t, spawnDescriptions: groups } });
const ship = (n, ...amounts) => ({ Name: n, ships: amounts.map((a) => ({ options: [].concat(a).map((x) => ({ concurrentAmount: x })) })) });
const npc = (n, ...opts) => ({ Name: n, options: opts.map(([ms, mc]) => ({ autoSpawnSettings: { maxSpawns: ms, maxConcurrentSpawns: mc } })) });
test('group names are read with the Smart Citizen keyword table; earlier rows win; the wrapper is only a fallback', () => {
  assert.deepEqual(classify('Soldier Pirate x 3', 'npc'), ['h', 'Pirates']);
  assert.deepEqual(classify('CQC x 3 -Target', 'npc'), ['h', 'CQC']);
  assert.deepEqual(classify('Probe Civillian', 'ship'), ['f', 'Civilians']);
  assert.deepEqual(classify('ShipToDefend', 'ship'), ['f', 'Ships to Defend']);
  assert.deepEqual(classify('', 'ship', 'TargetSpawnDescriptions_BP'), ['h', 'Targets']);
  assert.deepEqual(classify('Group A', 'ship', 'AlliedSpawnDescriptions_BP'), ['u', 'Unknown']);
  assert.deepEqual(classify('Guard', 'ship'), ['u', 'Unknown']); // "guard" is an NPC-only word
});
test('counts: a ship slot counts its largest option, an NPC group its spawn limit, else the at-once limit, else "x N" in its name', () => {
  assert.equal(shipCount(ship('Wave1', 3, 2)), 5); assert.equal(shipCount(ship('W', [1, 4])), 4);
  assert.equal(npcCount(npc('Soldiers', [6, 2])), 6); assert.equal(npcCount(npc('Soldiers', [-1, 3])), 3); assert.equal(npcCount({ Name: 'Grunts x 4', options: [] }), 4);
});
test('a roster: turrets and unknown groups are left out; descriptions shared by several contracts keep the largest count', () => {
  const r = rosterOf([P('MissionPropertyValue_ShipSpawnDescriptions', 'WaveShips_BP', [ship('Wave1', 3, 2), ship('Turret Group', 4), ship('Mystery', 9)]), P('MissionPropertyValue_NPCSpawnDescriptions', 'X', [npc('Civs x 2', [2, 2])])]);
  assert.deepEqual(r, { h: { 'Hostile Wave': 5 }, f: { Civilians: 2 }, o: {} });
  assert.deepEqual(mergeMax({ h: { A: 3 } }, { h: { A: 2, B: 1 } }), { h: { A: 3, B: 1 } });
});
test('Field Notes writes the roster under Mission details, also for contracts with no blueprint', () => {
  const j = JSON.stringify({ build: 'x', items: [{ n: 'Alpha', m: [{ t: 'T', c: 'C', p: 0.25, tk: ['T1'], dk: ['D1'] }] }], sp: { D1: { h: { Soldiers: 6, CQC: 2 } }, D2: { f: { Civilians: 2 }, o: { Probe: 1 } }, 'bad key': { h: { A: 1 } }, D3: { h: { '<EM4>': 2, Ok: 0 } } } });
  const d = parseBlueprints(j); assert.deepEqual(Object.keys(d.sp), ['D1', 'D2']);
  const rows = Object.fromEntries(missionDetail({ items: d.items, owned: new Map(), spawns: d.sp, ladders: [] }));
  assert.equal(rows.D1, '{}\\n\\n--- Field Notes ---\\nPotential blueprints: 1 (1 new, 0 owned)\\n- Alpha (new) · 25% chance\\n\\nMission details\\nHostiles: CQC x2, Soldiers x6');
  assert.equal(rows.D2, '{}\\n\\n--- Field Notes ---\\nMission details\\nFriendlies: Civilians x2\\nObjectives: Probe x1');
});
test('Smart Citizen is credited: licence and notice are kept, the port names its source, and Settings says thank you', () => {
  const lic = readFileSync(new URL('../third_party/smart-citizen/LICENSE', import.meta.url), 'utf8'), notice = readFileSync(new URL('../third_party/smart-citizen/NOTICE', import.meta.url), 'utf8');
  assert.match(lic, /Apache License\s+Version 2\.0/); assert.match(notice, /Osiris DevWorks/);
  const src = readFileSync(new URL('../tools/extract/spawns.js', import.meta.url), 'utf8');
  assert.match(src, /Adapted from Smart Citizen 3\.0\.0 by Osiris DevWorks/); assert.match(src, /Changes made here:/);
  assert.match(readFileSync(new URL('../src/index.html', import.meta.url), 'utf8'), /Smart Citizen<\/b> by Osiris DevWorks, used under the Apache License 2\.0/);
});
