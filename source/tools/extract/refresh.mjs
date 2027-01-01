// One command to rebuild every data file for a game channel after a patch:
//   node tools/extract/refresh.mjs            LIVE  (reads <install>/LIVE/Data.p4k, writes out/live/)
//   node tools/extract/refresh.mjs ptu        PTU   (reads <install>/PTU/Data.p4k,  writes out/ptu/)
//   node tools/extract/refresh.mjs live 4.10.3  same, labelling the data with the launcher's public version (the manifest only has the internal one)
// It reads the game's Data.p4k and build_manifest.id and writes only into out/. Set SC_ROOT if the game is installed elsewhere,
// SC_BUILD to override the detected version. Nothing here touches the game folder.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The version number out of build_manifest.id (any layout that mentions it) or '' when none is found. */
export function parseBuild(text) {
  // The manifest's own Version is internal ("4.10.200.58746" is public 4.10.2): a patch of 100 or more is hundreds-based.
  const pick = (v) => { const m = typeof v === 'string' ? /(\d+)\.(\d+)\.(\d+)/.exec(v) : null; return m ? `${m[1]}.${m[2]}.${+m[3] >= 100 ? Math.floor(+m[3] / 100) : m[3]}` : ''; };
  try {
    const j = JSON.parse(text), d = j?.Data ?? j ?? {};
    return pick(d.Version) || pick(d.Branch) || pick(JSON.stringify(j));
  } catch { return pick(String(text)); }
}

/** The Perforce changelist number (the id the launcher shows after "-live."), or '' when absent. */
export function parseChange(text) {
  try { const d = JSON.parse(text)?.Data ?? {}; return String(d.RequestedP4ChangeNum || '').replace(/\D/g, ''); }
  catch { return /(\d{6,})/.exec(String(text))?.[1] || ''; }
}

const ROOT = process.env.SC_ROOT || 'C:/Program Files/Roberts Space Industries/StarCitizen';
const STEPS = ['factions', 'app-blueprints', 'site-blueprints', 'site-locations', 'mining', 'weapons', 'lab-parts'];

function main() {
  const channel = (process.argv[2] || 'live').toLowerCase();
  if (!['live', 'ptu'].includes(channel)) { console.error('usage: node tools/extract/refresh.mjs [live|ptu]'); return 2; }
  const dir = `${ROOT}/${channel.toUpperCase()}`, p4k = `${dir}/Data.p4k`;
  if (!existsSync(p4k)) { console.error(`No Data.p4k at ${p4k}. ${channel === 'ptu' ? 'Is the PTU installed through the launcher?' : 'Set SC_ROOT if the game lives elsewhere.'}`); return 1; }
  let build = process.argv[3] || process.env.SC_BUILD || '', change = '';
  if (existsSync(`${dir}/build_manifest.id`)) {
    const text = readFileSync(`${dir}/build_manifest.id`, 'utf8');
    change = parseChange(text);
    if (!build) build = parseBuild(text);
  }
  if (!build) { console.error('Could not tell the game version. Set it yourself: export SC_BUILD=4.10.3'); return 1; }
  const out = `out/${channel}`;
  mkdirSync(out, { recursive: true });
  console.log(`${channel.toUpperCase()} build ${build}${change ? ` (changelist ${change})` : ''}  ->  ${out}/`);
  const run = (file, args, env = {}) => spawnSync(process.execPath, [fileURLToPath(new URL(file, import.meta.url)), ...args], { stdio: 'inherit', env: { ...process.env, ...env } }).status === 0;
  const p4kEnv = { SC_P4K: p4k };
  for (const [from, to] of [['Data/Game2.dcb', `${out}/Game2.dcb`], ['Data/Localization/english/global.ini', `${out}/global.ini`]]) {
    if (!run('../p4k/cli.mjs', ['get', from, to], p4kEnv)) return 1;
  }
  for (const step of STEPS) if (!run('./run.mjs', [step], { OUT: out, SC_BUILD: build })) { console.error(`Step failed: ${step}`); return 1; }
  console.log(`Done. Files are in ${out}/. Build ${build}${change ? `, changelist ${change}` : ''}.`);
  if (!process.argv[3] && !process.env.SC_BUILD) console.log(`Note: ${build} is the manifest's internal version. If the launcher shows a different public version, re-run with it: node tools/extract/refresh.mjs ${channel} <version>`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1].replace(/\\/g, '/').replace(/^([a-z]):/i, (m) => m)) process.exitCode = main();
else if (process.argv[1] && /refresh\.mjs$/.test(process.argv[1])) process.exitCode = main();
