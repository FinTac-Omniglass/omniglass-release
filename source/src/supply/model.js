// Supply Run: what is still to buy, grouped by shop. It comes from the website two ways: handed over by an open omniglass.org
// page through the local bridge (works without signing in), or read from your profile (the shopping list). Plain logic, no DOM.
const txt = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n) : '');
const int = (v) => (Number.isFinite(v) && v >= 0 && v < 1e12 ? Math.round(v) : null);
// Times are milliseconds (about 1.8e12 today), past the amount limit above.
const time = (v) => (Number.isFinite(v) && v > 0 && v < 1e14 ? Math.round(v) : 0);

/** The list a page sent over the bridge -> { at, left, lines, more, stops: [{ shop, where, sys, lines: [{ name, qty, price, from }] }] } or null. */
export function cleanSupply(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.stops)) return null;
  const stops = [];
  let count = 0;
  for (const s of raw.stops.slice(0, 40)) {
    if (!s || !Array.isArray(s.lines)) continue;
    const lines = [];
    for (const l of s.lines.slice(0, 120)) {
      if (!Array.isArray(l) || !txt(l[0], 120)) continue;
      lines.push({ name: txt(l[0], 120), qty: Math.max(1, Math.min(999, int(l[1]) || 1)), price: int(l[2]), from: txt(l[3], 80) });
      if (++count >= 300) break;
    }
    if (lines.length) stops.push({ shop: txt(s.shop, 120) || 'Shop not known', where: txt(s.where, 160), sys: txt(s.sys, 40), lines });
    if (count >= 300) break;
  }
  const left = stops.reduce((n, s) => n + s.lines.reduce((m, l) => m + (l.price == null ? 0 : l.price * l.qty), 0), 0);
  return { at: time(raw.at), left, lines: count, more: int(raw.more) || 0, stops };
}

/** The profile's shopping list (entries with stops and lines) -> the same shape, only what is not ticked as bought. */
export function fromEntries(list, updated = 0) {
  const stops = [], ix = new Map();
  for (const e of Array.isArray(list) ? list : []) {
    const from = e?.k === 'items' ? 'Single items' : `${txt(e?.ship, 60) || 'Ship'} build`;
    for (const l of Array.isArray(e?.lines) ? e.lines : []) {
      if (!l || l.got || !txt(l.name, 120)) continue;
      const s = Number.isInteger(l.stop) && l.stop >= 0 ? e.stops?.[l.stop] : null;
      const key = s ? `${s.shop}|${s.where}|${s.near}` : '?';
      if (!ix.has(key)) { ix.set(key, stops.length); stops.push({ shop: s ? txt(s.shop, 120) || 'Shop' : 'Shop not known', where: s ? [txt(s.where, 80), txt(s.near, 80)].filter(Boolean).join(', ') : '', sys: s ? txt(s.sys, 40) : '', lines: [] }); }
      stops[ix.get(key)].lines.push({ name: txt(l.name, 120), qty: Math.max(1, int(l.qty) || 1), price: int(l.price), from });
    }
  }
  return cleanSupply({ at: updated, more: 0, stops: stops.map((s) => ({ ...s, lines: s.lines.map((l) => [l.name, l.qty, l.price, l.from]) })) });
}

/** Whichever is newer: the list a page handed over, or the profile's. */
export function pickSupply(pushed, profile) {
  if (pushed && (!profile || pushed.at >= profile.at)) return { ...pushed, source: 'browser' };
  return profile ? { ...profile, source: 'profile' } : null;
}

const fmt = (n) => Number(n || 0).toLocaleString('en-US');
/** Overlay lines: each shop, then its items, at most `max` lines in all. */
export function supplyLines(s, max = 12) {
  const out = [];
  if (!s) return out;
  for (const st of s.stops) {
    if (out.length >= max) break;
    const cost = st.lines.reduce((n, l) => n + (l.price == null ? 0 : l.price * l.qty), 0);
    out.push({ label: st.shop, detail: [st.where, cost ? `${fmt(cost)} aUEC` : ''].filter(Boolean).join(' · '), tone: 'info' });
    for (const l of st.lines) {
      if (out.length >= max) break;
      out.push({ label: `  ${l.name}${l.qty > 1 ? ` ×${l.qty}` : ''}`, detail: l.price == null ? '' : `${fmt(l.price * l.qty)} aUEC`, tone: 'good' });
    }
  }
  return out;
}
