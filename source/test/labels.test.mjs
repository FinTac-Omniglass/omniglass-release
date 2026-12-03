import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LABELS, DEFAULTS, cleanLabel, setLabels, parseLabels, labelsNow, MAX_LABEL } from '../src/fieldnotes/labels.js';
import { blueprintMarks } from '../src/fieldnotes/blueprintMarks.js';
import { weaponStats } from '../src/fieldnotes/weaponStats.js';
const js = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');

test('names typed by the player are made safe for the game text and never empty', () => {
  assert.equal(cleanLabel('  My   notes '), 'My notes');
  assert.equal(cleanLabel('<EM4>x</EM4>{}\\n~mission(a)%s'), 'EM4x/EM4nmission(a)s');
  assert.equal(cleanLabel('a\r\nb\0c'), 'abc');
  assert.equal(cleanLabel('x'.repeat(60)).length, MAX_LABEL);
  assert.equal(cleanLabel(null), ''); assert.equal(cleanLabel(5), '5'); assert.equal(cleanLabel('<>{}'), '');
  assert.deepEqual(parseLabels('nope'), {}); assert.deepEqual(parseLabels('[1]'), {}); assert.deepEqual(parseLabels('{"module":"A"}'), { module: 'A' });
});
test('renaming changes the text Field Notes writes, and reset brings the defaults back', () => {
  try {
    const items = [{ n: 'Foo Rifle', m: [{ tk: ['TitleKey'] }] }];
        setLabels({ module: 'Bureau Notes', owned: '[owned]', fresh: '[new]' });
    assert.deepEqual(labelsNow(), { module: 'Bureau Notes', owned: '[owned]', fresh: '[new]' });
        const w = weaponStats({ weapons: { items: [{ desc: 'item_DescA', perShot: 12, parts: [], pellets: 1, rpm: 60, dps: 12, mag: 0 }] } });
    assert.match(w[0][1], /--- Bureau Notes ---/);
    setLabels({ module: '   ', owned: '<>', fresh: undefined });
    assert.deepEqual(labelsNow(), { module: DEFAULTS.module, owned: DEFAULTS.owned, fresh: DEFAULTS.fresh });
  } finally { setLabels({}); }
  assert.equal(LABELS.module, 'Field Notes');
});
test('Settings has the three name boxes and a reset, and the saved names are applied before anything is built', () => {
  for (const id of ['fnLabModule', 'fnLabOwned', 'fnLabNew', 'fnLabReset']) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(html, /id="fnLabModule" type="text" maxlength="24"/);
  assert.match(js, /setLabels\(parseLabels\(localStorage\.getItem\(labelsKey\)/); assert.match(js, /localStorage\.setItem\(labelsKey, JSON\.stringify\(v\)\)/);
  assert.match(js, /\$\('fnLabReset'\)\.addEventListener\('click'/);
});
