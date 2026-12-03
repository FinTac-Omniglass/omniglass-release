// Ship & gear stats, second part: one line of numbers at the end of each ship shield generator, cooler, power plant and quantum drive
// description. The numbers come from the game's own item records via the extractor (the "components" list in weapons.json), so they are
// the game's base values at this build, before ship tuning, wear or power settings. "{}" stands for the game's own description.
import { statBlock } from './block.js';

const num = (v, max) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : 0);
const keyOk = (k) => typeof k === 'string' && /^[A-Za-z0-9_.,-]{1,200}$/.test(k);
const KINDS = ['shield', 'cooler', 'power', 'qdrive'];
const fmt = (n) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n);

/** Read the components list out of weapons.json text. Junk gives an empty list. */
export function parseComponents(text) {
  let j; try { j = JSON.parse(text); } catch { return { build: '', items: [] }; }
  const items = [];
  for (const i of Array.isArray(j?.components) ? j.components : []) {
    if (!i || !KINDS.includes(i.t) || !keyOk(i.desc)) continue;
    const row = { t: i.t, desc: i.desc };
    if (i.t === 'shield') { row.hp = num(i.hp, 1e7); row.regen = num(i.regen, 1e7); row.delay = num(i.delay, 1000); row.downed = num(i.downed, 1000); row.power = num(i.power, 1000); if (!row.hp) continue; }
    else if (i.t === 'cooler') { row.cooling = num(i.cooling, 1e6); row.power = num(i.power, 1000); if (!row.cooling) continue; }
    else if (i.t === 'power') { row.out = num(i.out, 1e5); if (!row.out) continue; }
    else { row.speed = num(i.speed, 1e10); row.spool = num(i.spool, 1000); row.cooldown = num(i.cooldown, 1000); if (!row.speed) continue; }
    items.push(row);
  }
  return { build: typeof j?.build === 'string' ? j.build.slice(0, 30) : '', items };
}

const rowsOf = (c) => {
  if (c.t === 'shield') return [[['Max HP', fmt(c.hp)], ['Regen', c.regen ? `${fmt(c.regen)} HP/s` : '']], [['Regen delay', c.delay ? `${fmt(c.delay)} s` : ''], ['Downed delay', c.downed ? `${fmt(c.downed)} s` : '']], [['Power draw', c.power ? fmt(c.power) : '']]];
  if (c.t === 'cooler') return [[['Cooling', fmt(c.cooling)], ['Power draw', c.power ? fmt(c.power) : '']]];
  if (c.t === 'power') return [[['Power output', fmt(c.out)]]];
  return [[['Speed', `${fmt(Math.round(c.speed / 1e5) / 10)} Mm/s`], ['Spool', c.spool ? `${fmt(c.spool)} s` : ''], ['Cooldown', c.cooldown ? `${fmt(c.cooldown)} s` : '']]];
};

/** ctx: { components: parsed components, options: { colors } }. Returns [key, value] pairs. */
export function componentStats(ctx) {
  const c = ctx?.options?.colors === true;
  const out = [];
  for (const x of ctx?.components?.items || []) out.push([x.desc, statBlock(c, rowsOf(x))]);
  return out.sort((a, b) => a[0].localeCompare(b[0]));
}
