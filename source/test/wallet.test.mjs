import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAmount, parseWallet, sinceLast } from '../src/wallet/model.js';
import { payBook } from '../src/rewards/model.js';

test('wallet: amounts as players type them', () => {
  assert.equal(parseAmount('1,234,567'), 1234567); assert.equal(parseAmount('1.2m'), 1200000); assert.equal(parseAmount('450k'), 450000);
  assert.equal(parseAmount('¤ 900000'), 900000); assert.equal(parseAmount('-5'), null); assert.equal(parseAmount('lots'), null);
});

test('wallet: spent since the last check counts Awarded lines and priced contracts in between', () => {
  const list = parseWallet(JSON.stringify({ list: [{ at: 1000, auec: 1000000 }, { at: 5000, auec: 950000 }, { at: 0, auec: 1 }] }));
  assert.equal(list.length, 2); assert.equal(list[0].at, 5000);
  const book = payBook({ set: { 'job a': 20000 }, missions: [] });
  const ev = [{ type: 'awarded', auec: 500, ts: new Date(2000).toISOString() }, { type: 'mission_end', completion: 'Complete', title: 'Job A', ts: new Date(3000).toISOString() }, { type: 'awarded', auec: 999, ts: new Date(9000).toISOString() }];
  const r = sinceLast(list, ev, book);
  assert.deepEqual({ change: r.change, income: r.income, spent: r.spent }, { change: -50000, income: 20500, spent: 70500 });
  assert.equal(sinceLast(list.slice(0, 1), ev, book), null);
});

test('wallet reader: screenshots folder from the Game.log path; readings from what the reader found', async () => {
  const { screenshotsDir, shotReadings } = await import('../src/wallet/model.js');
  assert.equal(screenshotsDir('C:\\Program Files\\Roberts Space Industries\\StarCitizen\\LIVE\\Game.log'), 'C:\\Program Files\\Roberts Space Industries\\StarCitizen\\LIVE\\screenshots');
  assert.equal(screenshotsDir('C:\\x\\notes.txt'), null);
  const r = shotReadings([{ name: 'a', at: 300, auec: 900000 }, { name: 'b', at: 100, auec: 1000000 }, { name: 'c', at: 500, auec: null }], 50);
  assert.deepEqual(r.readings, [{ at: 100, auec: 1000000 }, { at: 300, auec: 900000 }]); assert.equal(r.last, 500); assert.equal(r.seen, 3);
});
