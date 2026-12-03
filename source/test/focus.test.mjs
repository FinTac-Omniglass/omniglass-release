import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const rs = readFileSync(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf8');
const wf = readFileSync(new URL('../src-tauri/src/winfocus.rs', import.meta.url), 'utf8');
const ov = readFileSync(new URL('../src/overlay/main.js', import.meta.url), 'utf8');

test('the overlay remembers the window that had the keyboard before a hotkey and gives it back when search closes', () => {
  assert.match(rs, /^mod winfocus;/m);
  assert.match(rs, /winfocus::remember_foreground\(\);[^\n]*\s*let name = if vk == winfocus::VK_F8/);
  assert.match(rs, /winfocus::restore_foreground\(\)/);
  assert.match(rs, /fn overlay_input\(app: AppHandle, window: tauri::WebviewWindow, on: bool, restore: Option<bool>\)/);
  assert.match(rs, /window\.label\(\) != "overlay"/); // still only the overlay may call it
});
test('Esc and the hotkey hand the keyboard back, but clicking another program on purpose does not pull it back', () => {
  assert.match(ov, /async function setSearch\(on, restore = true\)/);
  assert.match(ov, /invoke\('overlay_input', \{ on, restore \}\)/);
  assert.match(ov, /addEventListener\('blur', \(\) => \{ if \(searching\) setSearch\(false, false\); \}\)/);
});
test('the overlay window gets the tool-window and no-activate styles and the keep-on-top listener', () => {
  assert.match(rs, /winfocus::init_overlay\(h\.0 as isize\)/);
  for (const s of ['WS_EX_TOOLWINDOW', 'WS_EX_NOACTIVATE', 'EVENT_SYSTEM_FOREGROUND', 'HWND_TOPMOST', 'SWP_NOACTIVATE', 'SetWinEventHook']) assert.ok(wf.includes(s), s);
  assert.match(wf, /ends_with\("\\\\starcitizen\.exe"\)/);
});
test('the focus module only touches window handles: no game memory, no injection, no input sending, no other programs', () => {
  const code = wf.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n').split('#[cfg(test)]')[0];
  for (const bad of ['ReadProcessMemory', 'WriteProcessMemory', 'VirtualAlloc', 'CreateRemoteThread', 'LoadLibrary', 'SendInput', 'keybd_event', 'mouse_event', 'PostMessage', 'SendMessage', 'Command::new', 'TcpStream', 'ureq'])
    assert.ok(!code.includes(bad), bad);
  assert.ok(!code.includes('PROCESS_VM_') && !code.includes('PROCESS_ALL_ACCESS'), 'only the limited query right is used');
});

test('the in-game key watch only reads the OmniGlass keys, always passes them on, and acts only while Star Citizen has the keyboard', () => {
  const code = wf.split('#[cfg(test)]')[0];
  assert.match(code, /SetWindowsHookExW\(WH_KEYBOARD_LL/);
  assert.match(code, /CallNextHookEx\(0, code, wparam, lparam\) \/\/ the key always goes on/); // never swallowed
  assert.equal((code.match(/-> isize \{\n[^]*?\n    \}/) || [''])[0].includes('return 1'), false);
  assert.match(code, /matches!\(vk, VK_F3 \| VK_F5 \| VK_F6 \| VK_F7 \| VK_F8\)/);
  assert.match(code, /if fg != 0 && is_star_citizen\(fg\) \{ on_key_cb\(vk, /);
  // Windows drops a slow keyboard watch silently (world loads): it runs at top priority and is put back every 2 seconds
  assert.match(code, /SetThreadPriority\(GetCurrentThread\(\), THREAD_PRIORITY_TIME_CRITICAL\)/); assert.match(code, /SetTimer\(0, 0, 2000, 0\)/);
  assert.match(code, /UnhookWindowsHookEx\(hook\); \}\r?\n\s*hook = SetWindowsHookExW\(WH_KEYBOARD_LL/);
  // raw input listener: background sink on a hidden window, keyboard only, never takes input away from the game
  assert.match(code, /flags: RIDEV_INPUTSINK, target: hwnd \}; \/\/ generic desktop \/ keyboard/);
  for (const bad of ['RIDEV_NOLEGACY', 'RIDEV_CAPTUREMOUSE', 'RIDEV_NOHOTKEYS', '0x02, usage']) assert.ok(!code.includes(bad), bad);
  for (const bad of ['SendInput', 'keybd_event', 'WH_KEYBOARD,', 'WH_MOUSE', 'GetKeyboardState']) assert.ok(!code.includes(bad), bad);
});
