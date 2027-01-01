// Blueprint finder maths: read app-blueprints.json, search it, work out which blueprints you own (from the log's
// "Received Blueprint" events) and which contracts you can take at the reputation ranks you set. Pure functions.
import { untagName } from '../fieldnotes/untag.js';
import { status } from '../reputation/model.js';

export const TAGS = ['illegal', 'chain', 'once'];
export const TAG_LABEL = { illegal: 'Illegal', chain: 'Chain', once: 'Once only' };
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
// The item class the game gives a blueprint ("Char_Armor_Torso", "WeaponPersonal") as a short label for a chip.
const SLOT = { Char_Armor_Helmet: 'Helmet', Char_Armor_Torso: 'Torso', Char_Armor_Arms: 'Arms', Char_Armor_Legs: 'Legs', Char_Armor_Backpack: 'Backpack', Char_Armor_Undersuit: 'Undersuit',
  WeaponPersonal: 'FPS weapon', WeaponAttachment: 'Attachment', WeaponGun: 'Ship gun', WeaponMining: 'Mining', PowerPlant: 'Power plant', Cooler: 'Cooler', Shield: 'Shield', Radar: 'Radar', QuantumDrive: 'Quantum drive' };
export const slotLabel = (t) => SLOT[t] || String(t || '').replace(/^(Char_Armor_|Weapon)/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());
/** Drop chance (0-1) as a step from 0 to 10, for the bar next to a contract. A chance above zero always shows at least one step. */
export const chanceStep = (p) => (Number.isFinite(p) && p > 0 ? Math.max(1, Math.min(10, Math.round(p * 10))) : 0);

export const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');

const textKeys = (v) => (Array.isArray(v) ? v : []).filter((k) => typeof k === 'string' && /^[A-Za-z0-9_.,-]{1,200}$/.test(k)).slice(0, 12);

export function parseBlueprints(text) {
  let j;
  try { j = JSON.parse(text); } catch { throw new Error('That blueprint file is not valid JSON.'); }
  if (!j || !Array.isArray(j.items)) throw new Error('The blueprint data has no items. Press Refresh game data to download it again.');
  const items = [];
  for (const i of j.items) {
    if (!i || typeof i.n !== 'string' || !i.n) continue;
    const m = (Array.isArray(i.m) ? i.m : []).filter((x) => x && typeof x.t === 'string').map((x) => ({
      tk: textKeys(x.tk), dk: textKeys(x.dk), tx: textKeys(x.tx), dx: textKeys(x.dx), rp: Number.isFinite(x.rp) && x.rp >= 0 && x.rp <= 100000 ? x.rp : null,
      rl: (Array.isArray(x.rl) ? x.rl : []).filter((e) => Array.isArray(e) && Number.isFinite(e[0]) && e[0] >= 0 && e[0] <= 100000).slice(0, 4).map((e) => [e[0], Number.isFinite(e[1]) && e[1] > e[0] && e[1] <= 100000 ? e[1] : 0, str(e[2], 40)]),
      c: str(x.c, 60), f: (Array.isArray(x.f) ? x.f : []).filter((t) => TAGS.includes(t)), p: Number.isFinite(x.p) ? x.p : 0, t: str(x.t, 120), w: str(x.w, 80),
      need: (Array.isArray(x.need) ? x.need : []).filter((n) => n && typeof n.l === 'string' && typeof n.r === 'string').map((n) => ({ l: n.l, r: n.r })),
    }));
    items.push({ n: str(i.n, 100), key: norm(i.n), t: str(i.t, 30), g: str(i.g, 6), m });
  }
  // tr: reputation text per contract title key ("100", "50/300"), for every contract that pays reputation
  const tr = {};
  if (j.tr && typeof j.tr === 'object') for (const [k, v] of Object.entries(j.tr).slice(0, 5000)) if (/^[A-Za-z0-9_.,-]{1,200}$/.test(k) && typeof v === 'string' && (/^[0-9]{1,7}(\/[0-9]{1,7}){0,5}$/.test(v) || /^[0-9]{1,7}-[0-9]{1,7}$/.test(v))) tr[k] = v;
  // sp: who each contract description spawns, { descKey: { h|f|o: { label: count } } } (method from Smart Citizen, see tools/extract/spawns.js)
  const sp = {};
  if (j.sp && typeof j.sp === 'object') for (const [k, r] of Object.entries(j.sp).slice(0, 5000)) {
    if (!/^[A-Za-z0-9_.,-]{1,200}$/.test(k) || !r || typeof r !== 'object') continue;
    const o = {};
    for (const b of ['h', 'f', 'o']) for (const [l, n] of Object.entries(r[b] || {}).slice(0, 12)) if (/^[A-Za-z0-9 ]{1,40}$/.test(l) && Number.isInteger(n) && n > 0 && n < 1000) (o[b] ||= {})[l] = n;
    if (Object.keys(o).length) sp[k] = o;
  }
  // tn: a note for a title whose contracts pay something other than its rank word says ("100 REP", "REP by rank in details");
  // rd: the matching "Reputation by rank" line for those contracts' descriptions (see tools/extract/missions.js rankRep)
  const tn = {}, rd = {};
  const keyOk = (k) => /^[A-Za-z0-9_.,-]{1,200}$/.test(k);
  if (j.tn && typeof j.tn === 'object') for (const [k, v] of Object.entries(j.tn).slice(0, 2000)) if (keyOk(k) && typeof v === 'string' && /^[A-Za-z0-9 .,/-]{1,60}$/.test(v)) tn[k] = v;
  if (j.rd && typeof j.rd === 'object') for (const [k, v] of Object.entries(j.rd).slice(0, 2000)) if (keyOk(k) && typeof v === 'string' && /^[A-Za-z0-9 .,/()+\u00b7-]{1,300}$/.test(v)) rd[k] = v;
  return { build: str(j.build, 30), items, tr, sp, tn, rd };
}

/** Names the log says you received, as a set of normalised names. */
export const ownedNames = (events) => new Set(events.filter((e) => e && e.type === 'blueprint' && e.name).map((e) => norm(untagName(e.name))));

/**
 * 'open' (no rank needed, or every needed rank is met), 'locked' (a needed rank is not met),
 * 'unset' (a rank is needed on a ladder where you have not chosen yours yet).
 */
export function contractState(contract, ladders, choices) {
  if (!contract.need.length) return 'open';
  let unset = false;
  for (const n of contract.need) {
    const l = ladders.find((x) => x.id === n.l);
    const chosen = l ? choices[l.id] || '' : '';
    if (!l || !chosen) { unset = true; continue; }
    const row = status(l, chosen).rows.find((r) => r.name === n.r);
    const need = l.standings.find((s) => s.name === n.r)?.min;
    const have = l.standings.find((s) => s.name === chosen)?.min;
    if (!(row ? row.ok : need != null && have != null && have >= need)) return 'locked';
  }
  return unset ? 'unset' : 'open';
}

const ORDER = { open: 0, unset: 1, locked: 2 };

/** Search by name (every word must appear), optionally one type, only blueprints you do not own, or only the ones you own. Best-first. */
export function search(items, { q = '', type = '', grade = '', notOwned = false, onlyOwned = false, owned = new Set(), onlyContracts = false } = {}) {
  const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((i) => (!type || i.t === type) && (!grade || i.g === grade) && (!notOwned || !owned.has(i.key)) && (!onlyOwned || owned.has(i.key)) && (!onlyContracts || i.m.length)
    && words.every((w) => i.n.toLowerCase().includes(w)));
}

export const typesOf = (items) => [...new Set(items.map((i) => i.t).filter(Boolean))].sort();
export const gradesOf = (items) => [...new Set(items.map((i) => i.g).filter(Boolean))].sort();

/** The contracts of one blueprint with their state, open ones first, then by chance. */
export function contractsFor(item, ladders, choices) {
  return item.m.map((c) => ({ ...c, state: contractState(c, ladders, choices) }))
    .sort((a, b) => ORDER[a.state] - ORDER[b.state] || b.p - a.p || a.t.localeCompare(b.t));
}

/** One table row for a blueprint: its best contract's drop chance and a single status. cs = contractsFor(item, ...). */
export function rowSummary(cs, isOwned) {
  const open = cs.filter((c) => c.state === 'open'), pool = open.length ? open : cs;
  const top = pool.reduce((m, c) => Math.max(m, c.p || 0), 0);
  const state = isOwned ? 'owned' : !cs.length ? 'none' : open.length ? 'open' : cs.some((c) => c.state === 'unset') ? 'unset' : 'locked';
  return { top, state };
}
