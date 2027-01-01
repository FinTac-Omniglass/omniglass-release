// Tags for item names in the game's own text (Field Notes › Item names): class, size and grade of ship components, the tracking signal of
// missiles, and where goods are illegal. Everything is read from the game's records; the class and grade are the ones the game prints in
// the item's own description. Anything the game itself disagrees about is left untagged rather than guessed.
import { textKey } from './weapons.js';

export const CLASS = { Military: 'Mil', Civilian: 'Civ', Industrial: 'Ind', Stealth: 'Stl', Competition: 'Cmp' };
export const TYPES = ['Shield', 'Cooler', 'PowerPlant', 'QuantumDrive', 'JumpDrive', 'Radar'];
export const SIGNAL = { Infrared: 'IR', Electromagnetic: 'EM', 'Cross Section': 'CS', CrossSection: 'CS' };
const field = (desc, name) => (new RegExp(`(?:^|\\\\n)\\s*${name}:\\s*([^\\\\]+)`, 'i').exec(String(desc || '')) || [])[1]?.trim() || '';

/** "Mil S1 D" for one component, or '' when its class, size or grade is missing, or the record and the description disagree. */
export function componentTag({ size, grade, desc }) {
  const cls = CLASS[field(desc, 'Class')], letter = field(desc, 'Grade');
  if (!cls || !/^[A-D]$/.test(letter) || !Number.isInteger(size) || size < 0 || size > 9) return '';
  if ('ABCD'[grade - 1] !== letter || field(desc, 'Size') !== String(size)) return '';
  return `${cls} S${size} ${letter}`;
}
/** "EM", "IR" or "CS" for one missile, or '' when the record and the description disagree. */
export function missileTag({ signal, desc }) {
  const a = SIGNAL[signal], b = SIGNAL[field(desc, 'Tracking Signal')];
  return a && a === b ? a : '';
}
/** rows [key, tag] -> one tag per key. A key whose items need different tags (or none) is dropped. */
export function oneTagPerKey(rows) {
  const by = new Map();
  for (const [k, t] of rows) if (k) by.set(k, by.has(k) && by.get(k) !== t ? '' : t);
  return Object.fromEntries([...by].filter(([, t]) => t).sort((a, b) => a[0].localeCompare(b[0])));
}
/** laws: [{ name, base, goods: [good id] }]; base = the UEE itself, whose list applies in every area that follows its laws.
 *  -> Map good id -> ["UEE space"] or the names of the areas that ban it. */
export function whereIllegal(laws) {
  const by = new Map();
  for (const l of laws) for (const g of l.goods) { if (!by.has(g)) by.set(g, new Set()); by.get(g).add(l.base ? 'UEE space' : l.name); }
  return new Map([...by].map(([g, s]) => [g, s.has('UEE space') ? ['UEE space'] : [...s].filter(Boolean).sort()]).filter(([, w]) => w.length));
}

export function collectNames(dc, ini) {
  const rows = [], byId = new Map(), laws = [], goods = new Map();
  const text = (k) => ini.get(k) || '';
  const real = (loc) => { const k = textKey(loc); return k && !/^LOC_/.test(k) && text(k) ? k : ''; };
  for (const r of dc.records()) byId.set(r.id, r);
  const attach = (r) => { const dd = dc.recordData(r, 8); const f = (t) => { const c = (dd.Components || []).find((x) => x && x.$ptr?.[0] === t); return c ? dc.deref(c) : null; }; return { f, def: f('SAttachableComponentParams')?.AttachDef }; };
  for (const r of dc.records()) {
    if (r.name.startsWith('EntityClassDefinition.')) {
      const { f, def } = attach(r);
      if (!def || !(TYPES.includes(def.Type) || def.Type === 'Missile')) continue;
      const desc = text(textKey(def.Localization?.Description));
      const tag = def.Type === 'Missile' ? missileTag({ signal: f('SCItemMissileParams')?.targetingParams?.trackingSignalType, desc }) : componentTag({ size: def.Size, grade: def.Grade, desc });
      // Test and template records borrow a real item's name with their own size; they must not veto the real one.
      if (/template|^EntityClassDefinition\.(test|MASTER)_/i.test(r.name)) continue;
      for (const k of [real(def.Localization?.Name), real(def.Localization?.ShortName)]) if (k) rows.push([k, tag]);
    } else if (r.name.startsWith('Jurisdiction.')) {
      const d = dc.recordData(r, 5), list = [...(d.prohibitedGoods || []), ...(d.prohibitedResources || [])];
      for (const c of d.controlledSubstanceClasses || []) list.push(...(c.commodities || []), ...(c.resources || []));
      const ids = [];
      for (const x of list) {
        const g = byId.get(x?.$ref); if (!g) continue;
        ids.push(g.id);
        if (goods.has(g.id)) continue;
        let name = '', desc = '';
        if (g.name.startsWith('ResourceType.')) { const e = dc.recordData(g, 3); name = real(e.displayName); desc = real(e.description); }
        else { const { def } = attach(g); name = real(def?.Localization?.Name); desc = real(def?.Localization?.Description); }
        goods.set(g.id, { name, desc });
      }
      laws.push({ name: text(textKey(d.name)), base: r.name === 'Jurisdiction.UEE', goods: ids });
    }
  }
  const illegal = {};
  for (const [id, where] of whereIllegal(laws)) {
    const g = goods.get(id); if (!g?.name) continue;
    const cur = illegal[g.name] || { d: '', w: [] };
    const w = new Set([...cur.w, ...where]);
    illegal[g.name] = { d: cur.d || g.desc, w: w.has('UEE space') ? ['UEE space'] : [...w].sort() };
  }
  return { names: oneTagPerKey(rows), illegal: Object.fromEntries(Object.entries(illegal).sort((a, b) => a[0].localeCompare(b[0]))) };
}
