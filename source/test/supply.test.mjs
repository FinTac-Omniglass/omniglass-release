import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanSupply, fromEntries, pickSupply, supplyLines } from '../src/supply/model.js';
import { cleanSupplyCard } from '../src/overlay/squad.js';

const sent = { at: 100, left: 700, lines: 3, more: 0, stops: [{ shop: 'Cubby Blast', where: 'Lorville, Hurston', sys: 'Stanton', lines: [['P4-AR', 1, 500, 'Single items'], ['Arclight', 1, 200, 'Single items'], ['', 1, 1, 'x'], 'junk'] }, { shop: 'Shop not known', where: '', sys: '', lines: [['Mystery', 2, null, 'Single items']] }, null] };

test('supply run: what a page hands over is cleaned and totalled here', () => {
  const s = cleanSupply(sent);
  assert.equal(s.stops.length, 2); assert.equal(s.lines, 3); assert.equal(s.left, 700, 'worked out here, not trusted from the page');
  assert.deepEqual(s.stops[1].lines[0], { name: 'Mystery', qty: 2, price: null, from: 'Single items' });
  assert.equal(cleanSupply({}), null); assert.equal(cleanSupply(null), null);
});

test('supply run: the profile list gives the same shape, bought lines left out, newer source wins', () => {
  const list = [{ k: 'items', ship: 'Single items', stops: [{ shop: 'Cubby Blast', where: 'Lorville', near: 'Hurston', sys: 'Stanton' }], lines: [{ name: 'P4-AR', qty: 2, price: 500, stop: 0, got: false }, { name: 'Done', qty: 1, price: 9, stop: 0, got: true }] },
    { k: 'w1', ship: 'Gladius', stops: [], lines: [{ name: 'Shield', qty: 1, price: null, stop: -1 }] }];
  const p = fromEntries(list, 50);
  assert.equal(p.lines, 2); assert.equal(p.left, 1000); assert.equal(p.stops[0].where, 'Lorville, Hurston'); assert.equal(p.stops[1].lines[0].from, 'Gladius build');
  assert.equal(pickSupply(cleanSupply(sent), p).source, 'browser');
  assert.equal(pickSupply(cleanSupply({ ...sent, at: 10 }), p).source, 'profile');
  assert.equal(pickSupply(null, null), null);
});

test('supply run: overlay lines are shop then items, capped; the card is cleaned again', () => {
  const lines = supplyLines(cleanSupply(sent), 3);
  assert.equal(lines.length, 3); assert.equal(lines[0].label, 'Cubby Blast'); assert.match(lines[0].detail, /700 aUEC/); assert.match(lines[1].label, /P4-AR/);
  const c = cleanSupplyCard({ lines: [...lines, { label: '' }], left: 700, more: -3 });
  assert.equal(c.lines.length, 3); assert.equal(c.left, 700); assert.equal(c.more, 0);
});

test("supply: millisecond times survive cleaning, so the newer of browser and profile copies wins", async () => {
  const { cleanSupply, fromEntries, pickSupply } = await import("../src/supply/model.js");
  const now = 1795279688995;
  const pushed = cleanSupply({ at: now - 60000, more: 0, stops: [{ shop: "A", lines: [["X", 1, 10, "Single items"]] }] });
  assert.equal(pushed.at, now - 60000);
  const profile = fromEntries([{ k: "items", stops: [{ shop: "B", where: "", near: "" }], lines: [{ name: "Y", qty: 1, price: 5, stop: 0 }] }], now);
  assert.equal(profile.at, now);
  assert.equal(pickSupply(pushed, profile).source, "profile", "the newer profile copy wins over an older browser copy");
  assert.equal(pickSupply({ ...pushed, at: now + 1 }, profile).source, "browser");
});
