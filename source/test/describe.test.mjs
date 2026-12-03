import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseLog } from '../src/parser/gamelog.js';
import { describe, summarize } from '../src/describe.js';

const events = parseLog(readFileSync(new URL('./fixtures/session-4.10.2.txt', import.meta.url), 'utf8'));

test('every parser event type has a describe() decision and listed ones have text', () => {
  for (const e of events) {
    const d = describe(e);
    if (d) {
      assert.ok(d.label.length > 0, e.type);
      assert.ok(['info', 'good', 'bad', 'warn'].includes(d.tone), e.type);
      assert.equal(typeof d.detail, 'string', e.type);
    }
  }
});

test('gear and other players\' ships are not listed', () => {
  assert.equal(describe(events.find((e) => e.type === 'gear')), null);
  const other = events.find((e) => e.type === 'vehicle_destroyed' && !e.ownKill && !e.ownShip);
  assert.equal(describe(other), null);
});

test('key moments read well', () => {
  const bp = describe(events.find((e) => e.type === 'blueprint'));
  assert.deepEqual(bp, { label: 'Blueprint received', detail: 'Lynx Core', tone: 'good' });
  assert.equal(describe(events.find((e) => e.type === 'incapacitated')).tone, 'bad');
  const c = describe(events.find((e) => e.type === 'contract_accepted'));
  assert.match(c.detail, /blueprint reward/);
  assert.match(c.detail, /4,000.8,000 rep/);
  assert.equal(describe(events.find((e) => e.type === 'mission_end')).label, 'Mission completed');
});

test('summary counts', () => {
  const s = summarize(events);
  assert.equal(s.blueprints, 1);
  assert.equal(s.contracts, 4);
  assert.equal(s.missionsDone, 4);
  assert.equal(s.kills, 4);
  assert.equal(s.shipsLost, 0);
  assert.equal(s.deaths, 1);
});
