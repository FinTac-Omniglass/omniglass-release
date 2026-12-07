// OmniGlass OS 1.6: the omniglass.org 2.0 look (src/glass.css), sentence case everywhere, and the Today / All time board.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { todayCells } from '../src/v1/model.js';
import { weeklyHours, allTimeLines } from '../src/playtime/model.js';

const src = new URL('../src/', import.meta.url);
// Windows checkouts can turn line endings into CRLF; the checks below are about content, not line endings.
const rd = (p) => readFileSync(new URL(p, src), 'utf8').replace(/\r\n/g, '\n');
const srcDir = fileURLToPath(src);

test('1.6 look: glass.css loads last, maps the website tokens and keeps the accent for the main button', () => {
  const html = rd('index.html'), css = rd('glass.css');
  assert.match(html, /<link rel="stylesheet" href="instrument\.css">\n  <link rel="stylesheet" href="glass\.css">\n<\/head>/);
  for (const t of ['--glass-pane', '--glass-raised', '--hair:', '--hair-specular', '--r-panel: 12px', '--r-card: 10px', '--r-pill: 7px']) assert.ok(css.includes(t), t);
  assert.match(css, /body, body \* \{ text-transform: none !important; letter-spacing: 0 !important;/);
  assert.match(css, /button\.primary, [^{]*\{\n  background: var\(--accent\); border-color: var\(--accent\); color: var\(--accent-ink\);/);
  assert.match(css, /\.tagSq::before \{ content: "";/, 'tags are a dot and text');
});

test('1.6 look: the OmniGlass Prism typeface is not shipped (the README says it is not licensed for this repository)', () => {
  const walk = (dir) => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
  const files = walk(srcDir);
  assert.deepEqual(files.filter((f) => /\.(woff2?|ttf|otf)$/i.test(f)), []);
  for (const f of ['glass.css', 'overlay.css', 'style.css', 'instrument.css']) assert.doesNotMatch(rd(f), /@font-face|OmniGlass Prism'/, f);
  assert.match(readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n'), /The OmniGlass Prism typeface\*\* is not in this repository/);
});

test('1.6 look: no labels typed in capitals in the window, the overlay or their scripts', () => {
  const OK = new Set('SCU AUEC UEC LIVE PTU EPTU TECH UEX ASOP OCR HUD MFD API URL RSI JSON CSV HTML PNG UTC SHA PVP PVE NPC FPS ROC QT EVA CZ ID OK CPU GPU RMC SCMDB PC BP BPS ESC AM PM HP KB MB GB ASD MISC GET POST PUB'.split(' '));
  const skip = /^(parser|dcb|p4k)\//;
  const walk = (dir, base = '') => readdirSync(dir).flatMap((n) => { const p = join(dir, n), r = base + n; return statSync(p).isDirectory() ? walk(p, r + '/') : [r]; });
  const bad = [];
  for (const f of walk(srcDir).filter((f) => f.endsWith('.js') && !skip.test(f))) {
    rd(f).split('\n').forEach((line, i) => {
      if (/^\s*(\/\/|\*)/.test(line)) return;
      for (const m of line.matchAll(/(['"`])([^'"`\n]{2,80})\1/g)) {
        const s = m[2]; if (/[<>{}=]|\$\{/.test(s) || /^[A-Z0-9_.\-]+$/.test(s) && !/\s/.test(s) && s.length < 5) continue;
        const rest = s.replace(/\b[A-Z0-9]+\b/g, (w) => (OK.has(w) ? '' : w));
        if (/\b[A-Z]{3,}\b/.test(rest) && !/[a-z]/.test(rest)) bad.push(`${f}:${i + 1} ${s}`);
      }
    });
  }
  for (const f of ['index.html', 'overlay.html']) for (const m of rd(f).matchAll(/>([^<]*\b[A-Z]{4,}(?: [A-Z]{2,})+[^<]*)</g)) if (!/LIVE|SCU|HUD/.test(m[1])) bad.push(`${f} ${m[1].trim()}`);
  assert.deepEqual(bad, []);
});

test('Events board: Today has six numbers with kills split, All time has hours, sessions, average and the first day', () => {
  const t = todayCells({ missionsDone: 4, contracts: 3, blueprints: 1, enemyKills: 3, playerKills: 1, shipsLost: 1, deaths: 0 });
  assert.deepEqual(t.map((c) => c.k), ['Missions', 'Contracts', 'Blueprints', 'Kills', 'Ships lost', 'Deaths']);
  assert.equal(t[3].v, 4); assert.equal(t[3].sub, 'PvE 3 · PvP 1'); assert.equal(t[4].tone, 'bad'); assert.equal(t[5].tone, '');
  assert.equal(todayCells({})[3].sub, '');
  const day = () => 'Oct 21, 2026';
  assert.deepEqual(allTimeLines({ min: 223 * 60, sessions: 103, since: 1 }, day), { sessions: '103 sessions · 2.2 h per session', since: 'since Oct 21, 2026' });
  assert.deepEqual(allTimeLines({ min: 0, sessions: 0 }, day), { sessions: '', since: '' });
});

test('Events board: hours per week start Monday UTC, from the first session, empty weeks are 0', () => {
  const mon = Date.UTC(2026, 10, 30), day = 864e5, now = mon + 2 * day;
  const map = new Map([[mon - 14 * day + 3600e3, 90], [mon + 3600e3, 45], [mon + day, 30]]);
  const w = weeklyHours(map, now, 12);
  assert.deepEqual(w.map((x) => x.h), [1.5, 0, 1.3]);
  assert.equal(w[2].start, mon);
  assert.deepEqual(weeklyHours(new Map(), now), []);
  assert.equal(weeklyHours(new Map([[mon - 400 * day, 60]]), now, 12).length, 12, 'a long history shows the last 12 weeks');
});

test('HUD overlay: the 1.6 look without moving any card', () => {
  const css = rd('overlay.css'), html = rd('overlay.html');
  assert.match(css, /OmniGlass OS 1\.6: the omniglass\.org 2\.0 look for the HUD cards/);
  assert.match(css, /Card places and sizes are\n   untouched/);
  assert.match(html, /<p class="keys">F6 close · F8 search · F7 move cards<\/p>/);
  assert.ok(existsSync(new URL('overlay.css', src)));
});
