import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const rs = readFileSync(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf8');
const br = readFileSync(new URL('../src-tauri/src/bridge.rs', import.meta.url), 'utf8');
const js = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
const live = br.slice(0, br.indexOf('#[cfg(test)]'));

test('a page must pair before it joins, hears anything or can ask for anything', () => {
  assert.match(live, /let mut id: Option<usize> = None;/); assert.match(live, /id = Some\(hub\.add\(writer\.clone\(\)\)\)/);
  assert.equal((live.match(/hub\.add\(/g) || []).length, 1);
  assert.match(live, /if !authed \{[\s\S]*auth\.gate\(&t, Instant::now\(\)\)[\s\S]*Gate::Deny\(locked\)/);
  assert.match(live, /close_frame\(1008\)/); assert.match(live, /const MAX_FAILS: u32 = 5;/); assert.match(live, /const LOCKOUT: Duration = Duration::from_secs\(60\);/);
  assert.match(live, /fn same\(/); assert.match(live, /pub fn serve\(listener: TcpListener, hub: Arc<Hub>, stop: Arc<AtomicBool>, on_msg: Handler, auth: Arc<Auth>\)/);
});
test('the code and the secret are made by the app window with real randomness and handed to the server only when the link is on', () => {
  assert.match(js, /crypto\.getRandomValues/); assert.ok(!/Math\.random/.test(js.slice(js.indexOf('const BG_ALPHA'), js.indexOf('const BG_ALPHA') + 2500)));
  assert.match(js, /invoke\('bridge_set', \{ on: bgOn\(\), \.\.\.\(bgOn\(\) \? bgCreds\(\) : \{\}\) \}\)/);
  assert.match(rs, /bridge::Auth::new\(code\.as_deref\(\)\.unwrap_or\(""\), secret\.as_deref\(\)\.unwrap_or\(""\)\)\?/);
  const a = (br.match(/pub const ALPHABET: &str = "([A-Z0-9]+)";/) || [])[1]; assert.equal(a, (js.match(/BG_ALPHA = '([A-Z0-9]+)'/) || [])[1]); assert.equal(a.length, 31);
});
test('the code is shown in the one Link box in Settings, copied when renewed, and a new one signs everyone out', () => {
  assert.match(html, /id="bgCode"/); assert.match(html, /id="bgCopy"/); assert.match(html, /id="bgNew"/);
  const link = html.slice(html.indexOf('<section class="setCard" id="link"'), html.indexOf('</section>', html.indexOf('<section class="setCard" id="link"')));
  assert.ok(link.includes('id="bgCode"'), 'the pairing code sits in Settings › Profile & sync › Link');
  assert.match(js, /navigator\.clipboard\.writeText\(bgShow\(\)\)/);
  assert.match(js, /\$\('bgNew'\)\.addEventListener\('click', async \(\) => \{ bgMake\(\); await bgApply\(\); await bgCopy\(\); \}\)/);
  assert.match(html, /New code signs every paired browser out/);
});
