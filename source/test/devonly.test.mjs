import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseBlueprints } from '../src/blueprints/model.js';
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const rs = read('src-tauri/src/main.rs'), html = read('src/index.html'), js = read('src/main.js');

test('the game-data tools exist only in the dev build: the backend refuses them in the installed app', () => {
  assert.match(rs, /const DEV_BUILD: bool = cfg!\(debug_assertions\);/);
  assert.match(rs, /fn import_data\(app: AppHandle, dir: String, file: String\) -> Result<\(\), String> \{\r?\n    if !DEV_BUILD \{ return Err/);
  const p4k = rs.slice(rs.indexOf('async fn p4k_check('), rs.indexOf('p4k::probe('));
  assert.match(p4k, /if !DEV_BUILD \{ return Err/);
  assert.match(rs, /generate_handler!\[dev_build, /); assert.match(rs, /fn dev_build\(\) -> bool \{ DEV_BUILD \}/);
});

test('the page hides them by default and shows them only when the dev build says so', () => {
  for (const id of ['dataBox', 'p4kBox']) assert.match(html, new RegExp(`<details class="dev hidden" id="${id}" data-dev open>`), id);
  assert.match(html, /<h3 class="setS hidden" data-dev>Game data<\/h3>/);
  assert.match(js, /const devBuild = await invoke\('dev_build'\)\.then\(\(v\) => v === true\)\.catch\(\(\) => false\);/);
  assert.match(js, /if \(devBuild\) for \(const e of document\.querySelectorAll\('\[data-dev\]'\)\) e\.classList\.remove\('hidden'\);/);
  assert.match(js, /if \(devBuild\) await listen\('hotkey-seen'/); // "Last hotkey received" is a dev diagnostic
});

test('nothing a player can see outside the dev-only parts mentions the extractor, the repo or command lines', () => {
  const visible = html.replace(/<details class="dev hidden"[^>]*data-dev[\s\S]*?<\/details>/g, '').replace(/<h3[^>]*data-dev[^>]*>[\s\S]*?<\/h3>/g, '');
  for (const bad of ['extractor', 'out\\live', 'desktop repo', 'Data.p4k', 'node tools', 'npm ']) assert.ok(!visible.includes(bad), bad);
  for (const f of ['src/main.js', 'src/blueprints/model.js', 'src/reputation/model.js']) {
    const code = read(f).split('\n').filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('*')).join('\n');
    assert.ok(!/['`"][^'`"]*node tools\/[^'`"]*['`"]/.test(code), `${f}: a message names a command line`);
  }
});

test('reputation tags as a range (25-1000) are read; anything else is still refused', () => {
  const d = parseBlueprints(JSON.stringify({ build: 'x', tr: { A: '25-1000', B: '50/300', C: '25-', D: '1-2-3' }, items: [] }));
  assert.deepEqual(d.tr, { A: '25-1000', B: '50/300' });
});
