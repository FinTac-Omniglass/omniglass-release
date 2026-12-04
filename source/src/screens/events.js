// Screenshot reader results -> app events. Each screenshot gives at most one event per screen kind, with a fixed id seed
// (its file name), so reading the same screenshot again adds nothing new.
import { readContract } from './contract.js';
import { readContractList } from './contractlist.js';
// The reader returns the right-hand panel and the contract list together; the list sits left of this line in the 16:9 box.
const LIST_X = 0.33;
const same = (a, b) => String(a).toLowerCase().replace(/[^a-z0-9]+/g, '') === String(b).toLowerCase().replace(/[^a-z0-9]+/g, '');
import { readReputation } from './reputation.js';

export function screenEvents(found) {
  const out = [];
  for (const s of Array.isArray(found) ? found : []) {
    if (!s || !Array.isArray(s.lines) || !Number.isFinite(s.at)) continue;
    const panel = s.lines.filter((l) => l && !(l.x < LIST_X)), listLines = s.lines.filter((l) => l && l.x < LIST_X);
    const ts = new Date(s.at).toISOString(), shot = String(s.name || '').slice(0, 80);
    const c = readContract(panel);
    if (c) out.push({ type: 'contract_seen', ts, shot, ...c });
    // Every row of the list beside it (Offers or Accepted, whichever tab the open contract says), with the list's rounded reward.
    // The open contract is already there with its exact reward, so its own row is left out.
    if (!c && !panel.some((l) => /\bBEACONS\b/i.test(l.t || ''))) continue; // not the Contracts screen
    const state = c ? c.state : panel.some((l) => /^ACCEPT\s+OFFER$/i.test(String(l.t).trim())) ? 'offer' : panel.some((l) => /^ABANDON$/i.test(String(l.t).trim())) ? 'accepted' : '';
    let skipped = !c;
    readContractList(listLines).forEach((r, i) => {
      if (!skipped && c && same(r.title, c.title) && Number.isInteger(c.reward) && Math.abs(c.reward - r.reward) < 1000) { skipped = true; return; }
      out.push({ type: 'contract_seen', ts, shot, row: i, listed: true, title: r.title, reward: r.reward, approx: r.approx, rep: r.rep, by: r.by, left: r.left, state, objectives: [], cargo: [] });
    });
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
