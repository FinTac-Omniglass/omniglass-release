import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { groupOf, validTab, TABS } from '../src/settingsTabs.js';

const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
const set = html.slice(html.indexOf('id="paneSet"'), html.indexOf('<footer>'));

test('every settings card says which tab it goes under, and every tab has a card', () => {
  const grps = [...set.matchAll(/class="setCard[^"]*" data-grp="(\w+)"|data-grp="(\w+)"[^>]*class="setCard/g)].map((m) => m[1] || m[2]);
  assert.ok(grps.length >= 9, 'cards: ' + grps.length);
  for (const g of grps) assert.ok(TABS.some(([id]) => id === g), g);
  for (const [id] of TABS) assert.ok(grps.includes(id), 'no card for ' + id);
});

test('settings are rows with real switches, one primary action per card, legal text only in About', () => {
  for (const id of ['bgOn', 'linkSync', 'linkCombat', 'skipTest', 'fnOn', 'fnAuto', 'chirpOn']) assert.match(set, new RegExp(`<label class="switch"[^>]*><input id="${id}" type="checkbox"`), id);
  assert.match(set, /id="scanAll"[^>]*class="primary"/);
  assert.match(set, /id="fnApply"[^>]*class="primary"/);
  assert.match(set, /id="fnRollback"[^>]*class="danger"/);
  assert.match(set, /id="linkOff"[^>]*class="danger/);
  assert.ok(set.includes('id="fnCustom"') && /id="fnCustom"[\s\S]*id="fnGold"/.test(set), 'formatting knobs are tucked away');
  const about = set.slice(set.indexOf('data-grp="about"'));
  assert.ok(/not affiliated with/.test(about), 'legal text is in About');
  assert.ok(!/not affiliated with/.test(html.slice(0, html.indexOf('id="paneSet"'))), 'and not on the main screens');
});

test('the connection menu is a small panel with the pairing code, not the whole settings block', () => {
  const d = html.slice(html.indexOf('<section id="drawer"'), html.indexOf('</section>', html.indexOf('<section id="drawer"')));
  for (const id of ['bgCode', 'bgCopy', 'status', 'syncBadge', 'openSite', 'drawerSettings']) assert.ok(d.includes(`id="${id}"`), id);
  for (const id of ['bgOn', 'path', 'wlBox']) assert.ok(!d.includes(`id="${id}"`), id + ' stays in Settings');
});

test('an unknown tab or group falls back to the first tab', () => {
  assert.equal(groupOf('nope'), 'sync');
  assert.equal(groupOf(undefined), 'sync');
  assert.equal(validTab('hud'), 'hud');
  assert.equal(validTab(null), 'sync');
});
