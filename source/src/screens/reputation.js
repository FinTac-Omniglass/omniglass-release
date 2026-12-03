// Reputation › Career screenshot -> the player's rank on that ladder (and their standing with the faction).
// Input: panel OCR lines [{t, x, y, w, h, g}], where g is how green the bar above the text is (0..1, from the app's reader).
// Rule (checked with the player): ranks you have reached show a full green bar; your rank is the last of those.
// Only names that exist on the matching ladder in the game data are used; anything else gives nothing.

const norm = (s) => String(s || '').toLowerCase().replace(/[“”"'‘’]/g, '').replace(/[^a-z0-9.]+/g, ' ').trim();
const REACHED = 0.35;

export function isReputation(lines) {
  return Array.isArray(lines) && lines.some((l) => /^(DOSSIER|CAREER)$/i.test(String(l.t).trim()));
}

/** ladders: the app's parsed ladders [{id, faction, scope, standings:[{name}]}]. Returns { faction, career, rank, standing, set:[{id, rank}] } or null. */
export function readReputation(lines, ladders) {
  if (!isReputation(lines) || !Array.isArray(ladders)) return null;
  const L = lines.filter((l) => l && typeof l.t === 'string' && Number.isFinite(l.y)).sort((a, b) => a.y - b.y || a.x - b.x);
  const byFaction = new Map();
  for (const l of ladders) { const k = norm(l.faction); if (!byFaction.has(k)) byFaction.set(k, []); byFaction.get(k).push(l); }
  // The faction name is the first line near the top of the panel that names a faction in the game data.
  const fLine = L.find((l) => l.y < 0.3 && byFaction.has(norm(l.t)));
  if (!fLine) return null;
  const fl = byFaction.get(norm(fLine.t));
  const faction = fl[0].faction;
  const set = [];
  // Standing with the faction: the line just under its name ("NEUTRAL").
  const standingLadder = fl.find((l) => /^standing$/i.test(l.scope));
  const stLine = L.find((l) => l.y > fLine.y && l.y < fLine.y + 0.07 && l !== fLine);
  const standing = standingLadder && stLine ? standingLadder.standings.find((s) => norm(s.name) === norm(stLine.t)) : null;
  if (standing) set.push({ id: standingLadder.id, rank: standing.name, scope: standingLadder.scope });
  // Career: a line below that names one of this faction's ladders ("HAULING").
  const careerLine = L.find((l) => l.y > fLine.y + 0.03 && fl.some((x) => !/^(standing|affinity)$/i.test(x.scope) && norm(x.scope) === norm(l.t)));
  let career = '', rank = '';
  if (careerLine) {
    const ladder = fl.find((x) => norm(x.scope) === norm(careerLine.t));
    career = ladder.scope;
    const tiles = L.filter((l) => l.y > careerLine.y).map((l) => ({ l, i: ladder.standings.findIndex((s) => norm(s.name) === norm(l.t)) })).filter((x) => x.i >= 0);
    const reached = tiles.filter((x) => Number(x.l.g) >= REACHED).sort((a, b) => b.i - a.i)[0];
    if (reached && tiles.length >= 3) { rank = ladder.standings[reached.i].name; set.push({ id: ladder.id, rank, scope: ladder.scope }); }
  }
  return set.length ? { faction, career, rank, standing: standing ? standing.name : '', set } : null;
}
