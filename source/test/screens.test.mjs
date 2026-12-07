import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readContract, isContracts, cargoFrom, splitEven, money, cleanTitle } from '../src/screens/contract.js';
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

test('one delivery with three pickups becomes three legs that add up to the total', () => {
  const legs = cargoFrom(['Deliver 0/497 SCU of Waste to Everus Harbor above Hurston.', 'Collect Waste from Seraphim Station.', 'Collect Waste from Port Tressler.', 'Collect Waste from Baijini Point.']);
  assert.deepEqual(legs.map((l) => [l.from, l.to, l.scu, l.done]), [['Seraphim Station', 'Everus Harbor above Hurston', 166, 0], ['Port Tressler', 'Everus Harbor above Hurston', 166, 0], ['Baijini Point', 'Everus Harbor above Hurston', 165, 0]]);
  assert.ok(legs.every((l) => l.split === true));
  assert.equal(legs.reduce((a, l) => a + l.scu, 0), 497);
  const part = cargoFrom(['Deliver 100/497 SCU of Waste to Everus Harbor.', 'Collect Waste from A.', 'Collect Waste from B.', 'Collect Waste from C.']);
  assert.equal(part.reduce((a, l) => a + l.done, 0), 100); assert.ok(part.every((l) => l.done <= l.scu));
  assert.deepEqual(splitEven(10, 3), [4, 3, 3]); assert.deepEqual(splitEven(2, 3), [1, 1, 0]);
});

test('single pickup, misread cargo name and repeated cargo keep their old pairing', () => {
  const one = cargoFrom(['Deliver 0/18 SCU of Tungsten to Everus Harbor.', 'Collect Tungsten from Shubin SCD-1.']);
  assert.deepEqual(one.map((l) => [l.from, l.scu, l.split]), [['Shubin SCD-1', 18, undefined]]);
  const misread = cargoFrom(['Deliver 0/18 SCU of Tungsten to Everus Harbor.', 'Collect Tungstcn from Shubin SCD-1.']);
  assert.equal(misread[0].from, 'Shubin SCD-1');
  const two = cargoFrom(['Deliver 0/10 SCU of Gold to Port Tressler.', 'Deliver 0/6 SCU of Gold to Baijini Point.', 'Collect Gold from A.', 'Collect Gold from B.']);
  assert.deepEqual(two.map((l) => [l.to, l.from, l.scu]), [['Port Tressler', 'A', 10], ['Baijini Point', 'B', 6]]);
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

test('contract list (OCR lines from real 1440p shots): every row with title, rank range, contractor, rounded reward and time left', async () => {
  const { readContractList, shortMoney, timeLeft } = await import('../src/screens/contractlist.js');
  const cov = readContractList(fx('screen-list-accepted-covalex'));
  assert.equal(cov.length, 6, 'six full rows; the cut-off seventh is skipped');
  assert.deepEqual(cov[0], { title: 'Junior Rank - Direct Medium Cargo Haul', rep: '50-2000', by: 'Covalex Independent Contractors', reward: 80000, approx: true, left: '1h 11m' });
  assert.deepEqual(cov.map((r) => r.reward), [80000, 76000, 69000, 56000, 56000, 50000]);
  assert.deepEqual(cov.map((r) => r.left), ['1h 11m', '2h 6m', '59m 30s', '1h 12m', '1h 4m', '1h 2m']);
  assert.equal(cov[5].title, 'Rookie Rank - Direct Extra Small Cargo Haul', 'a dash the OCR dropped is put back');
  const mix = readContractList(fx('screen-list-accepted-mixed'));
  assert.deepEqual(mix.map((r) => [r.title, r.by, r.reward, r.rep]), [
    ['Rookie Rank - Direct Extra Small Cargo Haul', 'Covalex Independent Contractors', 50000, '50-2000'],
    ['Junior Rank - Medium Cargo Haul', 'Covalex Independent Contractors', 71000, '50-4000'],
    ['Rookie Hauler Needed for Direct Small Shipment', 'Red Wind Linehaul', 53000, '50-1000'],
    ['Member Rank - Small Cargo Haul', 'Covalex Independent Contractors', 90000, '50-8000'],
    ['Rookie Hauler Needed for Direct Small Shipment', 'Red Wind Linehaul', 53000, '50-1000'],
    ['Rookie Hauler Needed for Direct Small Shipment', 'Red Wind Linehaul', 53000, '50-1000'],
  ]);
  assert.equal(mix[2].left, '', 'Red Wind rows show no timer');
  assert.deepEqual(shortMoney('80k'), { n: 80000, approx: true }); assert.deepEqual(shortMoney('1.2m'), { n: 1200000, approx: true });
  assert.equal(shortMoney('lh 12m'), null, 'a time is not a reward'); assert.equal(shortMoney('59m 30s'), null);
  assert.equal(timeLeft('lh Sm'), '1h 5m'); assert.equal(timeLeft('lh llm'), '1h 11m'); assert.equal(timeLeft('80k'), null);
  assert.deepEqual(readContractList(fx('screen-contract-offer')), [], 'the right-hand panel alone has no list');
});

test('screenshot events: the open contract keeps its exact reward and the other list rows come as rounded ones', async () => {
  const { screenEvents } = await import('../src/screens/events.js');
  const { toInboxEvent } = await import('../src/link/map.js');
  const shot = { name: 'ScreenShot-2026-12-03_11-16-43-15D.jpg', at: Date.UTC(2026, 11, 3, 16, 16, 43), lines: fx('screen-contract-accepted-with-list') };
  const evs = screenEvents([shot]);
  assert.equal(evs[0].reward, 80500); assert.ok(!evs[0].listed, 'the open contract, exact');
  const rows = evs.filter((e) => e.listed);
  assert.equal(rows.length, 5, "the open contract's own row is not repeated");
  assert.ok(rows.every((e) => e.approx && e.state === 'accepted' && e.type === 'contract_seen'));
  const a = toInboxEvent(rows[0]), b = toInboxEvent(rows[1]);
  assert.notEqual(a.id, b.id, 'two rows with the same title are two contracts');
  assert.deepEqual(Object.keys(a.data).sort(), ['approx', 'by', 'left', 'listed', 'rep', 'reward', 'state', 'title']);
  assert.equal(toInboxEvent(screenEvents([shot]).filter((e) => e.listed)[0]).id, a.id, 'reading the same shot again gives the same ids');
});
