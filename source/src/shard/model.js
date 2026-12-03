// Shard tracker. The game names the server shard you join (since 4.10.3), e.g. pub_use1b_13165946_230.
// Pure: reads parser 'shard' events. The parts are shown as the game writes them; the region code is not translated.
const SHARD = /^([a-z]+)_([a-z0-9]+)_(\d+)_(\d+)$/i;

/** 'pub_use1b_13165946_230' -> { id, env, region, build, instance } (parts empty when the id has another shape). */
export function shardInfo(id) {
  const m = SHARD.exec(String(id || ''));
  return m ? { id, env: m[1], region: m[2], build: m[3], instance: m[4] } : { id: String(id || ''), env: '', region: '', build: '', instance: '' };
}

/** Shards in the order first seen: [{ shard, joins, first, last }]; and the current one (the latest event). */
export function shardHistory(events) {
  const by = new Map(); let current = null;
  for (const e of events || []) {
    if (e?.type !== 'shard' || typeof e.shard !== 'string') continue;
    const r = by.get(e.shard) || { shard: e.shard, joins: 0, first: e.ts, last: e.ts };
    if (e.join) r.joins++;
    r.last = e.ts; by.set(e.shard, r); current = e.shard;
  }
  return { list: [...by.values()], current };
}

// Shards you marked as bad (desync, 30k, broken elevators). Kept on this PC only.
export const MAX_BAD = 100;
export function cleanBad(list) {
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    if (!x || typeof x.shard !== 'string' || !/^[A-Za-z0-9_-]{3,64}$/.test(x.shard) || out.some((y) => y.shard === x.shard)) continue;
    out.push({ shard: x.shard, note: typeof x.note === 'string' ? x.note.slice(0, 80) : '', at: Number(x.at) || 0 });
  }
  return out.slice(-MAX_BAD);
}
export function toggleBad(list, shard, note = '', now = Date.now()) {
  const l = cleanBad(list);
  return l.some((x) => x.shard === shard) ? l.filter((x) => x.shard !== shard) : cleanBad([...l, { shard, note, at: now }]);
}
