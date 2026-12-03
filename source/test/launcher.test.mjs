import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLauncher, gameLogFor, describeInstall } from '../src/data/launcher.js';

const P = 'C:\\\\Program Files\\\\Roberts Space Industries\\\\StarCitizen';
const log = [
  `{ "t":"2026-10-20 23:42:00.455", "[main][info] ": "[PatcherPhase] Delta update completed (SC LIVE 4.10.2-live.12913470) in ${P}\\\\LIVE"  },`,
  `{ "t":"2026-10-21 18:56:30.283", "[main][info] ": "[Launcher::launch] Launching Star Citizen LIVE from (${P}\\\\LIVE)"  },`,
  `{ "t":"2026-11-01 10:00:00.000", "[main][info] ": "[PatcherPhase] Delta update completed (SC LIVE 4.10.3-live.13165946) in ${P}\\\\LIVE"  },`,
  `{ "t":"2026-11-02 10:00:00.000", "[main][info] ": "[PatcherPhase] Delta update completed (SC PTU 5.0.0-ptu.13055118) in ${P}\\\\PTU"  },`,
  `{ "t":"2026-11-03 09:00:00.000", "[main][info] ": "[API] request: https://robertsspaceindustries.com/api/launcher/v3/games/library"  },`,
  `{ "t":"2026-11-03 09:01:00.000", "[main][info] ": "[Launcher::launch] Launching Star Citizen PTU from (${P}\\\\PTU)"  },`,
].join('\n');

test('launcher log: latest version per channel, folders, and the channel launched last', () => {
  const r = parseLauncher(log);
  assert.deepEqual(r.installs.LIVE, { version: '4.10.3', tag: 'live', changelist: '13165946', dir: 'C:\\Program Files\\Roberts Space Industries\\StarCitizen\\LIVE' });
  assert.deepEqual(r.installs.PTU, { version: '5.0.0', tag: 'ptu', changelist: '13055118', dir: 'C:\\Program Files\\Roberts Space Industries\\StarCitizen\\PTU' });
  assert.deepEqual(r.last, { channel: 'PTU', dir: 'C:\\Program Files\\Roberts Space Industries\\StarCitizen\\PTU' });
});
test('a launch line alone still gives a folder; other channels with dashes parse; junk is ignored', () => {
  const r = parseLauncher(`"[main][info] ": "[Launcher::launch] Launching Star Citizen TECH-PREVIEW from (D:\\\\Games\\\\SC\\\\TECH-PREVIEW)"\nnot a log line\n\n`);
  assert.equal(r.installs['TECH-PREVIEW'].dir, 'D:\\Games\\SC\\TECH-PREVIEW'); assert.equal(r.installs['TECH-PREVIEW'].version, '');
  assert.deepEqual(parseLauncher(''), { last: null, installs: {} }); assert.deepEqual(parseLauncher(null), { last: null, installs: {} });
});
test('Game.log path and the bar text', () => {
  const r = parseLauncher(log);
  assert.equal(gameLogFor(r, 'ptu'), 'C:\\Program Files\\Roberts Space Industries\\StarCitizen\\PTU\\Game.log');
  assert.equal(gameLogFor(r, 'live'), 'C:\\Program Files\\Roberts Space Industries\\StarCitizen\\LIVE\\Game.log');
  assert.equal(gameLogFor(r, 'hotfix'), '');
  assert.equal(describeInstall(r, 'live'), 'Installed LIVE: 4.10.3 (changelist 13165946)'); assert.equal(describeInstall(r, 'hotfix'), '');
});
