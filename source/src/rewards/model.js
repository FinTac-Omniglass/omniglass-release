// Contract payouts: what a completed contract paid. The game log says when a contract ends but not what it paid, so this uses
// (1) the value you set on omniglass.org (Economy ledger › Contract rewards), else (2) the game-data reward from the mission
// database (Star Citizen Wiki), marked as an estimate. Same matching as the website (public/logbridge.js). Plain logic, no DOM.
import { untagTitle } from '../fieldnotes/untag.js';
const plain = (t) => untagTitle(t).replace(/<EM\d>[\s\S]*?<\/EM\d>/g, ' ').replace(/<[^>]*>/g, ' ').replace(/\s*:\s*$/, '').replace(/\s+/g, ' ').trim();

/** Contract title without tags and with the target's name replaced, so every "Verified Bounty: <name> | ..." shares one value. */
export function rewardTitle(title) {
  let t = plain(title);
  const m = /^([^:|]{3,60}):\s+([^|:]{2,60}?)(\s*\|.*)?$/.exec(t);
  if (m && /^["“A-Z]/.test(m[2]) && m[2].split(' ').length <= 5) t = m[1] + ': …' + (m[3] || '');
  return t;
}
export const rewardKey = (title) => rewardTitle(title).toLowerCase();

/** Mission rows [title, aUEC] as match patterns: "[TargetName]" and "{location}" become wildcards; the text before the first is a prefix. */
export function missionPatterns(rows) {
  const out = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!Array.isArray(r) || typeof r[0] !== 'string' || !(typeof r[1] === 'number' && r[1] > 0 && r[1] <= 1e9)) continue;
    const parts = plain(r[0]).split(/\[[^\]]*\]|\{[^}]*\}/);
    let re; try { re = new RegExp('^' + parts.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+?') + '$', 'i'); } catch { continue; }
    out.push({ re, prefix: parts.length > 1 ? parts[0].replace(/[\s:|-]+$/, '').toLowerCase() : '', pay: Math.round(r[1]) });
  }
  return out;
}
/** Game-data reward for a title: exact pattern first, then the same mission family by prefix. -> { lo, hi, mid, n } or null. */
export function estimate(raw, pats) {
  const t = plain(raw); if (!t || !pats?.length) return null;
  let hit = pats.filter((p) => p.re.test(t));
  if (!hit.length) { const lt = t.toLowerCase(); hit = pats.filter((p) => p.prefix && p.prefix.length >= 6 && lt.startsWith(p.prefix)); }
  if (!hit.length) return null;
  const v = hit.map((p) => p.pay).sort((a, b) => a - b);
  return { lo: v[0], hi: v[v.length - 1], mid: v[Math.floor(v.length / 2)], n: v.length };
}

/** The server's answer {set, missions, updated} -> a pay book. Bad parts are dropped. */
export function payBook(text) {
  let j = null; try { j = typeof text === 'string' ? JSON.parse(text) : text; } catch { j = null; }
  const set = {};
  if (j && j.set && typeof j.set === 'object' && !Array.isArray(j.set)) for (const k of Object.keys(j.set).slice(0, 500)) { const v = j.set[k]; if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e9 && k.length <= 200) { const c = untagTitle(k).trim(); if (c && (c === k || !(c in set) && !(c in j.set))) set[c] = Math.round(v); } } // values saved under a tagged title move to the plain one
  const missions = Array.isArray(j?.missions) ? j.missions.slice(0, 5000) : [];
  return { set, pats: missionPatterns(missions), count: missions.length, version: typeof j?.version === 'string' ? j.version.slice(0, 60) : '', at: Date.now() };
}
/** What a completed contract paid: { auec, kind: 'set' | 'data' } or null. */
export function payout(title, book) {
  if (!title || !book) return null;
  const v = book.set?.[rewardKey(title)];
  if (typeof v === 'number') return { auec: v, kind: 'set' };
  const e = estimate(title, book.pats);
  return e ? { auec: e.mid, kind: 'data', lo: e.lo, hi: e.hi } : null;
}
/** Money in a run of events: paid = "Awarded" lines (exact), contracts = completed contracts priced by payout(). */
export function earnings(events, book) {
  const out = { paid: 0, contracts: 0, priced: 0, unpriced: 0, est: false };
  for (const e of events || []) {
    if (e?.type === 'awarded' && typeof e.auec === 'number' && e.auec > 0) out.paid += e.auec;
    else if (e?.type === 'mission_end' && e.completion === 'Complete') { const p = payout(e.title, book); if (p) { out.contracts += p.auec; out.priced++; if (p.kind === 'data') out.est = true; } else out.unpriced++; }
  }
  return out;
}
