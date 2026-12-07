import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventTag, ribbonCells, killDeath, syncPill, cleanTheme, THEMES } from '../src/v1/model.js';

test('v1: event tags match the mockup wording', () => {
  assert.equal(eventTag({ type: 'vehicle_destroyed', ownKill: true, ownerId: '0' }).tag, 'Hostile down');
  assert.equal(eventTag({ type: 'vehicle_destroyed', ownKill: true, ownerId: '9' }).tag, 'PvP kill');
  assert.equal(eventTag({ type: 'vehicle_destroyed', ownShip: true }).tag, 'Ship lost');
  assert.equal(eventTag({ type: 'incapacitated', dead: true }).tag, 'Died');
  assert.equal(eventTag({ type: 'jurisdiction' }).tag, 'Location change');
  assert.equal(eventTag({ type: 'mission_end', completion: 'Fail' }).tag, 'Mission fail');
  assert.equal(eventTag({}).tag, 'Log');
});

test('v1: seven TODAY cells, kill/death numbers, sync pill and themes', () => {
  const s = { blueprints: 2, contracts: 3, missionsDone: 1, playerKills: 1, enemyKills: 6, shipsLost: 1, deaths: 2 };
  assert.deepEqual(ribbonCells(s).map((c) => c.v), [2, 3, 1, 1, 6, 1, 2]);
  assert.equal(ribbonCells(null).length, 7);
  assert.deepEqual(killDeath(s), { pve: 6, pvp: 1, deaths: 2, kills: 7, kd: 3.5, share: 7 / 9 });
  assert.equal(killDeath({}).kd, null);
  assert.deepEqual(syncPill({ linked: true, syncOn: true, pending: 0, channel: 'live', build: '4.10.3' }), { text: 'Synced · LIVE 4.10.3 · 0 waiting', cls: 'ok', open: false });
  assert.equal(syncPill({ linked: false }).open, true);
  assert.equal(syncPill({ linked: true, syncOn: true, pending: 3 }).text, 'Syncing · LIVE · 3 waiting');
  assert.equal(cleanTheme('nope'), 'royal-bureau'); assert.equal(cleanTheme(null), 'royal-bureau');
});

test('themes: the same ten as omniglass.org, each with colours and a picker entry; retired and old names open Royal Bureau', async () => {
  const { readFileSync } = await import('node:fs');
  const SITE = ['royal-bureau', 'drake-hazard', 'aegis-navy', 'origin-gilt', 'rsi-blue', 'misc-teal', 'anvil-olive', 'crusader-sky', 'argo-utility', 'banu-violet'];
  assert.deepEqual(THEMES.map(([k]) => k), SITE);
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8'), html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
  for (const [id, name, group] of THEMES) {
    assert.equal(cleanTheme(id), id);
    if (id !== 'royal-bureau') assert.ok(css.includes(`html[data-theme="${id}"] { --bronze:`), id); // royal-bureau is the default palette
    assert.ok(html.includes(`<option value="${id}">${name}</option>`), id);
    if (group) assert.ok(html.includes(`<optgroup label="${group}">`));
  }
  for (const old of ['bureau-amber', 'polar-ice', 'reactor-phosphor', 'night-ops-red', 'crusader-ice', 'drake-phosphor']) assert.equal(cleanTheme(old), 'royal-bureau', old);
  for (const gone of ['polar-ice', 'reactor-phosphor', 'night-ops-red']) assert.ok(!css.includes(`html[data-theme="${gone}"]`), gone);
  assert.equal((html.match(/<option value="[a-z-]+">[^<]+<\/option>/g) || []).filter((o) => SITE.some((id) => o.includes(`"${id}"`))).length, 10);
});

test('reputation: Affinity ladders are not shown', async () => {
  const { parseLadders } = await import('../src/reputation/model.js');
  const j = { build: 'x', ladders: [{ id: 'a', faction: 'Ruto', scope: 'Affinity', standings: [{ name: 'Neutral', min: 0 }] }, { id: 'b', faction: 'Covalex', scope: 'Hauling', standings: [{ name: 'Rookie', min: 0 }] }] };
  const r = parseLadders(JSON.stringify(j));
  assert.deepEqual(r.ladders.map((l) => l.faction), ['Covalex']);
});

test('the main window opens on launch (the tray is extra), unless started with --hidden', async () => {
  const { readFileSync } = await import('node:fs');
  const rs = readFileSync(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf8');
  assert.match(rs, /if !std::env::args\(\)\.any\(\|a\| a == "--hidden"\) \{ show_main\(app\.handle\(\)\); \}/);
});
