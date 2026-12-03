// Countdown timers for things the game does not write to the log (a refinery job, a cooldown). The player types how long; we count down.
// Only the end time is kept, so a restart of the app or the overlay does not lose a timer. Pure functions; the windows do the drawing and saving.
export const TIMERS_KEY = 'og.overlay.timers';
export const MAX_TIMERS = 8, MAX_MS = 7 * 86400000, KEEP_DONE_MS = 3600000, ALERT_WINDOW_MS = 60000, MAX_LABEL = 32;
const U = { d: 86400000, h: 3600000, m: 60000, s: 1000 };

/** "2h 10m", "45m", "90s", "1d 2h", "1:30" (hours:minutes), "1:30:15", or a bare number of minutes. Returns milliseconds, or null when it is not a usable time (zero, over 7 days, unclear). */
export function parseDuration(text) {
  const t = String(text ?? '').trim().toLowerCase();
  if (!t || t.length > 20) return null;
  let ms = null, m = t.match(/^(\d{1,3}):(\d{1,2})(?::(\d{1,2}))?$/);
  if (m) { const mi = +m[2], s = +(m[3] ?? 0); if (mi > 59 || s > 59) return null; ms = +m[1] * U.h + mi * U.m + s * U.s; }
  else if (/^\d{1,5}$/.test(t)) ms = +t * U.m;
  else {
    m = t.match(/^(?:(\d{1,3})\s*d)?\s*(?:(\d{1,4})\s*h)?\s*(?:(\d{1,5})\s*m)?\s*(?:(\d{1,6})\s*s)?$/);
    if (!m || !m.slice(1).some(Boolean)) return null;
    ms = (+m[1] || 0) * U.d + (+m[2] || 0) * U.h + (+m[3] || 0) * U.m + (+m[4] || 0) * U.s;
  }
  return ms >= U.s && ms <= MAX_MS ? ms : null;
}

/** A label typed by the player: no control characters, one space between words, at most 32 characters. */
export const cleanLabel = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL).trim();

export function cleanTimer(t) {
  if (!t || typeof t !== 'object') return null;
  const id = typeof t.id === 'string' && /^[a-z0-9-]{1,24}$/.test(t.id) ? t.id : null;
  const end = typeof t.end === 'number' && Number.isFinite(t.end) && t.end > 1e12 && t.end < 4e12 ? Math.round(t.end) : null;
  return id && end ? { id, label: cleanLabel(t.label) || 'Timer', end } : null;
}
/** A list of timers from anywhere (saved text, another window): cleaned, no repeated ids, soonest first, at most eight. */
export function cleanTimers(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set(), out = [];
  for (const x of list) { const t = cleanTimer(x); if (t && !seen.has(t.id)) { seen.add(t.id); out.push(t); } }
  return out.sort((a, b) => a.end - b.end).slice(0, MAX_TIMERS);
}
export function parseTimers(text) { try { return cleanTimers(JSON.parse(text)); } catch { return []; } }

/** Start a timer. Returns { list } with it added, or { error } in words for the player. */
export function addTimer(list, label, ms, now, id) {
  if (ms == null) return { error: 'Type a time such as 2h 10m, 45m or 1:30:00 (at most 7 days).' };
  if (list.length >= MAX_TIMERS) return { error: `That is ${MAX_TIMERS} timers. Remove one first.` };
  const t = cleanTimer({ id, label, end: now + ms });
  return t ? { list: cleanTimers([...list, t]) } : { error: 'Could not start that timer.' };
}
export const removeTimer = (list, id) => list.filter((t) => t.id !== id);
/** Timers started on omniglass.org (refinery jobs, keycards) join the ones started here. Their ids start with "w-"; the
 *  website's list replaces the previous web ones. Timers started here keep their places: web ones fill what is left of the eight. */
export const isWeb = (t) => typeof t?.id === 'string' && t.id.startsWith('w-');
export function mergeWeb(list, web, now) {
  const mine = (list || []).filter((t) => !isWeb(t));
  const room = Math.max(0, MAX_TIMERS - mine.length);
  const fromWeb = [];
  for (const x of Array.isArray(web) ? web : []) {
    if (!x || typeof x.end !== 'number' || x.end <= now - KEEP_DONE_MS) continue;
    const id = 'w-' + String(x.k || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 22);
    const t = cleanTimer({ id, label: x.label, end: x.end });
    if (t && id.length > 2) fromWeb.push(t);
  }
  fromWeb.sort((a, b) => a.end - b.end);
  return cleanTimers([...mine, ...fromWeb.slice(0, room)]);
}
/** True when two timer lists hold the same timers. */
export const sameTimers = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Drop timers that ended more than an hour ago. */
export const prune = (list, now) => list.filter((t) => t.end > now - KEEP_DONE_MS);

export function fmtLeft(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h`;
  if (h >= 1) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m >= 1) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}
/** One drawer line for a timer. */
export function timerLine(t, now) {
  const left = t.end - now;
  return left > 0 ? { label: t.label, detail: `${fmtLeft(left)} left`, tone: 'info' } : { label: t.label, detail: 'Done', tone: 'good' };
}
/** Timers that have just finished and were not announced yet. A timer that ended long ago (the overlay was not running) is not announced. */
export const newlyDone = (list, alerted, now) => list.filter((t) => t.end <= now && t.end > now - ALERT_WINDOW_MS && !alerted.has(t.id));
