import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ownedEvents, rankEvents, parseState, newerRanks, OWNED_CHUNK } from '../src/link/sync.js';
import { createLink, API } from '../src/link/client.js';

const TOKEN = 'ogd_' + 'a'.repeat(43);
async function linked(post) {
  const files = { 'link.json': JSON.stringify({ token: TOKEN, deviceId: 'd', syncOn: true }) };
  const l = createLink({ post, load: async (n) => files[n] ?? null, save: async (n, t) => { files[n] = t; } });
  await l.init(); return l;
}

test('owned: only names not sent yet go out, 100 per event, sorted, and a second run sends nothing', () => {
  const owned = new Map(Array.from({ length: 150 }, (_, i) => [`n${String(i).padStart(3, '0')}`, `Name ${String(i).padStart(3, '0')}`]));
  const a = ownedEvents(owned, ['n000'], 5);
  assert.equal(a.events.length, 2); assert.equal(a.events[0].data.names.length, OWNED_CHUNK); assert.equal(a.events[1].data.names.length, 49);
  assert.equal(a.events[0].data.names[0], 'Name 001'); assert.equal(a.events[0].kind, 'owned_set');
  for (const e of a.events) assert.match(e.id, /^[A-Za-z0-9._:-]{1,64}$/);
  assert.equal(ownedEvents(owned, a.sent, 6).events.length, 0);
  owned.set('new', 'Brand New'); const b = ownedEvents(owned, a.sent, 7);
  assert.deepEqual(b.events.map((e) => e.data.names), [['Brand New']]);
});

test('ranks: a changed or cleared ladder is sent once, with the time it was chosen', () => {
  const r = rankEvents({ 'A|S': 'Contractor' }, { 'A|S': 42 }, {}, 100);
  assert.deepEqual(r.events.map((e) => [e.kind, e.data, e.at]), [['rank_set', { ladder: 'A|S', rank: 'Contractor', at: 42 }, 42]]);
  assert.equal(rankEvents({ 'A|S': 'Contractor' }, { 'A|S': 42 }, r.sent, 100).events.length, 0);
  const cleared = rankEvents({}, { 'A|S': 50 }, r.sent, 100);
  assert.deepEqual(cleared.events[0].data, { ladder: 'A|S', rank: '', at: 50 });
  assert.equal(rankEvents({ 'bad id!': 'x' }, {}, {}, 1).events.length, 0);
});

test('state: parsed safely, and only website ranks newer than this PC\'s are taken', () => {
  const s = parseState(JSON.stringify({ owned: ['A', 'A', '', 5, 'B\u0007C'], ranks: { 'A|S': { rank: 'Contractor', at: 90 }, 'B|S': { rank: 'Rookie', at: 10 }, 'bad id!': { rank: 'x', at: 1 } }, wishlist: [{ n: 'W' }] }));
  assert.deepEqual(s.owned, ['A', 'B C']); assert.deepEqual(s.wishlist, ['W']); assert.deepEqual(Object.keys(s.ranks), ['A|S', 'B|S']);
  assert.deepEqual(newerRanks(s.ranks, { 'B|S': 'Hunter' }, { 'A|S': 50, 'B|S': 20 }), [{ id: 'A|S', rank: 'Contractor', at: 90 }]);
  for (const bad of ['', 'x', '[]', '{"owned":"a","ranks":[]}']) assert.deepEqual(parseState(bad), { owned: [], ranks: {}, wishlist: [], goals: [], accepts: [] });
});

test('client: sync events wait in the queue only while linked; state() reads the state address and a dead token unlinks', async () => {
  const calls = [];
  const l = await linked(async (url, bearer, body) => { calls.push(url); return { status: 200, body: JSON.stringify({ owned: ['X'], ranks: {}, wishlist: [] }) }; });
  assert.equal(l.enqueueSync({ id: 'owned-1', kind: 'owned_set', at: 1, data: { names: ['X'] } }), true);
  assert.equal(l.enqueueSync({ id: 'owned-1', kind: 'owned_set', at: 1, data: { names: ['X'] } }), false);
  assert.equal(l.enqueueSync({ id: 'x', kind: 'format_disk', at: 1, data: {} }), false);
  const st = await l.state(); assert.equal(st.ok, true); assert.deepEqual(st.owned, ['X']); assert.equal(calls.at(-1), API + 'state');
  l.setSync(false); assert.equal(l.enqueueSync({ id: 'owned-2', kind: 'owned_set', at: 1, data: { names: ['Y'] } }), false); assert.equal((await l.state()).ok, false);
  const dead = await linked(async () => ({ status: 401, body: '' })); await dead.state(); assert.equal(dead.status().linked, false);
});

test('wiring: the main window syncs both ways on the ten-minute read, after changes, and keeps the wishlist fallback', () => {
  const js = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(js, /const st = await link\.state\(\)/); assert.match(js, /await syncDown\(st\);\s*syncUp\(\);/);
  assert.match(js, /link\.wishlist\(\)/); // older website: wishlist only
  assert.match(js, /if \(savedOwned\.size !== before\) \{ saveOwned\(\); syncUp\(\); \}/);
  assert.match(js, /setTimeout\(\(\) => syncUp\(\), 0\)/);
  const panel = readFileSync(new URL('../src/reputation/panel.js', import.meta.url), 'utf8');
  assert.match(panel, /at\[l\.id\] = Date\.now\(\);/); assert.match(panel, /save\('reputation\.json', \{ dir, choices, at \}\)/);
});

test('state: goal lines from the website Goals, cleaned and at most 12', () => {
  const goals = [{ n: 'Iron', via: '0.4 SCU left · for Test helmet' }, { n: '' }, { n: 'A\u0007B', via: 7 }, ...Array.from({ length: 20 }, () => ({ n: 'm' }))];
  const s = parseState(JSON.stringify({ goals }));
  assert.equal(s.goals.length, 11, 'empty names dropped from the first 12');
  assert.deepEqual(s.goals.slice(0, 2), [{ n: 'Iron', via: '0.4 SCU left · for Test helmet' }, { n: 'A B', via: '' }]);
  assert.deepEqual(parseState(JSON.stringify({ goals: 'x' })).goals, []);
});
