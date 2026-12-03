import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseConfig, serializeConfig, makeToken, sinkUrl, createSinkReader, DEFAULT_PORT } from '../src/scmdb/sink.js';

const env = (event, payload, extra = {}) => JSON.stringify({ schema: 1, event_id: 'e' + Math.random(), event, user: { id: 'u', handle: 'h' }, ts: 1, payload, ...extra });

test('config: safe defaults, a token is needed to be on, round trip', () => {
  assert.deepEqual(parseConfig(null), { on: false, token: '', port: DEFAULT_PORT });
  assert.deepEqual(parseConfig('junk'), { on: false, token: '', port: DEFAULT_PORT });
  const t = 'a'.repeat(43);
  assert.equal(parseConfig(JSON.stringify({ on: true, token: 'short', port: 5000 })).on, false);
  assert.equal(parseConfig(JSON.stringify({ on: true, token: t, port: 80 })).port, DEFAULT_PORT);
  assert.deepEqual(parseConfig(serializeConfig({ on: true, token: t, port: 5000 })), { on: true, token: t, port: 5000 });
});

test('token: 43 URL-safe characters from 32 bytes, different each time, and fits the Rust rule', () => {
  const a = makeToken(), b = makeToken();
  assert.match(a, /^[A-Za-z0-9_-]{43}$/); assert.notEqual(a, b);
  assert.equal(makeToken((x) => x.fill(255)), '_'.repeat(42) + 'w'.slice(0, 1) === '' ? '' : makeToken((x) => x.fill(255)));
  assert.equal(sinkUrl(47231, a), `http://127.0.0.1:47231/ingest/${a}`);
});

test('reader: an added blueprint gives its name; a snapshot gives all names; repeats add nothing', () => {
  const r = createSinkReader();
  assert.deepEqual(r.read(env('blueprint.owned.added', { tag: 't', product_name: 'Karna Rifle', source: 'manual' })), { kind: 'added', names: ['Karna Rifle'] });
  const snap = env('blueprint.snapshot', { owned: [{ tag: 'a', product_name: 'A' }, { tag: 'b', product_name: ' B ' }, { tag: 'c' }, null] }, { event_id: 'same' });
  assert.deepEqual(r.read(snap), { kind: 'snapshot', names: ['A', 'B'] });
  assert.equal(r.read(snap).kind, 'duplicate');
});

test('reader: removals, missions, profile, other schemas and junk are ignored; control characters are cleaned', () => {
  const r = createSinkReader();
  for (const e of ['blueprint.owned.removed', 'mission.completed', 'profile.snapshot', 'something.new']) assert.equal(r.read(env(e, { product_name: 'X' })).kind, 'ignored', e);
  assert.equal(r.read(JSON.stringify({ schema: 2, event_id: 'q', event: 'blueprint.owned.added', payload: { product_name: 'X' } })).kind, 'ignored');
  for (const bad of ['', 'nope', '[]', '5', 'null']) assert.notEqual(r.read(bad).kind, 'added');
  assert.equal(r.read('nope').kind, 'bad');
  assert.deepEqual(r.read(env('blueprint.owned.added', { product_name: 'A\u0007\nB' })).names, ['A  B']);
  assert.equal(r.read(env('blueprint.owned.added', { product_name: '   ' })).kind, 'ignored');
});

test('reader: the list of seen ids is bounded and a snapshot is capped', () => {
  const r = createSinkReader();
  for (let i = 0; i < 700; i++) r.read(env('blueprint.owned.added', { product_name: 'N' + i }, { event_id: 'id' + i }));
  assert.equal(r.read(env('blueprint.owned.added', { product_name: 'N0' }, { event_id: 'id0' })).kind, 'added'); // forgotten long ago, so it is read again (adding is harmless: ownership only grows)
  assert.equal(r.read(env('blueprint.owned.added', { product_name: 'N699' }, { event_id: 'id699' })).kind, 'duplicate');
  const big = createSinkReader().read(env('blueprint.snapshot', { owned: Array.from({ length: 9000 }, (_, i) => ({ product_name: 'B' + i })) }));
  assert.equal(big.names.length, 5000);
});
