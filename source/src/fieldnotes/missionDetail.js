// Mission detail: extra lines at the end of a contract's description, built from facts in the blueprint data, in sections:
// the potential blueprints (with your owned status and the odds of each), then the mission details (type, rank needed, reputation paid,
// and who you meet: hostiles, friendlies and objectives with counts, a method adapted from Smart Citizen by Osiris DevWorks, Apache 2.0).
// "{}" stands for the game's own description (the app wraps it when it writes the file). The game stores line breaks as the two
// characters \n inside its text, so the lines are joined with those. Only facts the data really has are shown; nothing is guessed.
import { LABELS } from './labels.js';
import { TAG_LABEL, TAGS, norm } from '../blueprints/model.js';
import { tint, sampleLine } from './colors.js';
import { label } from './block.js';
import { mixedKeys, contractBlueprints } from './blueprintMarks.js';

const clip = (s, n) => String(s || '').replace(/[\r\n\0]/g, ' ').slice(0, n);
export const MAX_LIST = 40;
const TYPE_NAME = { illegal: 'Illegal', chain: 'Chain', once: 'Once only' };

/** Map of contract description key -> { bps: Map(key -> { name, p }), flags:Set, need:[{l,r}], rep, rl } from the blueprint data's `dk` keys. */
export function contractDetails(items) {
  const by = new Map();
  for (const it of items || []) for (const m of it.m || []) for (const k of m.dk || []) {
    if (!by.has(k)) by.set(k, { bps: new Map(), flags: new Set(), need: m.need || [], rep: null, rl: [] });
    const e = by.get(k), key = it.key ?? norm(it.n), cur = e.bps.get(key);
    if (!cur || (m.p || 0) > cur.p) e.bps.set(key, { name: clip(it.n, 80), p: m.p || 0 });
    for (const f of m.f || []) e.flags.add(f);
    if (!e.need.length && (m.need || []).length) e.need = m.need;
    if (e.rep === null && Number.isFinite(m.rp)) e.rep = m.rp;
    if (!e.rl.length && (m.rl || []).length) e.rl = m.rl;
  }
  return by;
}

const pct = (p) => (p <= 0 ? '' : p < 0.01 ? ' · <1% chance' : ` · ${Math.round(p * 100)}% chance`);

const BUCKETS = [['h', 'Hostiles'], ['f', 'Friendlies'], ['o', 'Objectives']];
/** "Hostiles: CQC x2, Soldiers x6" lines for one description's roster (labels in A to Z order). */
export function rosterLines(c, r) {
  const out = [];
  for (const [b, head] of BUCKETS) {
    const items = Object.entries(r?.[b] || {}).filter(([, n]) => Number.isInteger(n) && n > 0).sort((x, y) => x[0].localeCompare(y[0]));
    if (items.length) out.push(`${label(c, head)} ` + items.map(([l, n]) => `${clip(l, 40)} x${n}`).join(', '));
  }
  return out;
}

/** ctx: { items, ladders, owned: Map, spawns: { descKey: roster }, options: { reputation, colors, samples } }. Returns [key, value] pairs.
 * Every description with blueprints or a known roster gets a block; a description the game shares with contracts that pay no blueprint
 * gets only its roster (the blueprint list and rank would not hold for every contract that uses it). */
export function missionDetail(ctx) {
  const ladders = Array.isArray(ctx?.ladders) ? ctx.ladders : [];
  const owned = ctx?.owned instanceof Map ? ctx.owned : new Map();
  const c = ctx?.options?.colors === true;
  const spawns = ctx?.spawns && typeof ctx.spawns === 'object' ? ctx.spawns : {};
  const byRank = ctx?.options?.reputation && ctx?.rankDetail && typeof ctx.rankDetail === 'object' ? ctx.rankDetail : {};
  const details = contractDetails(ctx?.items), mixed = mixedKeys(ctx?.items, 'dx');
  const keys = new Set([...[...details.keys()].filter((k) => !mixed.has(k)), ...Object.keys(spawns), ...Object.keys(byRank)]);
  // A few contracts use their title as their description too; the block must not land in the title.
  for (const k of [...contractBlueprints(ctx?.items).keys(), ...Object.keys(ctx?.titleRep || {})]) keys.delete(k);
  const out = [];
  for (const key of keys) {
    const e = mixed.has(key) ? null : details.get(key) || null;
    const lines = [tint(c, 'gold', `--- ${LABELS.module} ---`)];
    if (e) {
      const list = [...e.bps.entries()].sort((a, b) => b[1].p - a[1].p || a[1].name.localeCompare(b[1].name));
      const fresh = list.filter(([k]) => !owned.has(k)).length;
      lines.push(`${label(c, 'Potential blueprints')} ${list.length} (${tint(c, 'gold', fresh + ' new')}, ${tint(c, 'owned', (list.length - fresh) + ' owned')})`);
      for (const [k, b] of list.slice(0, MAX_LIST)) lines.push(`- ${b.name} (${owned.has(k) ? tint(c, 'owned', 'owned') : tint(c, 'gold', 'new')})${pct(b.p)}`);
      if (list.length > MAX_LIST) lines.push(`...and ${list.length - MAX_LIST} more`);
    }
    const info = [];
    if (e) {
      const types = TAGS.filter((t) => e.flags.has(t)).map((t) => TYPE_NAME[t] || TAG_LABEL[t]);
      if (types.length) info.push(`${label(c, 'Mission type')} ${types.join(', ')}`);
      if (e.need.length) info.push(`${label(c, 'Needs')} ` + e.need.map((n) => { const l = ladders.find((x) => x.id === n.l); return clip(n.r, 40) + (l ? ` (${clip(l.faction, 40)}, ${clip(l.scope, 40)})` : ''); }).join(' + '));
      if (ctx?.options?.reputation) {
        if (e.rl.length) info.push(`${label(c, 'Reputation')} ` + e.rl.map(([a, b, s]) => (b ? `+${a} to +${b}` : `+${a}`) + (s ? ` ${clip(s, 40)}` : '')).join(', '));
        else if (e.rep !== null) info.push(`${label(c, 'Reputation')} +${e.rep}`);
      }
    }
    if (typeof byRank[key] === 'string' && byRank[key]) info.push(`${label(c, 'Reputation by rank')} ${clip(byRank[key], 300)}`);
    info.push(...rosterLines(c, spawns[key]));
    if (!e && !info.length) continue;
    if (info.length) lines.push(...(e ? [''] : []), tint(c, 'gold', 'Mission details'), ...info);
    if (ctx?.options?.samples) lines.push('', sampleLine());
    out.push([key, '{}\\n\\n' + lines.join('\\n')]);
  }
  return out.sort((a, b) => a[0].localeCompare(b[0]));
}
