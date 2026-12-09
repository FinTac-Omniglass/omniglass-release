// Two-way sync with the website (pure, no I/O): what to send so the website learns the blueprints you own and the ranks you chose
// here, and what to take from the website's answer. Owned blueprints only ever get added, on both sides. For ranks the newer
// choice wins, so each ladder carries the time it was last chosen.

export const OWNED_CHUNK = 100;
const ID = /^[A-Za-z0-9_.|-]{1,120}$/;
const clean = (s, n) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : '');
const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };
function fnv(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); }

/** owned: Map(key -> name); sent: Set of keys already sent. → { events, sent } for the names not sent yet, 100 per event. */
export function ownedEvents(owned, sent, now) {
  const done = new Set(sent);
  const todo = [...owned].filter(([k]) => !done.has(k)).sort((a, b) => a[1].localeCompare(b[1]));
  const events = [];
  for (let i = 0; i < todo.length; i += OWNED_CHUNK) {
    const part = todo.slice(i, i + OWNED_CHUNK);
    events.push({ id: `owned-${fnv(part.map(([k]) => k).join('|'))}-${part.length}`, kind: 'owned_set', at: now, data: { names: part.map(([, n]) => clean(n, 80)) } });
    for (const [k] of part) done.add(k);
  }
  return { events, sent: done };
}

/** choices: { ladder: rank }; at: { ladder: ms }; sent: { ladder: rank last sent or received }. → { events, sent } for changed ladders. */
export function rankEvents(choices, at, sent, now) {
  const out = { ...sent }, events = [];
  const ids = new Set([...Object.keys(choices || {}), ...Object.keys(sent || {})]);
  for (const id of [...ids].sort()) {
    if (!ID.test(id)) continue;
    const rank = typeof choices?.[id] === 'string' ? choices[id] : '';
    if ((out[id] ?? '') === rank) continue;
    const when = Number.isFinite(at?.[id]) ? at[id] : now;
    events.push({ id: `rank-${fnv(id)}-${when}`, kind: 'rank_set', at: when, data: { ladder: id, rank, at: when } });
    out[id] = rank;
  }
  return { events, sent: out };
}

/** The website's /state answer → { owned: [names], ranks: { ladder: { rank, at } }, wishlist: [names], goals: [{ n, via }] }; junk gives empty parts.
 *  goals: materials still to get for the Goals on omniglass.org (planned crafts and picked Wikelo contracts), at most 12. */
export function parseState(text) {
  const j = parse(text) || {};
  const owned = [], wishlist = [], ranks = {}, goals = [];
  for (const n of Array.isArray(j.owned) ? j.owned.slice(0, 1500) : []) { const c = clean(n, 80); if (c && !owned.includes(c)) owned.push(c); }
  for (const w of Array.isArray(j.wishlist) ? j.wishlist.slice(0, 50) : []) { const c = clean(w?.n, 80); if (c && !wishlist.includes(c)) wishlist.push(c); }
  for (const g of Array.isArray(j.goals) ? j.goals.slice(0, 12) : []) { const n = clean(g?.n, 100); if (n) goals.push({ n, via: clean(g?.via, 120) }); }
  for (const [id, v] of Object.entries(j.ranks && typeof j.ranks === 'object' && !Array.isArray(j.ranks) ? j.ranks : {}).slice(0, 200)) {
    if (ID.test(id) && v && typeof v === 'object') ranks[id] = { rank: typeof v.rank === 'string' ? clean(v.rank, 60) : '', at: Number.isFinite(v.at) ? v.at : 0 };
  }
  // accepts: newer event kinds this server takes. An older server lists none, and refuses a whole batch that holds one.
  const accepts = (Array.isArray(j.accepts) ? j.accepts : []).filter((k) => typeof k === 'string').slice(0, 20);
  return { owned, ranks, wishlist, goals, accepts };
}

/** Ranks from the website that are newer than what this PC has: [{ id, rank, at }]. */
export function newerRanks(remote, choices, at) {
  const out = [];
  for (const [id, v] of Object.entries(remote || {})) {
    if (!v || !(v.at > (Number.isFinite(at?.[id]) ? at[id] : 0))) continue;
    if ((choices?.[id] || '') === v.rank) continue;
    out.push({ id, rank: v.rank, at: v.at });
  }
  return out;
}
