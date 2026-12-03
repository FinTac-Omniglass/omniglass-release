// Salvage gear from the game database: the salvage heads (and how many module slots each has), the scraper modules (what they do to salvage
// speed, radius and recovered material) and which ships carry which heads. Pure shaping in shapeHead/shapeModule/shapeShip; collect() reads.
import { loc } from './locations.js';

const num = (v, d = 2) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null);
const keyOf = (n) => n.slice(n.indexOf('.') + 1);

/** @param w { key, nameKey, size, slots } -> a head row, or null for template and placeholder records. */
export function shapeHead(w, ini) {
  if (!w?.key || /Template/i.test(w.key)) return null;
  const name = loc(ini, w.nameKey);
  if (!name || /PLACEHOLDER/i.test(name)) return null;
  return { key: w.key, name: name.replace(/ Salvage Head$/, ''), size: Math.max(0, Math.round(Number(w.size) || 0)), slots: Math.max(0, Math.round(Number(w.slots) || 0)) };
}

/** @param w { key, nameKey, speed, radius, eff } -> a scraper module row. speed and radius are multipliers, eff is the share of material recovered (0-1). */
export function shapeModule(w, ini) {
  if (!w?.key || /Template/i.test(w.key) || num(w.speed) === null) return null;
  const name = loc(ini, w.nameKey);
  if (!name || /PLACEHOLDER/i.test(name)) return null;
  return { key: w.key, name: name.replace(/ (Scraper )?Module$/, ''), speed: num(w.speed), radius: num(w.radius), eff: num(w.eff) };
}

/** @param w { key, name, heads: [headKey] } -> a ship row counting its heads, or null when it carries none. */
export function shapeShip(w) {
  const by = new Map();
  for (const k of w?.heads || []) by.set(k, (by.get(k) || 0) + 1);
  if (!by.size) return null;
  return { key: w.key, name: w.name, heads: [...by].map(([key, count]) => ({ key, count })).sort((a, b) => a.key.localeCompare(b.key)) };
}

export function collect(dc, ini) {
  const recs = [...dc.records()];
  const byId = new Map(recs.map((r) => [r.id, r]));
  const ents = new Map(recs.filter((r) => r.name.startsWith('EntityClassDefinition.')).map((r) => [keyOf(r.name), r]));
  const comp = (dd, t) => { const c = (dd.Components || []).find((x) => x && x.$ptr?.[0] === t); return c ? dc.deref(c) : null; };
  const def = (key) => { try { return comp(dc.recordData(ents.get(key), 6), 'SAttachableComponentParams')?.AttachDef || null; } catch { return null; } };
  const heads = [], modules = [], headKeys = new Set();
  for (const [key, r] of ents) {
    if (!/^Salvage_(Head|Modifier)_/.test(key)) continue;
    let dd; try { dd = dc.recordData(r, 8); } catch { continue; }
    const d = comp(dd, 'SAttachableComponentParams')?.AttachDef; if (!d) continue;
    if (d.Type === 'SalvageHead') {
      const row = shapeHead({ key, nameKey: d.Localization?.Name, size: d.Size, slots: (comp(dd, 'SItemPortContainerComponentParams')?.Ports || []).length }, ini);
      if (row) { heads.push(row); headKeys.add(key); }
    } else if (d.Type === 'SalvageModifier' && d.SubType !== 'SalvageModifier_TractorBeam') {
      let s = null;
      for (const x of comp(dd, 'EntityComponentAttachableModifierParams')?.modifiers || []) { const o = x ? dc.deref(x) : null; const m = o?.weaponModifier?.weaponStats?.salvageModifier; if (m) s = m; }
      if (!s) continue;
      const row = shapeModule({ key, nameKey: d.Localization?.Name, speed: s.salvageSpeedMultiplier, radius: s.radiusMultiplier, eff: s.extractionEfficiency }, ini);
      if (row) modules.push(row);
    }
  }
  const entryName = (e) => e.entityClassName || (e.entityClassReference?.$ref ? keyOf(byId.get(e.entityClassReference.$ref)?.name || '') : '');
  const found = (entries, depth, out, path) => {
    for (const e of entries || []) {
      const n = entryName(e), here = `${path}>${e.itemPortName}`;
      if (n && headKeys.has(n) && !out.has(here)) out.set(here, n);
      if (e.loadout) { try { found(dc.deref(e.loadout).entries, depth + 1, out, here); } catch { /* no nested loadout */ } }
      if (n && depth < 4 && ents.has(n) && !headKeys.has(n)) {
        try { const dl = comp(dc.recordData(ents.get(n), 6), 'SEntityComponentDefaultLoadoutParams'); if (dl) found(dc.deref(dl.loadout || dl).entries, depth + 1, out, here); } catch { /* none */ }
      }
    }
  };
  const ships = [];
  for (const [key, r] of ents) {
    if (/_SCItem|_Seat|Controller|Turret|Shield|Door|Arm$|Loadout|Mission|Shop|Landing|Spawner|Tractor|Unmanned/i.test(key)) continue;
    let dd; try { dd = dc.recordData(r, 6); } catch { continue; }
    if (!comp(dd, 'VehicleComponentParams')) continue;
    const dl = comp(dd, 'SEntityComponentDefaultLoadoutParams'); if (!dl) continue;
    const out = new Map(); try { found(dc.deref(dl.loadout || dl).entries, 0, out, ''); } catch { continue; }
    const row = shapeShip({ key, name: loc(ini, def(key)?.Localization?.Name) || key.replace(/_/g, ' '), heads: [...out].filter(([path, k]) => out.get(path.slice(0, path.lastIndexOf('>'))) !== k).map(([, k]) => k) });
    if (row) ships.push(row);
  }
  const seen = new Set();
  const uniqueShips = ships.filter((x) => { const k = `${x.name}|${JSON.stringify(x.heads)}`; return seen.has(k) ? false : seen.add(k); });
  return { heads: heads.sort((a, b) => a.name.localeCompare(b.name)), modules: modules.sort((a, b) => a.name.localeCompare(b.name)), ships: uniqueShips.sort((a, b) => a.name.localeCompare(b.name)) };
}
