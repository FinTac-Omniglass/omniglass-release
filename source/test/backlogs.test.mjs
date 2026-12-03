import { test } from 'node:test';
import assert from 'node:assert/strict';
import { namesFromFiles, parseDone, doneKey } from '../src/blueprints/backlogs.js';
import { createParser } from '../src/parser/gamelog.js';
const line = (ts, n) => `<${ts}> [Notice] <SHUDEvent_OnNotification> Added notification "Received Blueprint: ${n}:" [12] to queue. New queue size: 1, MissionId: [00000000-0000-0000-0000-000000000000], ObjectiveId: []`;
test('names come from the received-blueprint lines of every archived file', () => {
  const files = [{ name: 'a', lines: [line('2026-11-02T10:00:00.000Z', 'Foo Rifle'), line('2026-11-02T10:00:05.000Z', 'Foo Rifle'), line('2026-11-02T11:00:00.000Z', 'Bar Helmet')] },
    { name: 'b', lines: [line('2026-11-03T10:00:00.000Z', 'Foo Rifle'), 'noise'] }, { name: 'c', lines: [] }];
  assert.deepEqual(namesFromFiles(files, createParser), ['Foo Rifle', 'Bar Helmet', 'Foo Rifle']);
  assert.deepEqual(namesFromFiles(null, createParser), []);
});
test('the done list survives bad storage and is keyed per channel', () => {
  assert.deepEqual(parseDone('["x.log",5]'), ['x.log']); assert.deepEqual(parseDone('nope'), []); assert.deepEqual(parseDone(null), []);
  assert.equal(doneKey('live'), 'og.oldLogs.LIVE');
});
