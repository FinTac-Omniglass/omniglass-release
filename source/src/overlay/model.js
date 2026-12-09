// What the in-game overlay remembers and shows. Pure logic so it can be tested; overlay/main.js draws it.
export const MAX_SHOWN = 8;      // lines in the open drawer
export const TOAST_MS = 9000;    // how long an alert stays up when the drawer is closed
export const FRESH_MS = 120000;  // only events this recent become alerts, so replaying an old Game.log stays quiet
const TONES = new Set(['good', 'bad', 'warn', 'info']);

/** Is a log timestamp recent enough to deserve an alert? */
export function isFresh(ts, now, windowMs = FRESH_MS) {
  const t = Date.parse(ts);
  return Number.isFinite(t) && now - t <= windowMs && t - now < 60000;
}

/** Keep only plain, short strings from an event sent between windows. Returns null when it is unusable. */
export function clean(p) {
  if (!p || typeof p !== 'object' || typeof p.label !== 'string' || !p.label) return null;
  return {
    label: p.label.slice(0, 60),
    detail: typeof p.detail === 'string' ? p.detail.slice(0, 120) : '',
    tone: TONES.has(p.tone) ? p.tone : 'info',
    ts: typeof p.ts === 'string' ? p.ts.slice(0, 40) : ''
  };
}

export function createFeed({ max = MAX_SHOWN, ttl = TOAST_MS } = {}) {
  let items = [];
  return {
    add(payload, now) { const c = clean(payload); if (!c) return false; items.push({ ...c, at: now }); if (items.length > 50) items.shift(); return true; },
    /** Newest first: the drawer's lines. */
    list() { return items.slice(-max).reverse(); },
    /** Newest first: alerts still on screen. Plain "info" lines (location changes, routes) are not alerts. */
    toasts(now) { return items.filter((i) => i.tone !== 'info' && now - i.at < ttl).slice(-3).reverse(); },
    clear() { items = []; }
  };
}

const STATES = new Set(['open', 'locked', 'unset', 'none', 'ore', 'goal']);
/** Keep only plain, short fields from the "watching" list sent by the main window. */
export function cleanWatch(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((w) => w && typeof w === 'object' && typeof w.n === 'string' && w.n).slice(0, 12).map((w) => ({
    n: w.n.slice(0, 100), got: w.got === true, st: STATES.has(w.st) ? w.st : 'none',
    via: typeof w.via === 'string' ? w.via.slice(0, 120) : '', p: Number.isFinite(w.p) ? Math.max(0, Math.min(100, Math.round(w.p))) : 0,
    need: typeof w.need === 'string' ? w.need.slice(0, 80) : '',
    k: typeof w.k === 'string' ? w.k.slice(0, 100) : '', kind: w.kind === 'ore' || w.kind === 'goal' ? w.kind : 'bp'
  }));
}

const STATE_WORD = { open: 'Can take', locked: 'Locked', unset: 'Set rank' };
/** One drawer line for a watched blueprint: { label, detail, tone }. */
export function watchLine(w) {
  if (w.got) return { label: w.n, detail: 'Received', tone: 'good' };
  if (w.st === 'ore') return { label: w.n, detail: w.via, tone: 'info' };
  if (w.st === 'goal') return { label: w.n, detail: w.via, tone: 'info' }; // a material still to get for your website Goals
  if (w.st === 'none') return { label: w.n, detail: 'No contract in the game files rewards this', tone: 'info' };
  const need = w.need ? ` (needs ${w.need})` : '';
  return { label: w.n, detail: `${STATE_WORD[w.st]} · ${w.via}${need} · ${w.p}%`, tone: w.st === 'open' ? 'good' : w.st === 'locked' ? 'bad' : 'warn' };
}
