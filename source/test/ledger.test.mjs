import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sessionSlice, ledgerPayload, cleanLedger, fmtClock, ledgerLines } from '../src/overlay/ledger.js';
import { summarize } from '../src/describe.js';
const js = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const ov = readFileSync(new URL('../src/overlay/main.js', import.meta.url), 'utf8');
const T = (m) => `2026-11-16T15:${String(m).padStart(2, '0')}:00.000Z`;
const evs = [
  { type: 'session_start', ts: T(0), build: 'x' }, { type: 'blueprint', ts: T(1), name: 'Old' },
  { type: 'session_start', ts: T(10), build: 'x' }, { type: 'contract_accepted', ts: T(11), title: 'A' }, { type: 'mission_end', ts: T(20), completion: 'Complete' },
  { type: 'blueprint', ts: T(21), name: 'New' }, { type: 'vehicle_destroyed', ts: T(22), ownKill: true, ownerId: '0', ship: 's' }, { type: 'vehicle_destroyed', ts: T(23), ownShip: true, ship: 's' }, { type: 'incapacitated', ts: T(24) },
];
test('the session is everything since the last game start, and only that', () => {
  assert.equal(sessionSlice(evs).part.length, 7); assert.equal(sessionSlice(evs).found, true);
  assert.equal(sessionSlice([{ type: 'blueprint' }]).found, false); assert.deepEqual(sessionSlice([]).part, []);
  const p = ledgerPayload(evs, summarize);
  assert.equal(p.start, T(10)); assert.equal(p.end, null);
  assert.deepEqual([p.s.contracts, p.s.missionsDone, p.s.blueprints, p.s.enemyKills, p.s.shipsLost, p.s.deaths], [1, 1, 1, 1, 1, 1]);
  assert.equal(ledgerPayload([...evs, { type: 'session_end', ts: T(30), reason: 'x' }], summarize).end, T(30));
  assert.deepEqual(ledgerPayload([], summarize).start, null);
});
test('the numbers sent to the overlay are cleaned', () => {
  assert.equal(cleanLedger(null), null); assert.equal(cleanLedger('x'), null);
  const l = cleanLedger({ start: 'bad', end: T(5), s: { contracts: -3, missionsDone: 2.9, blueprints: 'x', enemyKills: 1e9, deaths: NaN } });
  assert.equal(l.start, null); assert.equal(l.end, Date.parse(T(5))); assert.deepEqual(l.s, { contracts: 0, missionsDone: 2, blueprints: 0, enemyKills: 99999, playerKills: 0, shipsLost: 0, deaths: 0 });
});
test('the card shows the clock first, then only what happened', () => {
  assert.equal(fmtClock(3600000 + 5 * 60000), '1h 05m'); assert.equal(fmtClock(12 * 60000), '12m'); assert.equal(fmtClock(5000), 'under a minute'); assert.equal(fmtClock(-9), 'under a minute');
  const l = cleanLedger(ledgerPayload(evs, summarize)); const lines = ledgerLines(l, Date.parse(T(55)));
  assert.deepEqual(lines[0], { label: 'Session', detail: '45m', tone: 'info' });
  assert.deepEqual(lines.slice(1).map((i) => i.label), ['Contracts accepted', 'Missions completed', 'Blueprints received', 'Ships destroyed', 'Ships lost', 'Went down']);
  assert.equal(lines.find((i) => i.label === 'Ships destroyed').detail, '1 enemy · 0 player');
  assert.equal(ledgerLines(cleanLedger({ start: T(0), end: T(30), s: {} }), Date.parse(T(59)))[0].detail, '30m (game closed)');
  assert.equal(ledgerLines(cleanLedger({ start: T(0), s: {} }), 0).length, 1); assert.match(ledgerLines(null, 0)[0].detail, /Waiting/);
});
test('wiring: the main window counts and sends, the overlay listens and draws the card', () => {
  assert.match(js, /emit\('overlay-ledger'/); assert.match(js, /ledgerPayload\(events, summarize, \(part\) => earnings\(part, pay\)\)/); assert.match(js, /sendLedger\(\);\s*schedule\(\); sendSnapshot\(\);|schedule\(\); sendSnapshot\(\); sendLedger\(\);/);
  assert.match(ov, /listen\('overlay-ledger'/); assert.match(ov, /ledgerLines\(ledger, now\)/);
});

test('ledger: money line counts Awarded exactly and marks game-data contract prices as estimates', async () => {
  const { cleanLedger, ledgerLines } = await import('../src/overlay/ledger.js');
  const l = cleanLedger({ start: '2026-11-21T10:00:00Z', s: { missionsDone: 2 }, money: { paid: 500, contracts: 30000, priced: 2, unpriced: 1, est: true } });
  const line = ledgerLines(l, Date.parse('2026-11-21T11:00:00Z')).find((x) => x.label === 'aUEC earned');
  assert.equal(line.detail, '~30,500 (500 awarded · ~30,000 from 2 contracts · 1 not priced)');
  assert.equal(ledgerLines(cleanLedger({ start: null, s: {} }), 0).some((x) => x.label === 'aUEC earned'), false);
});
