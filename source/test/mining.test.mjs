import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { parseMining, searchElements, depositsWith, placesWith, humanize } from '../src/mining/model.js';

const tiny = JSON.stringify({ build: 't', elements: [{ key: 'A_Ore', name: 'Alpha (Ore)' }, { key: 'B_Raw', name: 'Beta (Raw)' }],
  compositions: [{ key: 'C1', deposit: 'Asteroid (P-Type)', elements: [{ el: 'A_Ore', min: 30, max: 70, p: 1 }, { el: 'B_Raw', min: 10, max: 20, p: 0.1 }] },
                 { key: 'C2', deposit: 'Shale', elements: [{ el: 'B_Raw', min: 50, max: 90, p: 0.6 }, { el: 'A_Ore', min: 1, max: 2, p: 0 }] }],
  providers: [{ key: 'P1', body: 'AsteroidCluster_Medium_Yield', groups: [{ weight: 0.5, rocks: [{ comp: 'C1', share: 0.5 }, { comp: 'C2', share: 0.5 }] }] },
              { key: 'P2', body: 'Moon', groups: [{ weight: 1, rocks: [{ comp: 'Missing', share: 1 }] }] }] });

test('parse rejects bad files and cleans names', () => {
  assert.throws(() => parseMining('nope')); assert.throws(() => parseMining('{}'));
  assert.equal(humanize('AsteroidCluster_Medium_Yield'), 'Asteroid Cluster Medium Yield');
});
test('deposits and places rank by chance, ignore p=0 and unknown comps', () => {
  const d = parseMining(tiny);
  assert.deepEqual(searchElements(d, 'beta').map((e) => e.key), ['B_Raw']);
  assert.deepEqual(depositsWith(d, 'B_Raw').map((x) => x.deposit), ['Shale', 'Asteroid (P-Type)']);
  assert.equal(depositsWith(d, 'A_Ore').length, 1);               // C2 has p 0
  const p = placesWith(d, 'B_Raw'); assert.equal(p.length, 1);     // P2 has an unknown composition
  assert.equal(p[0].place, 'Asteroid Cluster Medium Yield'); assert.ok(Math.abs(p[0].score - (0.5 * 0.5 * 0.1 + 0.5 * 0.5 * 0.6)) < 1e-9);
});
const real = '/mnt/user-data/uploads/omniglass-desktop/out/live/mining.json';
test('real LIVE extraction: Quantainium turns up somewhere', { skip: !existsSync(real) }, () => {
  const d = parseMining(readFileSync(real, 'utf8'));
  const q = searchElements(d, 'quantainium'); assert.ok(q.length >= 1);
  assert.ok(depositsWith(d, q[0].key).length > 0); assert.ok(placesWith(d, q[0].key).length > 0);
});
test('real LIVE extraction: test presets are dropped', { skip: !existsSync(real) }, () => {
  const d = parseMining(readFileSync(real, 'utf8'));
  assert.ok(![...d.compositions.keys()].some((k) => /^test/i.test(k)));
});

import { placeName } from '../src/mining/model.js';
import { parseWatch, parseWatchOres, oreSummary } from '../src/blueprints/watch.js';
import { cleanWatch, watchLine } from '../src/overlay/model.js';
test('place names: known bodies are named, others stay readable and nothing is invented', () => {
  assert.equal(placeName('HPP_Stanton2b'), 'Daymar (Stanton2b)'); assert.equal(placeName('HPP_Pyro5a'), 'Ignis (Pyro5a)');
  assert.equal(placeName('HPP_Lagrange_D'), 'Lagrange D'); assert.equal(placeName('AsteroidCluster_Medium_Yield'), 'Asteroid Cluster Medium Yield');
});
test('pinned minerals: stored beside blueprints, summarised for the overlay', () => {
  const txt = JSON.stringify({ keys: ['a'], ores: ['A_Ore', 7, 'B_Raw'] });
  assert.deepEqual(parseWatch(txt), ['a']); assert.deepEqual(parseWatchOres(txt), ['A_Ore', 'B_Raw']); assert.deepEqual(parseWatchOres('nope'), []);
  const d = parseMining(tiny);
  const s = oreSummary({ data: d, watch: ['A_Ore', 'missing'] });
  assert.equal(s.length, 1); assert.equal(s[0].st, 'ore'); assert.equal(s[0].via, 'Asteroid (P-Type): up to 70%');
  assert.deepEqual(oreSummary({ data: null, watch: ['A_Ore'] }), []);
  const line = watchLine(cleanWatch(s)[0]); assert.equal(line.tone, 'info'); assert.equal(line.detail, 'Asteroid (P-Type): up to 70%');
});

test('search results carry a key and kind so the overlay can pin the top one', () => {
  const d = parseMining(tiny);
  const o = cleanWatch(oreSummary({ data: d, watch: ['A_Ore'] }))[0];
  assert.deepEqual([o.k, o.kind], ['A_Ore', 'ore']);
  assert.deepEqual([cleanWatch([{ n: 'x' }])[0].k, cleanWatch([{ n: 'x' }])[0].kind], ['', 'bp']);
});
