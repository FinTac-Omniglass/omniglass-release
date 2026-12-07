// Tidying the event list for people: drop log lines that say nothing, fold repeats into one row with a count,
// and give hangar areas and shard ids readable names. Pure functions.

/** A location change whose landing and location ids did not change: the log writes these, they mean nothing. */
export function isNoop(ev) {
  return ev?.type === 'location_change' && ev.landing?.from === ev.landing?.to && ev.location?.from === ev.location?.to;
}

export const FOLD_MS = 5 * 60 * 1000;
/** Rows [{ e, d }] in the order shown. Next to each other, same label, detail and kind, within five minutes: one row with n = how many. */
export function foldRepeats(rows, windowMs = FOLD_MS) {
  const out = [];
  for (const r of rows || []) {
    const last = out[out.length - 1];
    const t = Date.parse(r?.e?.ts), ft = last ? Date.parse(last.first) : NaN;
    if (last && last.d.label === r.d.label && last.d.detail === r.d.detail && last.d.tone === r.d.tone
      && Number.isFinite(t) && Number.isFinite(ft) && Math.abs(ft - t) <= windowMs) {
      last.n++; last.oldest = r.e.ts;
      continue;
    }
    out.push({ e: r.e, d: r.d, n: 1, first: r.e?.ts, oldest: r.e?.ts });
  }
  return out;
}

const SIZE = { XSmall: 'Extra small', Small: 'Small', Medium: 'Medium', Large: 'Large', XLarge: 'Extra large' };
const SPOT = { Front: 'front', Back: 'back', Rear: 'back', Left: 'left', Right: 'right', Top: 'top', Bottom: 'bottom' };
const words = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').trim();
/** "LandingZone_ShipElevator_HangarLargeFront" -> "Large hangar ship elevator (front)". Unknown shapes get spaces between their words. */
export function humanArea(area) {
  const raw = String(area || '');
  const parts = raw.split('_').filter((p) => p && !/^(LandingZone|LandingArea|LZ)$/i.test(p));
  let size = '', spot = '', what = [];
  for (const p of parts) {
    const h = /^Hangar(XSmall|XLarge|Small|Medium|Large)?(Front|Back|Rear|Left|Right|Top|Bottom)?(\d+)?$/.exec(p);
    if (h) { size = h[1] ? SIZE[h[1]] : size; spot = h[2] ? SPOT[h[2]] : spot; what.push('hangar'); continue; }
    if (/^ShipElevator$/i.test(p)) { what.push('ship elevator'); continue; }
    what.push(words(p).toLowerCase());
  }
  if (!what.length) return raw;
  // "hangar" and "ship elevator" together read best as "<size> hangar ship elevator".
  const text = [size, what.includes('hangar') && what.includes('ship elevator') ? 'hangar ship elevator' : what.join(' ')].filter(Boolean).join(' ');
  const out = text.charAt(0).toUpperCase() + text.slice(1) + (spot ? ` (${spot})` : '');
  return out.replace(/\s+/g, ' ');
}

const AREA = { us: 'US', eu: 'EU', ap: 'Asia-Pacific', sa: 'South America', ca: 'Canada', me: 'Middle East', af: 'Africa', au: 'Australia' };
const DIR = { e: 'East', w: 'West', c: 'Central', n: 'North', s: 'South', se: 'Southeast', ne: 'Northeast', sw: 'Southwest', nw: 'Northwest' };
/** "pub_use1b_10101420_100" -> "US East 1b · shard 100". The region code is read the usual cloud way (use1b = US East 1, zone b);
 *  anything that does not fit that shape is shown as written. */
export function humanShard(id) {
  const m = /^[a-z]+_([a-z0-9]+)_\d+_(\d+)$/i.exec(String(id || ''));
  if (!m) return String(id || '');
  const r = /^(us|eu|ap|sa|ca|me|af|au)(se|ne|sw|nw|e|w|c|n|s)(\d+)([a-z]?)$/i.exec(m[1]);
  const region = r ? `${AREA[r[1].toLowerCase()]} ${DIR[r[2].toLowerCase()]} ${r[3]}${r[4].toLowerCase()}` : m[1];
  return `${region} · shard ${m[2]}`;
}

/** "ObjectContainer_RestStop" -> "Rest stop". Internal place tokens made readable; names that are already plain are left as they are. */
export function humanPlace(token) {
  const raw = String(token ?? '');
  if (!/^(ObjectContainer|OC|LandingZone|LZ)_/i.test(raw) && !/[a-z][A-Z]|_/.test(raw)) return raw;
  const t = words(raw.replace(/^(ObjectContainer|OC)_/i, '')).replace(/\s+/g, ' ').toLowerCase();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : raw;
}

const KIND = { vehicle_destroyed: 'combat', incapacitated: 'combat',
  contract_accepted: 'contracts', contract_seen: 'contracts', mission_end: 'contracts', awarded: 'contracts', blueprint: 'contracts',
  location_change: 'transit', jurisdiction: 'transit', armistice_enter: 'transit', armistice_exit: 'transit', route: 'transit', quantum_target: 'transit',
  ship_pull: 'transit', ship_spawned: 'transit', ship_stowed: 'transit', shard: 'transit' };
/** The filter group of an event: 'combat', 'contracts', 'transit' or 'other'. */
export const kindOf = (ev) => KIND[ev?.type] || 'other';

/** Folded rows [{ e, d, n }] with the station noise taken out. Each part is its own switch (opts, all optional; no opts = fold + area):
 *  area: "moved to another area" rows go. hangar: ship elevator (stow) rows go completely. fold: otherwise the elevator rows that sit
 *  next to each other become one quiet row that says how many there were. ships: ship pull and spawn rows go. */
export function hideNoise(rows, opts) {
  const o = opts || { fold: true, area: true };
  const out = [];
  for (const r of rows || []) {
    const t = r?.e?.type;
    if (o.area && t === 'location_change') continue;
    if (o.ships && (t === 'ship_pull' || t === 'ship_spawned')) continue;
    if (t !== 'ship_stowed' || !(o.hangar || o.fold)) { out.push(r); continue; }
    if (o.hangar) continue;
    const last = out[out.length - 1];
    if (last?.quiet) { last.n += r.n || 1; continue; }
    out.push({ e: r.e, d: { label: 'Hangar activity', detail: 'ship elevators nearby', tone: 'info', tip: 'Ship elevator lines from the station around you' }, n: r.n || 1, quiet: true });
  }
  return out;
}
