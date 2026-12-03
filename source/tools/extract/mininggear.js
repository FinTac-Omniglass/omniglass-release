// Mining gear from the game database: every mining laser (what it does to a rock and how many module slots it has), every mining module
// (what it changes, charges, passive or active) and which ships carry which laser size. Derived numbers only, read from the player's own
// game files. Pure shaping in shapeLaser / shapeModule / shapeShip; collect() does the DataForge reading.
// Also read: each laser's full-throttle power, extraction power and lowest throttle; each module's power multiplier; and the rock gadgets.
import { loc } from './locations.js';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) / 100 : null);
const keyOf = (name) => name.slice(name.indexOf('.') + 1);
export const MOD_FIELDS = { laserInstability: 'instability', optimalChargeWindowSizeModifier: 'window', resistanceModifier: 'resistance',
  optimalChargeWindowRateModifier: 'rate', catastrophicChargeWindowRateModifier: 'catastrophic', shatterdamageModifier: 'shatter', clusterFactorModifier: 'cluster' };

/** Keep only the effects a record actually sets (a missing value means "no change"). */
export function effectsOf(raw) {
  const fx = {};
  for (const [from, to] of Object.entries(MOD_FIELDS)) { const v = num(raw?.[from]); if (v !== null && v !== 0) fx[to] = v; }
  const f = num(raw?.filter); if (f !== null && f !== 0) fx.filter = f;
  return fx;
}

/** "Mining_Laser_SHIN_Hofstede_S1" -> "Hofstede-S1 Mining Laser" when the game has no readable name. */
export function laserFallbackName(key) {
  const m = /^Mining_Laser_(?:[A-Z]{3,5}_)?([A-Za-z]+)_S(\d)/.exec(key);
  return m ? `${m[1]}-S${m[2]} Mining Laser` : key.replace(/_/g, ' ');
}
export const moduleFallbackName = (key) => key.replace(/^Mining_Modules_(Passive_|Active_|VehicleMod_)?/, '').replace(/_/g, ' ');

/** @param w { key, nameKey, size, fx (raw laser modifiers + filter), slots, power } -> a laser row, or null for test/placeholder records. */
export function shapeLaser(w, ini) {
  if (!w?.key || /TEST|Template/i.test(w.key)) return null;
  const name = loc(ini, w.nameKey) || '';
  const fx = effectsOf(w.fx);
  if (!Object.keys(fx).length) return null; // a laser that changes nothing is a stand-in record, not something to recommend
  return { key: w.key, name: name && !/^item_|^S0+\b/.test(name) ? name : laserFallbackName(w.key), size: w.size, slots: w.slots, fx };
}

/** @param w { key, nameKey, charges, activation, fx } -> a module row. Passive modules apply on attach; active ones are consumable charges. */
export function shapeModule(w, ini) {
  if (!w?.key || w.key === 'Mining_Modules') return null; // the bare consumable template
  const name = loc(ini, w.nameKey) || '';
  const passive = w.activation === 'ActivateOnAttach';
  return { key: w.key, name: (name && !/^item_/.test(name) ? name : moduleFallbackName(w.key)).replace(/ Module$/, ''), kind: passive ? 'passive' : 'active',
    charges: passive ? 0 : Math.max(0, w.charges | 0), vehicle: /VehicleMod/.test(w.key), fx: effectsOf(w.fx) };
}

/** @param w { key, name, lasers: [{ key, size }] } -> a ship row that counts its stock lasers by size, or null when it carries none. */
export function shapeShip(w) {
  const by = new Map();
  for (const l of w?.lasers || []) { const k = `${l.size}|${l.key}`; by.set(k, (by.get(k) || 0) + 1); }
  if (!by.size) return null;
  const lasers = [...by].map(([k, count]) => { const [size, key] = k.split('|'); return { size: Number(size), key, count }; }).sort((a, b) => a.size - b.size || a.key.localeCompare(b.key));
  return { key: w.key, name: w.name, size: lasers[0].size, lasers };
}

export function collect(dc, ini) {
  const recs = [...dc.records()];
  const byId = new Map(recs.map((r) => [r.id, r]));
  const ents = new Map(recs.filter((r) => r.name.startsWith('EntityClassDefinition.')).map((r) => [keyOf(r.name), r]));
  const comp = (dd, t) => { const c = (dd.Components || []).find((x) => x && x.$ptr?.[0] === t); return c ? dc.deref(c) : null; };
  const val = (p) => { if (p == null) return null; if (typeof p === 'number') return p; try { return dc.deref(p)?.value ?? null; } catch { return null; } };
  const def = (key) => { try { return comp(dc.recordData(ents.get(key), 6), 'SAttachableComponentParams')?.AttachDef || null; } catch { return null; } };
  const lasers = [], modules = [], gadgets = [], laserByKey = new Map();
  for (const [key, r] of ents) {
    if (!/^Mining_(Laser|Modules|Gadget)/.test(key)) continue;
    let dd; try { dd = dc.recordData(r, 8); } catch { continue; }
    const d = comp(dd, 'SAttachableComponentParams')?.AttachDef; if (!d) continue;
    if (d.Type === 'Gadget' && /^Mining_Gadget_/.test(key)) {
      // Gadgets sit on the rock and change its numbers the same way a laser or module does.
      const am = comp(dd, 'EntityComponentAttachableModifierParams'), gm = am?.modifiers?.[0] ? dc.deref(am.modifiers[0]) : null, raw = {};
      for (const k of Object.keys(MOD_FIELDS)) raw[k] = val(gm?.MiningLaserModifier?.[k]);
      const name = loc(ini, d.Localization?.Name);
      const fx = effectsOf(raw);
      if (name && Object.keys(fx).length) gadgets.push({ key, name, fx });
    } else if (d.Type === 'WeaponMining' && d.SubType === 'Gun') {
      const m = comp(dd, 'SEntityComponentMiningLaserParams'), lm = m?.miningLaserModifiers || {};
      const fx = {}; for (const k of Object.keys(MOD_FIELDS)) fx[k] = val(lm[k]);
      fx.filter = val(m?.filterParams?.filterModifier);
      const row = shapeLaser({ key, nameKey: d.Localization?.Name, size: d.Size, fx, slots: (comp(dd, 'SItemPortContainerComponentParams')?.Ports || []).length }, ini);
      if (row) {
        // power: the electric-arc beam's damage per second is the full-throttle laser power; the extraction beam's is the extraction power.
        const sumDps = (d) => (d ? Object.values(d).reduce((t, v) => t + (typeof v === 'number' ? v : 0), 0) : 0);
        for (const a of comp(dd, 'SCItemWeaponComponentParams')?.fireActions || []) {
          const f = dc.deref(a), p = f?.damagePerSecond ? sumDps(dc.deref(f.damagePerSecond)) : 0;
          if (f?.hitType === 'ElectricArc' && p > 1) row.power = Math.round(p);
          if (f?.hitType === 'Extraction' && p > 1) row.ext = Math.round(p);
        }
        if (typeof m?.throttleMinimum === 'number') row.tmin = Math.round(m.throttleMinimum * 1000) / 1000;
        lasers.push(row); laserByKey.set(key, row);
      }
    } else if (d.Type === 'MiningModifier' && d.SubType === 'Gun') {
      const am = comp(dd, 'EntityComponentAttachableModifierParams'), fx = {};
      for (const x of am?.modifiers || []) {
        const t = x?.$ptr?.[0], o = x ? dc.deref(x) : null;
        if (t === 'ItemMiningModifierParams') for (const k of Object.keys(MOD_FIELDS)) fx[k] = val(o.MiningLaserModifier?.[k]);
        if (t === 'MiningFilterItemModifierParams') fx.filter = val(o.filterParams?.filterModifier);
      }
      const row = shapeModule({ key, nameKey: d.Localization?.Name, charges: am?.charges, activation: am?.activationMethod, fx }, ini);
      if (row) {
        // A module's effect on laser power is a damage multiplier on the laser beam (fire action 0) and on the extraction beam (fire action 1).
        for (const x of am?.modifiers || []) {
          if (x?.$ptr?.[0] !== 'ItemWeaponModifiersParams') continue;
          const o = dc.deref(x), dm = o?.weaponModifier?.weaponStats?.damageMultiplier;
          if (typeof dm === 'number' && dm > 0 && dm !== 1) { if (o.fireActionIndex === 0) row.power = Math.round(dm * 1000) / 1000; if (o.fireActionIndex === 1) row.ext = Math.round(dm * 1000) / 1000; }
        }
        modules.push(row);
      }
    }
  }
  // Which ships carry which lasers: walk each ship's default loadout (and the default loadouts of the arms it mounts).
  const entryName = (e) => e.entityClassName || (e.entityClassReference?.$ref ? keyOf(byId.get(e.entityClassReference.$ref)?.name || '') : '');
  const found = (entries, depth, out, path) => {
    for (const e of entries || []) {
      const n = entryName(e), here = `${path}>${e.itemPortName}`;
      if (n && laserByKey.has(n) && !out.has(here)) out.set(here, { key: n, size: laserByKey.get(n).size }); // explicit loadout first; an arm's own default never overrides it
      if (e.loadout) { try { found(dc.deref(e.loadout).entries, depth + 1, out, here); } catch { /* no nested loadout */ } }
      if (n && depth < 4 && ents.has(n) && !laserByKey.has(n)) {
        try { const dl = comp(dc.recordData(ents.get(n), 6), 'SEntityComponentDefaultLoadoutParams'); if (dl) found(dc.deref(dl.loadout || dl).entries, depth + 1, out, here); } catch { /* none */ }
      }
    }
  };
  const ships = [];
  for (const [key, r] of ents) {
    if (/_SCItem|_Seat|Controller|Turret|Shield|Door|Arm$|Loadout|Mission|Shop|Landing|Spawner|Tractor/i.test(key)) continue;
    let dd; try { dd = dc.recordData(r, 6); } catch { continue; }
    if (!comp(dd, 'VehicleComponentParams')) continue;
    const dl = comp(dd, 'SEntityComponentDefaultLoadoutParams'); if (!dl) continue;
    const out = new Map(); try { found(dc.deref(dl.loadout || dl).entries, 0, out, ''); } catch { continue; }
    // one entry per hardpoint: a laser listed again one level below itself (the same hardpoint reached twice) counts once
    const row = shapeShip({ key, name: loc(ini, def(key)?.Localization?.Name) || key.replace(/_/g, ' '), lasers: [...out].filter(([path, l]) => out.get(path.slice(0, path.lastIndexOf('>')))?.key !== l.key).map(([, l]) => l) });
    if (row) ships.push(row);
  }
  const seen = new Set(); const uniqueShips = ships.filter((x) => { const k = `${x.name}|${JSON.stringify(x.lasers)}`; return seen.has(k) ? false : seen.add(k); }); // paint and skin variants share a name and loadout
  return { gadgets: gadgets.sort((a, b) => a.name.localeCompare(b.name)), lasers: lasers.sort((a, b) => a.size - b.size || a.name.localeCompare(b.name)), modules: modules.sort((a, b) => a.name.localeCompare(b.name)), ships: uniqueShips.sort((a, b) => a.name.localeCompare(b.name)) };
}
