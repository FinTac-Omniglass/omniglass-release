import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CARDS, LAYOUTS, MIN_W, MIN_H, defaultStore, cleanStore, parseStore, snap, snapRect, moveRect, resizeRect, fit, toPx, unionBox, cssRect } from '../src/overlay/layout.js';
const ov = readFileSync(new URL('../src/overlay/main.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../src/overlay.html', import.meta.url), 'utf8');
const rs = readFileSync(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf8');

test('there are three cards and two layouts, each with a sensible default inside the screen', () => {
  assert.deepEqual(CARDS, ['feed', 'watch', 'toasts', 'ledger', 'timers', 'squad', 'supply']); assert.deepEqual(LAYOUTS, ['flying', 'foot']);
  const s = defaultStore();
  for (const l of LAYOUTS) for (const k of CARDS) { const r = s[l][k]; assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= 1 && r.y + r.h <= 1 && r.show === true, `${l}.${k}`); }
  assert.equal(s.active, 'flying');
});
test('a saved layout is cleaned: junk, off-screen and tiny cards are put right, missing cards come back', () => {
  const s = cleanStore({ active: 'foot', flying: { feed: { x: 5, y: -3, w: 9, h: 0 }, watch: { x: 'a', show: false } }, foot: null, extra: 1 });
  assert.equal(s.active, 'foot');
  const f = s.flying.feed; assert.ok(f.x >= 0 && f.x + f.w <= 1 && f.y >= 0 && f.y + f.h <= 1 && f.w <= 1 && f.h >= MIN_H);
  assert.equal(s.flying.watch.show, false); assert.equal(s.flying.toasts.show, true);
  assert.deepEqual(s.foot, defaultStore().foot);
  for (const bad of ['', 'nope', '[1]', 'null', '{"active":"sideways"}']) assert.deepEqual(parseStore(bad).active, 'flying');
  assert.deepEqual(parseStore(JSON.stringify(s)), s);
});
test('moving and resizing stay on the screen and above the smallest size; snapping lands on the grid', () => {
  const r = { x: 0.5, y: 0.5, w: 0.2, h: 0.2, show: true };
  assert.deepEqual(moveRect(r, 0.2, 0.2), { x: 0.7, y: 0.7, w: 0.2, h: 0.2, show: true });
  const m = moveRect(r, 5, -5); assert.equal(m.x, 0.8); assert.equal(m.y, 0);
  const z = resizeRect(r, 5, 5); assert.equal(z.w, 0.5); assert.equal(z.h, 0.5); assert.equal(z.x, 0.5);
  const t = resizeRect(r, -5, -5); assert.equal(t.w, MIN_W); assert.equal(t.h, MIN_H);
  assert.equal(snap(0.2349), 0.23); assert.equal(snap(0.236), 0.24);
  const sn = snapRect({ x: 0.1234, y: 0.5678, w: 0.2149, h: 0.1, show: false }); assert.deepEqual(sn, { x: 0.12, y: 0.57, w: 0.21, h: 0.1, show: false });
  assert.deepEqual(fit({ x: 2, y: 2, w: 2, h: 2 }), { x: 0, y: 0, w: 1, h: 1 });
});
test('the window box holds every shown card, hidden cards leave it, and card positions are relative to it', () => {
  const mon = { w: 1920, h: 1080 }; const l = defaultStore().flying;
  const all = unionBox(l, mon);
  for (const k of CARDS) { const p = toPx(l[k], mon); assert.ok(p.x >= all.x && p.y >= all.y && p.x + p.w <= all.x + all.w && p.y + p.h <= all.y + all.h, k); }
  assert.ok(all.x + all.w <= 1920 && all.y + all.h <= 1080);
  const onlyToasts = unionBox({ ...l, feed: { ...l.feed, show: false }, watch: { ...l.watch, show: false }, ledger: { ...l.ledger, show: false }, timers: { ...l.timers, show: false }, squad: { ...l.squad, show: false }, supply: { ...l.supply, show: false } }, mon);
  assert.ok(onlyToasts.h < all.h);
  assert.deepEqual(unionBox({ feed: { show: false }, watch: { show: false }, toasts: { show: false }, ledger: { show: false }, timers: { show: false } }, mon), { x: 1880, y: 0, w: 40, h: 40 });
  const c = cssRect(l.feed, mon, all, 1.5); const p = toPx(l.feed, mon);
  assert.equal(c.left, (p.x - all.x) / 1.5); assert.equal(c.width, p.w / 1.5);
});
test('the overlay wires the editor: F7, saved layouts, window placement, and the keyboard goes back to the game', () => {
  assert.match(rs, /Code::F7/); assert.match(rs, /"overlay-edit"/);
  assert.match(rs, /fn overlay_frame\(app: AppHandle, window: tauri::WebviewWindow\)/); assert.match(rs, /fn overlay_place\(app: AppHandle, window: tauri::WebviewWindow, x: i32, y: i32, w: u32, h: u32\)/);
  assert.equal((rs.match(/fn overlay_(frame|place)\([^)]*\)[^{]*\{\s*if window\.label\(\) != "overlay"/g) || []).length, 2);
  assert.match(rs, /generate_handler!\[(?:\w+, )*bridge_set, bridge_clients, os_view, overlay_frame, overlay_place,/);
  assert.match(ov, /listen\('overlay-edit'/); assert.match(ov, /invoke\('overlay_place'/); assert.match(ov, /invoke\('overlay_frame'/); assert.match(ov, /localStorage\.setItem\(STORE_KEY/);
  assert.match(ov, /invoke\('overlay_input', \{ on, restore \}\)/);
  for (const id of ['feedCard', 'watchCard', 'toastsCard', 'ledgerCard', 'timersCard', 'editBar']) assert.match(html, new RegExp(`id="${id}"`));
});
