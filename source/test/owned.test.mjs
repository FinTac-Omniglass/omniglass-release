import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOwned, serializeOwned, fromEvents, merge, toJson, toCsv, parseImport, recognise, MAX_NAMES } from '../src/blueprints/owned.js';

test('saved list round-trips and survives damage', () => {
  const m = merge(new Map(), ['Pyro Core', 'arrow gun', '  Pyro  Core ']).map;
  assert.equal(m.size, 2);
  assert.deepEqual([...parseOwned(serializeOwned(m)).values()].sort(), ['Pyro Core', 'arrow gun']);
  assert.equal(parseOwned('not json').size, 0); assert.equal(parseOwned('{"names":[5,null,"A"]}').size, 1);
});
test('merge is add-only and counts new ones', () => {
  const a = merge(new Map(), ['A', 'B']).map; const r = merge(a, ['b', 'C', '']);
  assert.equal(r.added, 1); assert.equal(r.map.size, 3); assert.equal(a.size, 2);
});
test('events give names; unnamed or other events are skipped', () => {
  assert.deepEqual([...fromEvents([{ type: 'blueprint', name: 'Core' }, { type: 'kill' }, { type: 'blueprint' }, null]).values()], ['Core']);
});
test('export JSON and CSV carry the same names, sorted, and CSV quotes safely', () => {
  const m = merge(new Map(), ['Zed "Mk2"', 'Alpha, Beta']).map;
  const j = JSON.parse(toJson(m, '4.10.3')); assert.deepEqual(j.names, ['Alpha, Beta', 'Zed "Mk2"']); assert.equal(j.build, '4.10.3');
  assert.deepEqual(parseImport(toCsv(m)), ['Alpha, Beta', 'Zed "Mk2"']); assert.deepEqual(parseImport(toJson(m)), ['Alpha, Beta', 'Zed "Mk2"']);
});
test('import understands lists, headers, other column orders and JSON shapes', () => {
  assert.deepEqual(parseImport('Core\nGun\n\nCore'), ['Core', 'Gun']);
  assert.deepEqual(parseImport('id,name,grade\n1,Core,2\n2,Gun,3'), ['Core', 'Gun']);
  assert.deepEqual(parseImport('["A","B"]'), ['A', 'B']);
  assert.deepEqual(parseImport('{"blueprints":[{"name":"A"},{"n":"B"},{"blueprint":"C"}]}'), ['A', 'B', 'C']);
  assert.deepEqual(parseImport('﻿name\r\nA'), ['A']);
});
test('import refuses empty or unreadable text with plain messages', () => {
  for (const bad of ['', '   ', '{"x":1}', '{ broken', 'name\n']) assert.throws(() => parseImport(bad), /nothing|JSON|No /i);
});
test('import is capped', () => { assert.equal(parseImport(Array.from({ length: MAX_NAMES + 50 }, (_, i) => 'N' + i).join('\n')).length, MAX_NAMES); });
test('recognise splits known from unknown, and accepts all when no data is loaded', () => {
  const items = [{ key: 'core' }, { key: 'gun' }];
  assert.deepEqual(recognise(['Core', 'Nope'], items), { known: ['Core'], unknown: ['Nope'] });
  assert.deepEqual(recognise(['X'], []), { known: ['X'], unknown: [] });
});

import { search, gradesOf, parseBlueprints } from '../src/blueprints/model.js';
test('grade filter narrows the blueprint search', () => {
  const bp = parseBlueprints(JSON.stringify({ build: 't', items: [{ n: 'A', t: 'Gun', g: '1', m: [] }, { n: 'B', t: 'Gun', g: '2', m: [] }, { n: 'C', t: 'Gun', g: '', m: [] }] }));
  assert.deepEqual(gradesOf(bp.items), ['1', '2']); assert.deepEqual(search(bp.items, { grade: '2' }).map((i) => i.n), ['B']); assert.equal(search(bp.items, {}).length, 3);
});
