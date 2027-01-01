import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { offerDue, signature, autoDue, sigKey, autoKey, offeredKey, FORCED_SWITCHES, forcedOn } from '../src/fieldnotes/auto.js';
const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the one-time question appears only for a linked profile with Field Notes off and no answer yet', () => {
  assert.equal(offerDue({ linked: true, on: false, offered: null }), true);
  assert.equal(offerDue({ linked: false, on: false, offered: null }), false);
  assert.equal(offerDue({ linked: true, on: true, offered: null }), false);
  assert.equal(offerDue({ linked: true, on: false, offered: 'yes' }), false);
  assert.equal(offerDue({ linked: true, on: false, offered: 'no' }), false);
  assert.equal(offerDue(), false);
});

test('the fingerprint changes with any key, value or count, and not with nothing', () => {
  const a = [['k1', 'v1'], ['k2', 'v2']];
  assert.equal(signature(a), signature([['k1', 'v1'], ['k2', 'v2']]));
  assert.notEqual(signature(a), signature([['k1', 'v1'], ['k2', 'v3']]));
  assert.notEqual(signature(a), signature([['k1', 'v1']]));
  assert.notEqual(signature([['ab', 'c']]), signature([['a', 'bc']]));
  assert.equal(signature(null), '0:811c9dc5');
});

test('automatic update runs only when everything allows it and the text changed', () => {
  const adds = [['k', 'v']]; const base = { on: true, auto: true, dir: 'C:\\SC\\LIVE', known: true, running: false, adds, last: '' };
  assert.deepEqual(autoDue(base), { go: true, why: 'changed', sig: signature(adds) });
  assert.equal(autoDue({ ...base, last: signature(adds) }).why, 'same');
  assert.equal(autoDue({ ...base, on: false }).go, false);
  assert.equal(autoDue({ ...base, auto: false }).go, false);
  assert.equal(autoDue({ ...base, dir: '' }).why, 'no-install');
  assert.equal(autoDue({ ...base, known: false }).why, 'status-unknown');
  assert.equal(autoDue({ ...base, running: true }).why, 'game-running');
  assert.equal(autoDue({ ...base, adds: [] }).why, 'nothing');
  assert.equal(autoDue({ ...base, last: 'old' }).go, true);
  assert.deepEqual(autoDue({ ...base, last: signature(adds), applied: false }), { go: true, why: 'missing', sig: signature(adds) }); // a patch put the original back
  assert.equal(autoDue({ ...base, last: signature(adds), applied: true }).why, 'same');
  assert.equal(autoDue({ ...base, applied: false, running: true }).why, 'game-running');
  assert.equal(autoDue({ ...base, paused: true }).why, 'paused');
});

test('linked means Field Notes is forced on with every switch; unlinked, the first thing shown is the request to link', () => {
  assert.equal(forcedOn({ linked: true }), true); assert.equal(forcedOn({ linked: false }), false); assert.equal(forcedOn(), false);
  assert.deepEqual(FORCED_SWITCHES, ['fnOn', 'fnAuto', 'fnMarks', 'fnBp', 'fnNames', 'fnDetail', 'fnStats', 'fnComp', 'fnRep', 'fnColors']);
  for (const id of FORCED_SWITCHES) assert.ok(html.includes(`id="${id}"`), id);
  assert.ok(!html.includes('id="fnColourSample" type="checkbox" checked'), 'the colour sample line is a test aid and stays off');
  assert.ok(html.indexOf('id="linkFirst"') < html.indexOf('id="siteBar"'), 'the link request is the first bar under the header');
  assert.match(js, /\$\('linkFirst'\)\.classList\.toggle\('hidden', linked\)/);
  assert.match(js, /if \(forced && !el\.checked\) \{ el\.checked = true; el\.dispatchEvent\(new Event\('change'\)\); \}/); assert.match(js, /el\.disabled = forced;/);
  assert.match(js, /if \(on !== wasLinked\) fnApi\?\.sync\(\);/);
  assert.match(js, /onSynced: async \(\) => \{[^\n]*fnApi\?\.kick\(\); \}/);
  assert.match(read('src/data/panel.js'), /await sync\(true\); \/\/ every start downloads the newest game data/);
});

test('storage keys are per channel and stay inside the Field Notes namespace', () => {
  assert.equal(sigKey('live'), 'og.fieldNotes.sig.LIVE');
  assert.ok(autoKey.startsWith('og.fieldNotes.') && offeredKey.startsWith('og.fieldNotes.'));
});

test('wiring: no question any more, the switches start off until linked, and Roll back pauses (linked) or turns automatic updates off', () => {
  assert.ok(!html.includes('id="fnOffer"') && html.includes('id="fnAuto"') && html.includes('id="fnForced"'));
  assert.ok(/id="fnOn" type="checkbox"(?! checked)/.test(html) && /id="fnAuto" type="checkbox"(?! checked)/.test(html), 'both switches start off');
  assert.ok(js.includes("from './fieldnotes/auto.js'") && js.includes('autoCheck') && js.includes('fnApi'));
  assert.ok(/fieldnotes_rollback[\s\S]{0,400}paused = true[\s\S]{0,400}autoKey, 'false'/.test(js), 'Roll back: paused while linked, otherwise automatic updates off');
  assert.ok(/fieldnotes_status[\s\S]{0,200}autoDue|autoDue\(\{[\s\S]{0,200}running/.test(js), 'checks that the game is closed before writing');
});
