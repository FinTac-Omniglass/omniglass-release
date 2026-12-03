// Readable names for what the log shows as codes. Pure functions.
// Ship classes look like "AEGS_Avenger_Stalker_PU_AI_CRIM": maker code, model words, then "PU"/"AI" markers and a faction code for computer-flown ships.
const MAKER = { AEGS: 'Aegis', ANVL: 'Anvil', ARGO: 'Argo', BANU: 'Banu', CNOU: 'Consolidated Outland', CRUS: 'Crusader', DRAK: 'Drake', ESPR: 'Esperia', KRIG: 'Kruger', MISC: 'MISC', MRAI: 'Mirai', ORIG: 'Origin', RSI: 'RSI' };
const TAG = { CRIM: 'Criminal', BH: 'Bounty hunter', Super: 'Elite' };

/** { text, npc, raw } for a ship class. A class with no known maker code keeps its first word as written. */
export function humanizeShip(cls) {
  const raw = String(cls ?? '');
  const parts = raw.split('_').filter(Boolean);
  if (!parts.length) return { text: raw, npc: false, raw };
  const cut = parts.findIndex((p, i) => i > 0 && (p === 'PU' || p === 'AI'));
  const model = cut === -1 ? parts : parts.slice(0, cut), extra = cut === -1 ? [] : parts.slice(cut);
  const npc = extra.includes('AI');
  const name = [MAKER[model[0]] || model[0], ...model.slice(1)].join(' ');
  const tags = extra.filter((p) => p !== 'PU' && p !== 'AI').map((p) => TAG[p] || p);
  return { text: npc ? `${name} [${[...tags, 'NPC'].join(' ')}]` : name, npc, raw };
}
