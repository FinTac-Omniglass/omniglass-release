// The overlay's Squad & pins card: what the main window sends, cleaned (short text lines only).
const TONES = new Set(['good', 'info', 'warn', 'bad']);
const t = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, n) : '');
const cleanLine = (x) => (x && t(x.label, 80) ? { label: t(x.label, 80), detail: t(x.detail, 160), tone: TONES.has(x.tone) ? x.tone : 'info' } : null);
export function cleanSquad(p) {
  const o = p && typeof p === 'object' ? p : {};
  return { squad: (Array.isArray(o.squad) ? o.squad : []).map(cleanLine).filter(Boolean).slice(0, 12), pins: (Array.isArray(o.pins) ? o.pins : []).map(cleanLine).filter(Boolean).slice(0, 8), code: t(o.code, 8) };
}

// The Supply Run card: shop and item lines from the main window, cleaned the same way.
export function cleanSupplyCard(p) {
  const o = p && typeof p === 'object' ? p : {};
  const n = (v) => (Number.isFinite(v) && v >= 0 && v < 1e12 ? Math.round(v) : 0);
  return { lines: (Array.isArray(o.lines) ? o.lines : []).map(cleanLine).filter(Boolean).slice(0, 12), left: n(o.left), more: n(o.more) };
}
