import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseLine, parseLog, parseContractTitle, createParser } from '../src/parser/gamelog.js';

const fixture = readFileSync(new URL('./fixtures/session-4.10.2.txt', import.meta.url), 'utf8');
const events = parseLog(fixture);
const of = (t) => events.filter((e) => e.type === t);

test('parseLine splits timestamp, level, event and text; ignores continuations', () => {
  const l = parseLine('<2026-11-14T05:04:14.293Z> [Notice] <Foo Bar> hello [Team_X]');
  assert.equal(l.level, 'Notice');
  assert.equal(l.event, 'Foo Bar');
  assert.equal(parseLine('   grpc.keepalive_time_ms=120000'), null);
  assert.equal(parseLine(''), null);
});

test('session start and end', () => {
  assert.equal(of('session_start')[0].build, '4.10.200.58746');
  assert.equal(of('session_end').length, 1);
  assert.match(of('session_end')[0].reason, /User closed/);
});

test('login and own character', () => {
  assert.equal(of('login')[0].handle, 'PLAYER_ONE');
  const c = of('character').find((x) => x.current);
  assert.equal(c.geid, '100000000001');
});

test('blueprint pickup is reported once despite the duplicate notification event', () => {
  const bp = of('blueprint');
  assert.equal(bp.length, 1);
  assert.equal(bp[0].name, 'Lynx Core');
});

test('contracts: title, blueprint reward flag, rep range, and end state', () => {
  const c = of('contract_accepted');
  assert.equal(c.length, 4);
  assert.equal(c[0].title, 'Bounty Assignment: Madan Amodeo (HRT)');
  assert.equal(c[0].blueprint, true);
  assert.equal(c[0].rep, '4,000–8,000');
  assert.equal(c[3].blueprint, false);
  const end = of('mission_end')[0];
  assert.equal(end.completion, 'Complete');
  assert.equal(end.title, c[0].title);
});

test('parseContractTitle on a plain title', () => {
  const r = parseContractTitle('Contract Accepted:  Combat Gauntlet - Scenario #6: ');
  assert.deepEqual(r, { title: 'Combat Gauntlet - Scenario #6', blueprint: false, rep: null });
});

test('vehicle destruction marks own kills and own ships', () => {
  const v = of('vehicle_destroyed');
  assert.equal(v.length, 11);
  assert.equal(v.filter((x) => x.ownKill).length, 4);
  assert.equal(v.filter((x) => x.ownShip).length, 0);
  assert.ok(v.every((x) => x.ship && x.reason));
});

test('routes, quantum targets and location changes', () => {
  assert.ok(of('route').some((r) => r.from === 'Lyria'));
  assert.ok(of('quantum_target').some((q) => q.code === 'LOC_RR_S3_L4'));
  const loc = of('location_change');
  assert.ok(loc.length >= 20);
  assert.equal(loc[0].location.to, '3170699229');
});

test('ship pull, spawn and stow', () => {
  assert.ok(of('ship_pull').length >= 1);
  assert.ok(of('ship_spawned').length >= 1);
  assert.ok(of('ship_stowed').length >= 1);
});

test('gear at spawn', () => {
  const g = of('gear');
  assert.ok(g.some((x) => x.port === 'Armor_Undersuit'));
});

test('unrecognised and error lines produce nothing', () => {
  const p = createParser();
  assert.deepEqual(p.feed('<2026-11-14T05:34:18.939Z> [Error] <Actor Physics> failed [Team_X]'), []);
  assert.deepEqual(p.feed('garbage'), []);
});

test('fixture contains no real handles', () => {
  assert.doesNotMatch(fixture, /SYNISTER|Emerald|Drepulic/i);
});

test('incapacitation is reported once per death sequence', () => {
  const i = of('incapacitated');
  assert.equal(i.length, 1);
  assert.equal(i[0].ts, '2026-11-16T11:38:27.432Z');
});

test('respawn: spawned event follows the incapacitation, with jurisdiction and armistice notices once each', () => {
  const inc = of('incapacitated')[0];
  const sp = of('spawned');
  assert.equal(sp.length, 1);
  assert.ok(Date.parse(sp[0].ts) > Date.parse(inc.ts));
  assert.deepEqual(of('jurisdiction').map((j) => j.name), ['microTech']);
  assert.equal(of('armistice_enter').length, 1);
  const last = of('location_change').at(-1);
  assert.equal(last.landing.to, '3170699229');
  assert.equal(last.location.to, '2065796676');
});

test('an Incapacitated notice with no Emergency Services notice before it is not an incapacitation', () => {
  // the fixture ends with such a lone notice (player confirmed they were not down)
  assert.equal(of('incapacitated').length, 1);
  const p = createParser();
  const lone = '<2026-11-16T11:40:57.498Z> [Notice] <SHUDEvent_OnNotification> Added notification "Incapacitated: x" [9] to queue. New queue size: 1, MissionId: [00000000-0000-0000-0000-000000000000], ObjectiveId: []';
  assert.deepEqual(p.feed(lone), []);
});

test('ships you destroy count as enemy kills (computer-owned) or player kills (player-owned)', async () => {
  const { summarize, describe } = await import('../src/describe.js');
  const now = new Date().toISOString();
  const ev = [{ type: 'vehicle_destroyed', ts: now, ship: 'A', ownerId: '0', ownKill: true }, { type: 'vehicle_destroyed', ts: now, ship: 'B', ownerId: '204538685041', ownKill: true },
    { type: 'vehicle_destroyed', ts: now, ship: 'C', ownerId: '0', ownKill: false }];
  const s = summarize(ev, { today: true });
  assert.equal(s.enemyKills, 1); assert.equal(s.playerKills, 1);
  assert.equal(describe(ev[0]).label, 'Enemy ship destroyed'); assert.equal(describe(ev[1]).label, 'Player ship destroyed');
  assert.equal(summarize(ev, { today: true, now: Date.parse(now) + 3 * 864e5 }).enemyKills, 0);
});
