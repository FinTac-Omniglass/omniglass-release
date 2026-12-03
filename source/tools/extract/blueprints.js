// Crafting blueprints from the game database: what each makes, what it costs slot by slot, how quality changes stats,
// and which reward pools can hand it out. Derived facts only (names, numbers); nothing from the game is copied verbatim
// beyond those. Pure shaping lives in shapeBlueprint()/shapePool(); collect() does the reading.
import { loc } from './locations.js';

const keyOf = (recordName) => recordName.slice(recordName.indexOf('.') + 1);
const arr = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const round = (n, d = 4) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 10 ** d) / 10 ** d : null);
const seconds = (t) => (t ? (t.days || 0) * 86400 + (t.hours || 0) * 3600 + (t.minutes || 0) * 60 + (t.seconds || 0) : 0);
const prettyKey = (k) => k.replace(/^GPP_/, '').replace(/_/g, ' ').trim();

/**
 * @param rec  { id, name, bp }   bp = the resolved CraftingBlueprint ({category, blueprintName, processSpecificData:{entityClass}, tiers:[...]})
 * @param ctx  { ini, ref(name|ref) -> record name or '', product(ref) -> { cls, name, type, sub, size, grade, manufacturer } | null,
 *               prop(ref) -> { key, label, unit } }
 */
export function shapeBlueprint(rec, ctx) {
  const bp = rec.bp || {};
  const prod = ctx.product(bp.processSpecificData?.entityClass) || null;
  const tier = arr(bp.tiers)[0]?.recipe || {};
  const mand = tier.costs?.mandatoryCost || {};
  const slots = [];
  for (const s of arr(mand.options)) {
    const resources = [];
    for (const o of arr(s.options)) {
      const r = ctx.ref(o.resource);
      const item = ctx.ref(o.entityClass || o.item);
      const name = r ? ctx.resourceName(r) : item ? (ctx.itemName?.(o.entityClass || o.item) || keyOf(item)) : '';
      if (!name) continue;
      resources.push({ n: name, kind: r ? 'resource' : 'item', scu: round(o.quantity?.standardCargoUnits, 5), qty: o.quantity?.count ?? null, minq: o.minQuality ?? 0 });
    }
    const mods = [];
    for (const c of arr(s.context)) {
      for (const m of arr(c.gameplayPropertyModifiers?.gameplayPropertyModifiers)) {
        const p = ctx.prop(m.gameplayPropertyRecord); if (!p) continue;
        mods.push({ key: p.key, label: p.label, unit: p.unit, ranges: arr(m.valueRanges).map((v) => ({ q0: v.startQuality, q1: v.endQuality, m0: round(v.modifierAtStart), m1: round(v.modifierAtEnd) })) });
      }
    }
    slots.push({ name: loc(ctx.ini, s.nameInfo?.displayName) || s.nameInfo?.debugName || '', need: s.count ?? 1, resources, mods });
  }
  const cat = ctx.ref(bp.category);
  return {
    id: rec.id, key: keyOf(rec.name),
    name: prod?.name || loc(ctx.ini, bp.blueprintName) || keyOf(rec.name),
    cls: prod?.cls || '', type: prod?.type || '', sub: prod?.sub || '', size: prod?.size ?? null, grade: prod?.grade ?? null, maker: prod?.manufacturer || '',
    category: cat ? keyOf(cat) : '', sec: seconds(tier.costs?.craftTime), slots,
  };
}

/** A reward pool: which blueprints it can give and with what weight. blueprintId = the blueprint record's GUID. */
export function shapePool(rec, byId) {
  const items = [];
  for (const r of arr(rec.data?.blueprintRewards)) {
    const b = byId.get(r.blueprintRecord?.$ref); if (!b) continue;
    items.push({ id: b.id, w: r.weight ?? 1 });
  }
  return { key: keyOf(rec.name), items };
}

export function buildBlueprints(blueprints, pools) {
  const poolsOf = new Map();
  for (const p of pools) for (const it of p.items) { if (!poolsOf.has(it.id)) poolsOf.set(it.id, []); poolsOf.get(it.id).push({ pool: p.key, w: it.w, of: p.items.reduce((a, x) => a + x.w, 0) }); }
  return blueprints.map((b) => ({ ...b, pools: poolsOf.get(b.id) || [] })).sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
}

// ---- reading from the database ----
export function collect(dc, ini) {
  const records = [...dc.records()];
  const byId = new Map(records.map((r) => [r.id, r]));
  const nameOf = (ptr) => (ptr && ptr.$ref !== undefined ? byId.get(ptr.$ref)?.name || '' : '');
  // Resolve inline pointers fully; references become { $ref } and stay lazy.
  const walk = (v, d = 0) => {
    if (Array.isArray(v)) return v.map((x) => walk(x, d));
    if (v && typeof v === 'object') {
      if (v.$ptr) return d > 16 ? null : walk(dc.deref(v), d + 1);
      if (v.$ref !== undefined) return v;
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, d)]));
    }
    return v;
  };
  const productCache = new Map();
  const product = (ptr) => {
    const id = ptr?.$ref; if (id === undefined) return null;
    if (productCache.has(id)) return productCache.get(id);
    const rec = byId.get(id); let out = null;
    if (rec) {
      const d = dc.recordData(rec, 2);
      for (const c of d.Components || []) {
        if (c?.$ptr?.[0] !== 'SAttachableComponentParams') continue;
        const a = walk(dc.deref(c)).AttachDef || {};
        out = { cls: keyOf(rec.name), name: loc(ini, a.Localization?.Name) || keyOf(rec.name), type: a.Type || '', sub: a.SubType || '', size: a.Size ?? null, grade: a.Grade ?? null, manufacturer: keyOf(nameOf(a.Manufacturer)) };
        break;
      }
      if (!out) out = { cls: keyOf(rec.name), name: keyOf(rec.name), type: '', sub: '', size: null, grade: null, manufacturer: '' };
    }
    productCache.set(id, out); return out;
  };
  const propCache = new Map();
  const prop = (ptr) => {
    const id = ptr?.$ref; if (id === undefined) return null;
    if (!propCache.has(id)) {
      const rec = byId.get(id); let out = null;
      if (rec) { const d = walk(dc.recordData(rec, 2)); out = { key: prettyKey(keyOf(rec.name)), label: loc(ini, d.propertyName) || prettyKey(keyOf(rec.name)), unit: loc(ini, d.unitFormat) }; }
      propCache.set(id, out);
    }
    return propCache.get(id);
  };
  const resCache = new Map();
  const ctx = {
    ini, product, prop,
    ref: (ptr) => nameOf(ptr),
    itemName: (ptr) => product(ptr)?.name || '',
    resourceName: (recName) => { if (!resCache.has(recName)) { const rec = records.find((r) => r.name === recName); const d = rec ? walk(dc.recordData(rec, 2)) : {}; resCache.set(recName, loc(ini, d.displayName || d.name) || keyOf(recName)); } return resCache.get(recName); },
  };
  const blueprints = [];
  for (const r of records) {
    if (!r.name.startsWith('CraftingBlueprintRecord.')) continue;
    const d = dc.recordData(r, 2);
    blueprints.push(shapeBlueprint({ id: r.id, name: r.name, bp: walk(d.blueprint) }, ctx));
  }
  const pools = [];
  for (const r of records) if (r.name.startsWith('BlueprintPoolRecord.')) pools.push(shapePool({ name: r.name, data: dc.recordData(r, 2) }, byId));
  return { blueprints, pools };
}

/** Items the game has no display name for: a PLACEHOLDER label or a bare class id such as RADR_RSI_S04_Polaris. Not shown to players. */
export const isUnnamed = (name) => !name || /PLACEHOLDER/i.test(name) || /^[A-Z0-9]+(?:_[A-Za-z0-9]+)+$/.test(name);

// ---- the compact files the site serves (same shapes as the wiki list/detail the site already reads) ----
// Game data has no "better when" flag. These stats improve as the multiplier goes DOWN (less recoil, less spread, less fuel,
// a lower minimum temperature); everything else improves as it goes up. This is a reading of the stat names, not game data.
export const LOWER_IS_BETTER = new Set(['Weapon Recoil Kick', 'Weapon Recoil Smoothness', 'Weapon Recoil Handling', 'Weapon Spread', 'Quantum FuelRequirement', 'Armor TemperatureMin']);
const poolTitle = (k) => k.replace(/^BP_(?:MISSIONREWARD|REWARDS|REWARD)_/, '').replace(/_/g, ' · ');

export function siteMod(m) {
  const rs = (m.ranges || []).filter((r) => r && Number.isFinite(r.q0) && Number.isFinite(r.q1) && Number.isFinite(r.m0) && Number.isFinite(r.m1));
  if (!rs.length) return null;
  return { key: m.key, label: m.label, better: LOWER_IS_BETTER.has(m.key) ? 'lower' : 'higher', qmin: rs[0].q0, qmax: rs[rs.length - 1].q1, lo: rs[0].m0, hi: rs[rs.length - 1].m1, curve: rs.length === 1 ? 'linear' : 'piecewise', ...(rs.length > 1 ? { ranges: rs } : {}) };
}

// Contracts that reward each pool, grouped by who offers them. A pool no known contract points at keeps a plain "Reward pool" line.
export function missionGroups(b, byPool) {
  const groups = new Map();
  const add = (label, chance, title, scope) => {
    const g = groups.get(label) || { label, chance: 0, list: [], seen: new Set() };
    g.chance = Math.max(g.chance, chance);
    const k = title + '|' + scope;
    if (!g.seen.has(k) && g.list.length < 25) { g.seen.add(k); g.list.push({ title, scope, count: 1 }); }
    groups.set(label, g);
  };
  for (const p of b.pools) {
    const share = p.w / p.of, cs = byPool.get(p.pool) || [];
    if (!cs.length) add('Reward pool', share, poolTitle(p.pool), '');
    for (const c of cs) add(c.contractor, share * c.chance, c.title + (c.need?.length ? ` (needs ${c.need.map((n) => n.rank).join(' + ')})` : ''), c.where.join(', '));
  }
  return [...groups.values()].sort((x, y) => y.chance - x.chance || x.label.localeCompare(y.label)).slice(0, 8)
    .map((g) => ({ label: g.label, chance: Math.round(g.chance * 1000) / 1000, list: g.list }));
}

export function siteBlueprints(all, build = '', contracts = []) {
  const byPool = new Map();
  for (const c of contracts) { if (!byPool.has(c.pool)) byPool.set(c.pool, []); byPool.get(c.pool).push(c); }
  const list = [], detail = {};
  for (const b of all) {
    if (!b.slots.length && !b.cls) continue; // the generic dismantle record is not an item
    if (isUnnamed(b.name)) continue;
    const item = {
      id: b.id, key: b.key, name: b.name, cls: b.cls, type: b.type, sub: b.sub, grade: b.grade == null ? '' : String(b.grade), sec: b.sec, def: false, miss: 0,
      ing: b.slots.map((s) => s.resources[0]).filter(Boolean).map((r) => ({ n: r.n, k: r.kind, scu: r.scu, q: r.qty })),
    };
    const missions = missionGroups(b, byPool);
    item.miss = new Set(missions.flatMap((g) => g.list.map((m) => m.title))).size;
    list.push(item);
    detail[b.id] = {
      ...item,
      groups: b.slots.map((s, i) => ({
        key: `s${i}`, name: s.name, need: s.need || 1,
        mods: s.mods.map(siteMod).filter(Boolean),
        kids: s.resources.map((r) => ({ kind: r.kind, name: r.n, scu: r.scu, qty: r.qty, minq: r.minq })),
      })),
      missions,
      dismantle: null,
    };
  }
  list.sort((a, b) => a.name.localeCompare(b.name));
  return { v: 1, build, list, detail };
}

/**
 * The small file the desktop app searches: one line per blueprint with the contracts that can reward it.
 * A contract's rank requirements point at reputation ladders by the same id factions.json uses ("<faction>|<scope>").
 */
export function appBlueprints(all, build = '', contracts = [], cov = {}, sp = {}) {
  const byPool = new Map();
  for (const c of contracts) { if (!byPool.has(c.pool)) byPool.set(c.pool, []); byPool.get(c.pool).push(c); }
  const items = [];
  for (const b of all) {
    if (!b.slots.length && !b.cls) continue;
    if (isUnnamed(b.name)) continue;
    const seen = new Set(), m = [];
    for (const p of b.pools) {
      const share = p.of ? p.w / p.of : 0;
      for (const c of byPool.get(p.pool) || []) {
        const k = c.contractor + '|' + c.title + '|' + c.where.join(',');
        const f = [c.illegal && 'illegal', c.chain && 'chain', c.once && 'once'].filter(Boolean);
        if (seen.has(k)) { const e = m.find((x) => x.k === k); for (const t of f) if (!e.f.includes(t)) e.f.push(t); if (c.titleKey && !e.tk.includes(c.titleKey)) e.tk.push(c.titleKey); if (c.descKey && !e.dk.includes(c.descKey)) e.dk.push(c.descKey); continue; }
        seen.add(k);
        m.push({ k, f, rp: Number.isFinite(c.rep) ? c.rep : undefined, rl: (c.reps || []).slice(0, 4).map((e) => [e.a, e.b || 0, String(e.s || '').slice(0, 40)]), tk: c.titleKey ? [c.titleKey] : [], dk: c.descKey ? [c.descKey] : [], c: c.contractor, p: Math.round(share * c.chance * 1000) / 1000, t: c.title, w: c.where.join(', '), need: (c.need || []).filter((n) => n.fac && n.scopeKey).map((n) => ({ l: `${n.fac}|${n.scopeKey}`, r: n.rank })) });
      }
    }
    m.sort((x, y) => y.p - x.p || x.c.localeCompare(y.c));
    // k was only for merging duplicates; f (tags) is kept only when there is one, so the file stays small
    items.push({ n: b.name, t: b.type, g: b.grade == null ? '' : String(b.grade), m: m.slice(0, 20).map(({ k, f, tk, dk, rp, rl, ...rest }) => ({ ...rest, ...(rp !== undefined ? { rp } : {}), ...(rl.length ? { rl } : {}), ...(f.length ? { f } : {}), ...(tk.length ? { tk } : {}), ...(dk.length ? { dk } : {}), ...(tk.some((x) => cov.t?.[x]) ? { tx: tk.filter((x) => cov.t[x]) } : {}), ...(dk.some((x) => cov.d?.[x]) ? { dx: dk.filter((x) => cov.d[x]) } : {}) })) });
  }
  items.sort((a, b) => a.n.localeCompare(b.n));
  return { v: 1, build, items, ...(cov.r && Object.keys(cov.r).length ? { tr: cov.r } : {}), ...(cov.tn ? { tn: cov.tn } : {}), ...(cov.rd ? { rd: cov.rd } : {}), ...(sp && Object.keys(sp).length ? { sp } : {}) };
}
