import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, compare } from '../tools/extract/check-tags.mjs';

test('csv: quotes, commas inside quotes, BOM and CRLF', () => {
  const rows = parseCsv('﻿Title,Contractor,Tags\r\n"A, B",Acme,chain | illegal\r\nPlain,Acme,\r\n');
  assert.deepEqual(rows, [{ Title: 'A, B', Contractor: 'Acme', Tags: 'chain | illegal' }, { Title: 'Plain', Contractor: 'Acme', Tags: '' }]);
});
test('compare: counts agreement per tag and ignores unmatched rows', () => {
  const rows = [{ Contractor: 'Acme', Title: 'Haul A', Tags: 'illegal | chain' }, { Contractor: 'Acme', Title: 'Haul B', Tags: 'unique' }, { Contractor: 'Zed', Title: 'Nothing', Tags: 'illegal' }];
  const ours = [{ contractor: 'Acme', title: 'Haul A', illegal: true, chain: false, once: false }, { contractor: 'Acme', title: 'Haul B', illegal: false, chain: true, once: true }];
  const r = compare(rows, ours);
  assert.equal(r.matched, 2);
  assert.deepEqual(r.illegal, { both: 1, onlyTheirs: 0, onlyOurs: 0, neither: 1 });
  assert.deepEqual(r.chain, { both: 0, onlyTheirs: 1, onlyOurs: 1, neither: 0 });
  assert.deepEqual(r.once, { both: 1, onlyTheirs: 0, onlyOurs: 0, neither: 1 });
});

import { parseBlueprints, TAG_LABEL } from '../src/blueprints/model.js';
test('app: tags on a contract are read, unknown ones dropped, none means an empty list', () => {
  const d = parseBlueprints(JSON.stringify({ build: 't', items: [{ n: 'Gun', t: 'W', g: '1', m: [{ c: 'A', p: 0.5, t: 'x', w: '', need: [], f: ['illegal', 'bogus', 'chain'] }, { c: 'A', p: 0.1, t: 'y', w: '', need: [] }] }] }));
  assert.deepEqual(d.items[0].m[0].f, ['illegal', 'chain']); assert.deepEqual(d.items[0].m[1].f, []);
  assert.equal(TAG_LABEL.once, 'Once only');
});
