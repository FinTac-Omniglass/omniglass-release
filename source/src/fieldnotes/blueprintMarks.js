// Blueprint marks: tags after a contract's title in the game's own text, for contracts that can reward a blueprint, such as
// "[BP new] (2 of 5) [100-200 REP]". The REP tag is the reputation the contract pays (the Reputation switch). "{}" stands for the game's
// own title (the app wraps it when it writes the file), so the title text is never copied here.
import { LABELS } from './labels.js';
import { norm } from '../blueprints/model.js';
import { tint } from './colors.js';

/** Map of contract title key -> blueprint names that contract can reward, from the blueprint data's `tk` keys. */
export function contractBlueprints(items) {
  const by = new Map();
  for (const it of items || []) for (const m of it.m || []) for (const k of m.tk || []) { if (!by.has(k)) by.set(k, new Set()); by.get(k).add(it.key ?? norm(it.n)); }
  return by;
}

/** Map of contract title key -> [low, high] reputation over every contract that uses that title. Titles with no known payout are left out. */
export function contractRep(items) {
  const by = new Map();
  const add = (k, a, b) => { const lo = Math.min(a, b), hi = Math.max(a, b), cur = by.get(k); by.set(k, cur ? [Math.min(cur[0], lo), Math.max(cur[1], hi)] : [lo, hi]); };
  for (const it of items || []) for (const m of it.m || []) for (const k of m.tk || []) {
    const rl = Array.isArray(m.rl) ? m.rl : [];
    if (rl.length) { for (const [a, b] of rl) if (Number.isFinite(a) && a > 0) add(k, a, Number.isFinite(b) && b > 0 ? b : a); }
    else if (Number.isFinite(m.rp) && m.rp > 0) add(k, m.rp, m.rp);
  }
  return by;
}
/** Text keys that some contract uses WITHOUT paying a blueprint (field: 'tx' for titles, 'dx' for descriptions): those cannot be tagged. */
export function mixedKeys(items, field) { const s = new Set(); for (const it of items || []) for (const m of it.m || []) for (const k of m[field] || []) s.add(k); return s; }
export const repTag = ([lo, hi]) => (lo === hi ? `[${lo} REP]` : `[${lo}-${hi} REP]`);

/**
 * ctx: { items: parsed blueprint items, titleRep: { title key -> "50/300" }, options: { colors } }.
 * Titles carry only the reputation the contract pays, the way the game's own tags read: "[100 REP]", or "[50/300 REP]" when contracts that
 * share the title pay different amounts. Blueprint news (new / owned, the odds) lives in the description, not the title.
 * Data from before the extractor recorded every contract falls back to the blueprint contracts' own amounts. Returns [key, value] pairs.
 */
export function blueprintMarks(ctx) {
  const c = ctx?.options?.colors === true;
  const tr = ctx?.titleRep && typeof ctx.titleRep === 'object' ? ctx.titleRep : {};
  const text = new Map(Object.entries(tr).filter(([, v]) => typeof v === 'string' && v));
  if (!text.size) for (const [k, r] of contractRep(ctx?.items)) text.set(k, r[0] === r[1] ? `${r[0]}` : `${r[0]}/${r[1]}`);
  const out = new Map([...text].map(([k, v]) => [k, '{} ' + tint(c, 'gold', `[${v} REP]`)]));
  // titles built around the player's rank whose contractor pays something else than the rank word says: "[100 REP]", "[REP by rank in details]"
  const tn = ctx?.titleNotes && typeof ctx.titleNotes === 'object' ? ctx.titleNotes : {};
  for (const [k, v] of Object.entries(tn)) if (typeof v === 'string' && v) out.set(k, '{} ' + tint(c, 'gold', `[${v}]`));
  return [...out].sort((a, b) => a[0].localeCompare(b[0]));
}
