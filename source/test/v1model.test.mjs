import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventTag, ribbonCells, killDeath, syncPill, cleanTheme, THEMES } from '../src/v1/model.js';

test('v1: event tags match the mockup wording', () => {
  assert.equal(eventTag({ type: 'vehicle_destroyed', ownKill: true, ownerId: '0' }).tag, 'HOSTILE DOWN');
  assert.equal(eventTag({ type: 'vehicle_destroyed', ownKill: true, ownerId: '9' }).tag, 'PVP KILL');
  assert.equal(eventTag({ type: 'vehicle_destroyed', ownShip: true }).tag, 'SHIP LOST');
  assert.equal(eventTag({ type: 'incapacitated', dead: true }).tag, 'DIED');
  assert.equal(eventTag({ type: 'jurisdiction' }).tag, 'LOCATION CHANGE');
  assert.equal(eventTag({ type: 'mission_end', completion: 'Fail' }).tag, 'MISSION FAIL');
  assert.equal(eventTag({}).tag, 'LOG');
});

test('v1: seven TODAY cells, kill/death numbers, sync pill and themes', () => {
  const s = { blueprints: 2, contracts: 3, missionsDone: 1, playerKills: 1, enemyKills: 6, shipsLost: 1, deaths: 2 };
  assert.deepEqual(ribbonCells(s).map((c) => c.v), [2, 3, 1, 1, 6, 1, 2]);
  assert.equal(ribbonCells(null).length, 7);
  assert.deepEqual(killDeath(s), { pve: 6, pvp: 1, deaths: 2, kills: 7, kd: 3.5, share: 7 / 9 });
  assert.equal(killDeath({}).kd, null);
  assert.deepEqual(syncPill({ linked: true, syncOn: true, pending: 0, channel: 'live', build: '4.10.3' }), { text: 'SYNCED · LIVE 4.10.3 · 0 WAITING', cls: 'ok', open: false });
  assert.equal(syncPill({ linked: false }).open, true);
  assert.equal(syncPill({ linked: true, syncOn: true, pending: 3 }).text, 'SYNCING · LIVE · 3 WAITING');
  assert.equal(cleanTheme('nope'), 'bureau-amber'); assert.equal(cleanTheme(null), 'bureau-amber');
});

test('themes: the same thirteen as omniglass.org, each with colours and a picker entry; old names still open', async () => {
  const { readFileSync } = await import('node:fs');
  const SITE = ['bureau-amber', 'polar-ice', 'reactor-phosphor', 'night-ops-red', 'drake-hazard', 'aegis-navy', 'origin-gilt', 'rsi-blue', 'misc-teal', 'anvil-olive', 'crusader-sky', 'argo-utility', 'banu-violet'];
  assert.deepEqual(THEMES.map(([k]) => k), SITE);
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8'), html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
  for (const [id, name, group] of THEMES) {
    assert.equal(cleanTheme(id), id);
    if (id !== 'bureau-amber') assert.ok(css.includes(`html[data-theme="${id}"] { --bronze:`), id); // bureau-amber is the default palette
    assert.ok(html.includes(`<option value="${id}">${name}</option>`), id);
    if (group) assert.ok(html.includes(`<optgroup label="${group}">`));
  }
  assert.equal(cleanTheme('crusader-ice'), 'polar-ice');
  assert.equal(cleanTheme('drake-phosphor'), 'reactor-phosphor');
  assert.equal((html.match(/<option value="[a-z-]+">[^<]+<\/option>/g) || []).filter((o) => SITE.some((id) => o.includes(`"${id}"`))).length, 13);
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
