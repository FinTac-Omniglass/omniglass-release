// Screenshot reader results -> app events. Each screenshot gives at most one event per screen kind, with a fixed id seed
// (its file name), so reading the same screenshot again adds nothing new.
import { readContract } from './contract.js';
import { readReputation } from './reputation.js';

export function screenEvents(found) {
  const out = [];
  for (const s of Array.isArray(found) ? found : []) {
    if (!s || !Array.isArray(s.lines) || !Number.isFinite(s.at)) continue;
    const c = readContract(s.lines);
    if (c) out.push({ type: 'contract_seen', ts: new Date(s.at).toISOString(), shot: String(s.name || '').slice(0, 80), ...c });
  }
  return out;
}

/** One line for a cargo leg: "18 SCU Tungsten · HDPC-Farnesway → Everus Harbor above Hurston". */
export function cargoText(c) {
  return `${c.scu} SCU ${c.item}${c.from || c.to ? ' · ' + (c.from || '?') + ' → ' + (c.to || '?') : ''}`;
}

/** Ranks read from Reputation screenshots: [{ id, rank, at, faction, career }] for the Reputation tab (newest wins there). */
export function screenRanks(found, ladders) {
  const out = [];
  for (const s of Array.isArray(found) ? found : []) {
    if (!s || !Array.isArray(s.lines) || !Number.isFinite(s.at)) continue;
    const r = readReputation(s.lines, ladders);
    if (r) for (const x of r.set) out.push({ id: x.id, rank: x.rank, at: s.at, faction: r.faction, career: /^standing$/i.test(x.scope) ? 'standing' : x.scope });
  }
  return out;
}
