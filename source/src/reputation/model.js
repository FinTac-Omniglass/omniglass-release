// Reputation ladders: which contract ranks you can take, given the rank you say you have on each ladder.
// Game.log carries no reputation values, so the player picks a rank per ladder (later a screen reader can fill it in).
// Pure functions, no page access.

const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

/** Read the extractor's factions.json. Throws a plain message when the file is not what we expect. */
export function parseLadders(text) {
  let j;
  try { j = JSON.parse(text); } catch { throw new Error('That file is not valid JSON.'); }
  if (!j || !Array.isArray(j.ladders)) throw new Error('The reputation data has no ladders. Press Refresh game data to download it again.');
  const ladders = [];
  for (const l of j.ladders) {
    if (!l || typeof l.id !== 'string' || !Array.isArray(l.standings)) continue;
    // Affinity ladders (personal standing with a single contact) are left out: no blueprint contract asks for them.
    if (/^affinity$/i.test(String(l.scope || '').trim())) continue;
    const standings = l.standings.filter((s) => s && typeof s.name === 'string').map((s) => ({ name: str(s.name, 60), min: Number.isFinite(s.min) ? s.min : 0, gated: !!s.gated }))
      .sort((a, b) => a.min - b.min);
    ladders.push({ id: str(l.id, 120), faction: str(l.faction, 80), scope: str(l.scope, 80), ceiling: Number.isFinite(l.ceiling) ? l.ceiling : null, standings, used: (Array.isArray(l.used) ? l.used : []).filter((x) => typeof x === 'string').map((x) => str(x, 60)) });
  }
  return { build: str(j.build, 30), ladders };
}

/** One pip per rank, filled up to and including the chosen one (none filled when no rank is set). */
export function pipsFor(ladder, current) {
  const at = ladder.standings.findIndex((s) => s.name === current);
  return ladder.standings.map((s, i) => ({ name: s.name, on: at >= 0 && i <= at }));
}
/** Only the ladders some blueprint contract asks a rank on. */
export const withUnlocks = (ladders) => ladders.filter((l) => l.used.length > 0);

const minOf = (ladder, name) => ladder.standings.find((s) => s.name === name)?.min ?? null;

/** What the chosen rank allows. `current` is a rank name or '' (not set). */
export function status(ladder, current) {
  const have = current ? minOf(ladder, current) : null;
  const rows = ladder.used.map((name) => {
    const need = minOf(ladder, name);
    return { name, need, ok: have != null && need != null && have >= need };
  }).sort((a, b) => (a.need ?? 0) - (b.need ?? 0));
  const next = have == null ? null : ladder.standings.find((s) => s.min > have) || null;
  return { current: have == null ? '' : current, rows, next, set: have != null };
}

/** Keep only choices that still match a ladder and one of its ranks (after a re-extract the names can change). */
export function cleanChoices(choices, ladders) {
  const out = {};
  const by = new Map(ladders.map((l) => [l.id, l]));
  for (const [id, name] of Object.entries(choices && typeof choices === 'object' ? choices : {})) {
    const l = by.get(id);
    if (l && typeof name === 'string' && l.standings.some((s) => s.name === name)) out[id] = name;
  }
  return out;
}

/**
 * Ladders grouped one card per faction. filter: 'all' | 'unlocks' (a blueprint contract asks a rank) | 'ranked' (you set a rank).
 * Factions with blueprint unlocks come first, then by name. q matches the faction or a ladder name.
 */
export function factionCards(ladders, { q = '', filter = 'all', choices = {} } = {}) {
  const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
  const by = new Map();
  for (const l of ladders || []) { const k = l.faction || l.scope; if (!by.has(k)) by.set(k, []); by.get(k).push(l); }
  const out = [];
  for (const [faction, ls] of by) {
    const unlocks = ls.some((l) => l.used.length > 0), ranked = ls.some((l) => !!choices[l.id]);
    const hay = (faction + ' ' + ls.map((l) => l.scope).join(' ')).toLowerCase();
    if (words.length && !words.every((w) => hay.includes(w))) continue;
    if (filter === 'unlocks' && !unlocks) continue;
    if (filter === 'ranked' && !ranked) continue;
    // Hauling first (set most often), then standing / hostility, then career ladders with unlocks, then the rest.
    const order = (l) => (/^hauling$/i.test(l.scope) ? -1 : /standing|hostil/i.test(l.scope) ? 0 : l.used.length ? 1 : 2);
    out.push({ faction, unlocks, ranked, ladders: [...ls].sort((a, b) => order(a) - order(b) || a.scope.localeCompare(b.scope)) });
  }
  return out.sort((a, b) => Number(b.unlocks) - Number(a.unlocks) || a.faction.localeCompare(b.faction));
}
