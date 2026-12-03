import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createParser } from '../src/parser/gamelog.js';
import { describe } from '../src/describe.js';
import { shardInfo, shardHistory, cleanBad, toggleBad } from '../src/shard/model.js';

const lines = [
  '<2026-11-17T01:00:00.000Z> [Notice] <Join PU> address[10.1.2.3] port[64090] shard[pub_use1b_13165946_230] locationId[-281470681743359] [Team_Network][Network][Replication]',
  '<2026-11-17T01:00:01.000Z> [Notice] <Update Shard Id> New Shard Id: pub_use1b_13165946_230 [Team_Network]',
  '<2026-11-17T03:00:00.000Z> [Notice] <Join PU> address[10.9.9.9] port[64091] shard[pub_euw1a_13165946_041] locationId[1] [Team_Network]',
  '<2026-11-17T03:10:00.000Z> [Notice] <Update Shard Id> New Shard Id: pub_euw1a_13165946_077 [Team_Network]',
];

test('shard: joins and changes are read, the address and port are not kept, repeats are skipped', () => {
  const p = createParser(), out = lines.flatMap((l) => p.feed(l));
  assert.deepEqual(out.map((e) => [e.shard, e.join]), [['pub_use1b_13165946_230', true], ['pub_euw1a_13165946_041', true], ['pub_euw1a_13165946_077', false]]);
  assert.ok(!JSON.stringify(out).includes('10.1.2.3') && !JSON.stringify(out).includes('64090'));
  assert.deepEqual(describe(out[0]), { label: 'Joined shard', detail: 'US East 1b · shard 230', tone: 'info', tip: 'pub_use1b_13165946_230' });
});

test('shard: id parts, history and the bad-shard list', () => {
  assert.deepEqual(shardInfo('pub_use1b_13165946_230'), { id: 'pub_use1b_13165946_230', env: 'pub', region: 'use1b', build: '13165946', instance: '230' });
  assert.equal(shardInfo('local_shard').region, '');
  const p = createParser(), h = shardHistory(lines.flatMap((l) => p.feed(l)));
  assert.equal(h.current, 'pub_euw1a_13165946_077'); assert.equal(h.list.length, 3); assert.equal(h.list[0].joins, 1);
  let bad = toggleBad([], 'pub_use1b_13165946_230', '30k twice', 5);
  assert.deepEqual(bad, [{ shard: 'pub_use1b_13165946_230', note: '30k twice', at: 5 }]);
  assert.deepEqual(toggleBad(bad, 'pub_use1b_13165946_230'), []);
  assert.deepEqual(cleanBad([{ shard: 'bad id!' }, null, { shard: 'abc' }, { shard: 'abc' }]), [{ shard: 'abc', note: '', at: 0 }]);
});
