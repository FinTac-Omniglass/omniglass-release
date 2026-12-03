import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterEvents, eventsToText } from '../src/events/filter.js';
import { buildBackup, parseBackup, BACKUP_FILES } from '../src/backup/settings.js';

const describe = (e) => e.skip ? null : ({ label: e.label, detail: e.detail || '', tone: e.tone });
const evs = [
  { ts: '2026-11-16T10:00:00Z', label: 'Logged in', detail: 'SomeHandle', tone: 'info' },
  { ts: '2026-11-16T10:05:00Z', label: 'Blueprint received', detail: 'Karna Rifle', tone: 'good' },
  { ts: '2026-11-16T10:06:00Z', skip: true },
  { ts: '2026-11-16T10:10:00Z', label: 'Incapacitated', detail: '', tone: 'bad' },
];
test('filter: newest first, skips hidden events, by text and by tone', () => {
  assert.deepEqual(filterEvents(evs, describe).map((r) => r.d.label), ['Incapacitated', 'Blueprint received', 'Logged in']);
  assert.deepEqual(filterEvents(evs, describe, { q: 'karna' }).map((r) => r.d.label), ['Blueprint received']);
  assert.deepEqual(filterEvents(evs, describe, { tone: 'bad' }).map((r) => r.d.label), ['Incapacitated']);
  assert.deepEqual(filterEvents(evs, describe, { tone: 'nonsense' }).length, 3);
  assert.deepEqual(filterEvents(null, describe), []);
});
test('text export: oldest first, handle left out', () => {
  const t = eventsToText(filterEvents(evs, describe), (ts) => ts.slice(11, 16));
  assert.equal(t, '10:00  Logged in\n10:05  Blueprint received  Karna Rifle\n10:10  Incapacitated');
  assert.ok(!t.includes('SomeHandle'));
});
test('backup: round trip, link never included, unknown files ignored', () => {
  const b = buildBackup({ 'owned.json': '{"v":1,"names":["A"]}', 'watch.json': '{"keys":["x"]}', 'link.json': '{"token":"secret"}', 'reputation.json': 'not json' }, new Date('2026-11-16T12:00:00Z'));
  assert.ok(!b.includes('secret') && !b.includes('link.json'));
  const r = parseBackup(b);
  assert.deepEqual(Object.keys(r.files).sort(), ['owned.json', 'watch.json']);
  assert.deepEqual(JSON.parse(r.files['owned.json']), { v: 1, names: ['A'] });
  assert.deepEqual(BACKUP_FILES, ['owned.json', 'watch.json', 'reputation.json', 'settings.json']);
});
test('backup: rejects things that are not backups', () => {
  for (const bad of ['', 'x', '{}', '{"kind":"settings-backup","v":2,"files":{}}', '{"kind":"settings-backup","v":1,"files":{"link.json":{"a":1}}}', '{"kind":"settings-backup","v":1,"files":{"owned.json":"str"}}'])
    assert.ok(parseBackup(bad).error, bad);
  assert.ok(parseBackup(null).error);
});
