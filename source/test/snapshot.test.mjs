import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSnapshot, MAX_RECENT } from '../src/site/snapshot.js';

const describe = (e) => (e.type === 'noise' ? null : { label: 'L-' + e.type, detail: e.name || '', tone: 'good' });
const ev = (type, name, ts = '2026-11-16T15:00:00.000Z') => ({ type, name, ts });

test('snapshot: owned blueprints once each, newest events first, noise skipped', () => {
  const s = buildSnapshot({ events: [ev('blueprint', 'Pyro Core'), ev('noise'), ev('blueprint', 'Pyro Core'), ev('blueprint', 'Arrow')], choices: { 'A|S': 'Jr', 'B|S': '' }, describe, dataBuild: '4.10.3', channel: 'ptu', now: 0 });
  assert.deepEqual(s.blueprints, ['Pyro Core', 'Arrow']); assert.equal(s.channel, 'ptu'); assert.equal(s.dataBuild, '4.10.3');
  assert.deepEqual(s.ranks, { 'A|S': 'Jr' }); assert.equal(s.recent[0].detail, 'Arrow'); assert.equal(s.updated, '1970-01-01T00:00:00.000Z');
});
test('snapshot: sizes are capped and odd input does not break it', () => {
  const many = Array.from({ length: 80 }, (_, i) => ev('blueprint', 'n' + i));
  assert.equal(buildSnapshot({ events: many, describe }).recent.length, MAX_RECENT);
  const s = buildSnapshot({ events: [ev('blueprint', 'x'.repeat(500)), { type: 'blueprint', name: 5 }, null].filter(Boolean), choices: null, describe, channel: 'weird' });
  assert.equal(s.blueprints[0].length, 120); assert.equal(s.blueprints.length, 1); assert.deepEqual(s.ranks, {}); assert.equal(s.channel, 'live');
});
test('snapshot: contracts follow each mission from accepted to its end', () => {
  const e = [
    { type: 'contract_accepted', missionId: 'a', title: 'Haul A', blueprint: true, rep: '1-2', ts: 't1' },
    { type: 'contract_accepted', missionId: 'b', title: 'Haul B', blueprint: false, rep: '', ts: 't2' },
    { type: 'contract_accepted', missionId: 'c', title: 'Haul C', blueprint: false, rep: '', ts: 't3' },
    { type: 'mission_end', missionId: 'a', completion: 'Complete' }, { type: 'mission_end', missionId: 'c', completion: 'Abandon' }, { type: 'mission_end', missionId: 'zz', completion: 'Complete' },
  ];
  const c = buildSnapshot({ events: e, describe }).contracts;
  assert.deepEqual(c.map((x) => [x.id, x.state]), [['c', 'abandoned'], ['b', 'active'], ['a', 'done']]);
  assert.equal(c[2].blueprint, true); assert.equal(c[2].title, 'Haul A');
});
test('snapshot: carries nothing but plain data (JSON round trip is identical)', () => {
  const s = buildSnapshot({ events: [ev('blueprint', 'A')], describe });
  assert.deepEqual(JSON.parse(JSON.stringify(s)), s);
});
test('snapshot: combat totals count your kills by owner, ships lost and downs', () => {
  const v = (o) => ({ type: 'vehicle_destroyed', ts: '2026-11-16T15:00:00.000Z', ...o });
  const s = buildSnapshot({ events: [v({ ownKill: true, ownerId: '0' }), v({ ownKill: true, ownerId: '42' }), v({ ownKill: true }), v({ ownShip: true, ownerId: '1' }), v({}), { type: 'incapacitated', ts: 'x' }], describe });
  assert.deepEqual(s.combat, { kills: 3, npcKills: 1, pvpKills: 1, lost: 1, downed: 1 });
  assert.ok(!JSON.stringify(s.combat).includes('42'));
});
test('snapshot: the current shard and the last few joined, ids only', () => {
  const s = buildSnapshot({ events: [{ type: 'shard', shard: 'pub_use1b_1_230', join: true, ts: 'a' }, { type: 'shard', shard: 'pub_euw1a_1_041', join: true, ts: 'b' }], describe });
  assert.equal(s.shard.current, 'pub_euw1a_1_041'); assert.deepEqual(s.shard.recent.map((r) => r.id), ['pub_euw1a_1_041', 'pub_use1b_1_230']);
  assert.deepEqual(buildSnapshot({ events: [], describe }).shard, { current: '', flagged: false, recent: [] });
});
test('snapshot: live session (start, where you are, counts since the start)', () => {
  const ev = [
    { type: 'vehicle_destroyed', ts: '2026-11-20T09:00:00.000Z', ownKill: true, ownerId: '0' },
    { type: 'session_start', ts: '2026-11-20T10:00:00.000Z', build: '1' },
    { type: 'jurisdiction', ts: '2026-11-20T10:05:00.000Z', name: 'Crusader' },
    { type: 'armistice_enter', ts: '2026-11-20T10:06:00.000Z' },
    { type: 'vehicle_destroyed', ts: '2026-11-20T10:10:00.000Z', ownKill: true, ownerId: '0' },
    { type: 'incapacitated', ts: '2026-11-20T10:20:00.000Z', dead: true },
  ];
  const l = buildSnapshot({ events: ev, describe }).live;
  assert.equal(l.start, '2026-11-20T10:00:00.000Z'); assert.equal(l.where.name, 'Crusader'); assert.equal(l.where.armistice, true);
  assert.equal(l.kills, 1); assert.equal(l.deaths, 1);
  assert.equal(buildSnapshot({ events: [], describe }).live.where, null);
});

test('snapshot carries this session\'s awarded aUEC and whether the shard is flagged', () => {
  const describe = () => null;
  const events = [
    { type: 'awarded', ts: '2026-11-23T09:00:00Z', auec: 999 },
    { type: 'session_start', ts: '2026-11-23T10:00:00Z' },
    { type: 'shard', ts: '2026-11-23T10:01:00Z', shard: 'pub_use1b_1_2', join: true },
    { type: 'awarded', ts: '2026-11-23T10:30:00Z', auec: 50250 },
    { type: 'awarded', ts: '2026-11-23T10:40:00Z', auec: 50250 },
  ];
  const s = buildSnapshot({ events, describe, badShards: [{ shard: 'pub_use1b_1_2' }] });
  assert.equal(s.live.auec, 100500);
  assert.equal(s.shard.flagged, true);
  assert.equal(buildSnapshot({ events, describe }).shard.flagged, false);
});
