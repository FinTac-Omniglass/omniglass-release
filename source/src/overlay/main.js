// The overlay window: transparent, always on top and click-through, so it never takes a click or a key from the game.
// The main window sends it events; the global hotkeys: F6 opens and closes the drawer, F8 searches and
// F7 moves the cards (two saved layouts, one for flying and one for on foot). Text nodes only.
import { createFeed, cleanWatch, watchLine } from './model.js';
import { cleanLedger, ledgerLines } from './ledger.js';
import { cleanTimers, timerLine, newlyDone } from './timers.js';
import { cleanSquad, cleanSupplyCard } from './squad.js';
import { STORE_KEY, CARDS, NAMES, defaultLayout, parseStore, snapRect, moveRect, resizeRect, unionBox, cssRect } from './layout.js';

const { listen, emit } = window.__TAURI__.event;
const $ = (id) => document.getElementById(id);
const feed = createFeed();
let ledger = null, timers = [], squad = { squad: [], pins: [], code: '' }, supply = { lines: [], left: 0, more: 0 };
const alerted = new Set(); // timers already announced
let hidden = false, open = false, timer = null, watching = [], searching = false, results = [], qTimer = null;
let editing = false, mon = { x: 0, y: 0, w: Math.round(screen.width * devicePixelRatio), h: Math.round(screen.height * devicePixelRatio), scale: devicePixelRatio || 1 }, box = { x: 0, y: 0, w: 1, h: 1 };
const { invoke } = window.__TAURI__.core;

let store; try { store = parseStore(localStorage.getItem(STORE_KEY) || ''); } catch { store = parseStore(''); }
const save = () => { try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch { /* storage blocked: the layout lasts until the app closes */ } };
const layout = () => store[store.active];
const cardEl = (k) => $(`${k}Card`);

const node = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const line = (i, cls) => { const li = node(cls === 'toast' ? 'div' : 'li', `${cls === 'toast' ? 'toast ' : ''}${i.tone}`); li.append(node('span', 'l', i.label)); if (i.detail) li.append(node('span', 'd', i.detail)); return li; };

/** Put every card where the active layout says, inside the window box. */
function position() {
  const l = layout();
  for (const k of CARDS) { const c = cssRect(l[k], mon, box, mon.scale), s = cardEl(k).style; s.left = `${c.left}px`; s.top = `${c.top}px`; s.width = `${c.width}px`; s.height = `${c.height}px`; }
}
/** Size the window to the cards (or to the whole screen while moving them), then lay the cards out. */
async function place() {
  box = editing ? { x: 0, y: 0, w: mon.w, h: mon.h } : unionBox(layout(), mon);
  await invoke('overlay_place', { x: mon.x + box.x, y: mon.y + box.y, w: box.w, h: box.h }).catch(() => {});
  position();
  if (!editing && !searching) await invoke('overlay_through').catch(() => {}); // safety net: the window must never keep the mouse once the cards are placed
}

function render() {
  const now = Date.now(), l = layout();
  for (const d of newlyDone(timers, alerted, now)) { alerted.add(d.id); feed.add({ label: 'Timer done', detail: d.label, tone: 'good' }, now); }
  document.body.classList.toggle('editing', editing);
  const lines = $('lines'); lines.textContent = '';
  const list = feed.list(); for (const i of list) lines.append(line(i));
  $('none').classList.toggle('hidden', list.length > 0);
  $('searchBox').classList.toggle('hidden', !searching);
  const rl = $('resultLines'); rl.textContent = '';
  if (searching) for (const r of results) rl.append(line(watchLine(r)));
  $('noResults').classList.toggle('hidden', !searching || results.length > 0 || $('q').value.trim().length < 2);
  const wl = $('watchLines'); wl.textContent = '';
  for (const w of watching) wl.append(line(watchLine(w)));
  const gl = $('ledgerLines'); gl.textContent = '';
  for (const i of ledgerLines(ledger, now)) gl.append(line(i));
  const tl = $('timerLines'); tl.textContent = '';
  for (const x of timers) tl.append(line(timerLine(x, now)));
  if (editing && !timers.length) tl.append(line({ label: 'No timers running', detail: 'Start one in Settings, In-game timers.', tone: 'info' }));
  $('squadHead').textContent = squad.code ? `Squad ${squad.code}` : 'Squad';
  const sl = $('squadLines'); sl.textContent = '';
  for (const x of squad.squad) sl.append(line(x));
  if (!squad.squad.length) sl.append(line({ label: squad.code ? 'No wingmen on yet' : 'No squad', detail: squad.code ? '' : 'Join one in the app, Squad & pins.', tone: 'info' }));
  const pl = $('pinLines'); pl.textContent = '';
  for (const x of squad.pins) pl.append(line(x));
  if (!squad.pins.length) pl.append(line({ label: 'No pins', detail: '', tone: 'info' }));
  $('supplyHead').textContent = supply.lines.length ? `Supply Run · ${supply.left.toLocaleString('en-US')} aUEC` : 'Supply Run';
  const su = $('supplyLines'); su.textContent = '';
  for (const x of supply.lines) su.append(line(x));
  if (supply.more) su.append(line({ label: `+${supply.more} more`, detail: 'in the app, Supply Run', tone: 'info' }));
  if (!supply.lines.length) su.append(line({ label: 'Nothing to buy', detail: 'Add with + List on omniglass.org', tone: 'info' }));
  const t = $('toastsCard'); t.textContent = '';
  const live = open ? [] : feed.toasts(now); // the open drawer already shows everything
  for (const i of live) t.append(line(i, 'toast'));
  if (editing && !live.length) t.append(line({ label: 'Alerts', detail: 'Blueprint and route alerts appear here.', tone: 'info' }, 'toast'));
  const want = hidden ? {} : { feed: open || searching, watch: open && watching.length > 0, toasts: live.length > 0, ledger: open, timers: timers.length > 0, squad: open && (squad.squad.length > 0 || squad.pins.length > 0), supply: open && supply.lines.length > 0 };
  for (const k of CARDS) {
    const el = cardEl(k);
    el.classList.toggle('hidden', editing ? false : !(want[k] && l[k].show));
    el.classList.toggle('off', editing && !l[k].show);
    el.classList.toggle('editing', editing);
  }
  if (editing) {
    for (const b of $('editBar').querySelectorAll('button[data-l]')) b.classList.toggle('on', b.dataset.l === store.active);
    for (const c of $('editBar').querySelectorAll('input[data-c]')) c.checked = l[c.dataset.c].show;
  }
  $('editBar').classList.toggle('hidden', !editing);
  clearTimeout(timer);
  if (live.length || timers.length || (open && ledger && ledger.end == null)) timer = setTimeout(render, 1000); // the clocks tick
}

await listen('overlay-event', (e) => { if (feed.add(e.payload, Date.now())) render(); });
await listen('overlay-watch', (e) => { watching = cleanWatch(e.payload); render(); });
await listen('overlay-ledger', (e) => { ledger = cleanLedger(e.payload); render(); });
await listen('overlay-timers', (e) => { timers = cleanTimers(e.payload); render(); });
await listen('overlay-squad', (e) => { squad = cleanSquad(e.payload); render(); });
await listen('overlay-supply', (e) => { supply = cleanSupplyCard(e.payload); render(); });
// Search mode: the only time this window takes the keyboard. Esc, the hotkey again, or clicking away hands it back to the game.
async function setSearch(on, restore = true) {
  if (searching === on) return;
  if (on && editing) return;
  searching = on;
  if (on) open = true; else { $('q').value = ''; results = []; }
  render();
  await invoke('overlay_input', { on, restore }).catch(() => {});
  if (on) $('q').focus();
}
$('q').addEventListener('input', () => { clearTimeout(qTimer); qTimer = setTimeout(() => emit('overlay-query', { q: $('q').value }).catch(() => {}), 150); });
$('q').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault(); setSearch(false); }
  else if (e.key === 'Enter' && results[0]?.k) { e.preventDefault(); emit('overlay-pin', { kind: results[0].kind, key: results[0].k }).catch(() => {}); }
});
window.addEventListener('blur', () => { if (searching) setSearch(false, false); }); // clicked another program: do not pull the keyboard back
await listen('overlay-results', (e) => { if (searching) { results = cleanWatch(e.payload); render(); } });
// After a hotkey changes what shows, ask for a redraw: with the game in front on one monitor, Windows may not repaint us otherwise.
const nudge = () => requestAnimationFrame(() => invoke('overlay_nudge').catch(() => {}));
await listen('overlay-search', () => { setSearch(!searching); nudge(); });
await listen('overlay-toggle', () => { if (searching) { setSearch(false); nudge(); return; } if (editing) return; hidden = false; open = !open; render(); nudge(); });
await listen('overlay-hud', () => { if (editing) return; if (searching) setSearch(false); hidden = !hidden; render(); nudge(); }); // F6: hide or show every card

// Move mode: the window covers the screen and takes the mouse so cards can be dragged; Done, Esc or the hotkey saves the layout and
// shrinks the window back to the cards. Only this window's own layout is changed: nothing is sent to the game.
async function setEdit(on, restore = true) {
  if (editing === on) return;
  if (on && searching) await setSearch(false);
  editing = on;
  await invoke('overlay_input', { on, restore }).catch(() => {});
  if (!on) save();
  await place(); render();
}
const rectOf = (k) => ({ ...layout()[k] });
function commit(k, r) { layout()[k] = { ...snapRect(r), show: layout()[k].show }; save(); position(); render(); }
function drag(k, mode, e) {
  if (!editing) return; e.preventDefault();
  const el = cardEl(k), start = rectOf(k), sx = e.clientX, sy = e.clientY;
  el.setPointerCapture(e.pointerId);
  const apply = (ev, fin) => {
    const dx = ((ev.clientX - sx) * mon.scale) / mon.w, dy = ((ev.clientY - sy) * mon.scale) / mon.h;
    const r = mode === 'move' ? moveRect(start, dx, dy) : resizeRect(start, dx, dy);
    if (fin) { commit(k, r); return; }
    const c = cssRect(r, mon, box, mon.scale), s = el.style; s.left = `${c.left}px`; s.top = `${c.top}px`; s.width = `${c.width}px`; s.height = `${c.height}px`;
  };
  const mv = (ev) => apply(ev, false);
  const up = (ev) => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); apply(ev, true); };
  el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
}
for (const k of CARDS) {
  const el = cardEl(k);
  el.append(node('span', 'chip', NAMES[k]));
  const grip = node('span', 'grip'); grip.addEventListener('pointerdown', (e) => { e.stopPropagation(); drag(k, 'size', e); }); el.append(grip);
  el.addEventListener('pointerdown', (e) => { if (e.target === el || e.target.closest?.('.card') === el) drag(k, 'move', e); });
}
for (const b of $('editBar').querySelectorAll('button[data-l]')) b.addEventListener('click', () => { store.active = b.dataset.l; save(); position(); render(); });
for (const c of $('editBar').querySelectorAll('input[data-c]')) c.addEventListener('change', () => { layout()[c.dataset.c].show = c.checked; save(); render(); });
$('eReset').addEventListener('click', () => { store[store.active] = defaultLayout(); save(); position(); render(); });
$('eDone').addEventListener('click', () => setEdit(false));
window.addEventListener('keydown', (e) => { if (editing && e.key === 'Escape') { e.preventDefault(); setEdit(false); } });
window.addEventListener('blur', () => { if (editing) setEdit(false, false); }); // clicked another program on purpose: finish without taking the keyboard back
await listen('overlay-edit', () => setEdit(!editing));

try { const f = await invoke('overlay_frame'); if (f && f.w > 0 && f.h > 0) mon = { x: f.x, y: f.y, w: f.w, h: f.h, scale: f.scale > 0 ? f.scale : 1 }; } catch { /* keep the estimate from the page */ }
await place(); render();
emit('overlay-ready').catch(() => {}); // ask the main window to send the watching list now (this window may start after it)
