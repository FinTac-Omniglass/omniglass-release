import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLoadwish, cardModel, stillToBuy } from '../src/loadwish/model.js';
import { createLink, API } from '../src/link/client.js';

const entry = { k: 'w1', ship: 'Gladius', system: 'Stanton', at: '2026-11-20', stops: [{ shop: "Cousin Crow's", where: 'Orison', near: 'Crusader', sys: 'Stanton' }], lines: [{ name: 'Attrition-3', qty: 2, price: 9000, stop: 0 }, { name: 'FR-66', qty: 1, price: 5000, stop: 0, got: true }, { name: 'Mystery', stop: 7 }] };

test('loadwish: reply is cleaned, odd input gives an empty list', () => {
  const r = parseLoadwish(JSON.stringify({ list: [entry, { ship: '' }, { ship: 'X', lines: [] }], updated: 5 }));
  assert.equal(r.list.length, 1); assert.equal(r.updated, 5); assert.equal(r.list[0].lines[2].stop, -1);
  assert.deepEqual(parseLoadwish('nope'), { list: [], updated: 0 });
  assert.deepEqual(parseLoadwish('{"list":7}'), { list: [], updated: 0 });
});

test('loadwish: card groups parts by shop, counts cost left and bought', () => {
  const m = cardModel(parseLoadwish(JSON.stringify({ list: [entry] })).list[0]);
  assert.equal(m.left, 18000); assert.equal(m.total, 23000); assert.equal(m.got, 1);
  assert.deepEqual(m.groups.map((g) => g.title), ["1. Cousin Crow's", 'No known shop']);
  assert.equal(m.groups[0].place, 'Stanton › Crusader › Orison'); assert.equal(m.groups[0].lines[0].text, 'Attrition-3 × 2');
  assert.deepEqual(stillToBuy([parseLoadwish(JSON.stringify({ list: [entry] })).list[0]]), { parts: 2, cost: 18000 });
});

test('loadwish: the link reads it with the device token, and an older website is quiet', async () => {
  const files = { 'link.json': JSON.stringify({ token: 'ogd_' + 'A'.repeat(43) }) };
  const replies = [{ status: 200, body: JSON.stringify({ list: [entry], updated: 9 }) }, { status: 404, body: '' }];
  const calls = [];
  const link = createLink({ post: async (url, bearer) => { calls.push({ url, bearer }); return replies.shift(); }, load: async (n) => files[n] ?? null, save: async (n, t) => { files[n] = t; } });
  await link.init();
  const r = await link.loadwish();
  assert.equal(r.ok, true); assert.equal(r.list[0].ship, 'Gladius'); assert.equal(calls[0].url, API + 'loadwish'); assert.ok(calls[0].bearer.startsWith('ogd_'));
  assert.deepEqual(await link.loadwish(), { ok: false, list: [], updated: 0, message: '' });
});

test('supply run panel: hidden while unlinked, shows what is still to buy by shop once read', async () => {
  const mk = (tag) => { const n = { tag, children: [], className: '', _t: '', disabled: false, listeners: {}, classList: { hidden: false, toggle(c, on) { this.hidden = !!on; } } };
    Object.defineProperty(n, 'textContent', { get() { return n._t + n.children.map((c) => c.textContent).join(' '); }, set(v) { n._t = String(v); n.children = []; } });
    n.appendChild = (c) => { n.children.push(c); return c; }; n.addEventListener = (k, f) => { n.listeners[k] = f; }; return n; };
  const ids = Object.fromEntries(['lwBox', 'lwList', 'lwState', 'lwRefresh'].map((i) => [i, mk('div')]));
  globalThis.document = { getElementById: (i) => ids[i], createElement: mk };
  const { initLoadwishPanel } = await import('../src/loadwish/panel.js');
  let linked = false;
  const link = { status: () => ({ linked }), loadwish: async () => ({ ok: true, list: parseLoadwish(JSON.stringify({ list: [entry] })).list, updated: 0, message: '' }) };
  const p = initLoadwishPanel({ link });
  assert.equal(ids.lwBox.classList.hidden, true);
  linked = true; await p.refresh();
  assert.equal(ids.lwBox.classList.hidden, false);
  assert.match(ids.lwState.textContent, /^2 things to buy at 2 shops · 18,000 aUEC · from your profile/);
  assert.match(ids.lwList.textContent, /Gladius build/); assert.match(ids.lwList.textContent, /Cousin Crow's — Orison, Crusader \(Stanton\)/);
  assert.doesNotMatch(ids.lwList.textContent, /FR-66/, 'bought parts are not on the run');
  delete globalThis.document;
});

test("loadwish model: the website's single-items entry is titled as such", async () => {
  const { cardModel } = await import("../src/loadwish/model.js");
  const m = cardModel({ k: "items", ship: "Single items", at: "2026-11-20", stops: [], lines: [{ name: "P4-AR", qty: 1, price: null, stop: -1, got: false }] });
  assert.equal(m.ship, "Single items"); assert.match(m.sub, /^Updated 2026-11-20/);
  assert.equal(cardModel({ k: "w1", ship: "Gladius", at: "x", stops: [], lines: [{ name: "a", qty: 1, price: 1, stop: -1 }] }).ship, "Gladius build");
});
