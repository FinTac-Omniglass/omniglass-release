// The session ledger card: what happened since the game was last started, counted from the log lines the parser already reads.
// The main window counts and sends the numbers; this file cleans them and turns them into drawer lines. Money: Awarded lines are
// exact; completed contracts are priced by your values or the game-data rewards (marked as an estimate when any are game data).
const ts = (v) => { const n = typeof v === 'string' ? Date.parse(v) : NaN; return Number.isFinite(n) ? n : null; };
const cnt = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(Math.floor(v), 99999) : 0);

/** The events of the current game session: from the last "game started" line on (or everything when the log has no start line). */
export function sessionSlice(events) {
  let i = events.length - 1;
  while (i >= 0 && events[i].type !== 'session_start') i--;
  return { part: i >= 0 ? events.slice(i) : events, found: i >= 0 };
}
/** What the main window sends: the start time, the end time when the game closed, and the totals from summarize(). */
export function ledgerPayload(events, summarize, earn) {
  const { part } = sessionSlice(events);
  const end = part.find((e) => e.type === 'session_end');
  return { start: part[0]?.ts ?? null, end: end?.ts ?? null, s: summarize(part), money: earn ? earn(part) : null };
}
export function cleanLedger(p) {
  if (!p || typeof p !== 'object') return null;
  const s = p.s && typeof p.s === 'object' ? p.s : {};
  const m = p.money && typeof p.money === 'object' ? p.money : null, amt = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(Math.round(v), 1e12) : 0);
  return { start: ts(p.start), end: ts(p.end), s: { contracts: cnt(s.contracts), missionsDone: cnt(s.missionsDone), blueprints: cnt(s.blueprints), enemyKills: cnt(s.enemyKills), playerKills: cnt(s.playerKills), shipsLost: cnt(s.shipsLost), deaths: cnt(s.deaths) },
    money: m ? { paid: amt(m.paid), contracts: amt(m.contracts), priced: cnt(m.priced), unpriced: cnt(m.unpriced), est: m.est === true } : null };
}
export function fmtClock(ms) {
  const m = Math.floor(Math.max(0, ms) / 60000), h = Math.floor(m / 60);
  return h >= 1 ? `${h}h ${String(m % 60).padStart(2, '0')}m` : m >= 1 ? `${m}m` : 'under a minute';
}
/** Drawer lines: the session clock first, then only the things that happened. */
export function ledgerLines(l, now) {
  if (!l) return [{ label: 'Session', detail: 'Waiting for the game log', tone: 'info' }];
  const out = [{ label: 'Session', detail: l.start == null ? 'No start line in the log' : `${fmtClock((l.end ?? now) - l.start)}${l.end != null ? ' (game closed)' : ''}`, tone: 'info' }];
  const s = l.s, add = (label, detail, tone) => out.push({ label, detail, tone });
  if (s.contracts) add('Contracts accepted', String(s.contracts), 'info');
  if (s.missionsDone) add('Missions completed', String(s.missionsDone), 'good');
  const m = l.money;
  if (m && (m.paid || m.contracts)) {
    const parts = [];
    if (m.paid) parts.push(`${m.paid.toLocaleString('en-US')} awarded`);
    if (m.contracts) parts.push(`${m.est ? '~' : ''}${m.contracts.toLocaleString('en-US')} from ${m.priced} contract${m.priced === 1 ? '' : 's'}`);
    if (m.unpriced) parts.push(`${m.unpriced} not priced`);
    add('aUEC earned', `${(m.est ? '~' : '') + (m.paid + m.contracts).toLocaleString('en-US')} (${parts.join(' · ')})`, 'good');
  }
  if (s.blueprints) add('Blueprints received', String(s.blueprints), 'good');
  if (s.enemyKills + s.playerKills) add('Ships destroyed', `${s.enemyKills} enemy · ${s.playerKills} player`, 'good');
  if (s.shipsLost) add('Ships lost', String(s.shipsLost), 'bad');
  if (s.deaths) add('Went down', String(s.deaths), 'bad');
  return out;
}
