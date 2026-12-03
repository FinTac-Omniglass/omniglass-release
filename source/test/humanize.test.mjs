import test from 'node:test';
import assert from 'node:assert/strict';
import { humanizeShip } from '../src/humanize.js';
import { describe } from '../src/describe.js';
import { filterEvents } from '../src/events/filter.js';

test('computer-flown ship classes read as a ship name and an NPC tag', () => {
  assert.equal(humanizeShip('AEGS_Avenger_Stalker_PU_AI_CRIM').text, 'Aegis Avenger Stalker [Criminal NPC]');
  assert.equal(humanizeShip('ANVL_Hawk_PU_AI_BH').text, 'Anvil Hawk [Bounty hunter NPC]');
  assert.equal(humanizeShip('AEGS_Gladius_AI_Super_CRIM').text, 'Aegis Gladius [Elite Criminal NPC]');
  assert.equal(humanizeShip('ANVL_Hawk_AI_Override').text, 'Anvil Hawk [Override NPC]');
  assert.equal(humanizeShip('ORIG_315p_PU_AI_CRIM').npc, true);
});

test('a player ship has no tag, an unknown maker stays as written, and junk does not throw', () => {
  assert.equal(humanizeShip('RSI_Constellation_Mk5_Centaurus').text, 'RSI Constellation Mk5 Centaurus');
  assert.equal(humanizeShip('RSI_Skylark').npc, false);
  assert.equal(humanizeShip('XXXX_Thing').text, 'XXXX Thing');
  assert.equal(humanizeShip('').text, '');
  assert.equal(humanizeShip(null).text, '');
});

test('a ship kill line uses the readable name and keeps the raw class for hover', () => {
  const d = describe({ type: 'vehicle_destroyed', ownKill: true, ownerId: '0', ship: 'ORIG_315p_PU_AI_CRIM' });
  assert.equal(d.detail, 'Origin 315p [Criminal NPC]');
  assert.equal(d.tip, 'ORIG_315p_PU_AI_CRIM');
});

const loc = (ts, to) => ({ type: 'location_change', ts, landing: { from: '0', to: '0' }, location: { from: '1', to } });
test('location changes within 15 seconds collapse into one row, newest first', () => {
  const evs = [loc('2026-11-18T10:00:00.000Z', '5'), loc('2026-11-18T10:00:05.000Z', '6'), loc('2026-11-18T10:00:12.000Z', '7'), loc('2026-11-18T10:05:00.000Z', '8')];
  const rows = filterEvents(evs, describe);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].e.location.to, '8');
  assert.equal(rows[1].e.location.to, '7');
  assert.match(rows[1].d.detail, /\+2 more/);
  assert.equal(rows[0].d.detail.includes('more'), false);
});

test('other events between location changes keep them apart', () => {
  const evs = [loc('2026-11-18T10:00:00.000Z', '5'), { type: 'spawned', ts: '2026-11-18T10:00:03.000Z' }, loc('2026-11-18T10:00:06.000Z', '6')];
  assert.equal(filterEvents(evs, describe).length, 3);
});
