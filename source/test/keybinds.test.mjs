import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const rd = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const rs = rd('../src-tauri/src/main.rs'), kb = rd('../src-tauri/src/keybinds.rs').split('#[cfg(test)]')[0], html = rd('../src/index.html'), js = rd('../src/main.js');

test('the key binding vault touches only the known files and has no network or other programs', () => {
  assert.ok(!/TcpStream|ureq|Command::new/.test(kb));
  assert.ok(kb.includes('actionmaps.xml') && kb.includes('attributes.xml') && kb.includes('mappings'));
  assert.ok(kb.includes('valid_name') && kb.includes('safe_xml'));
});
test('three commands, app window only, and restore refuses while the game runs', () => {
  assert.ok(rs.includes('mod keybinds;'));
  for (const c of ['keybinds_list', 'keybinds_backup', 'keybinds_restore']) assert.match(rs, new RegExp('async fn ' + c + '\\(app: AppHandle, window: tauri::Webview'));
  const restore = rs.slice(rs.indexOf('async fn keybinds_restore'));
  assert.ok(restore.slice(0, restore.indexOf('\n}\n')).includes('game_running()'));
});
test('Settings has the vault box and the buttons are wired', () => {
  const set = html.slice(html.indexOf('id="paneSet"'), html.indexOf('<footer>'));
  assert.ok(set.includes('id="kbBox"') && set.includes('id="kbBackup"') && set.includes('id="kbList"'));
  for (const c of ['keybinds_list', 'keybinds_backup', 'keybinds_restore']) assert.ok(js.includes("invoke('" + c + "'"));
});
