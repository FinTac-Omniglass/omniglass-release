// Contract details from a mobiGlas Contracts screenshot. Input: the panel's OCR lines [{t, x, y, w, h}] (fractions of the
// 16:9 box, from the app's reader). Output: { title, reward, by, state, objectives, cargo } or null when the screen is not a
// contract with its details open. Only the contract's own text is used; nothing else from the screen is kept.

import { untagName } from '../fieldnotes/untag.js';

// Any run of symbols before the first capital (◇, ◆, ~, •, ©...: OCR reads the diamond bullets differently each time), or a lone o/0/O.
const BULLET = /^(?:[^A-Za-z0-9]+|[o0O]\s+)(?=[A-Z])/;
const START = /^(Deliver|Collect|Pick up|Pickup|Drop off|Dropoff|Go to|Travel to|Kill|Eliminate|Destroy|Defeat|Retrieve|Recover|Defend|Escort|Repair|Investigate|Locate|Find|Search|Salvage|Mine|Clear|Protect|Board|Return|Hack|Steal|Disable|Scan|Survive|Wait|Talk|Meet|Optional)\b/i;
const BUTTON = /^(ACCEPT\s+OFFER|ABANDON|WITHDRAW|SHARE|TRACK|COMPLETE|CLAIM|DECLINE)\b/i;
const near = (a, b, d = 0.014) => Math.abs(a.y - b.y) <= d;

export function money(s) {
  const m = /(\d{1,3}(?:[,.  ]\d{3})+|\d+)/.exec(String(s || '').replace(/[oO](?=\d)|(?<=\d)[oO]/g, '0'));
  if (!m) return null;
  const n = Number(m[1].replace(/[,.  ]/g, ''));
  return Number.isInteger(n) && n > 0 && n < 1e10 ? n : null;
}
export function cleanTitle(s) {
  // The rank-range tag ("[50-2000 REP]") is dropped, also when OCR reads its bracket as { or ( or splits it over two lines.
  return String(s || '').replace(/\s*\[[^\]]*(\]\*?|$)/g, '').replace(/\s*[{(|]\s*\d[\d\s,.-]*(REP\b.*)?$/i, '').replace(/[|]+/g, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, 160);
}
function line(lines, re) { return lines.find((l) => re.test(l.t.trim())); }

export function isContracts(lines) {
  const txt = lines.map((l) => l.t).join(' ');
  return /\bBEACONS\b/i.test(txt) && /\bHISTORY\b/i.test(txt);
}

/** Objective lines: each starts with a bullet or a verb; anything else continues the one before. */
export function objectivesFrom(lines, head) {
  const right = lines.filter((l) => l.y > head.y + 0.01 && l.x >= head.x - 0.02 && l.y < 0.8).sort((a, b) => a.y - b.y || a.x - b.x);
  const out = [];
  let lastY = head.y;
  for (const l of right) {
    if (BUTTON.test(l.t.trim()) || l.y - lastY > 0.08) break; // buttons and anything far below are not objectives
    lastY = l.y;
    let t = l.t.trim();
    const bullet = BULLET.test(t);
    t = t.replace(BULLET, '').trim();
    if (!t) continue;
    if (bullet || START.test(t) || !out.length) out.push(t);
    else out[out.length - 1] += ' ' + t;
  }
  return out.map((o) => o.replace(/\s+/g, ' ').trim()).filter((o) => o.length >= 6).slice(0, 8).map((o) => o.slice(0, 200));
}

/** Split n into k whole parts that sum to n, larger parts first: 497 over 3 -> 166, 166, 165. */
export function splitEven(n, k) {
  const base = Math.floor(n / k), extra = n - base * k;
  return Array.from({ length: k }, (_, i) => base + (i < extra ? 1 : 0));
}

/**
 * Cargo from objectives: "Deliver 0/18 SCU of Tungsten to Everus Harbor above Hurston." + "Collect Tungsten from X."
 * One delivery with several "Collect" lines of the same cargo (the Senior Large Haul has three) becomes one leg per pickup.
 * The screen gives one total, not a share per pickup, so the total (and the delivered part) is split evenly in whole SCU
 * and each leg is marked split: true (an estimate). Several deliveries of the same cargo pair with the pickups in order.
 */
export function cargoFrom(objectives) {
  const drops = [];
  for (const o of objectives) {
    const d = /^Deliver\s+(\d+)\s*\/\s*(\d+)\s*SCU\s+of\s+(.+?)\s+to\s+(.+?)\.?$/i.exec(o);
    if (d) drops.push({ item: untagName(d[3]).trim(), done: Number(d[1]), scu: Number(d[2]), to: d[4].trim() });
  }
  const picks = [];
  for (const o of objectives) {
    const c = /^(?:Collect|Pick up|Pickup)\s+(.+?)\s+from\s+(.+?)\.?$/i.exec(o);
    if (c) picks.push({ item: untagName(c[1]).trim(), from: c[2].trim(), used: false });
  }
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
  const out = [];
  for (const d of drops) {
    const mine = picks.filter((p) => !p.used && same(p.item, d.item));
    const rivals = drops.filter((x) => x !== d && same(x.item, d.item)).length;
    if (mine.length > 1 && rivals === 0) { // one delivery, several pickups of it
      mine.forEach((p) => { p.used = true; });
      const scu = splitEven(d.scu, mine.length), done = splitEven(Math.min(d.done, d.scu), mine.length);
      mine.forEach((p, i) => out.push({ item: d.item, done: done[i], scu: scu[i], to: d.to, from: p.from, split: true }));
      continue;
    }
    const p = mine[0];
    if (p) p.used = true;
    out.push({ ...d, ...(p ? { from: p.from } : {}) });
  }
  // A pickup whose cargo name was misread still goes to the first delivery that has none.
  for (const p of picks) {
    if (p.used) continue;
    const it = out.find((x) => !x.from);
    if (it) { it.from = p.from; p.used = true; }
  }
  return out.filter((c) => c.scu > 0 && c.scu <= 100000 && c.done <= c.scu).slice(0, 12);
}

export function readContract(lines) {
  if (!Array.isArray(lines) || !isContracts(lines)) return null;
  const L = lines.filter((l) => l && typeof l.t === 'string' && Number.isFinite(l.x) && Number.isFinite(l.y));
  const reward = line(L, /^Reward$/i);
  if (!reward) return null; // the list is shown but no contract is open
  const value = L.filter((l) => near(l, reward) && l.x > reward.x + 0.08).sort((a, b) => b.x - a.x)[0];
  const byLabel = line(L, /^Contracted\s*By$/i);
  const by = byLabel ? L.filter((l) => near(l, byLabel) && l.x > byLabel.x + 0.08).sort((a, b) => b.x - a.x)[0] : null;
  const details = line(L, /^DETAILS$/i);
  const titleLines = L.filter((l) => l.x < reward.x - 0.05 && l.y >= reward.y - 0.02 && l.y < (details ? details.y - 0.01 : reward.y + 0.08) && l.t.trim().length > 1)
    .sort((a, b) => a.y - b.y);
  const title = cleanTitle(titleLines.map((l) => l.t).join(' '));
  if (!title) return null;
  const head = line(L, /^PRIMARY\s+OBJECTIVES$/i);
  const objectives = head ? objectivesFrom(L, head) : [];
  const state = L.some((l) => /^ACCEPT\s+OFFER$/i.test(l.t.trim())) ? 'offer' : 'accepted';
  return {
    title,
    reward: value ? money(value.t) : null,
    by: by ? by.t.replace(/\s+/g, ' ').trim().slice(0, 80) : '',
    state,
    objectives,
    cargo: cargoFrom(objectives),
  };
}
