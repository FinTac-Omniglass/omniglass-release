import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const rs = readFileSync(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf8');
const br = readFileSync(new URL('../src-tauri/src/bridge.rs', import.meta.url), 'utf8');
const js = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');

test('the bridge listens on this PC only and takes one origin: our own site', () => {
  assert.match(br, /Ipv4Addr::LOCALHOST/); assert.match(br, /pub const ORIGIN: &str = "https:\/\/omniglass\.org";/);
  assert.match(br, /r\.origin\.as_deref\(\) != Some\(ORIGIN\)/); assert.match(br, /Verdict::Refuse\(421\)/);
  assert.ok(!/0\.0\.0\.0|UNSPECIFIED/.test(br));
});
test('the bridge module reads and writes no files, starts no programs and makes no network requests of its own', () => {
  const code = br.slice(0, br.indexOf('#[cfg(test)]')).split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  for (const bad of ['std::fs', 'File::', 'Command', 'process::', 'TcpStream::connect', 'ureq', 'UdpSocket', 'unsafe', 'extern ']) assert.ok(!code.includes(bad), bad);
});
test('only three messages do anything, the watch key is plain, and the app window checks it again', () => {
  assert.match(rs, /"hello" =>/); assert.match(rs, /"get" =>/); assert.match(rs, /"watch" =>/); assert.match(rs, /_ => serde_json::json!\(\{ "t": "error"/);
  assert.match(rs, /b\.is_ascii_lowercase\(\) \|\| b\.is_ascii_digit\(\)/);
  assert.match(js, /\^\[a-z0-9\]\{1,100\}\$/); assert.match(js, /\(bp\?\.items\(\) \|\| \[\]\)\.some\(\(i\) => i\.key === r\.key\)/);
  assert.ok(!/emit_to\("main", "bridge-request"[^;]*write_store/.test(rs));
});
test('it is on unless the player switches it off (opt-out), and only the app window may ask', () => {
  assert.match(js, /localStorage\.getItem\('og\.bridge'\) !== '0'/); assert.match(html, /<span class="setRowT">Website can connect<\/span>.*?<input id="bgOn" type="checkbox">/);
  assert.match(rs, /fn bridge_set\(app: AppHandle, webview: tauri::Webview,/); assert.match(rs, /fn bridge_clients\(webview: tauri::Webview,/);
  assert.equal((rs.match(/webview\.label\(\) != "main"/g) || []).length >= 3, true);
  assert.match(rs, /generate_handler!\[(?:\w+, )*bridge_set, bridge_clients, os_view/);
});
test('new snapshots are pushed to connected pages, and the page is told what the link can do', () => {
  assert.match(rs, /hub\.broadcast\(&format!\("\{\{\\"t\\":\\"snapshot\\"/);
  assert.match(html, /port 47841/); assert.match(html, /accepts only connections that come from omniglass\.org/); assert.match(html, /no files, no settings, no game access/);
});
test('one pairing links both: the page may hand over a profile code, the window checks it and pairs', () => {
  assert.match(rs, /"link" => \{/); assert.match(rs, /fn link_code_ok\(code: &str\) -> bool/);
  assert.match(js, /r\.op === 'link' && typeof r\.code === 'string' && \/\^\[A-Z0-9\]\{4\}-\?\[A-Z0-9\]\{4\}\$\/\.test\(r\.code\)/);
  assert.match(js, /link\.pairFromSite\(r\.code\)/);
});
