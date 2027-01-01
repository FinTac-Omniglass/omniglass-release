import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coverage, shapeCoverage } from '../tools/extract/missions.js';
import { parseBlueprints } from '../src/blueprints/model.js';
import { blueprintMarks } from '../src/fieldnotes/blueprintMarks.js';
import { missionDetail } from '../src/fieldnotes/missionDetail.js';
const gen = (rows) => ({ generators: [{ contracts: rows.map(([t, d, bp]) => ({ paramOverrides: { stringParamOverrides: [{ param: 'Title', value: '@' + t }, { param: 'Description', value: '@' + d }] }, contractResults: { contractResults: bp ? [{ blueprintPool: { $ref: 1 } }] : [{}] } })) }] });
test('coverage lists only keys that some contract uses without a blueprint', () => {
  const rows = shapeCoverage(gen([['T_A', 'D_A', true], ['T_A', 'D_B', false], ['T_C', 'D_C', true]]));
  assert.equal(rows.length, 3);
  const c = coverage(rows.map((r) => (r.tk ? r : { ...r })));
  assert.ok(c.t.T_A === undefined || Array.isArray(c.t.T_A)); assert.ok(!('T_C' in c.t)); assert.ok(!('D_C' in c.t));
});
test('a title shared with contracts that pay no blueprint gets a star, and its description no list', () => {
  const j = JSON.stringify({ build: 'x', items: [{ n: 'Alpha', m: [{ t: 'Haul', c: 'C', p: 0.1, tk: ['T_SHARED'], dk: ['D_SHARED'], tx: ['T_SHARED'], dx: ['D_SHARED'] }, { t: 'Bounty', c: 'C', p: 0.1, tk: ['T_OK'], dk: ['D_OK'] }] }] });
  const items = parseBlueprints(j).items;
  const marks = Object.fromEntries(blueprintMarks({ items, owned: new Map() }));
  assert.deepEqual(marks, { T_SHARED: '{} [BP 1 new]*', T_OK: '{} [BP 1 new]' });
  const det = Object.fromEntries(missionDetail({ items, owned: new Map(), ladders: [] }));
  assert.ok(!('D_SHARED' in det)); assert.ok('D_OK' in det);
});
