import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const rs = readFileSync(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/overlay.css', import.meta.url), 'utf8');
const js = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');

test('commands called from the main window accept any webview of it, because the window also holds the embedded website view', () => {
  const main = ['read_launcher_log', 'scmdb_listen', 'scmdb_stop', 'p4k_check', 'scan_backups', 'fieldnotes_status', 'fieldnotes_preview', 'fieldnotes_apply', 'fieldnotes_rollback', 'upkeep_status', 'upkeep_borderless', 'upkeep_shaders', 'upkeep_shader_clear', 'open_site', 'open_site_browser'];
  for (const n of main) assert.match(rs, new RegExp(`fn ${n}\\((?:app: AppHandle, )?window: tauri::Webview[,)]`), n);
  assert.ok(!/fn (?!overlay_)\w+\([^)]*tauri::WebviewWindow/.test(rs), 'only the overlay commands still take a WebviewWindow');
  assert.equal((rs.match(/window\.label\(\) != "main"/g) || []).length >= 13, true); // still only the main webview may call them
});
test('the overlay hotkeys are also registered as Ctrl+Alt, their state is shown in Settings, and the tray can open the overlay', () => {
  assert.match(rs, /fn hotkey_sets\(\) -> Vec<Modifiers>/); assert.match(rs, /Modifiers::CONTROL \| Modifiers::ALT/);
  assert.match(rs, /fn is_key\(s: &Shortcut, c: Code\)/); assert.match(rs, /fn hotkey_status\(window: tauri::Webview, state: State<'_, HotkeyStatus>\)/);
  assert.match(rs, /\.manage\(HotkeyStatus\(/); assert.match(rs, /generate_handler!\[[^\]]*hotkey_status/);
  assert.match(rs, /"ov-toggle" =>/); assert.match(rs, /"ov-edit" =>/);
  assert.match(js, /invoke\('hotkey_status'\)/); assert.match(html, /id="hkState"/);
});
test('default hotkeys: F5 opens the OmniGlass window, F6 shows or hides the HUD overlay, F7 moves the cards, F8 searches', () => {
  assert.match(rs, /\(Code::F5, "F5"\), \(Code::F6, "F6"\), \(Code::F7, "F7"\)/);
  assert.match(rs, /vk == winfocus::VK_F7 \{ "overlay-edit" \} else if vk == winfocus::VK_F6 \{ "overlay-hud" \}/);
  assert.match(rs, /if vk == winfocus::VK_F3 \|\| vk == winfocus::VK_F5 \{ toggle_main\(app\); return; \}/);
  assert.match(rs, /run_hotkey\(app, vk, "hotkey"\)/); assert.match(rs, /winfocus::start_key_watch\(move \|vk, via\| run_hotkey\(&kh, vk, via\)\)/);
  assert.match(rs, /"ov-hud" =>/);
  const ov = readFileSync(new URL('../src/overlay/main.js', import.meta.url), 'utf8');
  assert.match(ov, /listen\('overlay-hud'/); assert.match(ov, /hidden \? \{\} :/);
  for (const k of ['F5', 'F3', 'F6', 'F7', 'F8']) assert.ok(html.includes(`<kbd class="keycap">${k}</kbd>`), k);
  assert.match(html, /Show or hide the HUD overlay/); assert.match(html, /Move the HUD cards/);
});
test('the move-cards bar is hidden unless move mode is on', () => {
  const rule = css.match(/\.editbar \{[^}]*\}/g).find((r) => r.includes('position:fixed'));
  assert.ok(!/display\s*:/.test(rule), 'the base rule must not set display, or it overrides .hidden');
  assert.match(css, /\.chip, \.grip, \.editbar \{ display:none; \}/); assert.match(css, /\.editbar:not\(\.hidden\) \{ display:flex; \}/);
});
