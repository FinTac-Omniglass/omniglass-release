// Mining data from the game database: ore elements (instability, resistance, optimal window), rock compositions
// (which ores, how much, how likely) and which rocks each body spawns. Derived numbers only.
// Chain: HarvestableProviderPreset (per body) -> HarvestablePreset -> rock entity -> MineableParams.composition -> MineableElement.
import { loc } from './locations.js';

const keyOf = (recordName) => recordName.slice(recordName.indexOf('.') + 1);
const arr = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const r4 = (n) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 10000) / 10000 : null);

export function shapeElement(rec, d, ctx) {
  return {
    key: keyOf(rec.name), name: ctx.resourceName(d.resourceType) || keyOf(rec.name),
    instability: r4(d.elementInstability), resistance: r4(d.elementResistance),
    window: { mid: r4(d.elementOptimalWindowMidpoint), jitter: r4(d.elementOptimalWindowMidpointRandomness), thin: r4(d.elementOptimalWindowThinness) },
    explosion: r4(d.elementExplosionMultiplier), cluster: r4(d.elementClusterFactor),
  };
}

export function shapeComposition(rec, d, ctx) {
  return {
    key: keyOf(rec.name), deposit: loc(ctx.ini, d.depositName) || '', minDistinct: d.minimumDistinctElements ?? null,
    elements: arr(d.compositionArray).map((e) => ({ el: keyOf(ctx.ref(e.mineableElement) || 'x.?'), min: e.minPercentage ?? null, max: e.maxPercentage ?? null, p: r4(e.probability) })).filter((e) => e.el !== '?'),
  };
}

/** What a body can spawn: groups (ship / ground vehicle / hand) with each rock's share of its group. */
export function shapeProvider(rec, d, ctx) {
  const groups = [];
  for (const g of arr(d.harvestableGroups)) {
    const items = arr(g.harvestables).map((h) => ({ key: keyOf(ctx.ref(h.harvestable) || 'x.?'), rel: h.relativeProbability ?? 0, comp: ctx.compositionOf(h.harvestable) })).filter((x) => x.key !== '?');
    const total = items.reduce((a, x) => a + x.rel, 0) || 1;
    groups.push({ group: g.groupName || '', weight: g.groupProbability ?? null, rocks: items.map((x) => ({ rock: x.key, comp: x.comp, share: r4(x.rel / total) })) });
  }
  return { key: keyOf(rec.name), body: keyOf(rec.name).replace(/^HPP_/, ''), groups };
}

export function collect(dc, ini) {
  const records = [...dc.records()];
  const byId = new Map(records.map((r) => [r.id, r]));
  const nameOf = (p) => (p && p.$ref !== undefined ? byId.get(p.$ref)?.name || '' : '');
  const data = (r) => dc.recordData(r, 2);
  const resCache = new Map();
  const resourceName = (p) => {
    const n = nameOf(p); if (!n) return '';
    if (!resCache.has(n)) { const d = data(byId.get(p.$ref)); resCache.set(n, loc(ini, d.displayName || d.name) || keyOf(n)); }
    return resCache.get(n);
  };
  const compCache = new Map();
  const compositionOf = (hp) => {
    const rec = byId.get(hp?.$ref); if (!rec) return '';
    if (compCache.has(rec.id)) return compCache.get(rec.id);
    let out = '';
    try {
      const ent = byId.get(data(rec).entityClass?.$ref);
      for (const c of ent ? data(ent).Components || [] : []) if (c?.$ptr?.[0] === 'MineableParams') { out = keyOf(nameOf(dc.deref(c).composition) || 'x.'); break; }
    } catch { /* a preset without a rock entity */ }
    compCache.set(rec.id, out); return out;
  };
  const ctx = { ini, ref: nameOf, resourceName, compositionOf };
  const elements = [], compositions = [], providers = [];
  for (const r of records) {
    const t = r.name.split('.')[0];
    if (t === 'MineableElement') elements.push(shapeElement(r, data(r), ctx));
    else if (t === 'MineableComposition' && !/TEMPLATE|template/.test(r.name)) compositions.push(shapeComposition(r, data(r), ctx));
    else if (t === 'HarvestableProviderPreset') providers.push(shapeProvider(r, data(r), ctx));
  }
  return { elements, compositions, providers };
}
