import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const rs = readFileSync(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf8');
test('the app window has both web companion buttons, wired to their commands', () => {
  assert.match(html, /id="openSite"/); assert.match(html, /id="openSiteBrowser"/);
  assert.match(js, /invoke\('open_site'\)/); assert.match(js, /invoke\('open_site_browser'\)/);
});
test('the tray opens the app window; the website is a menu entry and a button', () => {
  assert.match(rs, /show_main\(tray\.app_handle\(\)\)/);
  assert.match(rs, /"site" => show_site\(app\)/);
  assert.match(rs, /generate_handler!\[[^\]]*open_site, open_site_browser, open_link/);
  assert.equal((rs.match(/window\.label\(\) != "main"/g) || []).length, 22); // only the app window may ask (plus four upkeep commands) (open_site, open_site_browser, read_launcher_log, scmdb_listen, scmdb_stop, p4k_check, scan_backups, four fieldnotes commands)
});

test('the launcher log is read by one fixed-path command, only for the app window, and wired into the data bar', () => {
  assert.match(rs, /fn read_launcher_log\(window: tauri::Webview\)/);
  assert.match(rs, /join\("rsilauncher"\)\.join\("logs"\)\.join\("log\.log"\)/);
  assert.match(js, /read_launcher_log/); assert.match(html, /id="installState"/);
  assert.match(rs, /generate_handler!\[[^\]]*read_launcher_log/);
});

test('the watch-install selector lists launcher channels and points the log reader at the chosen one', () => {
  assert.match(html, /id="watchInstall"/); assert.match(js, /\$\('watchInstall'\)\.addEventListener\('change'/); assert.match(js, /fillInstalls\(/);
});

test('events filter and settings backup are wired', () => {
  for (const id of ['evQ', 'evTone', 'evCopy', 'bkMake', 'bkRestore', 'bkText']) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(js, /filterEvents\(events, describe/); assert.match(js, /parseBackup\(/); assert.match(js, /buildBackup\(/);
  assert.ok(!/link\.json/.test(readFileSync(new URL('../src/backup/settings.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '').split('BACKUP_FILES =')[1].split(';')[0]));
});

test('read-again button restarts the tail; the empty line says when a filter is the reason', () => {
  assert.match(html, /id="reread"/); assert.match(js, /\$\('reread'\)\.addEventListener\('click', \(\) => invoke\('start_tail'\)/); assert.match(js, /No events match this filter/);
});

test('the website wishlist is read on a timer and after linking, and fills the overlay list after your pins', () => {
  assert.match(html, /id="wishState"/); assert.match(js, /link\.wishlist\(\)/); assert.match(js, /wishKeys\(/); assert.match(js, /watch: \[\.\.\.watch, \.\.\.wishes\]/); assert.match(js, /setInterval\(refreshWishlist/);
});

test('the logo is the official mark inlined as a data: PNG, and the empty-state art is inline SVG', () => {
  // images are inlined: the packaged app's file image loading was unreliable, and the CSP allows only 'self' and data: images
  assert.match(html, /<img class="tbMark" src="data:image\/png;base64,[A-Za-z0-9+\/=]+"[^>]*data-tauri-drag-region/);
  assert.match(html, /id="emptyArt"[^>]*><svg[^>]*viewBox="0 0 640 260"/);
  assert.ok(!/<img[^>]*src="(?!data:image\/png;base64,)/.test(html), 'every image is a data: PNG');
  assert.ok(!/lensGlow/.test(html), 'the legacy logo art is gone');
  assert.match(js, /\$\('emptyArt'\)\.classList\.toggle/);
});

test('scmdb live sync is wired, off by default, and the secret is never backed up', async () => {
  const { readFileSync } = await import('node:fs');
  const js = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
  const rs = readFileSync(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf8');
  for (const id of ['sdOn', 'sdNew', 'sdCopy', 'sdUrl', 'sdMsg', 'scmdbBox']) assert.ok(html.includes(`id="${id}"`), id);
  assert.ok(!/id="sdOn"[^>]*checked/.test(html));
  assert.ok(js.includes("listen('scmdb-event'") && js.includes("invoke('scmdb_listen'") && js.includes("invoke('scmdb_stop'"));
  assert.ok(rs.includes('scmdb_listen, scmdb_stop') && rs.includes('"scmdb.json"') && rs.includes('window.label() != "main"'));
  const bk = readFileSync(new URL('../src/backup/settings.js', import.meta.url), 'utf8');
  assert.ok(!bk.includes('scmdb'));
});

test('events from a test server are shown but not queued for sending, and the choice is on the page', () => {
  assert.ok(html.includes('id="skipTest"') && html.includes('id="envState"'));
  assert.match(js, /if \(!\(skipTest && isTestEnv\(logEnv\)\)\) link\.enqueue\(ev\)/);
  assert.match(js, /logEnv = null/);
});

test('the Data.p4k reader is read-only, limited to one allowed file, and the check is wired', () => {
  const p4k = readFileSync(new URL('../src-tauri/src/p4k.rs', import.meta.url), 'utf8');
  const cargo = readFileSync(new URL('../src-tauri/Cargo.toml', import.meta.url), 'utf8');
  assert.match(p4k, /pub const ALLOWED: \[&str; 1\] = \["data\/localization\/english\/global\.ini"\]/);
  assert.ok(!/File::create|OpenOptions|fs::write|remove_file|TcpStream|ureq/.test(p4k.split('#[cfg(test)]')[0]), 'reader writes nothing and uses no network');
  for (const c of ['aes = ', 'cbc = ', 'ruzstd = ']) assert.ok(cargo.includes(c), c);
  assert.ok(rs.includes('mod p4k;') && rs.includes('scan_backups, fieldnotes_status, fieldnotes_preview, fieldnotes_apply, fieldnotes_rollback, upkeep_status, upkeep_borderless, upkeep_shaders, upkeep_shader_clear, keybinds_list, keybinds_backup, keybinds_restore]'));
  assert.ok(js.includes("invoke('p4k_check'") && html.includes('id="p4kGo"'));
});

test('sections sit in a bottom dock and the checks live in the Settings tab', () => {
  assert.match(html, /<nav id="dock" class="dock"/);
  for (const id of ['tabEvents', 'tabBp', 'tabMin', 'tabRep', 'tabSet']) assert.ok(html.includes(`id="${id}"`), id);
  const set = html.slice(html.indexOf('id="paneSet"'), html.indexOf('<footer>'));
  for (const id of ['p4kBox', 'scmdbBox', 'backupBox']) assert.ok(set.includes(`id="${id}"`), `${id} is in the Settings pane`);
  assert.ok(js.includes("['tabSet', 'paneSet']"));
});

test('the window draws its own glass title bar, with window rights for the main window only', () => {
  const conf = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
  const w = conf.app.windows[0];
  assert.equal(w.decorations, false); assert.equal(w.transparent, true); assert.equal(w.windowEffects, undefined, 'no OS effect: it brightens and lags');
  const cap = JSON.parse(readFileSync(new URL('../src-tauri/capabilities/main-window.json', import.meta.url), 'utf8'));
  assert.deepEqual(cap.windows, ['main']);
  assert.ok(cap.permissions.includes('core:window:allow-start-dragging') && cap.permissions.includes('core:window:allow-close'));
  for (const id of ['wMin', 'wMax', 'wClose', 'glass']) assert.ok(html.includes(`id="${id}"`), id);
  assert.ok(html.includes('data-tauri-drag-region') && js.includes('toggleMaximize'));
});

test('older logs are scanned read-only through one app-window command', () => {
  const ls = readFileSync(new URL('../src-tauri/src/logscan.rs', import.meta.url), 'utf8').split('#[cfg(test)]')[0];
  assert.ok(!/File::create|OpenOptions|fs::write|remove_file|TcpStream/.test(ls), 'reads only');
  assert.ok(ls.includes('"Game Build("') && ls.includes('logbackups'));
  assert.ok(js.includes("invoke('scan_backups'") && html.includes('id="oldGo"') && html.includes('id="oldAll"') && html.slice(html.indexOf('id="paneSet"')).includes('id="oldLogBox"'));
});

test('Field Notes is opt-in, touches only two game files plus its own folder, and refuses while the game runs', () => {
  const fnrs = readFileSync(new URL('../src-tauri/src/fieldnotes.rs', import.meta.url), 'utf8').split('#[cfg(test)]')[0];
  assert.ok(!/TcpStream|ureq|Command::new\("(?!tasklist)/.test(fnrs), 'no network, no other programs');
  assert.ok(fnrs.includes('user.cfg') && fnrs.includes('global.ini') && fnrs.includes('OmniGlass-FieldNotes'));
  assert.equal((rs.match(/fieldnotes::game_running\(\)/g) || []).length, 7); // status, apply and rollback all look, and so do the upkeep status, borderless and shader commands
  assert.ok((rs.match(/game_running\(\) \{ return Err/g) || []).length === 5, 'apply, rollback, the two upkeep writes and the vault restore refuse while the game runs');
  const set = html.slice(html.indexOf('id="paneSet"'), html.indexOf('<footer>'));
  assert.ok(set.includes('id="fnBox"') && /id="fnOn" type="checkbox"(?! checked)/.test(set), 'in Settings and off by default');
  assert.ok(js.includes("invoke('fieldnotes_apply'") && js.includes("invoke('fieldnotes_rollback'"));
});

test('links open in the default browser: new-tab links in the website views, and every link in the app window', () => {
  // target="_blank" and window.open never reach on_navigation, so both website views need a new-window handler.
  assert.equal((rs.match(/\.on_new_window\(new_window\)/g) || []).length, 2);
  assert.match(rs, /fn new_window\(url: Url, _features: tauri::webview::NewWindowFeatures\) -> NewWindowResponse<tauri::Wry> \{\s*open_in_browser\(&url\);\s*NewWindowResponse::Deny/);
  // Only web and e-mail links leave the app; no file:, javascript: or custom schemes.
  assert.match(rs, /fn opens_outside\(scheme: &str\) -> bool \{\s*matches!\(scheme, "https" \| "http" \| "mailto"\)/);
  assert.match(rs, /fn open_in_browser\(url: &Url\) \{\s*if !opens_outside\(url\.scheme\(\)\)/);
  assert.match(rs, /fn open_link\(window: tauri::Webview, url: String\)[\s\S]{0,80}window\.label\(\) != "main"/);
  assert.match(js, /closest\('a\[href\]'\)/); assert.match(js, /invoke\('open_link', \{ url: a\.href \}\)/);
});
