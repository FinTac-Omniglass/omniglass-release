import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rankRep, coverage } from '../tools/extract/missions.js';
import { parseBlueprints } from '../src/blueprints/model.js';
import { blueprintMarks } from '../src/fieldnotes/blueprintMarks.js';
import { missionDetail } from '../src/fieldnotes/missionDetail.js';

// Rows as the extractor makes them for titles built around the player's rank ("~mission(ReputationRank) Rank - ... Cargo Haul").
const row = (tk, dk, rank, rankName, ...pay) => ({ tk, dk, bp: false, pay, rank, rankName });
const covalex = [['R1', 'Rookie', 50], ['R2', 'Junior', 500], ['R2', 'Junior', 500], ['R6', 'Master', 8000], ['R1', 'Rookie', 50]].map(([r, n, a]) => row('Cov_T', 'Cov_D', r, n, a));
const redwind = [['R1', 'Rookie', [100, 50]], ['R1', 'Rookie', [200]], ['R2', 'Junior', [250, 50]], ['R6', 'Master', [4000, 50]]].map(([r, n, p]) => row('RW_T', 'RW_D', r, n, ...p));
const saints = [row('DS_T', 'DS_D', 'R1', 'Rookie', 100)];

test('the rank word carries the busiest contractor\'s amount; other contractors get an honest note', () => {
  const { ranks, tn, rd } = rankRep([...covalex, ...redwind, ...saints]);
  assert.deepEqual(ranks, { R1: '50', R2: '500', R6: '8000' });
  assert.deepEqual(tn, { RW_T: 'REP by rank in details', DS_T: '100 REP' });
  assert.deepEqual(rd, { RW_D: 'Rookie 100-200 · Junior 250 · Master 4000, plus 50 to a second ladder' });
  assert.deepEqual(rankRep(covalex), { ranks: { R1: '50', R2: '500', R6: '8000' }, tn: {}, rd: {} }); // agreeing titles need no note
});

test('coverage: rank-built titles get no title tag of their own, their amounts go on the rank names; placeholders are never tagged', () => {
  const c = coverage([...covalex, ...saints, { tk: 'Plain', dk: 'P', bp: false, pay: [300] }, { tk: 'LOC_UNINITIALIZED', dk: '', bp: false, pay: [10] }]);
  assert.deepEqual(c.r, { Plain: '300', R1: '50', R2: '500', R6: '8000' });
  assert.deepEqual(c.tn, { DS_T: '100 REP' }); assert.equal(c.rd, undefined);
});

test('the app reads the notes and writes them: rank words, title notes, and the "Reputation by rank" line in descriptions', () => {
  const d = parseBlueprints(JSON.stringify({ build: 'x', items: [], tr: { R2: '500' }, tn: { RW_T: 'REP by rank in details', DS_T: '100 REP', Bad: '<b>x</b>' }, rd: { RW_D: 'Rookie 100-200 · Junior 250, plus 50 to a second ladder', Bad: 'x\ny' } }));
  assert.deepEqual(d.tn, { RW_T: 'REP by rank in details', DS_T: '100 REP' }); assert.deepEqual(d.rd, { RW_D: 'Rookie 100-200 · Junior 250, plus 50 to a second ladder' });
  const marks = Object.fromEntries(blueprintMarks({ items: [], titleRep: d.tr, titleNotes: d.tn, options: { colors: false } }));
  assert.deepEqual(marks, { R2: '{} [500 REP]', RW_T: '{} [REP by rank in details]', DS_T: '{} [100 REP]' });
  const det = Object.fromEntries(missionDetail({ items: [], spawns: {}, rankDetail: d.rd, options: { reputation: true, colors: false } }));
  assert.match(det.RW_D, /^\{\}\\n\\n--- .+ ---\\n\\nMission details\\nReputation by rank: Rookie 100-200 · Junior 250, plus 50 to a second ladder$|Reputation by rank: Rookie 100-200 · Junior 250, plus 50 to a second ladder/);
  assert.deepEqual(missionDetail({ items: [], spawns: {}, rankDetail: d.rd, options: { reputation: false } }), []); // the Reputation switch off: no line
  const js = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(js, /titleNotes: bp\?\.titleNotes\?\.\(\) \|\| \{\}, rankDetail: bp\?\.rankDetail\?\.\(\) \|\| \{\}/);
});
