import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newCode, cleanCode, showCode, beatBody, parseSquad, memberLine, parsePins, pinLine, togglePin } from '../src/squad/model.js';
import { cleanSquad } from '../src/overlay/squad.js';
import { createLink } from '../src/link/client.js';

test('squad: codes, and the beat carries only shard, place, armistice and session counts', () => {
  assert.match(newCode(() => 0.3), /^[A-Z0-9]{6}$/); assert.equal(cleanCode('bf9-4ax'), 'BF94AX'); assert.equal(cleanCode('nope'), ''); assert.equal(showCode('BF94AX'), 'BF9-4AX');
  const b = beatBody('BF94AX', { shard: { current: 'pub_use1b_1_230' }, live: { where: { name: 'Crusader', armistice: true }, kills: 3, deaths: 1, missions: 9 }, recent: [{ x: 1 }] });
  assert.deepEqual(b, { op: 'beat', code: 'BF94AX', shard: 'pub_use1b_1_230', place: 'Crusader', armistice: true, kills: 3, deaths: 1 });
  assert.deepEqual(beatBody('BF94AX', null), { op: 'beat', code: 'BF94AX', shard: '', place: '', armistice: false, kills: 0, deaths: 0 });
});

test('squad: members parse and read as lines; same shard is good, stale is warn', () => {
  const now = 10_000_000;
  const s = parseSquad(JSON.stringify({ code: 'BF94AX', members: [{ name: 'Me', me: true, shard: 'pub_use1b_1_230', at: now, live: true }, { name: 'Wing', shard: 'pub_use1b_1_230', place: 'Hurston', kills: 2, at: now - 120000, live: true }, { name: 'Old', at: now - 3_600_000, live: false }, { name: '<b>x' }] }));
  assert.equal(s.members.length, 4);
  const w = memberLine(s.members[1], 'pub_use1b_1_230', now); assert.equal(w.tone, 'good'); assert.match(w.detail, /Hurston · same shard · K 2 D 0 · 2 min ago/);
  assert.equal(memberLine(s.members[2], 'x', now).tone, 'warn'); assert.match(memberLine(s.members[0], '', now).label, /\(you\)/);
});

test('pins: rows with distance, toggling, and lines', () => {
  const p = parsePins(JSON.stringify({ pins: [{ name: 'Port Tressler' }, { name: '' }], rows: [{ name: 'Port Tressler', where: 'microTech', d: 42 }], here: 'Seraphim Station', places: ['Port Tressler', 7] }));
  assert.equal(p.pins.length, 1); assert.equal(p.here, 'Seraphim Station'); assert.deepEqual(p.places, ['Port Tressler']);
  assert.equal(pinLine(p.rows[0]).detail, 'microTech · 42 Gm');
  assert.equal(parsePins('{"pins":[{"name":"A"}]}').rows[0].name, 'A');
  let l = togglePin([], 'A'); l = togglePin(l, 'B'); assert.equal(l.length, 2); assert.equal(togglePin(l, 'A').length, 1);
});

test('overlay squad card: cleaned, capped, tones kept to the known set', () => {
  const c = cleanSquad({ squad: [{ label: 'Wing', detail: 'x', tone: 'evil' }, { label: '' }], pins: Array.from({ length: 20 }, (_, i) => ({ label: `P${i}` })), code: 'BF9-4AX' });
  assert.equal(c.squad.length, 1); assert.equal(c.squad[0].tone, 'info'); assert.equal(c.pins.length, 8); assert.equal(cleanSquad(null).squad.length, 0);
});

test('link: squad and pins post with the token, and a 401 unlinks', async () => {
  const sent = [];
  const files = { 'link.json': JSON.stringify({ token: 'ogd_' + 'a'.repeat(30) }) };
  let status = 200;
  const link = createLink({ post: async (url, bearer, body) => { sent.push({ url, bearer, body }); return { status, body: '{"code":""}' }; }, load: async (n) => files[n] || null, save: async () => {} });
  await link.init();
  const r = await link.squad({ op: 'mine' });
  assert.equal(r.status, 200); assert.match(sent[0].url, /companion\/squad$/); assert.equal(JSON.parse(sent[0].body).op, 'mine');
  await link.pins({ here: 'Crusader' }); assert.match(sent[1].url, /companion\/pins$/);
  status = 401; await link.squad({ op: 'mine' }); assert.equal(link.status().linked, false);
  assert.equal((await link.pins({})).status, 0, 'nothing sent once unlinked');
});
