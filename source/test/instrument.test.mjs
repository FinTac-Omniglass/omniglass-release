import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hideNoise, kindOf, humanPlace } from '../src/events/tidy.js';
import { groupVariants, formOf, baseName } from '../src/mining/model.js';
import { rowSummary } from '../src/blueprints/model.js';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const html = read('src/index.html'), css = read('src/instrument.css');

test('events: hangar noise folds into one counted row and empty location rows go', () => {
  const row = (type, n = 1) => ({ e: { type, ts: '2026-12-01T10:00:00Z' }, d: { label: type, detail: '', tone: 'info' }, n });
  const out = hideNoise([row('blueprint'), row('ship_stowed', 3), row('location_change'), row('ship_stowed', 11), row('awarded'), row('ship_stowed')]);
  assert.deepEqual(out.map((r) => [r.e.type, r.n, !!r.quiet]), [['blueprint', 1, false], ['ship_stowed', 14, true], ['awarded', 1, false], ['ship_stowed', 1, true]]);
  assert.equal(out[1].d.label, 'Hangar activity');
  assert.deepEqual(hideNoise(null), []);
});

test('events: filter groups and readable place names', () => {
  assert.equal(kindOf({ type: 'vehicle_destroyed' }), 'combat'); assert.equal(kindOf({ type: 'awarded' }), 'contracts');
  assert.equal(kindOf({ type: 'ship_stowed' }), 'transit'); assert.equal(kindOf({ type: 'login' }), 'other'); assert.equal(kindOf(null), 'other');
  assert.equal(humanPlace('ObjectContainer_RestStop'), 'Rest stop');
  assert.equal(humanPlace('Port Tressler'), 'Port Tressler'); assert.equal(humanPlace(''), '');
});

test('minerals: forms of one mineral share a row, in the order given', () => {
  const els = [{ key: 'a', name: 'Carinite (Ore)' }, { key: 'b', name: 'Copper (Ore)' }, { key: 'c', name: 'Carinite (Pure)' }, { key: 'd', name: 'Raw Ice' }];
  const g = groupVariants(els, new Map([['a', 'ship'], ['c', 'hand'], ['b', 'ship']]));
  assert.deepEqual(g.map((x) => [x.base, x.els.map((e) => e.key), x.kinds]), [['Carinite', ['a', 'c'], ['ship', 'hand']], ['Copper', ['b'], ['ship']], ['Ice', ['d'], ['ship']]]);
  assert.equal(formOf('Carinite (Pure)'), 'Pure'); assert.equal(formOf('Quantainium (Raw)'), 'Raw'); assert.equal(formOf('Gold'), ''); assert.equal(baseName('Gold (Ore)'), 'Gold');
});

test('blueprints: one status and the best drop chance per row', () => {
  const c = (state, p) => ({ state, p });
  assert.deepEqual(rowSummary([c('locked', 0.5), c('open', 0.14), c('open', 0.08)], false), { top: 0.14, state: 'open' });
  assert.deepEqual(rowSummary([c('locked', 0.2), c('unset', 0.3)], false), { top: 0.3, state: 'unset' });
  assert.equal(rowSummary([c('locked', 0.2)], false).state, 'locked');
  assert.equal(rowSummary([], false).state, 'none'); assert.equal(rowSummary([c('open', 0.1)], true).state, 'owned');
});

test('markup: every screen is a list beside a details pane, the tools moved to Events, no inline styles', () => {
  for (const id of ['bpList', 'bpInspect', 'minList', 'minInspect', 'repList', 'repInspect', 'evKind', 'evQuiet', 'diagBox', 'snapBox', 'fnPrevBox', 'hudCanvas', 'legalBox']) assert.ok(html.includes(`id="${id}"`), id);
  const ev = html.slice(html.indexOf('id="paneEvents"'), html.indexOf('id="paneBp"'));
  for (const id of ['wlBox', 'sqBox', 'lwBox']) assert.ok(ev.includes(`id="${id}"`), id + ' is on the Events tab');
  assert.ok(!html.includes('<footer'), 'the legal footer lives in Settings > About');
  assert.ok(!/\sstyle="/.test(html), 'the CSP forbids inline styles');
  assert.ok(!html.includes('sideKd'), 'the duplicate kill/death box is gone');
  assert.equal((html.match(/<svg class="ico"/g) || []).length, 6, 'six line icons in the rail');
  assert.ok(html.includes('Smart Citizen') && html.includes('Apache License 2.0'));
});

test('css: sharp corners, theme colours, square switch', () => {
  assert.ok(html.includes('href="instrument.css"'));
  assert.match(css, /--r: 2px/); assert.match(css, /--in-amber: var\(--bronze-hi\)/);
  assert.ok(!/border-radius:\s*999px/.test(css));
  assert.match(css, /\.switch \.knob::after \{[^}]*border-radius: 0/);
});

test('noise switches work one at a time', () => {
  const row = (type, n = 1) => ({ e: { type, ts: '2026-12-01T10:00:00Z' }, d: { label: type, detail: '', tone: 'info' }, n });
  const rows = () => [row('blueprint'), row('ship_stowed', 3), row('location_change'), row('ship_pull'), row('ship_spawned'), row('ship_stowed', 2), row('awarded')];
  const types = (o) => hideNoise(rows(), o).map((r) => r.e.type);
  assert.deepEqual(types({ hangar: true }), ['blueprint', 'location_change', 'ship_pull', 'ship_spawned', 'awarded']);
  assert.deepEqual(types({ area: true }), ['blueprint', 'ship_stowed', 'ship_pull', 'ship_spawned', 'ship_stowed', 'awarded']);
  assert.deepEqual(types({ ships: true }), ['blueprint', 'ship_stowed', 'location_change', 'ship_stowed', 'awarded']);
  assert.deepEqual(types({}), ['blueprint', 'ship_stowed', 'location_change', 'ship_pull', 'ship_spawned', 'ship_stowed', 'awarded']);
  assert.deepEqual(types({ hangar: true, fold: true }), types({ hangar: true }));
  assert.equal(hideNoise(rows(), { fold: true }).filter((r) => r.quiet).length, 2);
});
