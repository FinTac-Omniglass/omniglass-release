// Where the overlay cards sit. Pure functions, so the editor's maths can be tested; overlay/main.js does the drawing and the dragging.
// Every card is a rectangle in fractions of the primary monitor (x, y, w, h from 0 to 1), so a layout survives a change of resolution.
// There are two layouts, "flying" and "foot", each with its own rectangles and hide flags; the player picks which one is active.
export const STORE_KEY = 'og.overlay.layout';
export const CARDS = ['feed', 'watch', 'toasts', 'ledger', 'timers', 'squad', 'supply'];
export const LAYOUTS = ['flying', 'foot'];
export const NAMES = { feed: 'Recent', watch: 'Watching', toasts: 'Alerts', ledger: 'Session', timers: 'Timers', squad: 'Squad & pins', supply: 'Supply Run' };
export const MIN_W = 0.08, MIN_H = 0.05, STEP = 0.01;
// Where the old single drawer sat: top right of the screen, the three cards stacked.
const DEFAULT_RECTS = { feed: { x: 0.79, y: 0.07, w: 0.2, h: 0.4 }, watch: { x: 0.79, y: 0.49, w: 0.2, h: 0.22 }, toasts: { x: 0.79, y: 0.73, w: 0.2, h: 0.2 }, ledger: { x: 0.57, y: 0.07, w: 0.2, h: 0.24 }, timers: { x: 0.57, y: 0.33, w: 0.2, h: 0.2 }, squad: { x: 0.57, y: 0.55, w: 0.2, h: 0.3 }, supply: { x: 0.35, y: 0.07, w: 0.2, h: 0.35 } };

const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const r4 = (v) => Math.round(v * 10000) / 10000;

/** Put a rectangle inside the screen and at least the smallest size. */
export function fit(r) {
  const w = clamp(num(r?.w, MIN_W), MIN_W, 1), h = clamp(num(r?.h, MIN_H), MIN_H, 1);
  return { x: r4(clamp(num(r?.x, 0), 0, 1 - w)), y: r4(clamp(num(r?.y, 0), 0, 1 - h)), w: r4(w), h: r4(h) };
}
export const defaultLayout = () => Object.fromEntries(CARDS.map((k) => [k, { ...DEFAULT_RECTS[k], show: true }]));
export const defaultStore = () => ({ v: 1, active: 'flying', flying: defaultLayout(), foot: defaultLayout() });

/** Clean one layout: every card present, inside the screen, show defaults to true. */
export function cleanLayout(l) {
  const out = {};
  for (const k of CARDS) { const d = DEFAULT_RECTS[k], r = l && typeof l === 'object' ? l[k] : null; out[k] = { ...fit({ x: num(r?.x, d.x), y: num(r?.y, d.y), w: num(r?.w, d.w), h: num(r?.h, d.h) }), show: r?.show !== false }; }
  return out;
}
export function cleanStore(j) {
  const o = j && typeof j === 'object' && !Array.isArray(j) ? j : {};
  return { v: 1, active: LAYOUTS.includes(o.active) ? o.active : 'flying', flying: cleanLayout(o.flying), foot: cleanLayout(o.foot) };
}
export function parseStore(text) { try { return cleanStore(JSON.parse(text)); } catch { return defaultStore(); } }

export const snap = (v) => r4(Math.round(v / STEP) * STEP);
export const snapRect = (r) => ({ ...r, ...fit({ x: snap(r.x), y: snap(r.y), w: snap(r.w), h: snap(r.h) }) });
/** Move by a fraction of the screen, never off it. */
export const moveRect = (r, dx, dy) => ({ ...r, ...fit({ x: r.x + dx, y: r.y + dy, w: r.w, h: r.h }) });
/** Resize from the corner: the top left stays, the size changes within the smallest size and the screen edge. */
export const resizeRect = (r, dw, dh) => ({ ...r, ...fit({ x: r.x, y: r.y, w: clamp(r.w + dw, MIN_W, 1 - r.x), h: clamp(r.h + dh, MIN_H, 1 - r.y) }) });

/** A rectangle in whole pixels of a monitor `mon` = { w, h }. */
export const toPx = (r, mon) => ({ x: Math.round(r.x * mon.w), y: Math.round(r.y * mon.h), w: Math.max(1, Math.round(r.w * mon.w)), h: Math.max(1, Math.round(r.h * mon.h)) });

/** The smallest window that holds every shown card (plus a little margin), in monitor pixels. With nothing shown, a tiny corner box. */
export function unionBox(layout, mon, pad = 8) {
  const rects = CARDS.filter((k) => layout?.[k] && layout[k].show !== false).map((k) => toPx(layout[k], mon));
  if (!rects.length) return { x: Math.max(0, mon.w - 40), y: 0, w: 40, h: 40 };
  const x0 = Math.max(0, Math.min(...rects.map((r) => r.x)) - pad), y0 = Math.max(0, Math.min(...rects.map((r) => r.y)) - pad);
  const x1 = Math.min(mon.w, Math.max(...rects.map((r) => r.x + r.w)) + pad), y1 = Math.min(mon.h, Math.max(...rects.map((r) => r.y + r.h)) + pad);
  return { x: x0, y: y0, w: Math.max(40, x1 - x0), h: Math.max(40, y1 - y0) };
}

/** Where a card sits inside the window box, in CSS pixels (monitor pixels divided by the display scale). */
export function cssRect(r, mon, box, scale = 1) {
  const p = toPx(r, mon), s = scale > 0 ? scale : 1;
  return { left: (p.x - box.x) / s, top: (p.y - box.y) / s, width: p.w / s, height: p.h / s };
}
