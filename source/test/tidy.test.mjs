import test from 'node:test';
import assert from 'node:assert/strict';
import { isNoop, foldRepeats, humanArea, humanShard } from '../src/events/tidy.js';
import { factionCards } from '../src/reputation/model.js';
import { browse, kindsOf } from '../src/mining/model.js';

test('location changes that go nowhere are dropped', () => {
  assert.equal(isNoop({ type: 'location_change', landing: { from: '1', to: '1' }, location: { from: '2', to: '2' } }), true);
  assert.equal(isNoop({ type: 'location_change', landing: { from: '1', to: '3' }, location: { from: '2', to: '2' } }), false);
  assert.equal(isNoop({ type: 'ship_stowed' }), false);
});

test('repeats next to each other within five minutes fold into one row with a count', () => {
  const d = { label: 'Ship stowed', detail: 'Large hangar ship elevator (front)', tone: 'info' };
  const at = (m) => ({ e: { ts: new Date(Date.UTC(2026, 10, 23, 14, m)).toISOString() }, d });
  const other = { e: { ts: new Date(Date.UTC(2026, 10, 23, 14, 0)).toISOString() }, d: { label: 'Armistice zone', detail: '', tone: 'info' } };
  const out = foldRepeats([at(15), at(14), at(12), at(10), other, at(2)]);
  assert.equal(out.length, 3);
  assert.equal(out[0].n, 4);
  assert.equal(out[2].n, 1);
  assert.equal(foldRepeats([at(20), at(10)]).length, 2, 'more than five minutes apart stays two rows');
});

test('hangar areas and shard ids read as words', () => {
  assert.equal(humanArea('LandingZone_ShipElevator_HangarLargeFront'), 'Large hangar ship elevator (front)');
  assert.equal(humanArea('LandingArea_ShipElevator_HangarSmallFront'), 'Small hangar ship elevator (front)');
  assert.equal(humanArea('SomethingElse_CargoDeck'), 'Something else cargo deck');
  assert.equal(humanShard('pub_use1b_10101420_100'), 'US East 1b · shard 100');
  assert.equal(humanShard('pub_euw1a_13165946_041'), 'EU West 1a · shard 041');
  assert.equal(humanShard('odd'), 'odd');
});

test('reputation: one card per faction, blueprint unlocks first, filters and search', () => {
  const L = (id, faction, scope, used = []) => ({ id, faction, scope, standings: [{ name: 'A', min: 0 }, { name: 'B', min: 10 }], used });
  const ls = [L('1', 'Bit Zeros', 'Standing'), L('2', 'Covalex', 'Hauling', ['B']), L('3', 'Covalex', 'Standing'), L('4', 'Adagio', 'Standing')];
  const all = factionCards(ls);
  assert.deepEqual(all.map((c) => c.faction), ['Covalex', 'Adagio', 'Bit Zeros']);
  assert.deepEqual(all[0].ladders.map((l) => l.scope), ['Hauling', 'Standing'], 'hauling ladder first in a card');
  assert.equal(factionCards(ls, { filter: 'unlocks' }).length, 1);
  assert.equal(factionCards(ls, { filter: 'ranked', choices: { 4: 'B' } })[0].faction, 'Adagio');
  assert.equal(factionCards(ls, { q: 'haul' })[0].faction, 'Covalex');
});

test('minerals: ship rocks vs hand and ROC, sorted and filtered', () => {
  const data = {
    elements: [{ key: 'q', name: 'Quantainium (Raw)', resistance: 0.95, instability: 1000 }, { key: 'h', name: 'Hadanite', resistance: 0, instability: 200 }, { key: 'c', name: 'Copper (Ore)', resistance: -0.7, instability: 50 }],
    compositions: new Map([['a', { deposit: 'Asteroid (C-Type)', els: [{ el: 'q', p: 1 }, { el: 'c', p: 0.5 }] }], ['g', { deposit: 'Hadanite', els: [{ el: 'h', p: 1 }] }]]),
    providers: [],
  };
  const k = kindsOf(data);
  assert.equal(k.get('h'), 'hand'); assert.equal(k.get('q'), 'ship');
  assert.deepEqual(browse(data, { group: 'ship', sort: 'resistance' }).map((e) => e.key), ['q', 'c']);
  assert.deepEqual(browse(data, { sort: 'name' }).map((e) => e.key), ['c', 'h', 'q']);
  assert.deepEqual(browse(data, { group: 'watch', watching: (x) => x === 'h' }).map((e) => e.key), ['h']);
});
