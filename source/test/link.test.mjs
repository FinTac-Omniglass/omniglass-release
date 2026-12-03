import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toInboxEvent } from '../src/link/map.js';
import { Queue, MAX_PENDING, MAX_SENT, BATCH } from '../src/link/queue.js';
import { createLink, API } from '../src/link/client.js';
import { parseLog } from '../src/parser/gamelog.js';
import { readFileSync } from 'node:fs';

const TOKEN = 'ogd_' + 'A'.repeat(43);
const bp = (name, ts = '2026-11-16T11:00:00.000Z') => ({ type: 'blueprint', ts, name });

function env({ stored = {}, replies = [] } = {}) {
  const files = { ...stored };
  const calls = [];
  const queueOfReplies = [...replies];
  let clock = 1_000_000;
  const api = {
    files, calls,
    advance: (ms) => { clock += ms; },
    post: async (url, bearer, body) => {
      calls.push({ url, bearer, body: JSON.parse(body) });
      const r = queueOfReplies.shift() ?? { status: 200, body: '{"accepted":1,"rejected":0}' };
      if (r instanceof Error) throw r;
      return r;
    },
    load: async (n) => files[n] ?? null,
    save: async (n, t) => { files[n] = t; },
    now: () => clock,
  };
  return api;
}
const linkedFiles = (extra = {}) => ({ 'link.json': JSON.stringify({ token: TOKEN, deviceId: 'dev1', syncOn: true, linkedAt: 1, lastSentAt: 0, ...extra }) });

// ---------------------------------------------------------------- map
test('only the five kinds the website accepts are sent, with plain data', () => {
  assert.deepEqual(toInboxEvent(bp('Arden Core')).data, { name: 'Arden Core' });
  assert.equal(toInboxEvent(bp('Arden Core')).kind, 'blueprint');
  const c = toInboxEvent({ type: 'contract_accepted', ts: '2026-11-16T11:00:00.000Z', missionId: 'm1', title: 'Haul cargo', blueprint: true, rep: '4,000-8,000' });
  assert.deepEqual(c.data, { title: 'Haul cargo', bp: true, rep: '4,000-8,000', mid: 'm1' });
  assert.deepEqual(toInboxEvent({ type: 'mission_end', ts: '2026-11-16T11:00:00.000Z', missionId: 'm1', title: null, completion: 'Complete' }).data, { completion: 'Complete', mid: 'm1' });
  assert.deepEqual(toInboxEvent({ type: 'incapacitated', ts: '2026-11-16T11:00:00.000Z' }).data, {});
  for (const t of ['gear', 'location_change', 'login', 'character', 'ship_pull', 'jurisdiction', 'spawned', 'session_end', 'route']) assert.equal(toInboxEvent({ type: t, ts: '2026-11-16T11:00:00.000Z' }), null, t);
});

test('ships are sent only when they are yours or your kill, and never with the killer\'s name', () => {
  const base = { type: 'vehicle_destroyed', ts: '2026-11-16T11:00:00.000Z', vehicleId: '9', ship: 'ANVL_Hornet', reason: 'combat', killer: 'SOMEONE_ELSE', killerId: '77' };
  assert.equal(toInboxEvent({ ...base, ownShip: false, ownKill: false }), null);
  const lost = toInboxEvent({ ...base, ownShip: true, ownKill: false });
  assert.deepEqual(lost.data, { vehicle: 'ANVL_Hornet', ownShip: true, ownKill: false, reason: 'combat' });
  assert.ok(!JSON.stringify(lost).includes('SOMEONE_ELSE'));
  assert.equal(toInboxEvent({ ...base, ownShip: false, ownKill: true }).data.ownKill, true);
});

test('ids are stable, unique per event, and pass the website\'s id rule', () => {
  const a = toInboxEvent(bp('Arden Core')), b = toInboxEvent(bp('Arden Core')), c = toInboxEvent(bp('Other'));
  assert.equal(a.id, b.id);
  assert.notEqual(a.id, c.id);
  assert.match(a.id, /^[A-Za-z0-9._:-]{1,64}$/);
  const long = toInboxEvent({ type: 'vehicle_destroyed', ts: '2026-11-16T11:00:00.123456Z', vehicleId: '1', ownShip: true });
  assert.match(long.id, /^[A-Za-z0-9._:-]{1,64}$/);
  assert.equal(toInboxEvent({ type: 'blueprint', ts: 'garbage', name: 'x' }), null);
});

test('the real fixture session maps to a handful of events and never leaks a handle', () => {
  const events = parseLog(readFileSync(new URL('./fixtures/session-4.10.2.txt', import.meta.url), 'utf8'));
  const out = events.map(toInboxEvent).filter(Boolean);
  assert.ok(out.length > 0);
  assert.ok(new Set(out.map((e) => e.id)).size === out.length, 'ids are unique');
  for (const e of out) assert.ok(['blueprint', 'contract_accepted', 'mission_end', 'vehicle_destroyed', 'incapacitated'].includes(e.kind));
  assert.ok(!/handle|geid|accountId/i.test(JSON.stringify(out)));
});

// ---------------------------------------------------------------- queue
test('the queue ignores repeats, whether waiting or already sent', () => {
  const q = new Queue();
  const e = toInboxEvent(bp('A'));
  assert.equal(q.add(e), true);
  assert.equal(q.add(e), false);
  q.done([e.id]);
  assert.equal(q.pending.length, 0);
  assert.equal(q.add(e), false, 'sent ones are remembered');
});

test('the queue survives being saved and loaded, and rejects junk', () => {
  const q = new Queue();
  q.add(toInboxEvent(bp('A'))); q.add(toInboxEvent(bp('B'))); q.done([toInboxEvent(bp('A')).id]);
  const back = new Queue(JSON.parse(JSON.stringify(q)));
  assert.deepEqual(back.pending.map((e) => e.data.name), ['B']);
  assert.equal(back.add(toInboxEvent(bp('A'))), false);
  const junk = new Queue({ pending: [null, 1, { id: 'bad id' }, { id: 'ok', kind: 'blueprint', at: 1, data: {} }], sent: ['fine', 'not fine!'] });
  assert.equal(junk.pending.length, 1);
  assert.deepEqual(junk.sent, ['fine']);
  assert.equal(new Queue('nonsense').pending.length, 0);
});

test('a very long wait drops the less precious events first and keeps blueprints', () => {
  const q = new Queue();
  q.add(toInboxEvent(bp('Keep me')));
  for (let i = 0; i < MAX_PENDING + 20; i++) q.add({ id: `m${i}`, kind: 'mission_end', at: i, data: {} });
  assert.equal(q.pending.length, MAX_PENDING);
  assert.ok(q.pending.some((e) => e.kind === 'blueprint'));
  assert.equal(q.pendingIds.size, q.pending.length);
});

test('the sent record is capped', () => {
  const q = new Queue();
  const ids = Array.from({ length: MAX_SENT + 50 }, (_, i) => `s${i}`);
  q.done(ids);
  assert.equal(q.sent.length, MAX_SENT);
  assert.equal(q.sentIds.size, MAX_SENT);
  assert.equal(q.sentIds.has('s0'), false);
});

// ---------------------------------------------------------------- client
test('pairing: a good code stores the token and saves it to disk', async () => {
  const e = env({ replies: [{ status: 200, body: JSON.stringify({ token: TOKEN, deviceId: 'dev1' }) }] });
  const link = createLink(e); await link.init();
  const r = await link.pair('k7qm 2xpd', 'My PC');
  assert.equal(r.ok, true);
  assert.equal(e.calls[0].url, API + 'pair');
  assert.equal(e.calls[0].bearer, null);
  assert.deepEqual(e.calls[0].body, { code: 'K7QM2XPD', name: 'My PC' });
  assert.equal(link.status().linked, true);
  assert.equal(JSON.parse(e.files['link.json']).token, TOKEN);
});

test('pairing: bad, short, full and unreachable cases each say something useful', async () => {
  const a = createLink(env({ replies: [{ status: 400, body: '{"error":"bad_code"}' }] })); await a.init();
  assert.match((await a.pair('ABCD-2345')).message, /not valid or has run out/);
  const b = createLink(env()); await b.init();
  assert.match((await b.pair('abc')).message, /8-character/);
  const c = createLink(env({ replies: [{ status: 409, body: '{"error":"too_many_devices"}' }] })); await c.init();
  assert.match((await c.pair('ABCD-2345')).message, /8 devices/);
  const d = createLink(env({ replies: [new Error('offline')] })); await d.init();
  assert.match((await d.pair('ABCD-2345')).message, /Could not reach/);
  for (const l of [a, b, c, d]) assert.equal(l.status().linked, false);
});

test('a token that does not look like ours is not accepted from the website or from disk', async () => {
  const e = env({ replies: [{ status: 200, body: '{"token":"evil","deviceId":"x"}' }] });
  const l = createLink(e); await l.init();
  assert.equal((await l.pair('ABCD-2345')).ok, false);
  const e2 = env({ stored: { 'link.json': JSON.stringify({ token: 'nope' }) } });
  const l2 = createLink(e2); await l2.init();
  assert.equal(l2.status().linked, false);
});

test('nothing is queued or sent until the PC is linked and sending is on', async () => {
  const e = env();
  const link = createLink(e); await link.init();
  assert.equal(link.enqueue(bp('A')), false);
  await link.flush();
  assert.equal(e.calls.length, 0);
});

test('linked: events are sent in batches with the token, then remembered as sent', async () => {
  const e = env({ stored: linkedFiles() });
  const link = createLink(e); await link.init();
  for (let i = 0; i < BATCH + 5; i++) link.enqueue(bp(`B${i}`, `2026-11-16T11:00:${String(i % 60).padStart(2, '0')}.000Z`));
  assert.equal(link.status().pending, BATCH + 5);
  const r = await link.flush();
  assert.equal(r.sent, BATCH + 5);
  assert.equal(e.calls.length, 2);
  assert.equal(e.calls[0].url, API + 'inbox');
  assert.equal(e.calls[0].bearer, TOKEN);
  assert.equal(e.calls[0].body.events.length, BATCH);
  assert.equal(link.status().pending, 0);
  assert.ok(link.status().lastSentAt > 0);
  await link.persist();
  const again = createLink({ ...e, calls: [] }); await again.init();
  assert.equal(again.enqueue(bp('B0')), false, 'already sent, even after a restart');
});

test('re-reading the log never sends an event twice', async () => {
  const e = env({ stored: linkedFiles() });
  const link = createLink(e); await link.init();
  const events = [bp('A'), bp('B', '2026-11-16T11:01:00.000Z')];
  assert.equal(link.enqueueAll(events), 2);
  await link.flush();
  assert.equal(link.enqueueAll(events), 0);
  await link.flush();
  assert.equal(e.calls.length, 1);
});

test('offline: events wait, retries back off, and everything goes out when the site is back', async () => {
  const e = env({ stored: linkedFiles(), replies: [new Error('offline'), { status: 503, body: '' }] });
  const link = createLink(e); await link.init();
  link.enqueue(bp('A'));
  await link.flush();
  assert.match(link.status().error, /Offline/);
  assert.equal(link.status().pending, 1);
  await link.flush();
  assert.equal(e.calls.length, 1, 'too soon to try again');
  e.advance(6000);
  await link.flush();
  assert.equal(e.calls.length, 2);
  assert.match(link.status().error, /problem/);
  e.advance(5000);
  await link.flush();
  assert.equal(e.calls.length, 2, 'the wait doubled');
  e.advance(6000);
  await link.flush();
  assert.equal(e.calls.length, 3);
  assert.equal(link.status().pending, 0);
  assert.equal(link.status().error, '');
});

test('unlinked on the website: the next send is refused and this PC forgets its token and queue', async () => {
  const e = env({ stored: linkedFiles(), replies: [{ status: 401, body: '{"error":"unauthorized"}' }] });
  const link = createLink(e); await link.init();
  link.enqueue(bp('A'));
  await link.flush();
  const s = link.status();
  assert.equal(s.linked, false);
  assert.equal(s.pending, 0);
  assert.match(s.error, /unlinked on the website/);
  await link.persist();
  assert.equal(JSON.parse(e.files['link.json']).token, '');
});

test('a full inbox waits ten minutes; a batch the site will never take is skipped, not retried forever', async () => {
  const e = env({ stored: linkedFiles(), replies: [{ status: 429, body: '{"error":"inbox_full"}' }, { status: 413, body: '' }] });
  const link = createLink(e); await link.init();
  link.enqueue(bp('A'));
  await link.flush();
  assert.match(link.status().error, /inbox/);
  e.advance(9 * 60 * 1000);
  await link.flush();
  assert.equal(e.calls.length, 1);
  e.advance(2 * 60 * 1000);
  await link.flush();
  assert.equal(e.calls.length, 2);
  assert.equal(link.status().pending, 0);
  assert.match(link.status().error, /skipped/);
});

test('switching sending off holds events back; switching it on again sends them', async () => {
  const e = env({ stored: linkedFiles() });
  const link = createLink(e); await link.init();
  link.setSync(false);
  assert.equal(link.enqueue(bp('A')), false);
  await link.flush();
  assert.equal(e.calls.length, 0);
  link.setSync(true);
  link.enqueue(bp('A'));
  await link.flush();
  assert.equal(e.calls.length, 1);
});

test('unlinking clears the token, the queue and the sent record', async () => {
  const e = env({ stored: linkedFiles() });
  const link = createLink(e); await link.init();
  link.enqueue(bp('A'));
  link.unlink();
  await link.persist();
  assert.equal(link.status().linked, false);
  assert.equal(JSON.parse(e.files['link.json']).token, '');
  assert.deepEqual(JSON.parse(e.files['queue.json']), { pending: [], sent: [] });
});

test('a failing disk write does not lose the queue; it is tried again next time', async () => {
  const e = env({ stored: linkedFiles() });
  let fail = true;
  e.save = async (n, t) => { if (fail) throw new Error('disk'); e.files[n] = t; };
  const link = createLink(e); await link.init();
  link.enqueue(bp('A'));
  await link.persist();
  fail = false;
  await link.persist();
  assert.equal(JSON.parse(e.files['queue.json']).pending.length, 1);
});

test('only our own API host is ever used', () => {
  assert.equal(API, 'https://omniglass.org/api/companion/');
});

test('your kills carry only a player-or-computer yes/no, never the owner id', () => {
  const base = { type: 'vehicle_destroyed', ts: '2026-11-16T11:00:00.000Z', vehicleId: '9', ship: 'ANVL_Hornet', reason: 'combat', ownKill: true, ownShip: false };
  assert.equal(toInboxEvent({ ...base, ownerId: '0' }).data.pvp, false);
  const p = toInboxEvent({ ...base, ownerId: '200146293071' });
  assert.equal(p.data.pvp, true); assert.ok(!JSON.stringify(p).includes('200146293071'));
  assert.equal('pvp' in toInboxEvent({ ...base }).data, false);
  assert.equal('pvp' in toInboxEvent({ ...base, ownKill: false, ownShip: true, ownerId: '5' }).data, false);
});

test('combat is opt-out: on by default, can be left out while the rest still goes, and the choice is saved', async () => {
  const e = env({ stored: { 'link.json': JSON.stringify({ token: TOKEN, deviceId: 'd' }) } });
  const link = createLink(e); await link.init();
  assert.equal(link.status().combatOn, true);
  link.setCombat(false);
  const kill = { type: 'vehicle_destroyed', ts: '2026-11-16T11:00:00.000Z', vehicleId: '9', ship: 'X', ownKill: true, ownerId: '0' };
  assert.equal(link.enqueue(kill), false);
  assert.equal(link.enqueue({ type: 'incapacitated', ts: '2026-11-16T11:00:01.000Z' }), false);
  assert.equal(link.enqueue(bp('Arden Core')), true);
  await link.persist();
  assert.equal(JSON.parse(e.files['link.json']).combatOn, false);
  const again = createLink(e); await again.init();
  assert.equal(again.status().combatOn, false);
  again.setCombat(true); assert.equal(again.enqueue(kill), true); await again.persist();
  assert.equal(JSON.parse(e.files['link.json']).combatOn, true);
});
