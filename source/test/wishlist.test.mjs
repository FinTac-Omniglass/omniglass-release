import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLink, parseWishlist, API } from '../src/link/client.js';
import { wishKeys, MAX_WATCH } from '../src/blueprints/watch.js';
import { norm } from '../src/blueprints/model.js';

const TOKEN = 'ogd_' + 'A'.repeat(43);
const linked = async (post) => {
  const store = { 'link.json': JSON.stringify({ token: TOKEN, deviceId: 'd', syncOn: true }) };
  const l = createLink({ post, load: async (n) => store[n] ?? null, save: async () => {} });
  await l.init(); return l;
};

test('parseWishlist: plain short names, no repeats, at most 50, junk gives nothing', () => {
  assert.deepEqual(parseWishlist(JSON.stringify({ wishlist: [{ n: 'Karna Rifle', prio: 1 }, { n: 'Karna Rifle' }, { n: 'A\u0007B' }, { n: 5 }, null, { n: '  ' }] })), ['Karna Rifle', 'A B']);
  assert.equal(parseWishlist(JSON.stringify({ wishlist: Array.from({ length: 80 }, (_, i) => ({ n: 'N' + i })) })).length, 50);
  for (const bad of ['', 'x', '{}', '[]', '{"wishlist":"a"}']) assert.deepEqual(parseWishlist(bad), []);
});

test('wishlist read: uses the token against the wishlist address and returns names', async () => {
  const calls = [];
  const l = await linked(async (url, bearer, body) => { calls.push({ url, bearer, body }); return { status: 200, body: JSON.stringify({ wishlist: [{ n: 'Karna Rifle', prio: 1 }], at: 1 }) }; });
  const r = await l.wishlist();
  assert.deepEqual(r, { ok: true, names: ['Karna Rifle'], message: '' });
  assert.deepEqual(calls, [{ url: API + 'wishlist', bearer: TOKEN, body: '{}' }]);
});

test('wishlist read: not linked or sending off asks nothing; offline and errors say so; a dead token unlinks', async () => {
  let n = 0; const post = async () => { n++; return { status: 200, body: '{"wishlist":[]}' }; };
  const un = createLink({ post, load: async () => null, save: async () => {} }); await un.init();
  assert.equal((await un.wishlist()).ok, false); assert.equal(n, 0);
  const off = await linked(post); off.setSync(false); assert.equal((await off.wishlist()).ok, false); assert.equal(n, 0);
  const down = await linked(async () => { throw new Error('offline'); }); assert.match((await down.wishlist()).message, /Could not reach/);
  const bad = await linked(async () => ({ status: 500, body: '' })); assert.match((await bad.wishlist()).message, /could not give/);
  const dead = await linked(async () => ({ status: 401, body: '' })); const r = await dead.wishlist();
  assert.equal(r.ok, false); assert.equal(dead.status().linked, false);
});

test('wishKeys: known blueprints only, not pinned, not received, fills up to the watch cap', () => {
  const items = ['Karna Rifle', 'Arrowhead', 'Gallant', 'Zeus'].map((n) => ({ n, key: norm(n) }));
  const r = wishKeys({ names: ['karna  rifle', 'Arrowhead', 'Unknown Thing', 'Gallant', 'Zeus', 'Karna Rifle'], items, watch: [norm('Zeus')], owned: new Set([norm('Gallant')]) });
  assert.deepEqual(r, [norm('Karna Rifle'), norm('Arrowhead')]);
  const many = Array.from({ length: 30 }, (_, i) => ({ n: 'B' + i, key: norm('B' + i) }));
  const full = wishKeys({ names: many.map((m) => m.n), items: many, watch: ['x', 'y', 'z'], owned: new Set() });
  assert.equal(full.length + 3, MAX_WATCH);
  assert.deepEqual(wishKeys({ names: null, items, watch: [], owned: null }), []);
});
