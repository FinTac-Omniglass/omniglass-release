import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appName, describeCheck } from '../src/update/panel.js';
import { latestJson, assetName } from '../tools/release/latest-json.mjs';
import { setPubkey } from '../tools/release/updater-key.mjs';
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const rs = read('src-tauri/src/main.rs'), html = read('src/index.html'), js = read('src/main.js');
const conf = JSON.parse(read('src-tauri/tauri.conf.json'));

test('the app is called OmniGlass OS [version] in the window title, the title bar and the tray', () => {
  assert.equal(appName('0.2.2'), 'OmniGlass OS [0.2.2]'); assert.equal(appName('0.2.2', true), 'OmniGlass OS [0.2.2 dev]'); assert.equal(appName('x'), 'OmniGlass OS');
  assert.match(rs, /format!\("OmniGlass OS \[\{\}\{\}\]", app\.package_info\(\)\.version/);
  assert.match(rs, /w\.set_title\(&app_name\(app\.handle\(\)\)\)/); assert.match(rs, /\.tooltip\(app_name\(app\.handle\(\)\)\)/);
  assert.match(js, /document\.title = appName\(appVersion, devBuild\); \$\('tbTitle'\)\.textContent = document\.title;/); // 1.6: shown as written, in sentence case
  assert.equal(conf.app.windows[0].title, 'OmniGlass OS');
  assert.equal(conf.productName, 'OmniGlass OS', 'v1 has its own install folder and installer name, so it never replaces a 0.2.x install');
});

test('the game-data button says what it does', () => {
  assert.match(html, /<button id="dataRefresh"[^>]*>Refresh game data<\/button>/);
  for (const f of ['src/index.html', 'src/main.js', 'src/shell/sync.js', 'src/blueprints/model.js', 'src/reputation/model.js']) assert.ok(!/check for updates/i.test(read(f)), f);
});

test('updates come from the GitHub releases, signed, installed over this version; dev builds never update', () => {
  assert.deepEqual(conf.plugins.updater.endpoints, ['https://omniglass.org/latest.json']);
  assert.equal(conf.plugins.updater.windows.installMode, 'passive'); assert.equal(conf.bundle.createUpdaterArtifacts, true);
  assert.equal(typeof conf.plugins.updater.pubkey, 'string');
  assert.match(read('src-tauri/Cargo.toml'), /^tauri-plugin-updater = "2"/m); assert.match(rs, /\.plugin\(tauri_plugin_updater::Builder::new\(\)\.build\(\)\)/);
  for (const f of ['app_update_check', 'app_update_install']) {
    const body = rs.slice(rs.indexOf(`async fn ${f}(`)); const head = body.slice(0, body.indexOf('use tauri_plugin_updater'));
    assert.match(head, /if window\.label\(\) != "main" \{ return Err/, f); assert.match(head, /if DEV_BUILD \{ return Err/, f);
  }
  assert.match(rs, /generate_handler!\[dev_build, app_version, app_update_check, app_update_install, /);
  assert.ok(!JSON.stringify(read('src-tauri/capabilities/default.json')).includes('updater:'), 'the page cannot call the updater plugin directly, only our two commands');
});

test('the window offers a new version once per start and in Settings; text only', () => {
  assert.deepEqual(describeCheck({ current: '0.2.2', latest: null }), { text: 'You have the newest version (0.2.2).', offer: '' });
  assert.deepEqual(describeCheck({ current: '0.2.2', latest: '0.2.3' }), { text: 'OmniGlass OS 0.2.3 is available (you have 0.2.2).', offer: '0.2.3' });
  assert.equal(describeCheck({ current: '0.2.2', latest: '<b>9</b>' }).offer, '');
  for (const id of ['updOffer', 'updOfferYes', 'updOfferNo', 'updBox', 'updCheck', 'updInstall', 'updMsg', 'updCurrent']) assert.ok(html.includes(`id="${id}"`), id);
  const ui = read('src/update/panel.js');
  assert.doesNotMatch(ui, /innerHTML|insertAdjacentHTML|fetch\(|https?:\/\//);
});

test('release helpers: latest.json points at the release installer; only a public key goes into the config', () => {
  const sig = 'dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkK';
  const j = latestJson({ version: '0.2.3', signature: sig + '\n', notes: '## 0.2.3\nThings.\n\nSHA-256: `abc`', date: '2026-11-18T00:00:00.000Z' });
  assert.deepEqual(j, { version: '0.2.3', notes: '## 0.2.3\nThings.', pub_date: '2026-11-18T00:00:00.000Z', platforms: { 'windows-x86_64': { signature: sig, url: 'https://github.com/FinTac-Omniglass/omniglass-release/releases/download/v0.2.3/' + assetName('0.2.3') } } });
  assert.throws(() => latestJson({ version: 'v0.2', signature: sig })); assert.throws(() => latestJson({ version: '0.2.3', signature: '' }));
  const pub = Buffer.from('untrusted comment: minisign public key: ABCDEF\nRWQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\n').toString('base64');
  const priv = Buffer.from('untrusted comment: rsign encrypted secret key\nRWRTAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\n').toString('base64');
  assert.equal(JSON.parse(setPubkey('{"plugins":{"updater":{"pubkey":"x"}}}', pub)).plugins.updater.pubkey, pub);
  assert.throws(() => setPubkey('{}', priv), /private key/); assert.throws(() => setPubkey('{}', 'short'));
  const ig = read('.gitignore'); assert.match(ig, /^latest\.json$/m); assert.match(ig, /^\*\.exe\.sig$/m);
});

import { plainNotes, shouldPop, RECHECK_MS } from '../src/update/panel.js';
test('update pop-up: shows the new version and its notes once, can be skipped, and the app looks again every six hours', () => {
  assert.equal(plainNotes('# OmniGlass OS 1.4.4\n\nIntro.\n\n## Window\n- Wider.\n- Centred.\n'), 'Intro.\n\nWindow\n• Wider.\n• Centred.');
  assert.ok(plainNotes('x '.repeat(2000)).length <= 1501);
  assert.equal(shouldPop('1.4.5', '', ''), true);
  assert.equal(shouldPop('1.4.5', '1.4.5', ''), false); // skipped by the player
  assert.equal(shouldPop('1.4.5', '', '1.4.5'), false); // already shown in this run
  assert.equal(shouldPop('', '', ''), false);
  assert.equal(RECHECK_MS, 21600000);
  for (const id of ['updDialog', 'updNotes', 'updNow', 'updLater', 'updSkip']) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(read('src/update/panel.js'), /textContent = plainNotes\(notes\)/); // notes are shown as text, never as markup
  assert.match(read('tools/release/latest-json.mjs'), /release\/notes-\$\{v\}\.md/);
});
