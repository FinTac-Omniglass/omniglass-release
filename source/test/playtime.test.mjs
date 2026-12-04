import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stampOf, sessionFrom, parsePlay, serializePlay, addSession, totals, hoursText, sessionEvent, parsePlayDone, MAX_MIN } from '../src/playtime/model.js';
import { toInboxEvent } from '../src/link/map.js';
import { parseState } from '../src/link/sync.js';

test('playtime: a session is the span between a log\'s first and last time stamps', () => {
  assert.equal(stampOf('<2026-11-04T10:00:00.000Z> [Notice] hello'), '2026-11-04T10:00:00.000Z');
  assert.equal(stampOf('<SystemQuit> no stamp'), ''); assert.equal(stampOf(null), '');
  assert.deepEqual(sessionFrom('2026-11-04T10:00:00.000Z', '2026-11-04T12:30:15.500Z'), { start: Date.parse('2026-11-04T10:00:00.000Z'), min: 150 });
  assert.equal(sessionFrom('2026-11-04T10:00:00Z', '2026-11-04T10:00:20Z'), null, 'under a minute is not a session');
  assert.equal(sessionFrom('2026-11-04T10:00:00Z', '2026-11-03T10:00:00Z'), null, 'reversed');
  assert.equal(sessionFrom('2026-11-04T10:00:00Z', '2026-11-07T10:00:00Z'), null, 'three days is a log left open');
  assert.equal(sessionFrom('', 'x'), null);
});

test('playtime: the same session counts once and keeps the longer figure; totals and text', () => {
  const m = parsePlay('not json'); assert.equal(m.size, 0);
  const t = Date.parse('2026-05-03T18:00:00Z');
  assert.equal(addSession(m, { start: t, min: 90 }), true);
  assert.equal(addSession(m, { start: t, min: 60 }), false);
  assert.equal(addSession(m, { start: t, min: 125 }), true);
  assert.equal(addSession(m, { start: t + 86400000, min: 30 }), true);
  assert.equal(addSession(m, { start: t, min: MAX_MIN + 1 }), false); assert.equal(addSession(m, null), false);
  assert.deepEqual(totals(m), { min: 155, sessions: 2, since: t });
  assert.deepEqual([...parsePlay(serializePlay(m))], [...m]);
  assert.equal(parsePlay(JSON.stringify({ [t]: 0, x: 5, [t + 1]: 9999 })).size, 0, 'bad rows are dropped');
  assert.equal(hoursText(155), '2.6'); assert.equal(hoursText(0), '0.0'); assert.equal(hoursText(123456), '2,058');
  assert.deepEqual(parsePlayDone('["a.log", 3, "b.log"]'), ['a.log', 'b.log']); assert.deepEqual(parsePlayDone('nope'), []);
});

test('playtime: the profile gets the start time and minutes only, and a longer reading gets a new id', () => {
  const t = Date.parse('2026-05-03T18:00:00Z');
  const a = toInboxEvent(sessionEvent({ start: t, min: 90 })), b = toInboxEvent(sessionEvent({ start: t, min: 125 }));
  assert.equal(a.kind, 'session'); assert.equal(a.at, t); assert.deepEqual(a.data, { min: 90 });
  assert.match(a.id, /^[A-Za-z0-9._:-]{1,64}$/); assert.notEqual(a.id, b.id);
  assert.equal(toInboxEvent({ type: 'session', ts: '2026-05-03T18:00:00Z', min: 0 }), null);
  assert.equal(toInboxEvent({ type: 'session', ts: '2026-05-03T18:00:00Z', min: 5000 }), null);
});

test('playtime: wired into the live log, the archive scan and the Events ribbon', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8'), rs = readFileSync(new URL('../src-tauri/src/logscan.rs', import.meta.url), 'utf8');
  assert.match(main, /if \(reset\) \{ closeLiveSession\(\);/); assert.match(main, /noteLiveSession\(\);\r?\n  schedule\(\)/);
  assert.match(main, /recordSession\(sessionFrom\(f\.first, f\.last\), send\)/);
  assert.ok(main.indexOf('let playMap') < main.indexOf('function render()'), 'the ribbon can read the total from its first draw');
  assert.ok(main.indexOf('setTimeout(scanPlaytime') > main.indexOf('let skipTest'), 'the scan starts after the settings it reads exist');
  assert.match(main, /if \(!serverTakesSessions \|\| !link\.status\(\)\.linked\) return;/, 'nothing is sent until the website says it takes sessions');
  assert.match(rs, /pub struct BackupFile \{ pub name: String, pub lines: Vec<String>, pub first: String, pub last: String \}/);
});

test('playtime: the website says which newer kinds it takes; an older one says none', () => {
  assert.deepEqual(parseState(JSON.stringify({ owned: [], ranks: {}, wishlist: [], accepts: ['session', 7] })).accepts, ['session']);
  assert.deepEqual(parseState(JSON.stringify({ owned: [] })).accepts, []);
});
