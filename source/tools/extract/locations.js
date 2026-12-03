// Turns the star-map records in Game2.dcb into a flat list of places with their services.
// Pure logic: it takes plain record objects, so it is easy to test. `collect` does the DataForge reading.

/** Parse global.ini text into a Map(key -> text). Handles the BOM, CRLF and ",P" key suffixes. */
export function parseIni(text) {
  const m = new Map();
  for (const line of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const i = line.indexOf('=');
    if (i > 0) m.set(line.slice(0, i).replace(/,P$/, ''), line.slice(i + 1));
  }
  return m;
}

/** "@some_key" -> the English text, or "" when the key is missing or unset. */
export function loc(ini, v) {
  if (typeof v !== 'string' || v === '') return '';
  if (!v.startsWith('@')) return v;
  if (v === '@LOC_UNINITIALIZED' || v === '@LOC_EMPTY') return '';
  return ini.get(v.slice(1)) ?? '';
}

/** Stable filter keys for the 22 amenity types in 4.10. Unknown names fall back to a slug of their text. */
export const SERVICE_SLUG = {
  'Hangar S': 'hangar-s', 'Hangar M': 'hangar-m', 'Hangar L': 'hangar-l', 'Hangar XL': 'hangar-xl',
  'Landing Pad S': 'pad-s', 'Landing Pad M': 'pad-m', 'Landing Pad L': 'pad-l', 'Landing Pad XL': 'pad-xl',
  'Garage': 'asop', 'Vehicle Services': 'vehicle-services', 'Docking': 'docking', 'Refinery': 'refinery',
  'Hospital': 'hospital', 'Clinic': 'clinic', 'Food Court': 'food',
  'Buy Weapons': 'shop-weapons', 'Buy Armor': 'shop-armor', 'Buy Clothing': 'shop-clothing', 'Buy Ship Items and Weapons': 'shop-ship-items',
  'Buy Vehicles': 'vehicles-buy', 'Rent Vehicles': 'vehicles-rent', 'Buy and Rent Vehicles': 'vehicles-buy-rent',
  'Commodity Trading - Freight Elevator': 'freight-elevator', 'Commodity Trading - Loading Dock': 'loading-dock', 'Special Event': 'event',
};
export const slugOf = (name) => SERVICE_SLUG[name] || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const keyOf = (recordName) => recordName.slice(recordName.indexOf('.') + 1);

/**
 * raw = { objects: [{ id, name, data }], types: Map(id -> data), amenities: Map(id -> data),
 *         factions: Map(id -> name), jurisdictions: Map(id -> name) }
 * `data` is the record's DataForge data with { $ref } values still unresolved.
 */
export function buildLocations(raw, ini) {
  const byId = new Map(raw.objects.map((o) => [o.id, o]));
  const typeName = (ref) => raw.types.get(ref?.$ref)?.name ?? '';
  const out = [];
  for (const o of raw.objects) {
    const d = o.data;
    const chain = []; const seen = new Set([o.id]);
    for (let p = byId.get(d.parent?.$ref); p && !seen.has(p.id); p = byId.get(p.data.parent?.$ref)) { chain.push(p); seen.add(p.id); }
    const root = chain.length ? chain[chain.length - 1] : o;
    const amenities = [...new Set((d.amenities || []).map((a) => raw.amenities.get(a?.$ref)?.name).filter(Boolean))];
    const inherited = [o, ...chain].map((p) => raw.jurisdictions.get(p.data.jurisdiction?.$ref)).find(Boolean) ?? '';
    out.push({
      id: o.id,
      key: keyOf(o.name),
      name: loc(ini, d.name) || keyOf(o.name),
      named: loc(ini, d.name) !== '',
      type: typeName(d.type),
      system: loc(ini, root.data.name) || keyOf(root.name),
      parent: chain[0] ? keyOf(chain[0].name) : '',
      body: (() => { const b = chain.find((p) => ['Planet', 'Moon'].includes(typeName(p.data.type))); return b ? loc(ini, b.data.name) || keyOf(b.name) : ''; })(),
      path: chain.map((p) => loc(ini, p.data.name) || keyOf(p.name)).reverse(),
      jurisdiction: inherited,
      faction: raw.factions.get(d.affiliation?.$ref) ?? '',
      amenities,
      services: amenities.map(slugOf),
      respawn: d.respawnLocationType && d.respawnLocationType !== 'None' ? d.respawnLocationType : '',
      hidden: Boolean(d.hideInStarmap),
      template: /template/i.test(o.name),
    });
  }
  return out;
}

/** Read everything buildLocations needs out of a DataCore. */
export function collect(dc, ini = null) {
  const raw = { objects: [], types: new Map(), amenities: new Map(), factions: new Map(), jurisdictions: new Map() };
  for (const r of dc.records()) {
    const s = dc.structName(r.struct);
    if (s === 'StarMapObject') raw.objects.push({ id: r.id, name: r.name, data: dc.recordData(r, 2) });
    else if (s === 'StarMapObjectType') raw.types.set(r.id, { name: dc.recordData(r, 1).name });
    else if (s === 'StarMapAmenityTypeEntry') raw.amenities.set(r.id, { name: dc.recordData(r, 1).name });
    else if (/^Faction(_LEGACY)?$/.test(s)) raw.factions.set(r.id, keyOf(r.name));
    else if (s === 'Jurisdiction') raw.jurisdictions.set(r.id, (ini && loc(ini, dc.recordData(r, 1).name)) || keyOf(r.name));
  }
  return raw;
}

// ---- the compact file the site serves (derived facts only: names, kinds, service flags) ----
const KIND = { LandingZone: 'City', Outpost: 'Outpost', Manmade: 'Space station', PointOfInterest: 'Point of interest', Planet: 'Moon or planet', Moon: 'Moon or planet', Asteroid: 'Moon or planet' };
/** Site service keys (see companion near-core.js). Hangar/pad sizes keep their own key plus a generic one. */
export function siteServices(services) {
  const out = new Set();
  for (const s of services) {
    if (/^hangar-/.test(s)) { out.add('hangar'); out.add(s); }
    else if (/^pad-/.test(s)) { out.add('pad'); out.add(s); }
    else if (s === 'asop') out.add('garage');
    else if (s === 'vehicle-services') out.add('vehsvc');
    else if (s === 'docking') out.add('docking');
    else if (s === 'freight-elevator') out.add('freight');
    else if (s === 'loading-dock') out.add('dock');
    else if (s === 'refinery') out.add('refinery');
    else if (s === 'hospital' || s === 'clinic') out.add('medical');
    else if (s === 'food') out.add('food');
    else if (/^shop-(weapons|armor|clothing)$/.test(s)) out.add('fpsshop');
    else if (s === 'shop-ship-items') out.add('shipitems');
    else if (s === 'vehicles-buy' || s === 'vehicles-buy-rent') { out.add('shipbuy'); if (s !== 'vehicles-buy') out.add('shiprent'); }
    else if (s === 'vehicles-rent') out.add('shiprent');
  }
  return [...out].sort();
}
/** One entry per named, visible place that offers something. Same name + system seen twice: services are merged. */
export function siteLocations(locs, build = '', factionNames = new Map()) {
  const by = new Map();
  for (const l of locs) {
    if (l.hidden || l.template || !l.named || !l.services.length) continue;
    const svc = siteServices(l.services); if (!svc.length) continue;
    const key = `${l.system}|${l.name}`.toLowerCase();
    const cur = by.get(key);
    if (cur) { cur.svc = [...new Set([...cur.svc, ...svc])].sort(); continue; }
    by.set(key, { n: l.name, s: l.system, b: l.body, k: KIND[l.type] || '', j: l.jurisdiction, f: factionNames.get(l.faction) || '', svc });
  }
  return { v: 1, build, places: [...by.values()].sort((a, b) => a.s.localeCompare(b.s) || a.n.localeCompare(b.n)) };
}
