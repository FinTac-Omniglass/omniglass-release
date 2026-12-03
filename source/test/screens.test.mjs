import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readContract, isContracts, cargoFrom, money, cleanTitle } from '../src/screens/contract.js';
const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url), 'utf8')).map((l) => ({ t: l.t, x: l.x, y: l.y, w: l.w, h: l.h }));

test('contract screenshot (OCR lines from a real 1440p mobiGlas shot): title, reward, contractor, offer, cargo', () => {
  const c = readContract(fx('screen-contract-offer'));
  assert.equal(c.title, 'Rookie Hauler Needed for Direct Small Shipment');
  assert.equal(c.reward, 53750);
  assert.equal(c.by, 'Red Wind Linehaul');
  assert.equal(c.state, 'offer');
  assert.deepEqual(c.objectives, ['Deliver 0/18 SCU of Tungsten to Everus Harbor above Hurston.', 'Collect Tungsten from HDPC-Farnesway.']);
  assert.deepEqual(c.cargo, [{ item: 'Tungsten', done: 0, scu: 18, to: 'Everus Harbor above Hurston', from: 'HDPC-Farnesway' }]);
});

test('contract screenshot: the list with nothing selected, and other screens, give nothing', () => {
  assert.equal(isContracts(fx('screen-contracts-empty')), true);
  assert.equal(readContract(fx('screen-contracts-empty')), null);
  assert.equal(readContract(fx('screen-rep-career')), null);
  assert.equal(readContract([]), null);
  assert.equal(readContract(null), null);
});

test('contract helpers: money with OCR slips, titles without the REP tag, several cargo legs', () => {
  assert.equal(money('¤ 53,750'), 53750); assert.equal(money('1.520.335'), 1520335); assert.equal(money('12O,000'), 120000); assert.equal(money('none'), null);
  assert.equal(cleanTitle('Rookie Hauler Needed for Direct Small Shipment [50-1000 REP |'), 'Rookie Hauler Needed for Direct Small Shipment');
  const legs = cargoFrom(['Deliver 4/10 SCU of Agricium to Port Tressler.', 'Deliver 0/6 SCU of Gold to Baijini Point.', 'Collect Gold from Shubin SCD-1.', 'Collect Agricium from ArcCorp 045.']);
  assert.deepEqual(legs.map((l) => [l.item, l.from, l.done, l.scu]), [['Agricium', 'ArcCorp 045', 4, 10], ['Gold', 'Shubin SCD-1', 0, 6]]);
});

test('screenshot events: a contract becomes one app event with a fixed sync id; other shots give none', async () => {
  const { screenEvents, cargoText } = await import('../src/screens/events.js');
  const { toInboxEvent } = await import('../src/link/map.js');
  const found = [
    { name: 'ScreenShot-2026-11-20_18-55-27-EDF.jpg', at: Date.UTC(2026, 10, 20, 23, 55, 27), auec: 178615, lines: fx('screen-contract-offer') },
    { name: 'ScreenShot-2026-11-20_18-57-22-F61.jpg', at: Date.UTC(2026, 10, 20, 23, 57, 22), auec: 178615, lines: fx('screen-rep-career') },
    { name: 'ScreenShot-x.jpg', at: 1, auec: null },
  ];
  const evs = screenEvents(found);
  assert.equal(evs.length, 1); assert.equal(evs[0].type, 'contract_seen'); assert.equal(evs[0].reward, 53750);
  assert.equal(cargoText(evs[0].cargo[0]), '18 SCU Tungsten · HDPC-Farnesway → Everus Harbor above Hurston');
  const a = toInboxEvent(evs[0]), b = toInboxEvent(screenEvents(found)[0]);
  assert.equal(a.kind, 'contract_seen'); assert.equal(a.id, b.id);
  assert.deepEqual(Object.keys(a.data).sort(), ['by', 'cargo', 'reward', 'state', 'title']);
  assert.ok(!JSON.stringify(a).includes('SYNISTER') && !('objectives' in a.data), 'only the contract fields are sent');
});

test('reputation screenshot (real 1440p shot): Red Wind Linehaul Hauling = Rookie (last full bar), standing Neutral', async () => {
  const { readReputation } = await import('../src/screens/reputation.js');
  const { parseLadders } = await import('../src/reputation/model.js');
  const { ladders } = parseLadders(readFileSync(new URL('./fixtures/factions-sample.json', import.meta.url), 'utf8'));
  const r = readReputation(fx('screen-rep-career').map((l, i, a) => ({ ...l, g: JSON.parse(readFileSync(new URL('./fixtures/screen-rep-career.json', import.meta.url), 'utf8'))[i].g })), ladders);
  assert.equal(r.faction, 'Red Wind Linehaul'); assert.equal(r.career, 'Hauling'); assert.equal(r.rank, 'Rookie'); assert.equal(r.standing, 'Neutral');
  assert.equal(r.set.length, 2); assert.ok(r.set.every((x) => ladders.some((l) => l.id === x.id && l.standings.some((s) => s.name === x.rank))));
  // No green bars read: no rank guessed (standing still read).
  const none = readReputation(fx('screen-rep-career').map((l) => ({ ...l, g: 0 })), ladders);
  assert.equal(none.rank, ''); assert.equal(none.set.length, 1);
  assert.equal(readReputation(fx('screen-contract-offer'), ladders), null);
  assert.equal(readReputation(fx('screen-rep-career'), []), null);
});

test('screenshot ranks: one Reputation shot gives the ladder ids and ranks with the shot time', async () => {
  const { screenRanks } = await import('../src/screens/events.js');
  const { parseLadders } = await import('../src/reputation/model.js');
  const { ladders } = parseLadders(readFileSync(new URL('./fixtures/factions-sample.json', import.meta.url), 'utf8'));
  const lines = JSON.parse(readFileSync(new URL('./fixtures/screen-rep-career.json', import.meta.url), 'utf8'));
  const r = screenRanks([{ name: 'a.jpg', at: 1795219042337, lines }, { name: 'b.jpg', at: 5, lines: fx('screen-contract-offer') }], ladders);
  assert.deepEqual(r.map((x) => [x.rank, x.career, x.at]), [['Neutral', 'standing', 1795219042337], ['Rookie', 'Hauling', 1795219042337]]);
});

test('contract screenshot, Accepted tab, smaller mobiGlas (23 Nov 1440p): two objectives, cargo leg with pickup', () => {
  const c = readContract(fx('screen-contract-accepted'));
  assert.equal(c.title, 'Rookie Rank - Direct Extra Small Cargo Haul');
  assert.equal(c.reward, 50250); assert.equal(c.by, 'Covalex Independent Contractors'); assert.equal(c.state, 'accepted');
  assert.deepEqual(c.objectives, ['Deliver 0/6 SCU of Carbon to Sakura Sun Goldenrod Workcenter on microTech.', 'Collect Carbon from Port Tressler.']);
  assert.deepEqual(c.cargo, [{ item: 'Carbon', done: 0, scu: 6, to: 'Sakura Sun Goldenrod Workcenter on microTech', from: 'Port Tressler' }]);
});
