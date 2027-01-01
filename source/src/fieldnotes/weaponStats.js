// Ship & gear stats, first part: one line of numbers at the end of each handheld weapon's description (damage per shot, fire rate,
// damage per second, magazine). The numbers come from the game's own weapon records via the extractor (weapons.json), so they are
// the game's base values at this build, before attachments, ammo types or armour. "{}" stands for the game's own description.
import { statBlock } from './block.js';

const num = (v, max = 1e6) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : 0);
const keyOk = (k) => typeof k === 'string' && /^[A-Za-z0-9_.,-]{1,200}$/.test(k);
const short = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10));

const plainKey = (s) => s.toLowerCase().replace(/^item_?desc_?/, '').replace(/_/g, '');
/** Ship-only versions of a gun share its description with their own numbers. The item the text is named after wins; if none is, and the
 *  numbers differ, the text gets no numbers rather than a version's. */
function onePerText(items, recs) {
  const by = new Map();
  items.forEach((x, n) => { if (!by.has(x.desc)) by.set(x.desc, []); by.get(x.desc).push([x, recs[n]]); });
  const same = (a, b) => ['perShot', 'rpm', 'dps', 'mag', 'pellets'].every((k) => a[k] === b[k]);
  return [...by].flatMap(([desc, l]) => { const own = l.find(([, r]) => r && plainKey(r) === plainKey(desc)); return own ? [own[0]] : l.every(([x]) => same(x, l[0][0])) ? [l[0][0]] : []; });
}

export function parseWeapons(text) {
  let j; try { j = JSON.parse(text); } catch { return { build: '', items: [] }; }
  const items = [], recs = [];
  for (const i of Array.isArray(j?.items) ? j.items : []) {
    if (!i || !keyOk(i.desc)) continue;
    // Guns whose barrels alternate use the first step's rate, the figure the Avionics Lab and the wiki show.
    const perShot = num(i.perShot, 100000), rpm = num(i.rpmFirst, 100000) || num(i.rpm, 100000);
    if (!perShot || !rpm) continue;
    const parts = Object.entries(i.parts && typeof i.parts === 'object' ? i.parts : {}).filter(([k, v]) => /^[a-z]{3,12}$/.test(k) && num(v, 1000) > 0).map(([k]) => k).slice(0, 6);
    items.push({ desc: i.desc, perShot, parts, pellets: Math.max(1, Math.round(num(i.pellets, 100))), rpm, blast: num(i.blast, 100000) > 0, dps: num(i.rpmFirst, 100000) ? Math.round((perShot * rpm) / 6) / 10 : num(i.dps, 1e6), mag: Math.round(num(i.mag, 100000)) });
    recs.push(typeof i.rec === 'string' ? i.rec : '');
  }
  return { build: typeof j?.build === 'string' ? j.build.slice(0, 30) : '', items: onePerText(items, recs) };
}

/** ctx: { weapons: parsed weapons, options: { colors } }. Returns [key, value] pairs. */
export function weaponStats(ctx) {
  const c = ctx?.options?.colors === true;
  const out = [];
  for (const w of ctx?.weapons?.items || []) {
    const inner = [w.pellets > 1 ? `${w.pellets} × ${short(w.perShot / w.pellets)}` : '', w.parts.map((p) => p[0].toUpperCase() + p.slice(1)).join('/') + (w.blast ? ', with explosion' : '')].filter(Boolean).join(', ');
    out.push([w.desc, statBlock(c, [
      [['Fire rate', `${short(w.rpm)} RPM`]],
      [['Alpha dmg', short(w.perShot) + (inner ? ` (${inner})` : '')], ['DPS', w.dps ? short(w.dps) : '']],
      [['Ammo', w.mag ? String(w.mag) : '']]
    ])]);
  }
  return out.sort((a, b) => a[0].localeCompare(b[0]));
}
