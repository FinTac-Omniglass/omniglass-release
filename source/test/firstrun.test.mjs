import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STEPS, shouldShow, clampStep, KEY } from '../src/firstrun/steps.js';

test('first-run guide: four steps matching Help, shown once, reopenable', () => {
  assert.deepEqual(STEPS.map((s) => s.title), ['Sign in on omniglass.org', 'Link this app', 'Play', 'Overlay keys']);
  assert.match(STEPS[1].text, /Log & Bridge › Desktop Bridge/); assert.match(STEPS[3].text, /F5 opens this window, F6 shows or hides the overlay, F7 moves and resizes its cards, F8 searches/);
  assert.equal(shouldShow(null), true); assert.equal(shouldShow('1'), false); assert.equal(shouldShow('1', 2), true);
  assert.equal(clampStep(-3), 0); assert.equal(clampStep(9), STEPS.length - 1);
  assert.equal(KEY, 'og.firstrun.v1');
  const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
  for (const id of ['frDialog', 'frTitle', 'frText', 'frAction', 'frBack', 'frNext', 'frSkip', 'frReopen']) assert.match(html, new RegExp(`id="${id}"`));
});
