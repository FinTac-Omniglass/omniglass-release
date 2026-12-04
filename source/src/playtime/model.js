// Time played: one entry per game session, from the first and last time stamps of each game log (the live one and the
// archived ones in logbackups). Pure functions; main.js reads the logs and saves the result.
// A session is keyed by the moment its log started, so the same log read twice (live, then again from the archive) counts once.

export const PLAY_KEY = 'og.playtime.v1';
export const playDoneKey = (channel) => `og.playtime.done.${String(channel).toUpperCase()}`;
/** The longest one session we believe: two days. Longer means a log that was left open, not play time. */
export const MAX_MIN = 2880;
const MAX_SESSIONS = 20000;
const STAMP = /^<(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z)>/;

/** The time stamp at the start of a log line, or '' when the line has none. */
export const stampOf = (line) => (STAMP.exec(String(line ?? '')) || [])[1] || '';

/** { start (ms), min } from a log's first and last time stamps; null when they are missing, reversed, under a minute or too long. */
export function sessionFrom(first, last) {
  const a = Date.parse(first), b = Date.parse(last);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const min = Math.round((b - a) / 60000);
  return min >= 1 && min <= MAX_MIN ? { start: a, min } : null;
}

/** Saved sessions as a Map of start (ms) -> minutes. Broken or missing text gives an empty map. */
export function parsePlay(text) {
  const out = new Map();
  try {
    const j = JSON.parse(text);
    if (j && typeof j === 'object' && !Array.isArray(j)) for (const [k, v] of Object.entries(j).slice(0, MAX_SESSIONS)) {
      const start = Number(k);
      if (Number.isFinite(start) && start > 1262304000000 && Number.isInteger(v) && v >= 1 && v <= MAX_MIN) out.set(start, v);
    }
  } catch { /* keep empty */ }
  return out;
}
export const serializePlay = (map) => JSON.stringify(Object.fromEntries([...map].sort((a, b) => a[0] - b[0]).slice(-MAX_SESSIONS)));

/** Add one session, keeping the longer figure when it is already there. Returns true when the map changed. */
export function addSession(map, s) {
  if (!s || !Number.isFinite(s.start) || !Number.isInteger(s.min) || s.min < 1 || s.min > MAX_MIN) return false;
  if ((map.get(s.start) || 0) >= s.min) return false;
  map.set(s.start, s.min);
  return true;
}

/** { min, sessions, since } across every saved session. */
export function totals(map) {
  let min = 0, since = null;
  for (const [start, m] of map) { min += m; if (since == null || start < since) since = start; }
  return { min, sessions: map.size, since };
}

/** "12.5" under 100 hours, "2,058" above. */
export const hoursText = (min) => { const h = (Number(min) || 0) / 60; return h >= 100 ? Math.round(h).toLocaleString('en-US') : (Math.round(h * 10) / 10).toFixed(1); };

/** The event the link queue sends for one session (see link/map.js): its start time and minutes only. */
export const sessionEvent = (s) => ({ type: 'session', ts: new Date(s.start).toISOString(), min: s.min });

/** File names already counted, newest kept (more than the history list keeps, since every log matters for the total). */
export const parsePlayDone = (text) => { try { const a = JSON.parse(text); return Array.isArray(a) ? a.filter((x) => typeof x === 'string').slice(-5000) : []; } catch { return []; } };
