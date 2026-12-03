import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseManifest, needed, checkFile, swapChannelPath, describeState } from '../src/data/sync.js';

const m2 = JSON.stringify({ v: 2, channels: { live: { build: '4.10.3', available: true }, ptu: { build: '', available: false } }, build: '4.10.3' });

test('manifest: per-channel layout, with an unpublished PTU marked unavailable', () => {
  const m = parseManifest(m2);
  assert.deepEqual(m.live, { build: '4.10.3', available: true }); assert.deepEqual(m.ptu, { build: '', available: false });
});
test('manifest: the older single-build layout counts as LIVE only', () => {
  const m = parseManifest('{"v":1,"build":"4.10.2","files":{}}');
  assert.equal(m.live.build, '4.10.2'); assert.equal(m.live.available, true); assert.equal(m.ptu.available, false);
});
test('manifest: junk gives a plain message', () => {
  assert.throws(() => parseManifest('nope'), /not valid JSON/); assert.throws(() => parseManifest('7'), /unexpected/);
});
test('needed: first run, new build, other channel or a missing file download; otherwise not', () => {
  const info = { build: '4.10.3', available: true }, both = ['factions.json', 'app-blueprints.json', 'mining.json'];
  assert.equal(needed(info, null, 'live', []), true);
  assert.equal(needed(info, { channel: 'live', build: '4.10.2' }, 'live', both), true);
  assert.equal(needed(info, { channel: 'ptu', build: '4.10.3' }, 'live', both), true);
  assert.equal(needed(info, { channel: 'live', build: '4.10.3' }, 'live', ['factions.json']), true);
  assert.equal(needed(info, { channel: 'live', build: '4.10.3', at: Date.now() }, 'live', both), false);
  assert.equal(needed(info, { channel: 'live', build: '4.10.3' }, 'live', both), true); // no time stamp: treated as old
  assert.equal(needed(info, { channel: 'live', build: '4.10.3', at: Date.now() - 13 * 3600 * 1000 }, 'live', both), true); // older than 12 hours
  assert.equal(needed({ build: '', available: false }, null, 'ptu', []), false);
});
test('checkFile: must be an object from the announced build', () => {
  assert.equal(checkFile('{"build":"4.10.3","ladders":[]}', '4.10.3').build, '4.10.3');
  assert.throws(() => checkFile('{"build":"4.10.2"}', '4.10.3'), /different build/);
  assert.throws(() => checkFile('[]', '4.10.3'), /wrong shape/); assert.throws(() => checkFile('x', '4.10.3'), /not valid JSON/);
});
test('log path: swaps the LIVE/PTU folder, leaves other paths alone', () => {
  assert.equal(swapChannelPath('C:\\Program Files\\Roberts Space Industries\\StarCitizen\\LIVE\\Game.log', 'ptu'), 'C:\\Program Files\\Roberts Space Industries\\StarCitizen\\PTU\\Game.log');
  assert.equal(swapChannelPath('C:/SC/ptu/Game.log', 'live'), 'C:/SC/LIVE/Game.log');
  assert.equal(swapChannelPath('D:\\logs\\mine.log', 'ptu'), 'D:\\logs\\mine.log');
  assert.equal(swapChannelPath('C:\\SC\\LIVEBACKUP\\Game.log', 'ptu'), 'C:\\SC\\LIVEBACKUP\\Game.log');
});
test('state text: says what is saved and whether it is current', () => {
  const info = { build: '4.10.3', available: true };
  assert.equal(describeState({ channel: 'live', meta: { channel: 'live', build: '4.10.3' }, info }), 'LIVE 4.10.3 (up to date)');
  assert.match(describeState({ channel: 'live', meta: { channel: 'live', build: '4.10.2' }, error: 'offline' }), /saved copy; offline/);
  assert.match(describeState({ channel: 'ptu', info: { build: '', available: false } }), /not published yet/);
});
