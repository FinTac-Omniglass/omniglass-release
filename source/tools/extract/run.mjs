// Build derived data files from the extracted game files. Read-only on the game; writes only into out/.
//   node tools/extract/run.mjs locations       ->  out/locations.json (everything)
//   node tools/extract/run.mjs site-locations  ->  out/sc-locations.json (what the site serves)
//   node tools/extract/run.mjs site-blueprints ->  out/sc-blueprints-game.json (what the site serves)
//   node tools/extract/run.mjs app-blueprints ->  out/app-blueprints.json (what the desktop app searches)
//   node tools/extract/run.mjs factions       ->  out/factions.json (factions, reputation ladders)
//   node tools/extract/run.mjs mining          ->  out/mining.json (ores, rock compositions, spawn tables per body)
//   node tools/extract/run.mjs weapons         ->  out/weapons.json (handheld weapon stats: damage per shot, fire rate, magazine; and ship shields, coolers, power plants, quantum drives; item name tags; illegal goods)
//   node tools/extract/run.mjs lab-parts       ->  out/lab-parts.json (ship shields, guns, power plants, coolers, quantum drives by record id, for the website's Avionics Lab)
//   node tools/extract/run.mjs blueprints      ->  out/blueprints.json (recipes, quality ranges, reward pools)
// Inputs: Game2.dcb and global.ini in the output folder (see tools/extract/refresh.mjs, which fetches them).
// The output folder is out/ unless OUT is set (refresh.mjs uses out/live and out/ptu).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { DataCore } from '../dcb/reader.js';
import { parseIni, buildLocations, collect, siteLocations } from './locations.js';
import { collect as collectMissions, collectPairs, collectCoverage, collectSpawns } from './missions.js';
import { collect as collectMining } from './mining.js';
import { collect as collectGear } from './mininggear.js';
import { collect as collectSalvage } from './salvagegear.js';
import { collect as collectFactions, buildLadders } from './factions.js';
import { collect as collectWeapons, gunRates } from './weapons.js';
import { collect as collectComponents } from './components.js';
import { collectNames } from './names.js';
import { collect as collectLabParts, collectArmor } from './labparts.js';
import { collect as collectBlueprints, buildBlueprints, siteBlueprints, appBlueprints } from './blueprints.js';

const what = process.argv[2];
if (!['locations', 'site-locations', 'blueprints', 'site-blueprints', 'mining', 'factions', 'app-blueprints', 'weapons', 'lab-parts'].includes(what)) { console.log('usage: locations | site-locations | blueprints | site-blueprints | mining | factions | app-blueprints | weapons | lab-parts'); process.exit(2); }
const OUT = process.env.OUT || 'out';
mkdirSync(OUT, { recursive: true });
const dc = new DataCore(readFileSync(process.env.DCB || `${OUT}/Game2.dcb`));
const ini = parseIni(readFileSync(process.env.INI || `${OUT}/global.ini`, 'utf8'));
if (what === 'factions') {
  const f = collectFactions(dc, ini);
  mkdirSync(OUT, { recursive: true });
  const ladders = buildLadders(f.scopes, collectMissions(dc, ini), collectPairs(dc, ini));
  writeFileSync(`${OUT}/factions.json`, JSON.stringify({ v: 2, build: process.env.SC_BUILD || '', ...f, ladders }) + '\n');
  console.log(`${f.factions.length} factions, ${f.scopes.length} reputation scopes (${f.scopes.reduce((a, s) => a + s.standings.length, 0)} standings), ${ladders.length} ladders that contracts use`);
  process.exit(0);
}
if (what === 'weapons') {
  const items = collectWeapons(dc).sort((a, b) => a.key.localeCompare(b.key));
  const components = collectComponents(dc);
  const { names, illegal } = collectNames(dc, ini);
  writeFileSync(`${OUT}/weapons.json`, JSON.stringify({ v: 1, build: process.env.SC_BUILD || '', items, components, names, illegal }) + '\n');
  console.log(`${Object.keys(names).length} item names with a tag, ${Object.keys(illegal).length} goods that are illegal somewhere`);
  console.log(`${items.length} handheld weapons with stats, ${components.length} ship components (shields, coolers, power plants, quantum drives)`);
  const gr = gunRates(items, ini, process.env.SC_BUILD || '');
  writeFileSync(`${OUT}/gun-rates.json`, JSON.stringify(gr) + '\n');
  console.log(`${gr.guns.length} ship guns with game-derived fire rates -> ${OUT}/gun-rates.json`);
  process.exit(0);
}
if (what === 'lab-parts') {
  const parts = collectLabParts(dc);
  const armor = collectArmor(dc);
  writeFileSync(`${OUT}/lab-parts.json`, JSON.stringify({ v: 2, build: process.env.SC_BUILD || '', parts, armor }) + '\n');
  const n = {}; for (const p of parts) n[p.t] = (n[p.t] || 0) + 1;
  console.log(`${parts.length} ship parts for the Avionics Lab (${Object.entries(n).map(([k, v]) => `${v} ${k}`).join(', ')}), stock armor for ${armor.length} ships -> ${OUT}/lab-parts.json`);
  process.exit(0);
}
if (what === 'mining') {
  const m = { ...collectMining(dc, ini), ...collectGear(dc, ini), salvage: collectSalvage(dc, ini) };
  const names = new Map(buildLocations(collect(dc, ini), ini).map((l) => [l.key, l.name]));
  for (const p of m.providers) p.bodyName = names.get(p.body) || '';
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/mining.json`, JSON.stringify({ v: 1, build: process.env.SC_BUILD || '', ...m }) + '\n');
  console.log(`${m.elements.length} ore elements, ${m.compositions.length} rock compositions, ${m.providers.length} spawn tables (${m.providers.filter((p) => p.bodyName).length} matched to a named body); ${m.lasers.length} mining lasers, ${m.modules.length} modules, ${m.ships.length} mining ships`);
  process.exit(0);
}
if (what === 'site-blueprints') {
  const { blueprints, pools } = collectBlueprints(dc, ini);
  const contracts = collectMissions(dc, ini);
  const site = siteBlueprints(buildBlueprints(blueprints, pools), process.env.SC_BUILD || '', contracts);
  writeFileSync(`${OUT}/sc-blueprints-game.json`, JSON.stringify(site) + '\n');
  console.log(`${site.list.length} blueprints for the site, ${(JSON.stringify(site).length / 1e6).toFixed(2)} MB; ${contracts.length} reward contracts, ${site.list.filter((b) => b.miss > 0).length} blueprints with at least one unlocking mission`);
  process.exit(0);
}
if (what === 'app-blueprints') {
  const { blueprints, pools } = collectBlueprints(dc, ini);
  const app = appBlueprints(buildBlueprints(blueprints, pools), process.env.SC_BUILD || '', collectMissions(dc, ini), collectCoverage(dc, ini), collectSpawns(dc, ini));
  writeFileSync(`${OUT}/app-blueprints.json`, JSON.stringify(app) + '\n');
  console.log(`${app.items.length} blueprints for the app, ${(JSON.stringify(app).length / 1e6).toFixed(2)} MB, ${app.items.filter((b) => b.m.length).length} with at least one contract`);
  process.exit(0);
}
if (what === 'blueprints') {
  const { blueprints, pools } = collectBlueprints(dc, ini);
  const all = buildBlueprints(blueprints, pools);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/blueprints.json`, JSON.stringify({ v: 1, build: process.env.SC_BUILD || '', blueprints: all }) + '\n');
  const types = {}; for (const b of all) types[b.type || '(none)'] = (types[b.type || '(none)'] || 0) + 1;
  console.log(`${all.length} blueprints, ${pools.length} reward pools, ${all.filter((b) => b.pools.length).length} reachable through a pool`);
  console.log('types:', JSON.stringify(types));
  process.exit(0);
}
const locs = buildLocations(collect(dc, ini), ini).filter((l) => !l.template);
mkdirSync(OUT, { recursive: true });
if (what === 'site-locations') {
  const fnames = new Map(collectFactions(dc, ini).factions.map((x) => [x.key, x.name]));
  for (const k of ['PrivateSecurity', 'HeadHunters', 'Outcasts', 'CitizensForPyro', 'Xenothreat']) if (!fnames.has(k)) fnames.set(k, k.replace(/([a-z])([A-Z])/g, '$1 $2'));
  const site = siteLocations(locs, process.env.SC_BUILD || '', fnames);
  writeFileSync(`${OUT}/sc-locations.json`, JSON.stringify(site) + '\n');
  const kinds = {}; for (const p of site.places) kinds[p.k || '(none)'] = (kinds[p.k || '(none)'] || 0) + 1;
  console.log(`${site.places.length} places for the site; kinds:`, JSON.stringify(kinds));
  process.exit(0);
}
writeFileSync(`${OUT}/locations.json`, '[\n' + locs.map((l) => JSON.stringify(l)).join(',\n') + '\n]\n');
const withSvc = locs.filter((l) => l.services.length);
const counts = {};
for (const l of withSvc) for (const s of l.services) counts[s] = (counts[s] || 0) + 1;
console.log(`${locs.length} locations, ${withSvc.length} with services, ${locs.filter((l) => !l.named).length} without an English name`);
console.log('services:', Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
