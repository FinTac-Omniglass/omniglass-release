import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { embedRect } from '../src/shell/views.js';
const rs = readFileSync(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf8');
const js = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const cargo = readFileSync(new URL('../src-tauri/Cargo.toml', import.meta.url), 'utf8');
const capDir = new URL('../src-tauri/capabilities/', import.meta.url);

test('the embedded view fills the window below the title bar', () => {
  assert.deepEqual(embedRect(38, 620, 720), { x: 0, y: 38, w: 620, h: 682 });
  assert.deepEqual(embedRect(37.6, 619.5, 720.2), { x: 0, y: 38, w: 620, h: 682 });
  assert.deepEqual(embedRect(undefined, 0, 0), { x: 0, y: 0, w: 1, h: 1 });
});
test('multi-webview is switched on, and the embedded view is created by one app-window-only command', () => {
  assert.match(cargo, /tauri = \{[^}]*"unstable"/);
  assert.match(rs, /fn os_view\(app: AppHandle, webview: tauri::Webview,/);
  assert.match(rs, /if webview\.label\(\) != "main" \{ return Err\("not allowed"/);
  assert.match(rs, /generate_handler!\[[^\]]*os_view/); assert.match(rs, /\.add_child\(embed_builder\(url\)/);
});
test('the embedded page is only our own site, gets the embed flag and snapshots, and may not navigate elsewhere in the app', () => {
  assert.match(rs, /const EMBED_URL: &str = "https:\/\/omniglass\.org\/\?embed=desktop"/);
  assert.match(rs, /__OMNIGLASS_OS__ = \{ v: 1, embed: 'desktop' \}/);
  assert.match(rs, /\.on_navigation\(embed_nav\)/); assert.match(rs, /for label in \["site", EMBED_LABEL\]/);
  const body = rs.slice(rs.indexOf('fn embed_builder'), rs.indexOf('fn os_view'));
  assert.ok(!/__TAURI__|invoke\(|WebviewUrl::App/.test(body), 'the embedded page is handed no way to call the app');
});
test('no capability reaches the embedded page: nothing is granted to remote addresses or to that view', () => {
  for (const f of readdirSync(capDir)) { const t = readFileSync(new URL(f, capDir), 'utf8'); assert.ok(!/"remote"|site-embed|"webviews"/.test(t), f); }
});
test('commands that build a window or view are async, so Windows does not freeze the UI thread', () => {
  assert.match(rs, /async fn os_view\(/); assert.match(rs, /async fn open_site\(/);
});
test('the pill falls back to the separate website window and keeps the view across resizes', () => {
  assert.match(js, /openWeb\(\{ invoke, args: \{ mode, \.\.\.r \} \}\)/); assert.match(js, /if \(!quiet\) invoke\('open_site'\)/);
  assert.match(js, /invoke\('os_view', \{ mode: 'local', \.\.\.r \}\)/); // a half-made view is hidden before the separate window opens
  assert.match(js, /window\.addEventListener\('resize', \(\) => \{ if \(view === 'web'\) showView\('web', true\); \}\)/);
});

test("embedded web companion keeps the keyboard (after page loads, on pointer entry) without a focus loop", () => {
  const rs = readFileSync(new URL("../src-tauri/src/main.rs", import.meta.url), "utf8");
  const js = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
  assert.match(rs, /if EMBED_SHOWN\.load\(Ordering::SeqCst\) && embed_focus_ok\(\) \{ let _ = w\.set_focus\(\); \}/);
  // 1.2.1: never on window focus events (that looped on some PCs: flicker, no typing, close button dead), and every hand-off
  // to the embedded page is rate-limited.
  assert.ok(!/WindowEvent::Focused\(true\)[\s\S]{0,300}set_focus/.test(rs), 'no focus hand-off from window focus events');
  const embedFocus = rs.match(/let _ = (v|w)\.set_focus\(\)/g) || [];
  const limited = rs.match(/embed_focus_ok\(\)[^\n]*let _ = (v|w)\.set_focus\(\)/g) || [];
  const other = (rs.match(/let _ = w\.set_focus\(\);/g) || []).length; // the main window shown from tray/hotkey (not the embed)
  assert.equal(limited.length, 4, 'all four embedded-page hand-offs go through embed_focus_ok');
  assert.ok(embedFocus.length - limited.length <= other);
  assert.match(rs, /fn embed_focus_ok\(\) -> bool \{[\s\S]{0,300}< 1000/);
  assert.match(rs, /fn os_embed_focus\(app: AppHandle, webview: tauri::Webview\)[\s\S]{0,120}if webview\.label\(\) != "main"/);
  assert.match(rs, /generate_handler!\[[^\]]*os_embed_focus/);
  assert.match(js, /addEventListener\('mouseleave'[\s\S]{0,200}invoke\('os_embed_focus'\)/);
});

import { openWeb } from '../src/shell/views.js';
test('web view: one retry, then a short plain error; a failed view is dropped in the Rust command', async () => {
  let calls = 0;
  const ok = await openWeb({ invoke: async () => { if (++calls === 1) throw new Error('window not ready'); }, args: {}, wait: async () => {} });
  assert.deepEqual(ok, { ok: true }); assert.equal(calls, 2);
  const bad = await openWeb({ invoke: async () => { throw 'webview2\nmissing'; }, args: {}, wait: async () => {} });
  assert.equal(bad.ok, false); assert.equal(bad.error, 'webview2 missing');
  const rs = readFileSync(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf8');
  assert.match(rs, /let drop_view = \|app: &AppHandle\|/); assert.match(rs, /Err\(e\) => \{ drop_view\(&app\); return Err\(e\.to_string\(\)\); \}/);
});

test('the app window opens wide enough that minimise, maximise and close are always visible', () => {
  const conf = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8')).app.windows.find((w) => w.label === 'main');
  assert.ok(conf.width >= 1000 && conf.minWidth >= 860 && conf.center === true);
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.wc \{ flex:none; \}/); assert.match(css, /\.tbRight \{ flex:0 1 auto; min-width:0; overflow:hidden; \}/);
});

test('the embedded web view uses the same WebView2 arguments as every other window (a mismatch makes WebView2 refuse it)', () => {
  const rs = readFileSync(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf8');
  const conf = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8')).app.windows.find((w) => w.label === 'main');
  const args = /pub const BROWSER_ARGS: &str = "([^"]+)";/.exec(rs)[1];
  assert.equal(conf.additionalBrowserArgs, args);
  const embed = rs.slice(rs.indexOf('fn embed_builder'), rs.indexOf('fn embed_builder') + 900);
  assert.match(embed, /\.additional_browser_args\(BROWSER_ARGS\)/);
});
