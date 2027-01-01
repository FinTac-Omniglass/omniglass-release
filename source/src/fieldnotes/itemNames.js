// Item names: a short tag in front of ship components ("[Mil S1 D] Tundra": class, size, grade), missiles ("[EM] ...": what they track)
// and goods that are illegal somewhere ("[!] ..."), with a line in those goods' description that says where. The tags come from the
// extractor (tools/extract/names.js, in weapons.json). Plain text, no colour: item names are drawn on many screens.
import { statBlock } from './block.js';

const keyOk = (k) => /^[A-Za-z0-9_.,-]{1,200}$/.test(k);
const TAG = /^(?:(?:Mil|Civ|Ind|Stl|Cmp) S\d [A-D]|EM|IR|CS)$/;
export const ILLEGAL = '!';

/** Read the names and illegal goods out of weapons.json text. Junk gives empty lists. */
export function parseNames(text) {
  let j; try { j = JSON.parse(text); } catch { j = null; }
  const names = {}, illegal = {}, obj = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.entries(o).slice(0, 5000) : []);
  for (const [k, t] of obj(j?.names)) if (keyOk(k) && typeof t === 'string' && TAG.test(t)) names[k] = t;
  for (const [k, g] of obj(j?.illegal)) {
    const w = (Array.isArray(g?.w) ? g.w : []).filter((x) => typeof x === 'string' && /^[A-Za-z0-9 .'-]{1,40}$/.test(x)).slice(0, 12);
    if (keyOk(k) && w.length) illegal[k] = { d: typeof g.d === 'string' && keyOk(g.d) ? g.d : '', w };
  }
  return { names, illegal };
}

/** ctx: { names: parseNames() result, options: { colors } }. Returns [key, value] pairs. */
export function itemNames(ctx) {
  const c = ctx?.options?.colors === true, out = [];
  for (const [k, t] of Object.entries(ctx?.names?.names || {})) out.push([k, `[${t}] {}`]);
  for (const [k, g] of Object.entries(ctx?.names?.illegal || {})) {
    out.push([k, `[${ILLEGAL}] {}`]);
    if (g.d) out.push([g.d, statBlock(c, [[['Illegal in', g.w.join(', ')]]])]);
  }
  return out.sort((a, b) => a[0].localeCompare(b[0]));
}
