import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tint, EM, setGold } from '../src/fieldnotes/colors.js';
import { blueprintMarks } from '../src/fieldnotes/blueprintMarks.js';
import { missionDetail } from '../src/fieldnotes/missionDetail.js';
import { buildAdditions } from '../src/fieldnotes/model.js';
const items = [
  { n: 'Alpha Rifle', key: 'alpha', m: [{ tk: ['Con_T1_Title'], dk: ['Con_T1_Desc'], p: 0.14, f: [] }] },
  { n: 'Beta Helmet', key: 'beta', m: [{ tk: ['Con_T1_Title', 'Con_T2_Title'], dk: ['Con_T1_Desc', 'Con_T2_Desc'], p: 0.2, f: [] }] },
];
const owned = new Map([['beta', 'Beta Helmet']]);
const rows = (f, ctx) => Object.fromEntries(f(ctx));
test('tint wraps only when colours are exactly on, and gold follows the chosen style', () => {
  setGold('EM4');
  assert.equal(tint(true, 'owned', 'x'), '<EM2>x</EM2>'); assert.equal(tint(true, 'gold', 'x'), '<EM4>x</EM4>'); assert.equal(tint(true, 'fresh', 'x'), '<EM4>x</EM4>');
  for (const off of [false, undefined, null, 'true', 1]) assert.equal(tint(off, 'gold', 'x'), 'x');
  assert.equal(tint(true, 'nope', 'x'), 'x'); assert.deepEqual(Object.keys(EM), ['owned']);
  assert.equal(setGold('EM3'), 'EM3'); assert.equal(tint(true, 'gold', 'x'), '<EM3>x</EM3>');
  assert.equal(setGold('junk'), 'EM4'); assert.equal(setGold('plain'), 'plain'); assert.equal(tint(true, 'gold', 'x'), 'x');
  assert.equal(setGold('colour'), 'EM4'); assert.equal(setGold('EM0'), 'EM4'); setGold('EM4');
});
test('with no colour option the text is exactly what it was', () => {
  assert.equal(rows(blueprintMarks, { owned, items, titleRep: { Con_T1_Title: '100' } }).Con_T1_Title, '{} [BP 1 new] [100 REP]');
  const d = rows(missionDetail, { owned, items, ladders: [] }).Con_T1_Desc;
  assert.ok(d.includes('--- Field Notes ---') && !d.includes('<EM'));
});
test('with colours on, labels and new tags are gold and owned is the plain style', () => {
  const o = { colors: true };
  assert.equal(rows(blueprintMarks, { owned, items, titleRep: { Con_T1_Title: '50/300' }, options: o }).Con_T1_Title, '{} <EM4>[BP 1 new]</EM4> <EM4>[50/300 REP]</EM4>');
  assert.equal(rows(blueprintMarks, { owned, items, options: o }).Con_T2_Title, '{} <EM2>[BP owned]</EM2>');
  const d = rows(missionDetail, { owned, items, ladders: [], options: o }).Con_T1_Desc;
  assert.ok(d.includes('<EM4>--- Field Notes ---</EM4>')); assert.ok(d.includes('(<EM4>new</EM4>)') && d.includes('(<EM2>owned</EM2>)'));
  assert.ok(d.includes('<EM4>1 new</EM4>') && d.includes('<EM2>1 owned</EM2>'));
  assert.ok(!/[\r\n]/.test(d));
});
test('the colour sample line lists every style and only appears when asked for', () => {
  const on = rows(missionDetail, { owned, items, ladders: [], options: { colors: true, samples: true } }).Con_T1_Desc;
  assert.ok(on.includes('Colour sample: <EM1>EM1</EM1> <EM2>EM2</EM2> <EM3>EM3</EM3> <EM4>EM4</EM4>')); assert.ok(!on.includes('<font'));
  assert.ok(!rows(missionDetail, { owned, items, ladders: [] }).Con_T1_Desc.includes('Colour sample'));
});
test('titles carry blueprints, then reputation, each with its own switch; older data falls back to blueprint contracts', () => {
  const it = [{ n: 'A', key: 'a', m: [{ tk: ['T'], dk: ['D'], p: 0.1, f: [], rl: [[100, 200, 'x']] }] }];
  assert.equal(rows(blueprintMarks, { owned: new Map(), items: it }).T, '{} [BP 1 new] [100/200 REP]');
  const only = (o) => rows(blueprintMarks, { owned: new Map(), items: it, options: o }).T;
  assert.equal(only({ titleBp: false }), '{} [100/200 REP]'); assert.equal(only({ titleRep: false }), '{} [BP 1 new]'); assert.equal(only({ titleBp: false, titleRep: false }), undefined);
  assert.deepEqual(rows(blueprintMarks, { owned: new Map(), items: [{ n: 'A', key: 'a', m: [{ tk: ['T'] }] }] }), { T: '{} [BP 1 new]' });
  const t = rows(blueprintMarks, { owned: new Map(), items: it, titleRep: { T: '150', U: '25' } });
  assert.deepEqual(t, { T: '{} [BP 1 new] [150 REP]', U: '{} [25 REP]' });
});
test('coloured text still passes the safety checks on keys and values', () => {
  const add = buildAdditions({ owned, items, titleRep: { Con_T1_Title: '100', Con_T2_Title: '50' }, ladders: [], options: { colors: true } });
  assert.ok(add.length >= 4); for (const [, v] of add) assert.ok(v.length <= 4000 && !/[\r\n\0]/.test(v));
});
test('the colours switch exists, starts on and is stored', () => {
  const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8'), js = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(html, /id="fnColors" type="checkbox" checked/); assert.match(html, /id="fnGold"/); assert.match(html, /id="fnColourSample" type="checkbox"> /); assert.match(js, /colors: \$\('fnColors'\)\.checked/); assert.match(js, /sectionKey\('colors'\)/);
});
