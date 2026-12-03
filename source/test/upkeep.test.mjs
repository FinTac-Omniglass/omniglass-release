import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shaderVersion, shaderId, formatBytes, shaderRows, SHADER_WARNING } from '../src/fieldnotes/upkeep.js';
const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const rs = readFileSync(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf8');

test('shader folder names give the build and the short id', () => {
  assert.equal(shaderVersion('starcitizen_(sc-alpha-4.10.2)_6kj0hb_0'), '4.10.2');
  assert.equal(shaderVersion('starcitizen_(sc-alpha-5.0.0)_6kj0hb_0'), '5.0.0');
  assert.equal(shaderId('starcitizen_(sc-alpha-4.10.2)_cc9wt_0'), 'cc9wt');
  assert.equal(shaderVersion('crashes'), ''); assert.equal(shaderId(null), '');
});
test('sizes read plainly', () => {
  assert.equal(formatBytes(0), '0 MB'); assert.equal(formatBytes(1000), '<1 MB');
  assert.equal(formatBytes(300 * 1024 * 1024), '300 MB'); assert.equal(formatBytes(2.5 * 1024 ** 3), '2.5 GB'); assert.equal(formatBytes('x'), '0 MB');
});
test('rows mark the installed builds and ignore junk', () => {
  const rows = shaderRows([{ name: 'starcitizen_(sc-alpha-4.10.3)_a_0', bytes: 5 * 1024 * 1024 }, { name: 'starcitizen_(sc-alpha-4.10.0)_b_0', bytes: 0 }, null, { bytes: 1 }], ['4.10.3']);
  assert.equal(rows.length, 2); assert.equal(rows[0].current, true); assert.equal(rows[1].current, false);
  assert.equal(rows[0].label, 'Alpha 4.10.3 · a'); assert.equal(rows[0].size, '5 MB');
  assert.deepEqual(shaderRows(undefined), []);
});
test('the shader warning says it is permanent, slow and for poor performance only', () => {
  assert.match(SHADER_WARNING, /cannot be undone/); assert.match(SHADER_WARNING, /long time/); assert.match(SHADER_WARNING, /running very poorly/);
});
test('the upkeep controls exist and are wired to app-window-only commands', () => {
  for (const id of ['upBox', 'upBorderOn', 'upBorderOff', 'upBorderState', 'upShaders', 'upMsg']) assert.match(html, new RegExp(`id="${id}"`));
  for (const c of ['upkeep_status', 'upkeep_borderless', 'upkeep_shaders', 'upkeep_shader_clear']) {
    assert.match(js, new RegExp(`invoke\\('${c}'`)); assert.match(rs, new RegExp(`fn ${c}\\(window: tauri::Webview`)); assert.match(rs, new RegExp(`generate_handler!\\[[^\\]]*${c}`));
  }
});
test('every upkeep write refuses while the game runs, and the shader command only takes a folder name', () => {
  const fn = (n) => rs.slice(rs.indexOf(`async fn ${n}(`), rs.indexOf('#[tauri::command]', rs.indexOf(`async fn ${n}(`) + 10));
  assert.match(fn('upkeep_borderless'), /game_running\(\)/); assert.match(fn('upkeep_shader_clear'), /game_running\(\)/);
  assert.match(rs, /fn upkeep_shader_clear\(window: tauri::Webview, name: String\)/);
});
