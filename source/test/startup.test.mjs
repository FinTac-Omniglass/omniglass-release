import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// main.js runs at start-up, so a `let` it needs must exist before the panels that use it are created. A late declaration once
// crashed the whole window: "Cannot access 'snapTimer' before initialization".
test('main.js declares snapTimer before the panels that call sendSnapshot', () => {
  const src = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const decl = src.indexOf('let snapTimer');
  assert.ok(decl > -1, 'snapTimer is declared');
  assert.ok(decl < src.indexOf('initReputationPanel('), 'declared before the reputation panel starts');
});
