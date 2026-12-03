import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const rs = readFileSync(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf8');
const wf = readFileSync(new URL('../src-tauri/src/winfocus.rs', import.meta.url), 'utf8');
const oc = readFileSync(new URL('../src-tauri/src/onecopy.rs', import.meta.url), 'utf8');

test('one OmniGlass at a time: a second copy shows the running one and quits before starting anything', () => {
  const main = rs.slice(rs.indexOf('fn main() {'));
  assert.ok(main.indexOf('onecopy::another_copy_running()') < main.indexOf('tauri::Builder::default()'), 'checked before the app starts');
  assert.match(main, /if onecopy::another_copy_running\(\) \{ eprintln!\([^)]*\); return; \}/); assert.match(rs, /^mod onecopy;/m);
  assert.match(rs, /if via == "wake" \{ show_main\(app\); return; \}/);
});

test('the lock is shared by installed and dev builds, and the wake goes through the hidden key window', () => {
  assert.match(oc, /const LOCK: &str = "Local\\\\OmniGlassDesktop\.one-copy";/); // one name for every build, not the app identifier (dev and release differ)
  assert.match(oc, /CreateMutexW\(0, 0, name\.as_ptr\(\)\)/); assert.match(oc, /GetLastError\(\) != ERROR_ALREADY_EXISTS/);
  assert.match(oc, /let class = wide\(KEYS_CLASS\);/); assert.match(oc, /FindWindowExW\(HWND_MESSAGE, 0, class\.as_ptr\(\)/); assert.match(oc, /PostMessageW\(w, WM_APP_WAKE, 0, 0\)/);
  assert.match(wf, /pub const KEYS_CLASS: &str = "OmniGlassKeys";/); assert.match(wf, /CreateWindowExW\(0, name\.as_ptr\(\)/);
  assert.match(wf, /if msg == WM_APP_WAKE \{/); assert.match(wf, /if via == 2 \{ on_key_cb\(0, "wake"\); continue; \}/);
  assert.match(oc, /pub fn another_copy_running\(\) -> bool \{ false \}/); // other systems: never blocks
});

test('the one-copy module only talks to OmniGlass itself: one message, to its own hidden key window', () => {
  const code = oc.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  assert.equal((code.match(/PostMessageW\(/g) || []).length, 2); // the declaration and the one call
  assert.equal((code.match(/FindWindowExW\(/g) || []).length, 2);
  for (const bad of ['SendMessage', 'SendInput', 'keybd_event', 'OpenProcess', 'TerminateProcess', 'ReadProcessMemory', 'Command::new', 'EnumWindows']) assert.ok(!code.includes(bad), bad);
});

test('one version everywhere (package.json, tauri.conf.json, Cargo.toml)', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const conf = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
  const cargo = readFileSync(new URL('../src-tauri/Cargo.toml', import.meta.url), 'utf8');
  assert.match(conf.version, /^\d+\.\d+\.\d+$/); assert.equal(pkg.version, conf.version); assert.match(cargo, new RegExp(`^version = "${conf.version.replace(/\./g, '\\.')}"`, 'm'));
});
