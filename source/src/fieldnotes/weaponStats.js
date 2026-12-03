// Ship & gear stats, first part: one line of numbers at the end of each handheld weapon's description (damage per shot, fire rate,
// damage per second, magazine). The numbers come from the game's own weapon records via the extractor (weapons.json), so they are
// the game's base values at this build, before attachments, ammo types or armour. "{}" stands for the game's own description.
import { statBlock } from './block.js';

const num = (v, max = 1e6) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : 0);
const keyOk = (k) => typeof k === 'string' && /^[A-Za-z0-9_.,-]{1,200}$/.test(k);
const short = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10));

export function parseWeapons(text) {
  let j; try { j = JSON.parse(text); } catch { return { build: '', items: [] }; }
  const items = [];
  for (const i of Array.isArray(j?.items) ? j.items : []) {
    if (!i || !keyOk(i.desc)) continue;
    const perShot = num(i.perShot, 1000), rpm = num(i.rpm, 100000);
    if (!perShot || !rpm) continue;
    const parts = Object.entries(i.parts && typeof i.parts === 'object' ? i.parts : {}).filter(([k, v]) => /^[a-z]{3,12}$/.test(k) && num(v, 1000) > 0).map(([k]) => k).slice(0, 6);
    items.push({ desc: i.desc, perShot, parts, pellets: Math.max(1, Math.round(num(i.pellets, 100))), rpm, dps: num(i.dps, 1e6), mag: Math.round(num(i.mag, 100000)) });
  }
  return { build: typeof j?.build === 'string' ? j.build.slice(0, 30) : '', items };
}

/** ctx: { weapons: parsed weapons, options: { colors } }. Returns [key, value] pairs. */
export function weaponStats(ctx) {
  const c = ctx?.options?.colors === true;
  const out = [];
  for (const w of ctx?.weapons?.items || []) {
    const inner = [w.pellets > 1 ? `${w.pellets} × ${short(w.perShot / w.pellets)}` : '', w.parts.map((p) => p[0].toUpperCase() + p.slice(1)).join('/')].filter(Boolean).join(', ');
    out.push([w.desc, statBlock(c, [
      [['Fire rate', `${short(w.rpm)} RPM`]],
      [['Alpha dmg', short(w.perShot) + (inner ? ` (${inner})` : '')], ['DPS', w.dps ? short(w.dps) : '']],
      [['Ammo', w.mag ? String(w.mag) : '']]
    ])]);
  }
  return out.sort((a, b) => a[0].localeCompare(b[0]));
}
