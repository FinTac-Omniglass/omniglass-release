import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFeed, clean, isFresh } from '../src/overlay/model.js';

test('fresh: only recent, not far-future, valid timestamps', () => {
  const now = Date.parse('2026-11-16T15:00:00Z');
  assert.equal(isFresh('2026-11-16T14:59:30.000Z', now), true);
  assert.equal(isFresh('2026-11-16T14:50:00.000Z', now), false);
  assert.equal(isFresh('2026-11-16T15:30:00.000Z', now), false);
  assert.equal(isFresh('garbage', now), false); assert.equal(isFresh(undefined, now), false);
});
test('clean: plain short strings only, unknown tones become info, junk is refused', () => {
  assert.deepEqual(clean({ label: 'Blueprint received', detail: 'Pyro Core', tone: 'good', ts: 'x' }), { label: 'Blueprint received', detail: 'Pyro Core', tone: 'good', ts: 'x' });
  assert.equal(clean({ label: 'A', tone: '<script>' }).tone, 'info'); assert.equal(clean({ label: 'A' }).detail, '');
  assert.equal(clean({ label: 'x'.repeat(500) }).label.length, 60);
  for (const bad of [null, 7, {}, { label: '' }, { label: 5 }]) assert.equal(clean(bad), null);
});
test('feed: drawer shows the newest 8, newest first', () => {
  const f = createFeed();
  for (let i = 0; i < 12; i++) f.add({ label: 'e' + i, tone: 'good' }, 1000 + i);
  assert.deepEqual(f.list().map((i) => i.label), ['e11', 'e10', 'e9', 'e8', 'e7', 'e6', 'e5', 'e4']);
});
test('feed: alerts skip info lines and expire; at most three', () => {
  const f = createFeed({ ttl: 9000 });
  f.add({ label: 'route', tone: 'info' }, 0); f.add({ label: 'bp', tone: 'good' }, 1000); f.add({ label: 'lost', tone: 'bad' }, 2000);
  assert.deepEqual(f.toasts(3000).map((i) => i.label), ['lost', 'bp']);
  assert.deepEqual(f.toasts(10500).map((i) => i.label), ['lost']);
  assert.deepEqual(f.toasts(20000), []);
  for (let i = 0; i < 6; i++) f.add({ label: 'w' + i, tone: 'warn' }, 30000);
  assert.equal(f.toasts(30001).length, 3);
});
test('feed: unusable payloads are ignored', () => {
  const f = createFeed(); assert.equal(f.add({ nope: 1 }, 0), false); assert.equal(f.list().length, 0);
});

import { cleanWatch, watchLine } from '../src/overlay/model.js';
test('watching list: cleaned, capped, and turned into drawer lines', () => {
  assert.deepEqual(cleanWatch('x'), []); assert.deepEqual(cleanWatch([null, { n: '' }]), []);
  const w = cleanWatch([{ n: 'Core', got: false, st: 'open', via: 'HH: Simple Hit', p: 14.4, need: '' }, { n: 'Odd', st: 'bogus', p: 900 }]);
  assert.equal(w[0].p, 14); assert.equal(w[1].st, 'none'); assert.equal(w[1].p, 100);
  assert.deepEqual(watchLine(w[0]), { label: 'Core', detail: 'Can take · HH: Simple Hit · 14%', tone: 'good' });
  assert.equal(watchLine({ n: 'A', got: true }).detail, 'Received');
  assert.equal(watchLine({ n: 'B', got: false, st: 'locked', via: 'X: Y', p: 5, need: 'Sr. Contractor' }).tone, 'bad');
  assert.match(watchLine({ n: 'B', got: false, st: 'locked', via: 'X: Y', p: 5, need: 'Sr. Contractor' }).detail, /needs Sr\. Contractor/);
  assert.equal(watchLine({ n: 'C', got: false, st: 'none' }).tone, 'info');
});

test('overlay: Goals materials show in Watching as plain lines, never pinnable', () => {
  const [g] = cleanWatch([{ n: 'Wikelo Favor', st: 'goal', kind: 'goal', via: '× 50 left · for Wikelo · Asgard Fight Mod', k: '' }]);
  assert.equal(g.kind, 'goal'); assert.equal(g.st, 'goal'); assert.equal(g.k, '');
  assert.deepEqual(watchLine(g), { label: 'Wikelo Favor', detail: '× 50 left · for Wikelo · Asgard Fight Mod', tone: 'info' });
  assert.equal(cleanWatch([{ n: 'x', kind: 'weird' }])[0].kind, 'bp');
});
