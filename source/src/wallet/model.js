// Wallet check in the app: you type your in-game balance; it goes to your omniglass.org profile (the website's Wallet check).
// Spent since the last check = last balance + income the app knows about (Awarded lines, priced contracts) - balance now.
// The website adds the same check to its ledger, where your own logged income and spending count too. Plain logic, no DOM.
import { earnings } from '../rewards/model.js';

/** "1,234,567", "1.2m", "450k", "¤ 900000" -> whole aUEC, or null. */
export function parseAmount(s) {
  const m = /^(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)([km])?$/i.exec(String(s || '').replace(/[\s¤]|auec/gi, ''));
  if (!m) return null;
  const n = Math.round(Number(m[1].replace(/,/g, '')) * (m[2] ? (m[2].toLowerCase() === 'k' ? 1e3 : 1e6) : 1));
  return Number.isFinite(n) && n >= 0 && n < 1e12 ? n : null;
}
/** The server's {list, updated} -> readings newest first. */
export function parseWallet(text) {
  let j = null; try { j = JSON.parse(text); } catch { j = null; }
  const list = (Array.isArray(j?.list) ? j.list : []).filter((w) => Number.isInteger(w?.at) && w.at > 0 && Number.isInteger(w?.auec) && w.auec >= 0).map((w) => ({ at: w.at, auec: w.auec }));
  return list.sort((a, b) => b.at - a.at).slice(0, 200);
}
/** Between the two newest readings: { change, income, spent, from, to } or null when there are fewer than two. */
export function sinceLast(list, events, book) {
  if (!Array.isArray(list) || list.length < 2) return null;
  const [cur, prev] = list;
  const part = (events || []).filter((e) => { const t = Date.parse(e?.ts); return Number.isFinite(t) && t > prev.at && t <= cur.at; });
  const e = earnings(part, book), income = e.paid + e.contracts;
  return { change: cur.auec - prev.auec, income, est: e.est, spent: Math.max(0, prev.auec + income - cur.auec), from: prev.at, to: cur.at };
}

/** The game's screenshots folder next to Game.log: "...\LIVE\Game.log" -> "...\LIVE\screenshots". Null when the path is not a Game.log. */
export function screenshotsDir(logPath) {
  const p = String(logPath || '').trim();
  const m = /^(.*[\\/])Game\.log$/i.exec(p);
  return m ? m[1] + 'screenshots' : null;
}
/** What the reader found: readings with a balance (oldest first) and the newest screenshot time seen. */
export function shotReadings(list, since) {
  const ok = (Array.isArray(list) ? list : []).filter((x) => x && Number.isFinite(x.at));
  const readings = ok.filter((x) => Number.isInteger(x.auec) && x.auec >= 0 && x.auec < 1e12).map((x) => ({ at: Math.round(x.at), auec: x.auec })).sort((a, b) => a.at - b.at);
  const last = ok.reduce((m, x) => Math.max(m, x.at), Number(since) || 0);
  return { readings, last, seen: ok.length };
}
