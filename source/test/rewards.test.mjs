import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rewardTitle, rewardKey, missionPatterns, estimate, payBook, payout, earnings } from '../src/rewards/model.js';

test('rewards: titles match the website (target names folded, tags removed)', () => {
  assert.equal(rewardTitle('Verified Bounty: Raul Ortega | Low-Risk Target'), 'Verified Bounty: … | Low-Risk Target');
  assert.equal(rewardKey('Rookie Hauler Needed for Direct Small Shipment <EM4>[50-1000 REP]</EM4>'), 'rookie hauler needed for direct small shipment');
});

test('rewards: your value first, then the game data (median of matches), else nothing', () => {
  const book = payBook(JSON.stringify({ set: { 'rookie hauler needed for direct small shipment': 53750, bad: -1 }, missions: [['Active Bounty: [TargetName] (ERT)', 25000], ['Active Bounty: [TargetName] (LRT)', 5000], ['Junk', 0]] }));
  assert.deepEqual(Object.keys(book.set), ['rookie hauler needed for direct small shipment']);
  assert.equal(book.pats.length, 2);
  assert.deepEqual(payout('Rookie Hauler Needed for Direct Small Shipment', book), { auec: 53750, kind: 'set' });
  assert.equal(payout('Active Bounty: Joe Bloggs (ERT)', book).auec, 25000);
  assert.equal(payout('Active Bounty: Joe Bloggs (ERT)', book).kind, 'data');
  assert.equal(payout('Something Else Entirely', book), null);
  assert.equal(estimate('Active Bounty: X (Unknown)', missionPatterns([['Active Bounty: [TargetName] (ERT)', 25000]])).mid, 25000, 'same family by prefix');
});

test('rewards: earnings add Awarded lines (exact) and priced completed contracts', () => {
  const book = payBook({ set: { 'job a': 1000 }, missions: [] });
  const e = earnings([{ type: 'awarded', auec: 500 }, { type: 'mission_end', completion: 'Complete', title: 'Job A' }, { type: 'mission_end', completion: 'Fail', title: 'Job A' }, { type: 'mission_end', completion: 'Complete', title: 'Job B' }], book);
  assert.deepEqual(e, { paid: 500, contracts: 1000, priced: 1, unpriced: 1, est: false });
});

test('rewards: completed contracts in the event list show what they paid', async () => {
  const { describe, setPayBook } = await import('../src/describe.js');
  const ev = { type: 'mission_end', completion: 'Complete', title: 'Active Bounty: Joe Bloggs (ERT)' };
  setPayBook(null); assert.equal(describe(ev).detail, 'Active Bounty: Joe Bloggs (ERT)');
  setPayBook(payBook({ set: {}, missions: [['Active Bounty: [TargetName] (ERT)', 25000]] }));
  assert.equal(describe(ev).detail, 'Active Bounty: Joe Bloggs (ERT) · ~25,000 aUEC (game data)');
  setPayBook(payBook({ set: { [rewardKey(ev.title)]: 27000 }, missions: [] }));
  assert.equal(describe(ev).detail, 'Active Bounty: Joe Bloggs (ERT) · 27,000 aUEC (your value)');
  assert.equal(describe({ ...ev, completion: 'Fail' }).detail, 'Active Bounty: Joe Bloggs (ERT)');
  setPayBook(null);
});

test('rewards: a value saved under a title that still had a tag is kept for the plain title', () => {
  const book = payBook(JSON.stringify({ set: { 'salvager needed [100 rep]': 5000, 'haul [50 rep]': 1, haul: 2 }, missions: [] }));
  assert.deepEqual(book.set, { 'salvager needed': 5000, haul: 2 }); assert.equal(payout('Salvager Needed', book).auec, 5000);
});
