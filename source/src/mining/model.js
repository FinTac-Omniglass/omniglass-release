// Mineral finder maths: read mining.json (own extraction of the game files) and answer "where does this ore turn up?".
// Pure functions, no I/O. Chances are the game's own numbers for what a rock CAN contain; they are not live spawn rates.
const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
export const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
/** "AsteroidCluster_Medium_Yield" -> "Asteroid Cluster Medium Yield". */
export const humanize = (k) => str(k, 80).replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim();

// Body ids in the game files look like "HPP_Stanton1a". These names are our reading of the Stanton and Pyro numbering; anything else
// falls back to the id made readable, so nothing is invented.
const BODY = { Stanton1: 'Hurston', Stanton1a: 'Arial', Stanton1b: 'Aberdeen', Stanton1c: 'Magda', Stanton1d: 'Ita',
  Stanton2: 'Crusader', Stanton2a: 'Cellin', Stanton2b: 'Daymar', Stanton2c: 'Yela', Stanton3: 'ArcCorp', Stanton3a: 'Lyria', Stanton3b: 'Wala',
  Stanton4: 'microTech', Stanton4a: 'Calliope', Stanton4b: 'Clio', Stanton4c: 'Euterpe',
  Pyro1: 'Pyro I', Pyro2: 'Monox', Pyro3: 'Bloom', Pyro4: 'Pyro IV', Pyro5a: 'Ignis', Pyro5b: 'Vatra', Pyro5c: 'Adir', Pyro5d: 'Fairo', Pyro5e: 'Fuego', Pyro5f: 'Vuur', Pyro6: 'Terminus' };
export const placeName = (k) => { const id = str(k, 80).replace(/^HPP_/, ''); return BODY[id] ? `${BODY[id]} (${id})` : humanize(id); };

export function parseMining(text) {
  let j;
  try { j = JSON.parse(text); } catch { throw new Error('That mining file is not valid JSON.'); }
  if (!j || !Array.isArray(j.elements) || !Array.isArray(j.compositions) || !Array.isArray(j.providers)) throw new Error('This mining.json is incomplete. Re-run: node tools/extract/run.mjs mining');
  const elements = j.elements.filter((e) => e && typeof e.key === 'string' && typeof e.name === 'string' && !/placeholder/i.test(e.name)).map((e) => ({
    key: e.key, name: str(e.name, 80), n: norm(e.name), instability: num(e.instability), resistance: num(e.resistance),
    window: { mid: num(e.window?.mid), jitter: num(e.window?.jitter), thin: num(e.window?.thin) }, explosion: num(e.explosion), cluster: num(e.cluster),
  }));
  const compositions = new Map();
  for (const c of j.compositions) {
    if (!c || typeof c.key !== 'string' || /^test/i.test(c.key)) continue; // CIG test presets are not real deposits
    compositions.set(c.key, { key: c.key, deposit: str(c.deposit, 80), els: (Array.isArray(c.elements) ? c.elements : []).filter((x) => x && typeof x.el === 'string')
      .map((x) => ({ el: x.el, min: num(x.min), max: num(x.max), p: num(x.p) })) });
  }
  const providers = (Array.isArray(j.providers) ? j.providers : []).filter((p) => p && typeof p.key === 'string').map((p) => ({
    key: p.key, name: placeName(p.body || p.key),
    groups: (Array.isArray(p.groups) ? p.groups : []).map((g) => ({ weight: num(g.weight), rocks: (Array.isArray(g.rocks) ? g.rocks : []).map((r) => ({ comp: str(r.comp, 120), share: num(r.share) })) })),
  }));
  // Only ores some rock can actually hold, and only one card per ore name (the game files carry old and test copies of some).
  const held = new Set(); for (const c of compositions.values()) for (const x of c.els) if (x.p > 0) held.add(x.el);
  const seen = new Set(), real = elements.filter((e) => held.has(e.key) && !seen.has(e.n) && seen.add(e.n));
  return { build: str(j.build, 30), elements: real.length ? real : elements, compositions, providers, gear: parseGear(j) };
}

const cleanFx = (fx) => { const o = {}; for (const [k, v] of Object.entries(fx && typeof fx === 'object' ? fx : {})) if (Number.isFinite(v) && v !== 0) o[k] = v; return o; };
/** Lasers, modules and ships from the same file. Older files without them give empty lists, and the panel simply skips the advice. */
export function parseGear(j) {
  const arr = (v) => (Array.isArray(v) ? v : []);
  return {
    lasers: arr(j.lasers).filter((l) => l && typeof l.key === 'string' && Number.isFinite(l.size)).map((l) => ({ key: l.key, name: str(l.name, 60) || humanize(l.key), size: l.size, slots: num(l.slots), fx: cleanFx(l.fx) })),
    modules: arr(j.modules).filter((m) => m && typeof m.key === 'string').map((m) => ({ key: m.key, name: str(m.name, 60) || humanize(m.key), kind: m.kind === 'passive' ? 'passive' : 'active', charges: num(m.charges), vehicle: !!m.vehicle, fx: cleanFx(m.fx) })),
    ships: arr(j.ships).filter((s) => s && typeof s.name === 'string').map((s) => ({ key: str(s.key, 80), name: str(s.name, 80), size: num(s.size), lasers: arr(s.lasers).filter((l) => l && Number.isFinite(l.size)).map((l) => ({ size: l.size, key: str(l.key, 80), count: Math.max(1, num(l.count, 1)) })) })),
  };
}

// Ship rocks: asteroids and the surface deposits a mining ship cracks. Anything found only in other deposits (gem-named, small) is for
// hand or ROC mining. Read from the game's own deposit names; nothing is guessed about value or rarity (the file has neither).
const SHIP_DEPOSIT = /^Asteroid\b|Deposit$/i;
export function kindsOf(data) {
  const ship = new Set(), other = new Set();
  for (const c of data.compositions.values()) for (const x of c.els) if (x.p > 0) (SHIP_DEPOSIT.test(c.deposit) ? ship : other).add(x.el);
  const out = new Map();
  for (const e of data.elements) out.set(e.key, ship.has(e.key) ? 'ship' : other.has(e.key) ? 'hand' : 'ship');
  return out;
}
export const SORTS = { name: (a, b) => a.name.localeCompare(b.name), resistance: (a, b) => b.resistance - a.resistance || a.name.localeCompare(b.name), instability: (a, b) => b.instability - a.instability || a.name.localeCompare(b.name) };
/** The list to show: matching words, the chosen group (all, ship, hand, watch) and order. */
export function browse(data, { q = '', group = 'all', sort = 'name', watching = () => false } = {}) {
  const kinds = kindsOf(data);
  return searchElements(data, q).filter((e) => group === 'all' || (group === 'watch' ? watching(e.key) : kinds.get(e.key) === group)).sort(SORTS[sort] || SORTS.name);
}

export const searchElements = (data, q) => {
  const w = String(q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  return data.elements.filter((e) => w.every((x) => e.name.toLowerCase().includes(x)));
};

/** Deposit types that can hold the element: best first (most likely, then richest). */
export function depositsWith(data, elKey) {
  const out = [];
  for (const c of data.compositions.values()) {
    const x = c.els.find((e) => e.el === elKey);
    if (x && x.p > 0) out.push({ comp: c.key, deposit: c.deposit, p: x.p, min: x.min, max: x.max });
  }
  return out.sort((a, b) => b.p - a.p || b.max - a.max || a.deposit.localeCompare(b.deposit));
}

/**
 * Places (providers) whose rock tables include a composition that holds the element.
 * score = sum over groups of group weight x rock share x chance the composition holds it. Only a ranking, not a spawn rate.
 */
export function placesWith(data, elKey) {
  const out = [];
  for (const pr of data.providers) {
    let score = 0, deposits = new Set();
    for (const g of pr.groups) for (const r of g.rocks) {
      const c = data.compositions.get(r.comp), x = c?.els.find((e) => e.el === elKey);
      if (x && x.p > 0) { score += g.weight * r.share * x.p; deposits.add(c.deposit); }
    }
    if (score > 0) out.push({ place: pr.name, score, deposits: [...deposits].sort() });
  }
  return out.sort((a, b) => b.score - a.score || a.place.localeCompare(b.place));
}

const FORM = [[/\((?:Raw|R)\)|^Raw /i, 'Raw'], [/\(Ore\)/i, 'Ore'], [/\(Pure\)/i, 'Pure']];
/** "Carinite (Pure)" -> "Pure"; '' when the name carries no form. */
export const formOf = (name) => (FORM.find(([re]) => re.test(String(name))) || [null, ''])[1];
/** "Carinite (Pure)" -> "Carinite". */
export const baseName = (name) => String(name).replace(/\s*\((?:Ore|Raw|R|Pure)\)\s*$/i, '').replace(/^Raw /i, '');
/** Elements in the order given, with the forms of one mineral ("Carinite (Ore)", "Carinite (Pure)") folded into one entry:
 *  [{ base, els: [element...], kinds: ['ship'|'hand'...] }]. kinds is a Map from kindsOf(). */
export function groupVariants(els, kinds = new Map()) {
  const by = new Map();
  for (const e of els || []) {
    const base = baseName(e.name) || e.name, k = norm(base);
    if (!by.has(k)) by.set(k, { base, els: [], kinds: [] });
    const g = by.get(k); g.els.push(e);
    const kind = kinds.get(e.key) || 'ship'; if (!g.kinds.includes(kind)) g.kinds.push(kind);
  }
  return [...by.values()];
}
