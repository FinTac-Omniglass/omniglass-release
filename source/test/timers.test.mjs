import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseDuration, cleanLabel, cleanTimer, cleanTimers, parseTimers, addTimer, removeTimer, prune, fmtLeft, timerLine, newlyDone, MAX_TIMERS, MAX_MS } from '../src/overlay/timers.js';
const js = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const ov = readFileSync(new URL('../src/overlay/main.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
const H = 3600000, M = 60000;

test('durations: hours and minutes in the ways players write them; nothing unclear, zero or over seven days', () => {
  const ok = { '2h 10m': 2 * H + 10 * M, '2H10M': 2 * H + 10 * M, '45m': 45 * M, '90': 90 * M, '90s': 90000, '1d 2h': 26 * H, '1:30': 1.5 * H, '1:30:15': 1.5 * H + 15000, ' 3h ': 3 * H };
  for (const [t, ms] of Object.entries(ok)) assert.equal(parseDuration(t), ms, t);
  for (const bad of ['', 'soon', '0', '0m', '1h30', '1:75', '8d', '9999h', '-5m', 'x'.repeat(40), null, undefined, '2h 10m 5']) assert.equal(parseDuration(bad), null, String(bad));
  assert.equal(parseDuration('7d'), MAX_MS);
});
test('labels and saved timers are cleaned; junk is dropped; at most eight, soonest first', () => {
  assert.equal(cleanLabel('  Refinery \n Pyro  '), 'Refinery Pyro'); assert.equal(cleanLabel('x'.repeat(80)).length, 32); assert.equal(cleanLabel(null), '');
  const now = 1.8e12;
  assert.deepEqual(cleanTimer({ id: 'a1', label: '', end: now }), { id: 'a1', label: 'Timer', end: now });
  for (const bad of [null, 5, {}, { id: 'A B', end: now }, { id: 'a', end: 5 }, { id: 'a', end: NaN }, { id: 'a', end: 9e15 }]) assert.equal(cleanTimer(bad), null);
  const l = cleanTimers([{ id: 'b', end: now + 5 }, { id: 'a', end: now + 1 }, { id: 'a', end: now + 9 }, 'junk']);
  assert.deepEqual(l.map((t) => t.id), ['a', 'b']);
  assert.equal(cleanTimers(Array.from({ length: 20 }, (_, i) => ({ id: 't' + i, end: now + i }))).length, MAX_TIMERS);
  assert.deepEqual(parseTimers('nope'), []); assert.deepEqual(parseTimers('{"a":1}'), []);
});
test('starting, removing and pruning timers', () => {
  const now = 1.8e12; let r = addTimer([], 'Refinery Pyro', 2 * H, now, 'id1');
  assert.equal(r.list[0].end, now + 2 * H); assert.equal(r.list[0].label, 'Refinery Pyro');
  assert.match(addTimer([], 'x', null, now, 'id2').error, /Type a time/);
  let list = []; for (let i = 0; i < MAX_TIMERS; i++) list = addTimer(list, 'n', M, now, 'i' + i).list;
  assert.match(addTimer(list, 'n', M, now, 'z').error, /Remove one first/);
  assert.equal(removeTimer(list, 'i0').length, MAX_TIMERS - 1);
  assert.deepEqual(prune([{ id: 'a', label: 'a', end: now - 2 * H }, { id: 'b', label: 'b', end: now - M }], now).map((t) => t.id), ['b']);
});
test('the countdown text, the drawer line, and who is announced as done', () => {
  assert.equal(fmtLeft(2 * H + 10 * M), '2h 10m'); assert.equal(fmtLeft(9 * M + 5000), '9m 05s'); assert.equal(fmtLeft(45000), '45s'); assert.equal(fmtLeft(50 * H), '2d 2h'); assert.equal(fmtLeft(-5), '0s');
  const now = 1.8e12, t = { id: 'a', label: 'Core', end: now + 90 * M };
  assert.deepEqual(timerLine(t, now), { label: 'Core', detail: '1h 30m left', tone: 'info' });
  assert.deepEqual(timerLine(t, now + 100 * M), { label: 'Core', detail: 'Done', tone: 'good' });
  const done = { id: 'd', label: 'x', end: now - 5000 }, old = { id: 'o', label: 'x', end: now - 10 * M }, soon = { id: 's', label: 'x', end: now + 5000 };
  assert.deepEqual(newlyDone([done, old, soon], new Set(), now).map((t) => t.id), ['d']);
  assert.deepEqual(newlyDone([done], new Set(['d']), now), []);
});
test('wiring: timers are started in Settings, kept on this PC, sent to the overlay, and announced there through the alert feed', () => {
  for (const id of ['tmLabel', 'tmTime', 'tmStart', 'tmMsg', 'tmList']) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(js, /emit\('overlay-timers'/); assert.match(js, /localStorage\.setItem\(TIMERS_KEY/); assert.match(js, /\$\('tmStart'\)\.addEventListener\('click'/);
  assert.match(ov, /listen\('overlay-timers'/); assert.match(ov, /newlyDone\(timers, alerted, now\)/); assert.match(ov, /feed\.add\(\{ label: 'Timer done'/);
});

test('website timers join the overlay list without crowding out ones started here', async () => {
  const { mergeWeb, isWeb, MAX_TIMERS } = await import('../src/overlay/timers.js');
  const now = 1.8e12;
  const mine = Array.from({ length: 6 }, (_, i) => ({ id: 'm' + i, label: 'Mine ' + i, end: now + (i + 1) * 60000 }));
  const web = [{ k: 'tA', label: 'Taranite at ARC-L1', end: now + 3600000 }, { k: 'tB', label: 'Keycard printer (30 min)', end: now + 1800000 }, { k: 'tC', label: 'Late', end: now + 7200000 }, { k: 'old', label: 'Long done', end: now - 7200000 }];
  const out = mergeWeb(mine, web, now);
  assert.equal(out.length, MAX_TIMERS);
  assert.equal(out.filter((t) => !isWeb(t)).length, 6, 'every timer started here stays');
  assert.deepEqual(out.filter(isWeb).map((t) => t.label), ['Keycard printer (30 min)', 'Taranite at ARC-L1'], 'soonest web timers fill the rest');
  assert.equal(mergeWeb(out, [], now).filter(isWeb).length, 0, 'removed on the website, removed here');
});
