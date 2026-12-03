// The "watching" list: blueprints you pinned in the Blueprints tab. The overlay shows each one's state while you play, so you never
// need to type in the game. Pure functions.
import { ownedNames, contractsFor } from './model.js';
import { depositsWith } from '../mining/model.js';

export const MAX_WATCH = 12;

const readList = (text, field) => { try { const j = JSON.parse(text); return (Array.isArray(j?.[field]) ? j[field] : []).filter((k) => typeof k === 'string' && k).map((k) => k.slice(0, 100)).slice(0, MAX_WATCH); } catch { return []; } };
/** Pinned blueprints (keys) and pinned minerals (element keys), both from watch.json. */
export const parseWatch = (text) => readList(text, 'keys');
export const parseWatchOres = (text) => readList(text, 'ores');

/** Add the blueprint if it is not watched (until the list is full), remove it if it is. */
export function toggleWatch(list, key) {
  if (list.includes(key)) return list.filter((k) => k !== key);
  return list.length >= MAX_WATCH ? list : [...list, key];
}

/** Overlay keys for your website wishlist: the names that match a known blueprint, not already pinned, not received. Fills the list up to MAX_WATCH. */
export function wishKeys({ names, items, watch, owned }) {
  const known = new Set(items.map((i) => i.key)), seen = new Set(watch), out = [];
  for (const n of names || []) {
    const k = String(n ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (!k || !known.has(k) || seen.has(k) || owned?.has(k)) continue;
    seen.add(k); out.push(k);
    if (watch.length + out.length >= MAX_WATCH) break;
  }
  return out;
}

const cut = (s, n) => String(s ?? '').slice(0, n);

/** What the overlay shows per watched blueprint: received, or the best contract you could take right now. */
export function watchSummary({ items, watch, events, ladders, choices, owned: ownedSet }) {
  const owned = ownedSet || ownedNames(events), byKey = new Map(items.map((i) => [i.key, i]));
  const out = [];
  for (const key of watch) {
    const i = byKey.get(key); if (!i) continue;
    if (owned.has(key)) { out.push({ n: cut(i.n, 100), got: true, st: 'none', via: '', p: 0, need: '', k: key, kind: 'bp' }); continue; }
    const c = contractsFor(i, ladders, choices)[0];
    out.push(c
      ? { n: cut(i.n, 100), got: false, st: c.state, via: cut(`${c.c}: ${c.t}`, 120), p: Math.round(c.p * 100), need: cut(c.need.map((n) => n.r).join(' + '), 80), k: key, kind: 'bp' }
      : { n: cut(i.n, 100), got: false, st: 'none', via: '', p: 0, need: '', k: key, kind: 'bp' });
  }
  return out;
}

/** Overlay lines for pinned minerals: the deposit type that most likely holds it and the share of the rock. */
export function oreSummary({ data, watch }) {
  if (!data) return [];
  const out = [];
  for (const key of watch) {
    const el = data.elements.find((e) => e.key === key); if (!el) continue;
    const d = depositsWith(data, key)[0];
    out.push({ n: cut(el.name, 100), got: false, st: 'ore', via: d ? cut(`${d.deposit}: up to ${Math.round(d.max)}%`, 120) : 'No deposit holds this', p: 0, need: '', k: key, kind: 'ore' });
  }
  return out;
}
