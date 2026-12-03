// Loadout wishlist from your website profile (builds sent from the Avionics Lab cart). Read-only here: the website owns the list.
// Pure: cleans the reply and turns it into rows to show. Same shape as the website's OG.lw entries.
export const LW_MAX = 30;
const str = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, n) : '');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

function cleanEntry(e) {
  if (!e || typeof e !== 'object' || !str(e.ship, 120)) return null;
  const stops = (Array.isArray(e.stops) ? e.stops : []).slice(0, 40).filter((s) => s && typeof s === 'object')
    .map((s) => ({ shop: str(s.shop, 120) || 'Shop', where: str(s.where, 120), near: str(s.near, 120), sys: str(s.sys, 40) }));
  const lines = (Array.isArray(e.lines) ? e.lines : []).slice(0, 80).filter((l) => l && typeof l === 'object' && str(l.name, 120))
    .map((l) => ({ name: str(l.name, 120), qty: Math.max(1, Math.min(Math.round(num(l.qty) || 1), 999)), price: num(l.price), stop: Number.isInteger(l.stop) && l.stop >= 0 && l.stop < stops.length ? l.stop : -1, got: l.got === true }));
  if (!lines.length) return null;
  return { k: str(e.k, 40), ship: str(e.ship, 120), system: str(e.system, 40), at: str(e.at, 40), stops, lines };
}

/** Website reply text -> { list, updated }. Anything odd gives an empty list. */
export function parseLoadwish(text) {
  let j; try { j = JSON.parse(text); } catch { return { list: [], updated: 0 }; }
  const list = (Array.isArray(j?.list) ? j.list : []).map(cleanEntry).filter(Boolean).slice(0, LW_MAX);
  return { list, updated: Number.isFinite(j?.updated) ? j.updated : 0 };
}

const place = (s) => [s.sys, s.near, s.where].filter((x, i, a) => x && a.indexOf(x) === i).join(' › ');

/** One entry -> { ship, sub, left, total, got, count, groups: [{ title, place, lines: [{ text, cost, got }] }] }. */
export function cardModel(e) {
  let total = 0, left = 0, got = 0;
  for (const l of e.lines) { const c = l.price == null ? 0 : l.price * l.qty; total += c; if (!l.got) left += c; if (l.got) got++; }
  const groups = [...e.stops.map((s, i) => ({ s, i })), { s: null, i: -1 }].map(({ s, i }) => ({
    title: s ? `${i + 1}. ${s.shop}` : 'No known shop', place: s ? place(s) : '',
    lines: e.lines.filter((l) => l.stop === i).map((l) => ({ text: l.name + (l.qty > 1 ? ` × ${l.qty}` : ''), cost: l.price == null ? null : l.price * l.qty, got: l.got })),
  })).filter((g) => g.lines.length);
  const single = e.k === 'items';
  return { ship: single ? 'Single items' : `${e.ship} build`, sub: `${single ? 'Updated' : 'Saved'} ${e.at || '?'}${e.system ? ` · ${e.system} shops` : ''} · ${got} of ${e.lines.length} bought`, left, total, got, count: e.lines.length, groups };
}

/** Parts still to buy across every build, for the overlay or a quick glance. */
export function stillToBuy(list) {
  let n = 0, cost = 0;
  for (const e of list) for (const l of e.lines) if (!l.got) { n++; if (l.price != null) cost += l.price * l.qty; }
  return { parts: n, cost };
}
