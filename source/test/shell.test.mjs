import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { syncState, versionOf } from '../src/shell/sync.js';
const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
const ocss = readFileSync(new URL('../src/overlay.css', import.meta.url), 'utf8');
const js = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

test('versions are read from labels like 4.10.3-live.13165946', () => {
  assert.equal(versionOf('4.10.3-live.13165946'), '4.10.3'); assert.equal(versionOf('5.0.0-ptu.1'), '5.0.0'); assert.equal(versionOf(''), ''); assert.equal(versionOf(null), '');
});
test('the badge is green when data and install match, amber when they differ, quiet when unknown', () => {
  const inst = { installs: { LIVE: { version: '4.10.3' }, PTU: { version: '5.0.0' } } };
  assert.deepEqual(syncState({ build: '4.10.3-live.13165946', channel: 'live' }, inst).tone, 'ok');
  assert.equal(syncState({ build: '4.10.3-live.13165946', channel: 'live' }, inst).text, 'SYNCED · LIVE 4.10.3');
  const w = syncState({ build: '4.10.2', channel: 'live' }, inst); assert.equal(w.tone, 'warn'); assert.equal(w.text, 'DATA 4.10.2 · GAME 4.10.3');
  assert.equal(syncState({ build: '5.0.0', channel: 'ptu' }, { installs: {} }).tone, 'none');
  assert.equal(syncState(null, inst).text, 'NO GAME DATA'); assert.equal(syncState({ build: '', channel: 'live' }, inst).tone, 'none');
});
test('the header has the OmniGlass OS brand, three view pills, the sync badge and only the three window buttons', () => {
  assert.match(html, /id="tbTitle"[^>]*>OMNIGLASS OS</); assert.match(js, /\$\('tbTitle'\)\.textContent = document\.title\.toUpperCase\(\)/); // the version is added at start by main.js
  for (const id of ['modeHud', 'modeLocal', 'modeWeb', 'syncBadge', 'wMin', 'wMax', 'wClose']) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(html, /id="modeLocal"[^>]*aria-checked="true"/); assert.match(html, /role="radiogroup"/);
  assert.match(html, /In-game HUD/); assert.match(html, /Local engine/); assert.match(html, /OmniOps web/);
  assert.ok(!/<svg[^>]*class="tbMark"[\s\S]{0,900}?<circle[^>]*fill="#(ff5f57|febc2e|28c840)"/i.test(html), 'no macOS traffic lights');
});
test('the header is 38px and the pills and badge use the bronze, ok and caution colours', () => {
  assert.match(css, /\.titlebar \{ height:38px; \}/); assert.match(css, /\.modes button\[aria-checked="true"\]/);
  assert.match(css, /\.syncBadge\.ok \{ color:var\(--good\)/); assert.match(css, /\.syncBadge\.warn \{ color:var\(--warn\)/);
});
test('geometry is rounder: cards 14px, controls 8px, chips fully round, the dock untouched', () => {
  assert.match(css, /\.link, \.ladder \{ border-radius:14px; \}/); assert.match(css, /button, select, textarea \{ border-radius:8px; \}/);
  assert.match(css, /\.tag, \.badge, \.todayTag \{ border-radius:999px; \}/); assert.match(css, /\.dock \{[^}]*border-radius:22px/);
  assert.match(ocss, /\.drawer \{ border-radius:14px; \}/); assert.match(ocss, /\.toast \{ border-radius:12px; \}/);
});
test('the pills are wired: HUD hides to the tray, web opens the web companion, and the badge refreshes', () => {
  assert.match(js, /\$\('modeHud'\)\.addEventListener\('click', \(\) => emit\('overlay-toggle'\)/);
  assert.match(js, /\$\('modeWeb'\)\.addEventListener\('click', \(\) => showView\('web'\)\)/); assert.match(js, /invoke\('open_site'\)/);
  assert.match(js, /syncState\(meta, install\)/); assert.match(js, /setInterval\(paint, 5000\)/);
});
