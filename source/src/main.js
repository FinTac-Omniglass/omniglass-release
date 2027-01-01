import { createParser } from './parser/gamelog.js';
import { describe, summarize, setPayBook } from './describe.js';
import { payBook, earnings } from './rewards/model.js';
import { initLinkPanel } from './link/panel.js';
import { initReputationPanel } from './reputation/panel.js';
import { initBlueprintPanel } from './blueprints/panel.js';
import { initDataPanel } from './data/panel.js';
import { swapChannelPath } from './data/sync.js';
import { parseLauncher, gameLogFor } from './data/launcher.js';
import { isFresh } from './overlay/model.js';
import { STORE_KEY as HUD_KEY, CARDS as HUD_CARDS, NAMES as HUD_NAMES, parseStore as parseHud } from './overlay/layout.js';
import { ledgerPayload } from './overlay/ledger.js';
import { TIMERS_KEY, parseTimers, parseDuration, addTimer, removeTimer, prune, timerLine, mergeWeb, sameTimers, isWeb } from './overlay/timers.js';
import { buildSnapshot } from './site/snapshot.js';
import { initLoadwishPanel } from './loadwish/panel.js';
import { initSquadPanel } from './squad/panel.js';
import { initFirstRun } from './firstrun/guide.js';
import { initWalletPanel } from './wallet/panel.js';
import { initReport } from './report/panel.js';
import { shardHistory, shardInfo, cleanBad, toggleBad } from './shard/model.js';
import { eventTag, ribbonCells, todayCells, killDeath, syncPill, cleanTheme } from './v1/model.js';
import { eventsFromFiles, historyLine, historyKey, parseDoneList } from './history/model.js';
import { playCockpitChirp } from './v1/audio.js';
import { syncState } from './shell/sync.js';
import { embedRect, openWeb } from './shell/views.js';
import { shaderRows, formatBytes, SHADER_WARNING } from './fieldnotes/upkeep.js';
import { parseWatch, parseWatchOres, toggleWatch, watchSummary, oreSummary, wishKeys } from './blueprints/watch.js';
import { initMiningPanel } from './mining/panel.js';
import { search as searchBlueprints } from './blueprints/model.js';
import { parseOwned, serializeOwned, fromEvents, merge } from './blueprints/owned.js';
import { ownedEvents, rankEvents, newerRanks } from './link/sync.js';
import { norm as normName } from './blueprints/model.js';
import { searchElements } from './mining/model.js';
import { filterEvents, eventsToText } from './events/filter.js';
import { isNoop, foldRepeats, humanShard, kindOf, hideNoise } from './events/tidy.js';
import { initSettingsTabs } from './settingsTabs.js';
import { PLAY_KEY, playDoneKey, stampOf, sessionFrom, parsePlay, serializePlay, addSession, totals as playTotals, hoursText, weeklyHours, allTimeLines, sessionEvent, parsePlayDone } from './playtime/model.js';
import { parseConfig, serializeConfig, makeToken, sinkUrl, createSinkReader } from './scmdb/sink.js';
import { envOf, isTestEnv, envLabel, parseSkipTest } from './events/env.js';
import { namesFromFiles, doneKey, parseDone } from './blueprints/backlogs.js';
import { LABELS, setLabels, parseLabels, labelsNow, labelsKey } from './fieldnotes/labels.js';
import { buildAdditions, enabledSources, parseOn, sectionKey, storeKey } from './fieldnotes/model.js';
import { parseWeapons } from './fieldnotes/weaponStats.js';
import { parseComponents } from './fieldnotes/componentStats.js';
import { parseNames } from './fieldnotes/itemNames.js';
import { autoKey, sigKey, autoDue, signature, written, FORCED_SWITCHES, forcedOn } from './fieldnotes/auto.js';
import { setGold } from './fieldnotes/colors.js';
import { buildBackup, parseBackup, BACKUP_FILES } from './backup/settings.js';
import { appName, initUpdates } from './update/panel.js';

const { listen } = window.__TAURI__.event;
const { invoke } = window.__TAURI__.core;
const { emit } = window.__TAURI__.event;

const $ = (id) => document.getElementById(id);

let parser = createParser();
let events = [];
let queued = false;
// Time played (see playtime/model.js): declared up here because the Events ribbon draws it.
let playMap = parsePlay((() => { try { return localStorage.getItem(PLAY_KEY); } catch { return null; } })());
const savePlay = () => { try { localStorage.setItem(PLAY_KEY, serializePlay(playMap)); } catch { /* storage full */ } };
const liveLog = { first: '', last: '', sentMin: 0 };
// Sessions are only sent once the website has said it takes them (an older server would refuse the whole batch).
let serverTakesSessions = (() => { try { return localStorage.getItem('og.playtime.server') === '1'; } catch { return false; } })();
let evKind = ''; // Events filter group: '', combat, contracts or transit
let snapTimer = null, lastSnap = null; // declared before the panels start: they call sendSnapshot while the app is still starting
const link = await initLinkPanel({ invoke, getEvents: () => events });
// Supply Run also goes to the overlay's Supply Run card.
const loadwish = initLoadwishPanel({ link, onLines: (l) => emit('overlay-supply', l).catch(() => {}) });
// Squad and pins also go to the overlay's Squad card.
const squadPanel = initSquadPanel({ link, getSnap: () => lastSnap, onLines: (l) => emit('overlay-squad', l).catch(() => {}) });
let bp = null;
// Blueprints you own: saved between sessions (the log only lists this session), plus anything the log shows now.
let savedOwned = parseOwned(await invoke('read_store', { name: 'owned.json' }).catch(() => null));
let ownedTimer = null;
const ownedMap = () => merge(savedOwned, fromEvents(events).values()).map;
const saveOwned = () => { clearTimeout(ownedTimer); ownedTimer = setTimeout(() => invoke('write_store', { name: 'owned.json', text: serializeOwned(savedOwned) }).catch(() => {}), 2000); };
const ownedApi = {
  map: () => ownedMap(),
  add: async (names) => { const r = merge(savedOwned, names); savedOwned = r.map; await invoke('write_store', { name: 'owned.json', text: serializeOwned(savedOwned) }).catch(() => {}); sendWatch(); return r.added; }
};
const rep = await initReputationPanel({ invoke, onChange: () => { bp?.paint(); sendSnapshot?.(); setTimeout(() => syncUp(), 0); }, onImported: () => bp?.reload() });
// Blueprints you pinned to watch; the overlay shows each one's state while you play.
const watchText = await invoke('read_store', { name: 'watch.json' }).catch(() => null);
let watch = parseWatch(watchText), oreWatch = parseWatchOres(watchText);
const saveWatch = () => invoke('write_store', { name: 'watch.json', text: JSON.stringify({ keys: watch, ores: oreWatch }) }).catch(() => {});
const watchApi = { has: (k) => watch.includes(k), toggle: async (k) => { watch = toggleWatch(watch, k); await saveWatch(); sendWatch(); } };
const oreApi = { has: (k) => oreWatch.includes(k), toggle: async (k) => { oreWatch = toggleWatch(oreWatch, k); await saveWatch(); sendWatch(); } };
bp = await initBlueprintPanel({ invoke, getEvents: () => events, getLadders: rep.ladders, getChoices: rep.choices, watch: watchApi, owned: ownedApi, gotoRank: (id) => { $('tabRep').click(); rep.select(id); } });
const mining = await initMiningPanel({ invoke, watch: oreApi });

// The website window shows your local data: a small read-only snapshot, sent whenever it changes (at most once a second).
function sendSnapshot() {
  clearTimeout(snapTimer);
  snapTimer = setTimeout(async () => {
    let meta = null; try { meta = JSON.parse((await invoke('read_store', { name: 'data-meta.json' })) || 'null'); } catch { /* none yet */ }
    const snap = buildSnapshot({ events, choices: rep.choices(), describe, dataBuild: meta?.build || '', channel: meta?.channel || 'live', profileLinked: link.status().linked, badShards: cleanBad(lsRead(BAD_SHARDS, [])) });
    lastSnap = snap; invoke('set_snapshot', { text: JSON.stringify(snap) }).catch(() => {});
    sendWatch();
  }, 1000);
}

// Your website wishlist (blueprints only), read through the linked profile. It fills the overlay's Watching list after your own pins.
let wishNames = [];
// Materials still to get for your website Goals (planned crafts and the Wikelo contracts you picked), read with the wishlist.
// Kept on this PC so the overlay still shows them when the website cannot be reached.
const GOALS_KEY = 'og.goals.v1';
let goalLines = (() => { try { const v = JSON.parse(localStorage.getItem(GOALS_KEY)); return Array.isArray(v) ? v.slice(0, 12) : []; } catch { return []; } })();
const goalRows = () => goalLines.map((g) => ({ n: g.n, got: false, st: 'goal', via: g.via || '', p: 0, need: '', k: '', kind: 'goal' }));
// Two-way sync with the website (only while linked and sending is on). Up: owned blueprint names not sent yet (add-only) and
// ranks changed here. Down: owned names from the website are added here, and ranks chosen there win when they are newer.
// What was sent (or received) is remembered on this PC so nothing is sent twice and nothing echoes back.
const SYNC_OWNED = 'og.sync.ownedSent', SYNC_RANKS = 'og.sync.rankSent';
const lsRead = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } };
// Cockpit chirps (switch in Settings › HUD, vault & upkeep). Each timer chirps once under 2 minutes and once when done.
const chirpOn = () => { try { return localStorage.getItem('og.chirps') !== '0'; } catch { return true; } };
const chirp = (k) => { try { playCockpitChirp(k, !chirpOn()); } catch { /* no audio device */ } };
const chirped = new Set();
const BAD_SHARDS = 'og.badShards'; // shards you marked as bad (shard tracker)
const lsWrite = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full */ } };
$('evQuiet').checked = lsRead('og.evQuiet', true) !== false;
// Area changes used to hide with the hangar box; keep what the player had until they touch the new box.
$('evNoLoc').checked = lsRead('og.evNoLoc', lsRead('og.evQuiet', true)) !== false;
$('evNoHangar').checked = lsRead('og.evNoHangar', false) === true;
$('evNoShips').checked = lsRead('og.evNoShips', false) === true;
const noiseOpts = () => ({ fold: $('evQuiet').checked, area: $('evNoLoc').checked, hangar: $('evNoHangar').checked, ships: $('evNoShips').checked });
function syncUp() {
  try {
    if (!link.status().linked || !link.status().syncOn) return;
    const o = ownedEvents(ownedMap(), lsRead(SYNC_OWNED, []), Date.now());
    for (const ev of o.events) link.enqueueSync(ev);
    if (o.events.length) lsWrite(SYNC_OWNED, [...o.sent]);
    const r = rankEvents(rep.choices(), rep.at(), lsRead(SYNC_RANKS, {}), Date.now());
    for (const ev of r.events) link.enqueueSync(ev);
    if (r.events.length) lsWrite(SYNC_RANKS, r.sent);
  } catch { /* still starting up: the next change or the ten-minute sync sends it */ }
}
async function syncDown(st) {
  if (!st?.ok) return;
  if (st.owned.length) { const before = savedOwned.size; await ownedApi.add(st.owned); if (savedOwned.size !== before) bp?.paint(); }
  lsWrite(SYNC_OWNED, [...new Set([...lsRead(SYNC_OWNED, []), ...st.owned.map((n) => normName(n))])]); // the website has these: never send them back
  const changes = newerRanks(st.ranks, rep.choices(), rep.at());
  if (changes.length) { const sent = lsRead(SYNC_RANKS, {}); for (const c of changes) sent[c.id] = c.rank; lsWrite(SYNC_RANKS, sent); await rep.applyRemote(changes); }
}

async function refreshWishlist() {
  const st = await link.state().catch(() => ({ ok: false }));
  if (st.ok && (st.accepts || []).includes('session') && !serverTakesSessions) { serverTakesSessions = true; try { localStorage.setItem('og.playtime.server', '1'); } catch { /* storage blocked */ } sendSessions(); }
  await syncDown(st);
  syncUp();
  const r = st.ok ? { ok: true, names: st.wishlist, message: '' } : await link.wishlist().catch(() => ({ ok: false, names: [], message: '' }));
  if (r.ok) wishNames = r.names;
  if (st.ok) { goalLines = st.goals || []; try { localStorage.setItem(GOALS_KEY, JSON.stringify(goalLines)); } catch { /* storage full */ } }
  const used = wishKeys({ names: wishNames, items: bp?.items() || [], watch, owned: new Set(ownedMap().keys()) }).length;
  loadwish.refresh();
  $('wishState').textContent = r.ok ? (wishNames.length ? `Website wishlist: ${wishNames.length} blueprint${wishNames.length === 1 ? '' : 's'}, ${used} shown in the overlay.` : 'Your website wishlist has no blueprints waiting.') : r.message;
  sendWatch();
}

function sendWatch() {
  const wishes = wishKeys({ names: wishNames, items: bp?.items() || [], watch, owned: new Set(ownedMap().keys()) });
  // Your pins and wishlist first, then minerals, then the materials your website Goals still need (the card shows 12 lines).
  const list = [...watchSummary({ items: bp?.items() || [], watch: [...watch, ...wishes], events, ladders: rep.ladders(), choices: rep.choices(), owned: new Set(ownedMap().keys()) }), ...oreSummary({ data: mining?.data() || null, watch: oreWatch }), ...goalRows()].slice(0, 12);
  emit('overlay-watch', list).catch(() => {});
  paintSideWatch(list);
}
// The session ledger: counts since the game was last started, sent to the overlay only when a number changes.
let lastLedger = '';
// Contract payouts: your values from omniglass.org and the game-data rewards, read from your profile when linked (every 30 minutes),
// kept on this PC for when the website cannot be reached.
const PAYKEY = 'og.paybook.v1';
let pay = null;
try { const t = localStorage.getItem(PAYKEY); if (t) { pay = payBook(t); setPayBook(pay); } } catch { pay = null; }
async function refreshPay() {
  if (!link.status().linked) return;
  const r = await link.rewards().catch(() => ({ status: 0 }));
  if (r.status !== 200) return;
  pay = payBook(r.body); setPayBook(pay);
  try { localStorage.setItem(PAYKEY, r.body.length < 400000 ? r.body : JSON.stringify({ set: pay.set, missions: [] })); } catch { /* storage full or blocked */ }
  schedule(); sendLedger(true); sendSnapshot();
}
setInterval(refreshPay, 30 * 60 * 1000);
// Wallet box: your balance to your profile, and what you spent since the last check.
const walletPanel = initWalletPanel({ link, getEvents: () => events, getBook: () => pay, invoke, getLogPath: () => $('path')?.value || '', onScreen: (evs) => { for (const ev of evs) { if (events.some((e) => e.type === ev.type && e.shot === ev.shot && e.title === ev.title)) continue; events.push(ev); link.enqueue(ev); } schedule(); }, getLadders: () => rep.ladders(), onRanks: (list) => rep.applyRemote(list.map(({ id, rank, at }) => ({ id, rank, at }))) });
function sendLedger(force) {
  const p = ledgerPayload(events, summarize, (part) => earnings(part, pay)), j = JSON.stringify(p);
  if (!force && j === lastLedger) return;
  lastLedger = j; emit('overlay-ledger', p).catch(() => {});
}
// In-game timers: started here, counted down on the overlay. Kept on this PC; only the end time is saved, so a restart keeps them.
let timers = (() => { try { return prune(parseTimers(localStorage.getItem(TIMERS_KEY) || ''), Date.now()); } catch { return []; } })();
function sendTimers() { emit('overlay-timers', timers).catch(() => {}); }
function paintTimers() {
  const ol = $('tmList'); ol.textContent = '';
  for (const t of timers) {
    const li = document.createElement('li'), l = timerLine(t, Date.now()), b = document.createElement('button');
    li.textContent = `${t.label}: ${l.detail} `;
    if (isWeb(t)) { const s = document.createElement('span'); s.className = 'hint'; s.textContent = '(from omniglass.org; remove it there)'; li.append(s); ol.append(li); continue; }
    b.type = 'button'; b.textContent = 'Remove';
    b.addEventListener('click', () => { timers = removeTimer(timers, t.id); changedTimers(); });
    li.append(b); ol.append(li);
  }
}
function changedTimers() { try { localStorage.setItem(TIMERS_KEY, JSON.stringify(timers)); } catch { /* storage blocked */ } paintTimers(); paintSideTimers(); sendTimers(); }
document.querySelector('.tmAdd')?.addEventListener('submit', (e) => e.preventDefault()); // Enter presses Start instead of reloading
$('tmStart').addEventListener('click', () => {
  const now = Date.now(), r = addTimer(timers, $('tmLabel').value, parseDuration($('tmTime').value), now, now.toString(36) + Math.floor(Math.random() * 1e6).toString(36));
  if (r.error) { $('tmMsg').textContent = r.error; return; }
  timers = r.list; $('tmLabel').value = ''; $('tmTime').value = ''; $('tmMsg').textContent = 'Timer started. It counts down on the overlay.'; changedTimers();
});
paintTimers(); setInterval(paintTimers, 5000);
// Timers started on omniglass.org (signed in there, with this PC linked) show here too. Read every two minutes.
async function pullWebTimers() {
  if (!link.status().linked) { if (timers.some(isWeb)) { timers = timers.filter((t) => !isWeb(t)); changedTimers(); } return; }
  const r = await link.webTimers().catch(() => ({ status: 0 }));
  if (r.status !== 200) return; // an older website, or offline: keep what is shown
  let list = []; try { list = JSON.parse(r.body).list || []; } catch { return; }
  const next = mergeWeb(timers, list, Date.now());
  if (!sameTimers(next, timers)) { timers = next; changedTimers(); }
}
setTimeout(pullWebTimers, 8000); setInterval(pullWebTimers, 2 * 60 * 1000);
paintSideTimers(); setInterval(paintSideTimers, 1000);
// Presets: Contested Zone ones start at once with the length the Star Citizen Wiki and CZ guides give; Refinery asks for the time the terminal shows.
for (const b of document.querySelectorAll('.tmPresets button')) b.addEventListener('click', () => {
  if (b.dataset.min) {
    const now = Date.now(), r = addTimer(timers, b.dataset.preset, Number(b.dataset.min) * 60000, now, now.toString(36) + Math.floor(Math.random() * 1e6).toString(36));
    $('tmMsg').textContent = r.error || ''; if (!r.error) { timers = r.list; changedTimers(); }
    return;
  }
  $('tmLabel').value = b.dataset.preset; $('tmTime').focus(); $('tmMsg').textContent = `Type the time the terminal shows for ${b.dataset.preset}, then Start.`;
});
$('chirpOn').checked = chirpOn();
$('chirpOn').addEventListener('change', () => { try { localStorage.setItem('og.chirps', $('chirpOn').checked ? '1' : '0'); } catch { /* storage blocked */ } if ($('chirpOn').checked) chirp('watchlist'); });
// Dev build only (npm run dev): the game-data tools (import from the extractor's folder, the Data.p4k check) and the hotkey diagnostics.
// They start hidden in the page, so the installed app never shows them even if this check fails.
const devBuild = await invoke('dev_build').then((v) => v === true).catch(() => false);
if (devBuild) for (const e of document.querySelectorAll('[data-dev]')) e.classList.remove('hidden');
// The app's name carries its version: OmniGlass OS [0.2.2] (the window title and the title bar)
const appVersion = await invoke('app_version').catch(() => '');
document.title = appName(appVersion, devBuild); $('tbTitle').textContent = document.title;
initUpdates({ invoke, listen, devBuild, version: appVersion });
let webError = ''; // why the in-window web view could not start, for Report a problem
// Settings › Report a problem (versions, scaling, sizes, which view is open; nothing personal).
initReport({ appVersion, webError: () => webError, linked: () => link.status().linked, bridgeOn: () => { try { return localStorage.getItem('og.bridge') !== '0'; } catch { return true; } }, gameLabel: () => $('dataState')?.textContent || $('syncBadge')?.textContent || '' });
invoke('hotkey_status').then((l) => { $('hkState').dataset.base = Array.isArray(l) && l.length ? 'Hotkeys: ' + l.join(' · ') : ''; $('hkState').textContent = $('hkState').dataset.base; }).catch(() => {});
if (devBuild) await listen('hotkey-seen', (e) => { const el = $('hkState'); el.textContent = `Last hotkey received: ${String(e.payload)} at ${new Date().toLocaleTimeString()}. ` + (el.dataset.base || ''); });
await listen('overlay-ready', () => { sendWatch(); sendLedger(true); sendTimers(); squadPanel.paint(); loadwish.paint(); });
// The overlay's search box asks here, so the overlay itself holds no game data.
await listen('overlay-query', (e) => {
  const q = String(e.payload?.q ?? '').trim().slice(0, 60);
  let out = [];
  if (q.length >= 2) {
    const keys = searchBlueprints(bp?.items() || [], { q }).slice(0, 4).map((i) => i.key);
    const els = mining?.data() ? searchElements(mining.data(), q).slice(0, 3).map((x) => x.key) : [];
    out = [...watchSummary({ items: bp?.items() || [], watch: keys, events, ladders: rep.ladders(), choices: rep.choices(), owned: new Set(ownedMap().keys()) }), ...oreSummary({ data: mining?.data() || null, watch: els })];
  }
  emit('overlay-results', out).catch(() => {});
});
await listen('overlay-pin', (e) => { const { kind, key } = e.payload || {}; if (typeof key !== 'string') return; (kind === 'ore' ? oreApi : watchApi).toggle(key); }); // the overlay window may start after this one

// Game data comes from the site, per channel. Switching channel also points the log reader at that channel's Game.log folder.
// The RSI Launcher log says which install you launched and each channel's folder and version.
let install = parseLauncher('');
const loadInstall = async () => { install = parseLauncher(await invoke('read_launcher_log').catch(() => '')); return install; };
await loadInstall();
const data = await initDataPanel({
  invoke, loadInstall, defaultChannel: install.last?.channel?.toLowerCase() || '',
  onSynced: async () => { await rep.reload(); await bp.reload(); await mining.reload(); await fnApi?.reload(); sendSnapshot(); fnApi?.kick(); },
  onChannel: (channel) => {
    const now = $('path').value, next = gameLogFor(install, channel) || swapChannelPath(now, channel);
    if (now && next !== now) { $('path').value = next; $('apply').click(); }
    fillInstalls(channel.toUpperCase());
  }
});

// Any install the launcher knows (LIVE, PTU, EPTU, HOTFIX, TECH-PREVIEW) can be watched; the game data stays LIVE or PTU.
const installs = () => Object.keys(install.installs || {}).filter((c) => gameLogFor(install, c));
function fillInstalls(select) {
  const list = installs(), el = $('watchInstall');
  el.innerHTML = '';
  for (const c of list) { const o = document.createElement('option'); o.value = c; o.textContent = c + (install.installs[c].version ? ' ' + install.installs[c].version : ''); el.appendChild(o); }
  el.disabled = list.length < 2;
  if (select && list.includes(select)) el.value = select;
}
fillInstalls(install.last?.channel);
$('watchInstall').addEventListener('change', () => {
  const next = gameLogFor(install, $('watchInstall').value), now = $('path').value;
  if (next && next !== now) { $('path').value = next; $('apply').click(); }
});

// Window buttons (the app draws its own title bar) and the glass slider.
{
  const win = window.__TAURI__.window.getCurrentWindow();
  $('wMin').addEventListener('click', () => win.minimize());
  $('wMax').addEventListener('click', () => win.toggleMaximize());
  $('wClose').addEventListener('click', () => win.close()); // hides to the tray
  const set = (v) => { document.documentElement.style.setProperty('--bgA', String(Math.max(0.04, (100 - v) / 100))); document.documentElement.style.setProperty('--cardA', String((0.25 + 0.7 * (1 - v / 100)).toFixed(2))); $('glassVal').textContent = v + '%'; };
  let g = 50; try { const t = parseInt(localStorage.getItem('og.glass'), 10); if (t >= 0 && t <= 90) g = t; } catch { /* storage blocked */ }
  $('glass').value = String(g); set(g);
  $('glass').addEventListener('input', () => { const v = Number($('glass').value); set(v); try { localStorage.setItem('og.glass', String(v)); } catch { /* storage blocked */ } });
}

const TABS = [['tabEvents', 'paneEvents'], ['tabBp', 'paneBp'], ['tabMin', 'paneMin'], ['tabRep', 'paneRep'], ['tabSet', 'paneSet']];
for (const [tab] of TABS) {
  $(tab).addEventListener('click', () => {
    for (const [t, p] of TABS) { $(t).setAttribute('aria-selected', String(t === tab)); $(p).classList.toggle('hidden', t !== tab); }
    document.documentElement.dataset.sky = String((TABS.findIndex(([t]) => t === tab) % 4) + 1); // one of the four star-field backgrounds per tab
    if (tab === 'tabBp') bp.paint(); // pick up blueprints received since the tab was last open
  });
}

function clock(ts) {
  // log times are UTC; show the player's local time
  const d = new Date(ts);
  return isNaN(d) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function render() {
  queued = false;
  const list = $('events');
  list.textContent = '';
  const shown = filterEvents(events.filter((ev) => !isNoop(ev) && (!evKind || kindOf(ev) === evKind)), describe, { q: $('evQ').value, tone: $('evTone').value });
  const folded = foldRepeats(shown), rowsOut = hideNoise(folded, noiseOpts());
  // The same line again and again within five minutes (a hangar elevator, an armistice notice) shows once with a count.
  for (const { e, d, n, quiet } of rowsOut) {
    const li = document.createElement('li');
    li.className = d.tone + (quiet ? ' quiet' : '');
    if (d.tip) li.title = d.tip;
    const t = document.createElement('span'); t.className = 't'; t.textContent = clock(e.ts);
    const row = document.createElement('span'); row.className = 'row1';
    const tg = quiet ? { tag: 'Hangar', cls: 'loc' } : eventTag(e), g = document.createElement('span'); g.className = 'tg ' + tg.cls; g.textContent = tg.tag;
    const l = document.createElement('span'); l.className = 'l'; l.textContent = d.label;
    const x = document.createElement('span'); x.className = 'd'; x.textContent = d.detail;
    row.append(g, l, x);
    if (n > 1) { const c = document.createElement('span'); c.className = 'rep'; c.textContent = '×' + n; c.title = `${n} times in a row`; row.append(c); }
    li.append(t, row);
    list.append(li);
  }
  const filtering = !!($('evQ').value.trim() || $('evTone').value || evKind);
  $('empty').textContent = filtering ? 'No events match this filter.' : 'Waiting for events. Start Star Citizen, or point this at an existing Game.log.';
  $('empty').classList.toggle('hidden', shown.length > 0);
  $('emptyArt').classList.toggle('hidden', shown.length > 0 || filtering);

  const s = summarize(events, { today: true });
  const sum = $('summary');
  sum.textContent = '';
  sum.classList.add('board');
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  // Today: what this game day's log has shown so far.
  { const g = el('div', 'bGroup bToday'), dl = el('dl', 'bStats'); g.append(el('h4', 'bH', 'Today'));
    for (const c of todayCells(s)) {
      const d = el('div', 'bStat' + (c.v ? '' : ' zero') + (c.tone ? ' ' + c.tone : '')); d.append(el('dt', null, c.k), el('dd', 'v', String(c.v)));
      if (c.sub) d.append(el('span', 'bStatSub', c.sub)); dl.append(d);
    }
    g.append(dl); sum.append(g); }
  // All time: every game session read from your logs on this PC, old ones included.
  { const t = playTotals(playMap), lines = allTimeLines(t), g = el('div', 'bGroup bAll'); g.append(el('h4', 'bH', 'All time'));
    g.title = 'Time in Star Citizen across every game session read from your logs on this PC, old ones included.';
    const top = el('div', 'bAllTop'), big = el('p', 'bHours' + (t.min ? '' : ' zero')); big.append(el('b', 'v', hoursText(t.min)), el('span', 'bUnit', 'h played'));
    const txt = el('div', 'bAllTxt'); if (lines.sessions) txt.append(el('span', null, lines.sessions)); if (lines.since) txt.append(el('span', null, lines.since));
    top.append(big, txt); g.append(top);
    const wk = weeklyHours(playMap, Date.now(), 12);
    if (wk.length >= 2) g.append(hoursLine(wk));
    sum.append(g); }
  paintShard();
}
// Session sidebar: timers and the watchlist. (The kill/death numbers are in the strip at the top.)
function paintSideTimers() {
  for (const t of timers) { const left = t.end - Date.now(); if (left < 120000 && !chirped.has(t.id + ':2m')) { chirped.add(t.id + ':2m'); if (left > 0) chirp('timer'); } if (left <= 0 && !chirped.has(t.id + ':0') && left > -5000) { chirped.add(t.id + ':0'); chirp('timer'); } }
  const ol = $('sideTimers'); if (!ol) return; ol.textContent = '';
  if (!timers.length) { const li = document.createElement('li'); li.textContent = 'No timers running. Pick a preset or add your own.'; li.className = 'dim'; ol.append(li); return; }
  const now = Date.now();
  for (const t of timers) {
    const l = timerLine(t, now), li = document.createElement('li'), left = t.end - now;
    li.className = left <= 0 ? 'done' : left < 5 * 60000 ? 'crit' : '';
    const a = document.createElement('span'); a.textContent = t.label;
    const b = document.createElement('span'); b.className = 'r'; b.textContent = l.detail;
    li.append(a, b);
    if (!isWeb(t)) { const x = document.createElement('button'); x.type = 'button'; x.className = 'tmX'; x.textContent = '×'; x.title = 'Remove this timer'; x.setAttribute('aria-label', 'Remove ' + t.label); x.addEventListener('click', () => { timers = removeTimer(timers, t.id); changedTimers(); }); li.append(x); }
    else li.title = 'Started on omniglass.org; remove it there';
    ol.append(li);
  }
}
function paintSideWatch(list) {
  const ol = $('sideWatch'); if (!ol) return; ol.textContent = '';
  if (!list.length) { const li = document.createElement('li'); li.className = 'dim'; li.textContent = 'Pin blueprints or minerals to watch them here. Materials for your Goals on omniglass.org show here too once this PC is linked.'; ol.append(li); return; }
  for (const w of list.slice(0, 12)) {
    const li = document.createElement('li'); li.className = w.got ? 'got' : '';
    const a = document.createElement('span'); a.textContent = w.n;
    const b = document.createElement('span'); b.className = 'r'; b.textContent = w.got ? 'owned' : w.kind === 'bp' ? (w.p ? `${w.p}% · ${w.st}` : w.st === 'none' ? 'no contract' : w.st) : (w.via || '');
    li.append(a, b); ol.append(li);
  }
}
// Shard tracker: the shard you are on (from the log, since 4.10.3) and the ones you marked as bad. Kept on this PC.
function paintShard() {
  const h = shardHistory(events), bad = cleanBad(lsRead(BAD_SHARDS, []));
  $('shardBar').classList.toggle('hidden', !h.current);
  if (h.current) {
    const mark = bad.find((x) => x.shard === h.current);
    $('shardNow').textContent = `${humanShard(h.current)}${mark ? ` · marked bad${mark.note ? ': ' + mark.note : ''}` : ''}`; $('shardNow').title = h.current;
    $('shardNow').className = 'hint' + (mark ? ' warn' : '');
    $('shardBad').textContent = mark ? 'Unmark' : 'Mark as bad';
  }
  $('shardList').textContent = bad.length ? `Marked bad: ${bad.slice(-8).reverse().map((x) => x.shard + (x.note ? ` (${x.note})` : '')).join(', ')}` : '';
}
$('shardBad').addEventListener('click', () => {
  const cur = shardHistory(events).current; if (!cur) return;
  lsWrite(BAD_SHARDS, toggleBad(lsRead(BAD_SHARDS, []), cur, $('shardNote').value.trim()));
  $('shardNote').value = ''; paintShard();
});
$('evQ').addEventListener('input', () => schedule());
for (const [id, key] of [['evQuiet', 'og.evQuiet'], ['evNoLoc', 'og.evNoLoc'], ['evNoHangar', 'og.evNoHangar'], ['evNoShips', 'og.evNoShips']])
  $(id).addEventListener('change', () => { lsWrite(key, $(id).checked); schedule(); });
for (const b of $('evKind').querySelectorAll('button')) b.addEventListener('click', () => {
  evKind = b.dataset.kind || '';
  for (const x of $('evKind').querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
  schedule();
});
// Links that jump to another tab ("Blueprints", "Events")
for (const b of document.querySelectorAll('[data-goto]')) b.addEventListener('click', () => $(b.dataset.goto)?.click());
// the summary counts the player's current day, so repaint when the day rolls over
let dayShown = new Date().toDateString();
setInterval(() => { const d = new Date().toDateString(); if (d !== dayShown) { dayShown = d; schedule(); } }, 60000);
$('evTone').addEventListener('change', () => schedule());
$('evCopy').addEventListener('click', async () => {
  const rows = filterEvents(events, describe, { q: $('evQ').value, tone: $('evTone').value });
  const say = (t) => { $('evMsg').textContent = t; };
  if (!rows.length) return say('Nothing to copy with this filter.');
  try { await navigator.clipboard.writeText(eventsToText(rows, clock)); say(`${rows.length} events copied as text. Your handle is left out.`); }
  catch { say('Could not reach the clipboard.'); }
});

// Settings backup: one JSON with the files this app saves for you. The profile link is never part of it.
$('bkMake').addEventListener('click', async () => {
  const files = {};
  for (const n of BACKUP_FILES) files[n] = await invoke('read_store', { name: n }).catch(() => null);
  const text = buildBackup(files); $('bkText').value = text;
  try { await navigator.clipboard.writeText(text); $('bkMsg').textContent = 'Backup made and copied. Paste it into a file to keep it.'; }
  catch { $('bkMsg').textContent = 'Backup made. Select the text and copy it.'; }
});
$('bkFile').addEventListener('change', async () => { const f = $('bkFile').files?.[0]; if (f && f.size <= 2_000_000) { $('bkText').value = await f.text(); $('bkFile').value = ''; $('bkRestore').click(); } });
$('bkPick').addEventListener('click', () => $('bkFile').click());
$('bkRestore').addEventListener('click', async () => {
  const r = parseBackup($('bkText').value);
  if (r.error) { $('bkMsg').textContent = r.error; return; }
  for (const [n, text] of Object.entries(r.files)) await invoke('write_store', { name: n, text }).catch(() => {});
  $('bkMsg').textContent = `Restored ${Object.keys(r.files).join(', ')}. Reloading…`;
  setTimeout(() => location.reload(), 800);
});

// Setup check: can the app read the game's English text from this install's Data.p4k? (read-only, one fixed file)
$('p4kGo').addEventListener('click', async () => {
  const ch = $('watchInstall').value || install.last?.channel || 'LIVE', dir = install.installs?.[String(ch).toUpperCase()]?.dir;
  const say = (t) => { $('p4kMsg').textContent = t; };
  if (!dir) return say('The launcher has not told this app where that install is. Start the game once from the RSI Launcher, then try again.');
  say('Reading… this can take a few seconds.'); $('p4kGo').disabled = true;
  try {
    const r = await invoke('p4k_check', { dir, channel: ch });
    say(`${r.channel}: read the game's English text (${r.lines.toLocaleString()} lines, ${(r.bytes / 1048576).toFixed(1)} MB), checksum OK, ${(r.millis / 1000).toFixed(1)} s, ${r.entries_scanned.toLocaleString()} directory entries scanned.`);
  } catch (e) { say(String(e)); }
  $('p4kGo').disabled = false;
});

// Older game logs: blueprints received in earlier sessions count as owned (read-only, add-only, each archived log read once).
async function scanOldLogs(manual, all = false) {
  const say = (t) => { if (manual) $('oldMsg').textContent = t; };
  if (!install.installs || !Object.keys(install.installs).length) await loadInstall();
  const ch = String(manual ? ($('watchInstall').value || install.last?.channel || 'LIVE') : 'LIVE').toUpperCase();
  const dir = install.installs?.[ch]?.dir;
  if (!dir) return say('The launcher has not told this app where that install is. Start the game once from the RSI Launcher, then try again.');
  let done = []; try { if (!all) done = parseDone(localStorage.getItem(doneKey(ch))); } catch { /* storage blocked */ }
  if (manual) { say('Reading…'); $('oldGo').disabled = true; $('oldAll').disabled = true; }
  try {
    const files = await invoke('scan_backups', { dir, channel: ch, skip: done });
    const names = namesFromFiles(files, createParser);
    const added = names.length ? await ownedApi.add(names) : 0;
    try { localStorage.setItem(doneKey(ch), JSON.stringify([...done, ...files.map((f) => f.name)].slice(-400))); } catch { /* storage blocked */ }
    if (added) bp?.paint();
    const text = files.length ? `${ch}: read ${files.length} older log${files.length === 1 ? '' : 's'}, found ${names.length} blueprint${names.length === 1 ? '' : 's'} received, ${added} new to your owned list.` : null;
    if (text) { try { localStorage.setItem(doneKey(ch) + '.last', text); } catch { /* storage blocked */ } say(text); }
    else { let last = ''; try { last = localStorage.getItem(doneKey(ch) + '.last') || ''; } catch { /* storage blocked */ } say(`${ch}: nothing new since the last scan.` + (last ? ` Last scan: ${last}` : '')); }
  } catch (e) { say(String(e)); }
  if (manual) { $('oldGo').disabled = false; $('oldAll').disabled = false; }
}
// Time played: one entry per game session, keyed by when its log started (see playtime/model.js). Kept on this PC and, while
// linked, sent to the profile so omniglass.org can show hours played. Test-server sessions follow "Skip test servers".
// A session from a test-server log is left out altogether while "Skip test servers" is on, so this PC and the website agree.
function recordSession(s, send) {
  if (!send || !addSession(playMap, s)) return false;
  sendSessions();
  return true;
}
// Queue every saved session for the profile. The queue remembers what it already sent, so this only sends new ones
// (it also catches up after this PC is linked for the first time).
function sendSessions() {
  if (!serverTakesSessions || !link.status().linked) return;
  let n = 0; for (const [start, min] of playMap) if (link.enqueue(sessionEvent({ start, min }))) n++;
  if (n) { link.persist(); link.flush(); }
}
setInterval(sendSessions, 10 * 60 * 1000);
// The log being watched: count it as it grows (every ten minutes of new play, and when the game says it quit).
function noteLiveSession(final = false) {
  const s = sessionFrom(liveLog.first, liveLog.last); if (!s) return;
  const quit = events.length && events[events.length - 1].type === 'session_end';
  if (!final && !quit && s.min - liveLog.sentMin < 10) return;
  if (recordSession(s, !(skipTest && isTestEnv(logEnv)))) { liveLog.sentMin = s.min; savePlay(); schedule(); }
}
function closeLiveSession() { noteLiveSession(true); liveLog.first = ''; liveLog.last = ''; liveLog.sentMin = 0; }
// Archived logs: read each one's first and last time stamp once. Runs by itself a little after start and after a history read.
let playBusy = false;
async function scanPlaytime() {
  if (playBusy) return; playBusy = true;
  try {
    if (!install.installs || !Object.keys(install.installs).length) await loadInstall();
    const ch = String(($('watchInstall').value || install.last?.channel || 'LIVE')).toUpperCase();
    const dir = install.installs?.[ch]?.dir; if (!dir) return;
    const send = !(ch !== 'LIVE' && skipTest);
    if (!send) return; // test-server logs are not counted while they are skipped
    for (let round = 0; round < 20; round++) {
      let done = []; try { done = parsePlayDone(localStorage.getItem(playDoneKey(ch))); } catch { /* storage blocked */ }
      const files = await invoke('scan_backups', { dir, channel: ch, skip: done, full: true });
      if (!files.length) break;
      let changed = false;
      for (const f of files) if (recordSession(sessionFrom(f.first, f.last), send)) changed = true;
      try { localStorage.setItem(playDoneKey(ch), JSON.stringify([...done, ...files.map((f) => f.name)].slice(-5000))); } catch { /* storage blocked */ }
      if (changed) { savePlay(); schedule(); }
      if (files.length < 300) break; // the scanner returns at most 300 logs a pass
    }
    sendSessions();
  } catch { /* an install that cannot be read: try again next start */ } finally { playBusy = false; }
}
// History: every archived log, parsed and queued for the website (read-only; ids are fixed, so a re-read sends nothing twice).
let histBusy = false;
async function readHistory(manual, all = false) {
  const say = (t) => { $('histMsg').textContent = t; };
  if (histBusy) return; histBusy = true; $('histGo').disabled = true; $('histAll').disabled = true;
  try {
    if (!install.installs || !Object.keys(install.installs).length) await loadInstall();
    const ch = String(($('watchInstall').value || install.last?.channel || 'LIVE')).toUpperCase();
    const dir = install.installs?.[ch]?.dir;
    if (!dir) { say('The launcher has not told this app where that install is. Start the game once from the RSI Launcher, then try again.'); return; }
    let done = []; try { if (!all) done = parseDoneList(localStorage.getItem(historyKey(ch))); } catch { /* storage blocked */ }
    say('Reading your older logs… large logs can take a minute.');
    const files = await invoke('scan_backups', { dir, channel: ch, skip: done, full: true });
    const hist = eventsFromFiles(files, createParser);
    const names = hist.filter((e) => e.type === 'blueprint').map((e) => e.name);
    if (names.length) { const added = await ownedApi.add(names); if (added) bp?.paint(); }
    const test = ch !== 'LIVE' && skipTest;
    const queued = !test && link.status().linked ? link.enqueueAll(hist) : 0;
    if (queued) { await link.persist(); link.flush(); }
    try { localStorage.setItem(historyKey(ch), JSON.stringify([...done, ...files.map((f) => f.name)].slice(-400))); } catch { /* storage blocked */ }
    scanPlaytime();
    say(historyLine(ch, files, hist, summarize) + (test ? ' Not sent: test-server logs are skipped.' : !link.status().linked ? ' Not sent yet: link this PC first (status pill, top right), then run this again.' : ` ${queued} new event${queued === 1 ? '' : 's'} queued for your profile.`));
  } catch (e) { say(String(e)); } finally { histBusy = false; $('histGo').disabled = false; $('histAll').disabled = false; }
}
$('histGo').addEventListener('click', () => readHistory(true));
$('histAll').addEventListener('click', () => readHistory(true, true));
$('oldGo').addEventListener('click', () => scanOldLogs(true));
$('oldAll').addEventListener('click', () => scanOldLogs(true, true));
// One button for both: reading history also adds the blueprints it finds, and sends the rest when this PC is linked.
$('scanAll').addEventListener('click', async () => { $('scanAll').disabled = true; try { await readHistory(true, $('scanAgain').checked); } finally { $('scanAll').disabled = false; } });
setTimeout(() => { scanOldLogs(false).catch(() => {}); }, 4000);

// Field Notes (opt-in): writes the game's text file with extra detail. Off by default; every change is reversible.
let fnApi = null; // set below: forces Field Notes on while linked, and writes it when the data changes (called by the link watcher and data sync)
{
  const on = () => $('fnOn').checked;
  const target = () => { const ch = String($('watchInstall').value || install.last?.channel || 'LIVE').toUpperCase(); return { channel: ch, dir: install.installs?.[ch]?.dir, game: install.installs?.[ch]?.changelist || '' }; };
  const sections = { itemNames: 'fnNames', missionDetail: 'fnDetail', weaponStats: 'fnStats', componentStats: 'fnComp' };
  let weapons = { build: '', items: [] }, components = { build: '', items: [] }, names = parseNames('');
  const loadWeapons = async () => { try { const t = (await invoke('read_store', { name: 'weapons.json' }).catch(() => null)) || ''; weapons = parseWeapons(t); components = parseComponents(t); names = parseNames(t); } catch { weapons = { build: '', items: [] }; components = { build: '', items: [] }; names = parseNames(''); } };
  loadWeapons(); $('tabSet').addEventListener('click', () => loadWeapons());
  const additions = () => buildAdditions({ owned: ownedMap(), items: bp?.items() || [], titleRep: bp?.titleRep?.() || {}, spawns: bp?.spawns?.() || {}, titleNotes: bp?.titleNotes?.() || {}, rankDetail: bp?.rankDetail?.() || {}, ladders: rep.ladders(), weapons, components, names, options: { titleRep: $('fnMarks').checked, titleBp: $('fnBp').checked, reputation: $('fnRep').checked, colors: $('fnColors').checked, samples: $('fnColourSample').checked } }, enabledSources(Object.fromEntries(Object.entries(sections).map(([k, id]) => [k, $(id).checked]))));
  try { const v = localStorage.getItem(sectionKey('reputation')); if (v !== null) $('fnRep').checked = v === 'true'; } catch { /* storage blocked */ }
  $('fnRep').addEventListener('change', () => { try { localStorage.setItem(sectionKey('reputation'), String($('fnRep').checked)); } catch { /* storage blocked */ } });
  // The two title tags have a switch each; REP keeps the place where its setting was always saved.
  for (const [k, id] of [['blueprintMarks', 'fnMarks'], ['titleBp', 'fnBp']]) {
    try { const v = localStorage.getItem(sectionKey(k)); if (v !== null) $(id).checked = v === 'true'; } catch { /* storage blocked */ }
    $(id).addEventListener('change', () => { try { localStorage.setItem(sectionKey(k), String($(id).checked)); } catch { /* storage blocked */ } });
  }
  try { const v = localStorage.getItem(sectionKey('colors')); if (v !== null) $('fnColors').checked = v === 'true'; } catch { /* storage blocked */ }
  try { const v = localStorage.getItem(sectionKey('gold')); if (v && [...$('fnGold').options].some((o) => o.value === v)) $('fnGold').value = v; } catch { /* storage blocked */ }
  setGold($('fnGold').value);
  $('fnGold').addEventListener('change', () => { setGold($('fnGold').value); try { localStorage.setItem(sectionKey('gold'), $('fnGold').value); } catch { /* storage blocked */ } });
  try { const v = localStorage.getItem(sectionKey('sample')); if (v !== null) $('fnColourSample').checked = v === 'true'; } catch { /* storage blocked */ }
  $('fnColourSample').addEventListener('change', () => { try { localStorage.setItem(sectionKey('sample'), String($('fnColourSample').checked)); } catch { /* storage blocked */ } });
  $('fnColors').addEventListener('change', () => { try { localStorage.setItem(sectionKey('colors'), String($('fnColors').checked)); } catch { /* storage blocked */ } });
  for (const [k, id] of Object.entries(sections)) {
    try { const v = localStorage.getItem(sectionKey(k)); if (v !== null) $(id).checked = v === 'true'; } catch { /* storage blocked */ }
    $(id).addEventListener('change', () => { try { localStorage.setItem(sectionKey(k), String($(id).checked)); } catch { /* storage blocked */ } });
  }
  const say = (t) => { $('fnMsg').textContent = t; };
  { // the three names that appear in the game's text can be renamed here; they are kept on this PC only
    const ids = { module: 'fnLabModule', owned: 'fnLabOwned', fresh: 'fnLabNew' };
    const paint = () => { const n = labelsNow(); for (const [k, id] of Object.entries(ids)) $(id).value = n[k]; };
    try { setLabels(parseLabels(localStorage.getItem(labelsKey) || '')); } catch { /* storage blocked */ }
    paint();
    for (const id of Object.values(ids)) $(id).addEventListener('change', () => {
      const v = setLabels(Object.fromEntries(Object.entries(ids).map(([k, i]) => [k, $(i).value])));
      try { localStorage.setItem(labelsKey, JSON.stringify(v)); } catch { /* storage blocked */ }
      paint(); state(); say('Names saved. Press Preview or Apply to use them.');
    });
    $('fnLabReset').addEventListener('click', () => { setLabels({}); try { localStorage.removeItem(labelsKey); } catch { /* storage blocked */ } paint(); state(); say('Names reset to the defaults. Press Preview or Apply to use them.'); });
  }
  const sample = (rows) => { const el = $('fnSample'); el.textContent = rows.map((r) => (r.before ? '- ' + r.before + '\n' : '') + '+ ' + r.after).join('\n'); el.classList.toggle('hidden', !rows.length); };
  const busy = (b) => { for (const id of ['fnPreview', 'fnApply', 'fnRollback']) $(id).disabled = b || !on(); };
  async function state() {
    const { dir, channel } = target();
    if (!dir) { $('fnState').textContent = 'The launcher has not told this app where that install is. Start the game once from the RSI Launcher.'; return null; }
    try {
      const st = await invoke('fieldnotes_status', { dir, channel });
      $('fnState').textContent = `${channel}: ${st.applied ? 'Field Notes is applied' : 'not applied'} · game ${st.running ? 'is running (close it to apply or roll back)' : 'is closed'} · ${st.backups} backup file${st.backups === 1 ? '' : 's'}`;
      $('fnOther').classList.toggle('hidden', !st.foreign);
      document.querySelector('#fnBox .cardH').textContent = `In-game text (${LABELS.module}) · ${st.applied ? 'applied' : 'not applied'}, ${on() ? 'on' : 'off'}`;
      return st;
    } catch (e) { $('fnState').textContent = String(e); return null; }
  }
  try { $('fnOn').checked = parseOn(localStorage.getItem(storeKey)); } catch { /* storage blocked */ }
  $('fnOn').addEventListener('change', () => { try { localStorage.setItem(storeKey, String(on())); } catch { /* storage blocked */ } busy(false); state(); });
  busy(false); state();
  $('tabSet').addEventListener('click', () => state());

  // Automatic updates: only after the player says yes (the question after linking, or the box below). When owned blueprints, ranks,
  // game data or the switches change, what would be written changes, and the next check rewrites the text file. Never while the game runs.
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } };
  $('fnAuto').checked = lsGet(autoKey) === 'true';
  // While linked, every switch is on and locked (each change is saved through its own handler); unlinked, they are the player's again.
  let paused = false; // Roll back while linked stops automatic writing until OmniGlass starts again
  function enforce() {
    const forced = forcedOn({ linked: link.status().linked });
    for (const id of FORCED_SWITCHES) {
      const el = $(id); if (!el) continue;
      if (forced && !el.checked) { el.checked = true; el.dispatchEvent(new Event('change')); }
      el.disabled = forced;
    }
    $('fnForced').classList.toggle('hidden', !forced);
    return forced;
  }
  let autoBusy = false;
  async function autoCheck() {
    if (autoBusy || $('fnApply').disabled) return; // another write is already in progress
    autoBusy = true;
    try {
      if (!on() || !$('fnAuto').checked || !(bp?.items() || []).length) return;
      const { dir, channel, game } = target(); if (!dir) return;
      const st = await invoke('fieldnotes_status', { dir, channel }).catch(() => null);
      const adds = additions();
      const d = autoDue({ on: on(), auto: true, dir, known: !!st, running: !!st?.running, adds, last: lsGet(sigKey(channel)), applied: st?.applied, foreign: !!st?.foreign, game, paused });
      if (d.why === 'other-text') { state(); return; }
      if (!d.go) return;
      const r = await invoke('fieldnotes_apply', { dir, channel, adds });
      lsSet(sigKey(channel), written(d.sig, game)); sample(r.sample);
      say(`Updated automatically at ${new Date().toLocaleTimeString()}: ${r.replaced} line${r.replaced === 1 ? '' : 's'} changed${r.added ? `, ${r.added} added` : ''}. Start the game to see it.`);
      state();
    } catch (e) { say(`Automatic update did not finish: ${String(e)}`); } finally { autoBusy = false; }
  }
  $('fnAuto').addEventListener('change', () => { lsSet(autoKey, String($('fnAuto').checked)); autoCheck(); });
  setTimeout(autoCheck, 10000); setInterval(autoCheck, 60000);
  // Not linked: the first thing shown is the request to link. Linked: Field Notes switches itself on with every section and is written now.
  const linkFirst = () => { const linked = link.status().linked; $('linkFirst').classList.toggle('hidden', linked); return linked; };
  // The pairing code lives in the connection menu under the status pill.
  // The pairing code lives in Settings › Profile & sync now (the title bar has no connection pill).
  $('linkFirstGo').addEventListener('click', () => { $('tabSet').click(); setTabs?.show('sync'); $('bgCopy').focus(); $('link')?.scrollIntoView({ block: 'start' }); });
  fnApi = {
    sync: () => { linkFirst(); if (enforce()) { busy(false); state(); say('Field Notes is on while this PC is linked and keeps itself up to date while the game is closed.'); autoCheck(); } },
    reload: () => loadWeapons(),
    kick: () => { setTimeout(autoCheck, 1500); },
  };
  fnApi.sync();
  $('fnPreview').addEventListener('click', async () => {
    const { dir, channel } = target(); const adds = additions();
    if (!dir) return say('The launcher has not told this app where that install is.');
    if (!adds.length) { sample([]); return say('Nothing to change yet: the blueprint data has no contract text yet. Press Refresh game data at the top, then try again.'); }
    busy(true); say('Reading the game text…');
    try { const r = await invoke('fieldnotes_preview', { dir, channel, adds }); sample(r.sample); say(`Would change ${r.replaced} line${r.replaced === 1 ? '' : 's'}${r.added ? ` and add ${r.added}` : ''}${r.skipped ? ` (${r.skipped} not in this game build, left alone)` : ''}. Nothing has been written.`); } catch (e) { say(String(e)); }
    busy(false);
  });
  $('fnApply').addEventListener('click', async () => {
    const { dir, channel, game } = target(); const adds = additions();
    if (!dir) return say('The launcher has not told this app where that install is.');
    if (!adds.length) return say('Nothing to apply yet: the blueprint data has no contract text keys. Refresh the data first.');
    busy(true); say('Writing…');
    try { const r = await invoke('fieldnotes_apply', { dir, channel, adds }); sample(r.sample); lsSet(sigKey(channel), written(signature(adds), game)); say(`Applied: ${r.replaced} line${r.replaced === 1 ? '' : 's'} changed${r.added ? `, ${r.added} added` : ''}${r.skipped ? `, ${r.skipped} not in this game build` : ''}. Start the game to see it. Roll back puts everything back.`); } catch (e) { say(String(e)); }
    busy(false); state();
  });
  $('fnRollback').addEventListener('click', async () => {
    const { dir, channel } = target();
    if (!dir) return say('The launcher has not told this app where that install is.');
    busy(true); say('Rolling back…');
    try {
      await invoke('fieldnotes_rollback', { dir, channel }); sample([]);
      if (forcedOn({ linked: link.status().linked })) { paused = true; const st = await state(); say('Rolled back: your original text file and user.cfg are back exactly as they were. ' + (st?.foreign ? 'Field Notes leaves that text file alone until you press Apply.' : 'While this PC is linked, Field Notes is written again the next time OmniGlass starts.')); }
      else { lsSet(autoKey, 'false'); $('fnAuto').checked = false; say('Rolled back: your original text file and user.cfg are back exactly as they were. Automatic updates are off.'); }
    } catch (e) { say(String(e)); }
    busy(false); state();
  });
}

// System upkeep (opt-in): the borderless-window lines in user.cfg, and deleting old shader caches. Nothing happens until a button is pressed.
{
  const target = () => { const ch = String($('watchInstall').value || install.last?.channel || 'LIVE').toUpperCase(); return { channel: ch, dir: install.installs?.[ch]?.dir }; };
  const say = (t) => { $('upMsg').textContent = t; };
  let armed = '', armTimer = null, busyNow = false;
  const installedVersions = () => Object.values(install.installs || {}).map((i) => i?.version).filter(Boolean);
  async function paintBorder() {
    const { dir, channel } = target();
    if (!dir) { $('upBorderState').textContent = 'The launcher has not told this app where that install is. Start the game once from the RSI Launcher.'; return; }
    try {
      const s = await invoke('upkeep_status', { dir, channel });
      $('upBorderState').textContent = `${channel}: ${s.borderlessOn ? 'borderless lines are set' : 'borderless lines are not set'}${s.borderlessApplied ? ' (saved values can be put back)' : ''} · game ${s.running ? 'is running (close it first)' : 'is closed'}`;
    } catch (e) { $('upBorderState').textContent = String(e); }
  }
  async function paintShaders() {
    const list = $('upShaders'); list.textContent = '';
    let rows = [];
    try { rows = shaderRows(await invoke('upkeep_shaders'), installedVersions()); } catch (e) { say(String(e)); }
    if (!rows.length) { const p = document.createElement('p'); p.className = 'hint'; p.textContent = 'No shader caches found.'; list.append(p); return; }
    for (const r of rows) {
      const row = document.createElement('section'); row.className = 'bar';
      const t = document.createElement('span'); t.className = 'hint'; t.textContent = `${r.label} · ${r.size}${r.current ? ' · installed build' : ' · older build'}`;
      const b = document.createElement('button'); b.type = 'button'; b.disabled = busyNow || r.bytes === 0; b.textContent = armed === r.name ? 'Click again to delete' : 'Delete cache';
      b.addEventListener('click', () => clearShader(r.name, r.label));
      row.append(t, b); list.append(row);
    }
  }
  async function clearShader(name, label) {
    if (armed !== name) { armed = name; clearTimeout(armTimer); armTimer = setTimeout(() => { armed = ''; paintShaders(); }, 6000); say(SHADER_WARNING); paintShaders(); return; }
    armed = ''; clearTimeout(armTimer); busyNow = true; say('Deleting…'); await paintShaders();
    try { const r = await invoke('upkeep_shader_clear', { name }); say(`${label}: freed ${formatBytes(r.freed)}${r.failed ? `, ${r.failed} item${r.failed === 1 ? '' : 's'} could not be removed` : ''}. The next game start will be slow while the game rebuilds it.`); } catch (e) { say(String(e)); }
    busyNow = false; paintShaders();
  }
  async function borderless(on) {
    const { dir, channel } = target();
    if (!dir) return say('The launcher has not told this app where that install is.');
    say(on ? 'Setting…' : 'Putting back…');
    try { const changed = await invoke('upkeep_borderless', { dir, channel, on }); say(on ? (changed ? 'Done: r_Fullscreen = 0 and r_FullscreenWindow = 1 are in user.cfg. Start the game to use it.' : 'Those lines were already set. Nothing changed.') : 'Put back: those two lines are as they were before.'); } catch (e) { say(String(e)); }
    paintBorder();
  }
  $('upBorderOn').addEventListener('click', () => borderless(true));
  $('upBorderOff').addEventListener('click', () => borderless(false));
  $('tabSet').addEventListener('click', () => { paintBorder(); paintShaders(); });
  $('watchInstall').addEventListener('change', () => paintBorder());
  paintBorder(); paintShaders();
}

// Key binding vault (opt-in): copies the game's key bindings into this app's folder and puts a chosen copy back. Nothing happens until a button is pressed.
{
  const target = () => { const ch = String($('watchInstall').value || install.last?.channel || 'LIVE').toUpperCase(); return { channel: ch, dir: install.installs?.[ch]?.dir }; };
  const say = (t) => { $('kbMsg').textContent = t; };
  let armed = '', armTimer = null;
  const when = (epoch) => new Date(epoch * 1000).toLocaleString();
  const size = (n) => (n >= 1024 ? Math.round(n / 1024) + ' KB' : n + ' bytes');
  async function paint() {
    const { dir, channel } = target(); const list = $('kbList'); list.textContent = '';
    if (!dir) { $('kbState').textContent = 'The launcher has not told this app where that install is. Start the game once from the RSI Launcher.'; $('kbBackup').disabled = true; return; }
    try {
      const s = await invoke('keybinds_list', { dir, channel });
      $('kbBackup').disabled = !s.found;
      $('kbState').textContent = channel + ': ' + (s.found ? s.found + ' key binding file' + (s.found === 1 ? '' : 's') + ' in the game folder' : 'no key binding files found yet (start the game and change a key first)') + ' · ' + s.backups.length + ' backup' + (s.backups.length === 1 ? '' : 's') + ' saved';
      for (const b of s.backups) {
        const row = document.createElement('section'); row.className = 'bar';
        const t = document.createElement('span'); t.className = 'hint'; t.textContent = when(b.epoch) + ' · ' + b.files + ' file' + (b.files === 1 ? '' : 's') + ' · ' + size(b.bytes);
        const r = document.createElement('button'); r.type = 'button'; r.textContent = armed === b.name ? 'Click again to restore' : 'Restore';
        r.addEventListener('click', () => restoreOne(b.name));
        row.append(t, r); list.append(row);
      }
    } catch (e) { $('kbState').textContent = String(e); }
  }
  async function backupNow() {
    const { dir, channel } = target(); if (!dir) return say('The launcher has not told this app where that install is.');
    say('Saving…');
    try { const b = await invoke('keybinds_backup', { dir, channel }); say('Saved ' + b.files + ' file' + (b.files === 1 ? '' : 's') + ' (' + size(b.bytes) + ').'); } catch (e) { say(String(e)); }
    paint();
  }
  async function restoreOne(name) {
    if (armed !== name) { armed = name; clearTimeout(armTimer); armTimer = setTimeout(() => { armed = ''; paint(); }, 6000); say('This replaces your current key bindings with that copy. What is there now is saved first. Click Restore again to go on.'); paint(); return; }
    armed = ''; clearTimeout(armTimer);
    const { dir, channel } = target(); if (!dir) return say('The launcher has not told this app where that install is.');
    say('Restoring…');
    try { const [n, safety] = await invoke('keybinds_restore', { dir, channel, name }); say('Restored ' + n + ' file' + (n === 1 ? '' : 's') + '.' + (safety ? ' Your previous bindings were saved as a new backup.' : '') + ' Start the game to use them.'); } catch (e) { say(String(e)); }
    paint();
  }
  $('kbBackup').addEventListener('click', backupNow);
  $('tabSet').addEventListener('click', paint);
  $('watchInstall').addEventListener('change', paint);
  paint();
}

// OmniGlass OS header: the view pills and the data sync badge. HUD opens or closes the overlay drawer (this window stays open),
// Local engine is this window, and OmniOps web opens the web companion (it moves into this window in a later update).
{
  const win = window.__TAURI__.window.getCurrentWindow();
  $('modeHud').addEventListener('click', () => emit('overlay-toggle').catch(() => {}));
  // OmniOps web is a child view inside this window. If it cannot be created, fall back to the separate website window.
  const pill = { local: $('modeLocal'), web: $('modeWeb') };
  let view = 'local';
  const pick = (k) => { view = k; document.body.dataset.view = k; for (const [n, el] of Object.entries(pill)) el.setAttribute('aria-checked', String(n === k)); };
  async function showView(mode, quiet = false) {
    const r = embedRect(document.querySelector('.titlebar').getBoundingClientRect().bottom, window.innerWidth, window.innerHeight);
    if (mode !== 'web') { try { await invoke('os_view', { mode, ...r }); } catch { /* nothing to hide */ } pick('local'); return; }
    const res = await openWeb({ invoke, args: { mode, ...r } });
    if (res.ok) { webError = ''; pick('web'); return; }
    // Failed twice: make sure no half-made view is left over the window, say why in Report a problem, and use the separate window.
    webError = res.error;
    await invoke('os_view', { mode: 'local', ...r }).catch(() => {});
    pick('local');
    if (!quiet) invoke('open_site').catch(() => {});
  }
  $('modeLocal').addEventListener('click', () => showView('local'));
  $('modeWeb').addEventListener('click', () => showView('web'));
  window.addEventListener('resize', () => { if (view === 'web') showView('web', true); });
  // Moving the pointer from this window's own page onto the embedded web companion: hand that page the keyboard, so its search
  // boxes and dropdowns work on PCs where a click alone does not move focus between the two views (e.g. after clicking the header).
  document.documentElement.addEventListener('mouseleave', (e) => {
    if (view !== 'web') return;
    if (e.clientY > document.querySelector('.titlebar').getBoundingClientRect().bottom) invoke('os_embed_focus').catch(() => {});
  });
  try { const n = await window.__TAURI__.app?.getName?.(); if (/\(dev\)/i.test(n || '')) $('tbTitle').textContent = 'OmniGlass OS (dev)'; } catch { /* the app name is not available to this window */ }
  const paint = async () => {
    let meta = null; try { meta = JSON.parse((await invoke('read_store', { name: 'data-meta.json' })) || 'null'); } catch { /* none yet */ }
    const s = syncState(meta, install), el = $('syncBadge');
    el.textContent = s.text; el.className = 'syncBadge ' + s.tone; el.title = s.title;
  };
  paint(); setInterval(paint, 5000);
}

function schedule() { if (!queued) { queued = true; requestAnimationFrame(render); } }

// Recent events also go to the in-game overlay window. Old ones (a log being replayed) are skipped.
function alertOverlay(ev) {
  if (!isFresh(ev.ts, Date.now())) return;
  const d = describe(ev);
  // Joining a shard you marked as bad shows as a warning on the overlay.
  if (d && ev.type === 'shard' && cleanBad(lsRead(BAD_SHARDS, [])).some((x) => x.shard === ev.shard)) { d.label = 'Bad shard joined'; d.tone = 'warn'; }
  if (d) emit('overlay-event', { label: d.label, detail: d.detail, tone: d.tone, ts: ev.ts }).catch(() => {});
  if (d && d.label === 'Bad shard joined') chirp('shard');
  if (ev.type === 'blueprint' && (bp?.items() || []).some((i) => i.n === ev.name && watch.includes(i.key))) chirp('watchlist');
}

// Events from a test server (PTU) are shown here but not sent to the profile, unless this is switched off.
let logEnv = null;
let skipTest = parseSkipTest((() => { try { return localStorage.getItem('og.skipTest'); } catch { return null; } })());
function paintEnv() { $('envState').textContent = `Log is from: ${envLabel(logEnv)}.${skipTest && isTestEnv(logEnv) ? ' Not sending.' : ''}`; }
$('skipTest').checked = skipTest;
$('skipTest').addEventListener('change', () => { skipTest = $('skipTest').checked; try { localStorage.setItem('og.skipTest', String(skipTest)); } catch { /* storage blocked */ } paintEnv(); });
paintEnv();
const setTabs = initSettingsTabs($('paneSet'), { get: () => { try { return localStorage.getItem('og.setTab'); } catch { return null; } }, set: (v) => { try { localStorage.setItem('og.setTab', v); } catch { /* storage blocked */ } } });
await listen('log-lines', (e) => {
  const { lines, reset } = e.payload;
  if (reset) { closeLiveSession(); parser = createParser(); events = []; logEnv = null; }
  for (const line of lines) {
    const ts = stampOf(line); if (ts) { if (!liveLog.first) liveLog.first = ts; liveLog.last = ts; }
    const e = envOf(line); if (e && e !== logEnv) { logEnv = e; paintEnv(); }
    for (const ev of parser.feed(line)) { events.push(ev); if (!(skipTest && isTestEnv(logEnv))) link.enqueue(ev); alertOverlay(ev); } // test-server events still show here, they just are not sent
  }
  const before = savedOwned.size; savedOwned = merge(savedOwned, fromEvents(events).values()).map; if (savedOwned.size !== before) { saveOwned(); syncUp(); }
  noteLiveSession();
  schedule(); sendSnapshot(); sendLedger();
});
setTimeout(scanPlaytime, 8000); // archived logs, once everything above is set up

await listen('tail-status', (e) => {
  const { path, found } = e.payload;
  const s = $('status');
  s.className = 'status ' + (found ? 'ok' : 'missing');
  s.textContent = found ? 'Reading the log' : 'Log file not found';
  if (document.activeElement !== $('path')) $('path').value = path;
});

$('openSite').addEventListener('click', () => invoke('open_site').catch(() => {}));
$('openSiteBrowser').addEventListener('click', () => invoke('open_site_browser').catch(() => {}));
// Links in this window (Privacy, Terms, anything added later) open in the default browser. The window cannot open a tab itself,
// so without this a click did nothing.
document.addEventListener('click', (e) => {
  const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
  if (!a || !/^(https?:|mailto:)/i.test(a.getAttribute('href') || '')) return;
  e.preventDefault();
  invoke('open_link', { url: a.href }).catch(() => {});
});
// First-run guide (Settings › Show the first-run guide opens it again).
initFirstRun({ openSite: () => invoke('open_site_browser').catch(() => {}), showLink: () => { const b = $('link'); b?.scrollIntoView({ behavior: 'smooth', block: 'start' }); $('linkFirstGo')?.click(); } });

$('apply').addEventListener('click', async () => {
  try { await invoke('set_log_path', { path: $('path').value }); }
  catch (err) { $('status').className = 'status missing'; $('status').textContent = String(err); }
});
$('reread').addEventListener('click', () => invoke('start_tail').catch(() => {})); // starting again rewinds: the whole log is read again
$('path').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('apply').click(); });

$('path').value = await invoke('get_log_path');
await invoke('start_tail'); // listeners exist now, so no early event is lost

// scmdb live sync: off by default. When on, the app listens on 127.0.0.1 and adds each blueprint scmdb reports.
try {
let sdCfg = parseConfig(await invoke('read_store', { name: 'scmdb.json' }).catch(() => null));
const sdReader = createSinkReader();
let sdAdded = 0, sdLast = '', sdMsgs = 0, sdKind = '', sdSeen = 0, sdIgnored = 0;
const sdSay = (t) => { $('sdMsg').textContent = t; };
const sdCount = () => { $('sdCount').textContent = !sdCfg.on ? '' : `Received from scmdb since the app started: ${sdMsgs} message${sdMsgs === 1 ? '' : 's'}${sdMsgs ? ` (${sdIgnored} not about blueprints${sdKind ? `; last blueprint message: ${sdKind}, ${sdSeen} name${sdSeen === 1 ? '' : 's'}` : '; no blueprint message yet'})` : ''}. New blueprints added: ${sdAdded}${sdAdded ? `, last: ${sdLast}` : ''}.`; };
const sdPaint = () => { sdCount(); $('sdOn').checked = sdCfg.on; $('sdUrl').value = sdCfg.on ? sinkUrl(sdCfg.port, sdCfg.token) : ''; document.querySelector('#scmdbBox summary').textContent = `Advanced: SCMDB live sync (${sdCfg.on ? 'on' : 'off'})`; };
const sdSave = () => invoke('write_store', { name: 'scmdb.json', text: serializeConfig(sdCfg) }).catch(() => {});
async function sdApply() {
  sdPaint();
  if (!sdCfg.on) { await invoke('scmdb_stop').catch(() => {}); sdSay('Off. Nothing is listening.'); return; }
  try { await invoke('scmdb_listen', { port: sdCfg.port, token: sdCfg.token }); sdSay('Listening. Paste the address into scmdb (Profile, Sync Sinks) and press Resync.'); }
  catch (e) { sdCfg = { ...sdCfg, on: false }; await sdSave(); sdPaint(); sdSay(String(e)); }
}
$('sdOn').addEventListener('change', async () => {
  sdCfg = { ...sdCfg, on: $('sdOn').checked, token: sdCfg.token || makeToken() };
  await sdSave(); await sdApply();
});
$('sdNew').addEventListener('click', async () => { sdCfg = { ...sdCfg, token: makeToken() }; await sdSave(); await sdApply(); sdSay('New secret made. Paste the new address into scmdb.'); });
$('sdCopy').addEventListener('click', async () => { if (!sdCfg.on) return sdSay('Switch it on first.'); try { await navigator.clipboard.writeText(sinkUrl(sdCfg.port, sdCfg.token)); sdSay('Address copied. Treat it like a password.'); } catch { sdSay('Select the address and copy it.'); } });
await listen('scmdb-event', async (e) => {
  const r = sdReader.read(String(e.payload ?? ''));
  sdMsgs++; if (r.kind === 'ignored') sdIgnored++; else { sdKind = r.kind; sdSeen = r.names.length; } sdCount();
  if (!r.names.length) return;
  const n = await ownedApi.add(r.names);
  if (n) { sdAdded += n; sdLast = r.names[0]; bp?.paint(); }
  sdCount(); sdSay('Listening.');
});
await sdApply();
} catch (e) { console.error('scmdb sync could not start', e); } // never stops the rest of the app

// Website link on this PC: off by default. When on, the website (and only it) can connect from a browser on this PC and ask for watch-list changes.
try {
  // On unless the user switched it off (opt-out).
  const bgOn = () => { try { return localStorage.getItem('og.bridge') !== '0'; } catch { return true; } };
  const bgStore = (on) => { try { localStorage.setItem('og.bridge', on ? '1' : '0'); } catch { /* storage blocked */ } };
  const bgSay = (t) => { $('bgMsg').textContent = t; };
  const BG_ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // same list as the app side; no 0, 1, I, L, O
  const bgPick = () => { for (;;) { const b = crypto.getRandomValues(new Uint8Array(1))[0]; if (b < 248) return BG_ALPHA[b % 31]; } };
  let bgMem = null; // used only when storage is blocked
  const bgMake = () => {
    const code = Array.from({ length: 8 }, bgPick).join('');
    const secret = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
    bgMem = { code, secret };
    try { localStorage.setItem('og.bridge.code', code); localStorage.setItem('og.bridge.secret', secret); } catch { /* storage blocked */ }
    return bgMem;
  };
  const bgCreds = () => {
    let code = null, secret = null;
    try { code = localStorage.getItem('og.bridge.code'); secret = localStorage.getItem('og.bridge.secret'); } catch { /* storage blocked */ }
    if (code && secret && /^[A-HJKMNP-Z2-9]{8}$/.test(code) && /^[0-9a-f]{32,64}$/.test(secret)) return { code, secret };
    return bgMem || bgMake();
  };
  const bgShow = () => { const c = bgCreds().code; return `${c.slice(0, 4)}-${c.slice(4)}`; };
  async function bgCopy() {
    try { await navigator.clipboard.writeText(bgShow()); bgSay('Pairing code copied to the clipboard. Paste it on the website when it asks.'); }
    catch { bgSay('Could not copy by itself. Select the code and copy it.'); }
  }
  const bgPaint = () => { const on = bgOn(); $('bgOn').checked = on; if (!on) { $('bgCount').textContent = ''; link.setBridgeNote?.('Website connection is off'); } $('bgCode').textContent = bgShow(); };
  async function bgApply() {
    bgPaint();
    try { const live = await invoke('bridge_set', { on: bgOn(), ...(bgOn() ? bgCreds() : {}) }); bgSay(live ? '' : 'The website cannot connect while this is off.'); }
    catch (e) { bgStore(false); bgPaint(); bgSay(String(e)); }
  }
  $('bgOn').addEventListener('change', async () => { bgStore($('bgOn').checked); await bgApply(); });
  $('bgCopy').addEventListener('click', bgCopy);
  $('bgNew').addEventListener('click', async () => { bgMake(); await bgApply(); await bgCopy(); }); // a new secret too, so every paired browser is signed out
  await listen('bridge-request', (e) => {
    let r = null; try { r = JSON.parse(String(e.payload ?? '')); } catch { return; }
    // The signed-in website hands over a one-time profile code: one pairing links both.
    if (r && r.op === 'link' && typeof r.code === 'string' && /^[A-Z0-9]{4}-?[A-Z0-9]{4}$/.test(r.code)) { if (link.status().syncOn !== false) link.pairFromSite(r.code).then(() => sendSnapshot()); return; }
    // Supply Run: an open omniglass.org page hands over its shopping list.
    if (r && r.op === 'supply') { loadwish.receive(r.list); return; }
    if (!r || (r.op !== 'add' && r.op !== 'remove') || typeof r.key !== 'string' || !/^[a-z0-9]{1,100}$/.test(r.key)) return;
    if (!(bp?.items() || []).some((i) => i.key === r.key)) return; // only blueprints this app knows
    if (r.op === 'add' !== watchApi.has(r.key)) watchApi.toggle(r.key);
  });
  const bgCount = async () => { if (!bgOn()) return; const n = await invoke('bridge_clients').catch(() => 0); link.setBridgeNote?.(n ? `Website connected (${n} page${n === 1 ? '' : 's'})` : 'Website not connected yet'); };
  setInterval(bgCount, 5000); bgCount();
  await bgApply();
} catch (e) { console.error('website link could not start', e); } // never stops the rest of the app

// ---- Shell: theme (Settings › Profile & sync › Display) and the rail Web button. The title bar keeps only the view switch;
// the connection block (Game.log, pairing code, open the website) sits in Settings › Profile & sync. ----
try {
  const theme = cleanTheme((() => { try { return localStorage.getItem('og.theme'); } catch { return null; } })());
  document.documentElement.dataset.theme = theme; $('theme').value = theme;
  try { if (localStorage.getItem('og.theme') !== theme && localStorage.getItem('og.theme') != null) localStorage.setItem('og.theme', theme); } catch { /* storage blocked */ } // an old theme name is saved under its new one
  $('theme').addEventListener('change', () => { const t = cleanTheme($('theme').value); document.documentElement.dataset.theme = t; try { localStorage.setItem('og.theme', t); } catch { /* storage blocked */ } });
  $('tabWeb').addEventListener('click', () => $('modeWeb').click());
  let pillMeta = null;
  const paintPills = async () => {
    if (!pillMeta) { try { pillMeta = JSON.parse((await invoke('read_store', { name: 'data-meta.json' })) || 'null'); } catch { /* none yet */ } }
    const st = link.status(), p = syncPill({ linked: st.linked, syncOn: st.syncOn, pending: st.pending, error: st.error, channel: pillMeta?.channel, build: pillMeta?.build });
    $('syncPill').textContent = p.text; // not shown: Settings › Live sync & bridge mirrors this line
  };
  setInterval(paintPills, 2000); setTimeout(paintPills, 300);
} catch (e) { console.error('v1 shell could not start', e); }

schedule();
let wasLinked = false; // read the wishlist soon after this PC gets linked, then every ten minutes
setInterval(() => { const on = link.status().linked; if (on && !wasLinked) { refreshWishlist(); let seen = false; try { seen = localStorage.getItem('og.history.auto') === '1'; localStorage.setItem('og.history.auto', '1'); } catch { /* storage blocked */ } if (!seen) readHistory(false).catch(() => {}); } if (on !== wasLinked) { loadwish.paint(); squadPanel.refresh(); walletPanel.refresh(); if (on) refreshPay(); } if (on !== wasLinked) fnApi?.sync(); wasLinked = on; }, 4000);
setInterval(refreshWishlist, 10 * 60 * 1000); // also the two-way sync with the website: owned blueprints and ranks
data.start(); // downloads in the background; the window does not wait for the network

// Settings right-hand panes: live copies of status text that other parts of the app already keep up to date.
{
  const mirror = (dst, srcs) => {
    const paint = () => { const t = srcs.map((id) => $(id)?.textContent.trim()).filter(Boolean).join(' · '); $(dst).textContent = t || '–'; };
    for (const id of srcs) if ($(id)) new MutationObserver(paint).observe($(id), { childList: true, characterData: true, subtree: true });
    paint();
  };
  mirror('dgLink', ['linkState']); mirror('dgSync', ['syncPill']); mirror('dgLog', ['status']); mirror('dgBridge', ['envState', 'bgCount']);
  mirror('dgWish', ['wishState']); mirror('dgData', ['dataState']); mirror('dgInstall', ['installState']); mirror('dgLog2', ['status']);
  // Live ops tools on the Events tab: the hint shows only while none of the three tools is available (not linked).
  const boxes = ['wlBox', 'sqBox', 'lwBox'].map($);
  const hint = () => $('opsHint').classList.toggle('hidden', boxes.some((b) => !b.classList.contains('hidden')));
  for (const b of boxes) new MutationObserver(hint).observe(b, { attributes: true, attributeFilter: ['class'] });
  hint();
  // In-game text: the preview on the right follows the tick boxes (a short pause, so a run of clicks reads the game text once).
  let fnT = 0;
  for (const id of ['fnMarks', 'fnBp', 'fnNames', 'fnDetail', 'fnStats', 'fnComp', 'fnRep', 'fnColors', 'fnOn']) $(id)?.addEventListener('change', () => {
    clearTimeout(fnT); fnT = setTimeout(() => { if (!$('fnPreview').disabled && $('paneSet').dataset.tab === 'fn') $('fnPreview').click(); }, 700);
  });
}

// Settings > HUD overlay: a small 16:9 picture of where the HUD cards sit, read from the layout the overlay saves (F7 changes it).
function paintHudCanvas() {
  const host = $('hudCanvas'); if (!host) return;
  for (const old of host.querySelectorAll('.hc')) old.remove();
  let st; try { st = parseHud(localStorage.getItem(HUD_KEY) || ''); } catch { st = parseHud(''); }
  const layout = st[st.active] || {}; let shown = 0;
  for (const k of HUD_CARDS) {
    const r = layout[k]; if (!r || r.show === false) continue;
    const el = document.createElement('span'); el.className = 'hc'; el.textContent = HUD_NAMES[k];
    el.style.left = `${r.x * 100}%`; el.style.top = `${r.y * 100}%`; el.style.width = `${r.w * 100}%`; el.style.height = `${r.h * 100}%`;
    host.append(el); shown++;
  }
  $('hudCanvasNote').textContent = `${st.active === 'foot' ? 'On-foot' : 'Flying'} layout · ${shown} of ${HUD_CARDS.length} cards shown. Press F7 in game to move or hide cards.`;
}
paintHudCanvas();
window.addEventListener('storage', (e) => { if (e.key === HUD_KEY) paintHudCanvas(); });
$('tabSet').addEventListener('click', paintHudCanvas);

// All time: hours per week as a thin line, a dot per week (hover for the week and hours), the newest in the accent.
function hoursLine(weeks) {
  const NS = 'http://www.w3.org/2000/svg', W = 240, H = 30, pad = 3, n = weeks.length, hi = Math.max(0.1, ...weeks.map((w) => w.h));
  const fig = document.createElement('figure'); fig.className = 'bLine';
  const wrap = document.createElement('div'); wrap.className = 'bLineWrap';
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Hours played per week');
  const pts = weeks.map((w, i) => [pad + i * (W - 2 * pad) / (n - 1), H - pad - w.h / hi * (H - 2 * pad)]);
  const pl = document.createElementNS(NS, 'polyline'); pl.setAttribute('points', pts.map((q) => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ')); svg.append(pl);
  wrap.append(svg);
  weeks.forEach((w, i) => { const d = document.createElement('i'); d.className = 'bDot' + (i === n - 1 ? ' last' : ''); d.style.left = (pts[i][0] / W * 100).toFixed(2) + '%'; d.style.top = (pts[i][1] / H * 100).toFixed(2) + '%';
    d.title = `Week of ${new Date(w.start).toLocaleDateString('en-US', { day: 'numeric', month: 'short' })}: ${w.h.toFixed(1)} h`; wrap.append(d); });
  const peak = weeks.reduce((a, w) => (w.h > a.h ? w : a), weeks[0]);
  const cap = document.createElement('figcaption'); cap.textContent = `Per week · ${n} weeks · busiest ${peak.h.toFixed(1)} h · this week ${weeks[n - 1].h.toFixed(1)} h`;
  fig.append(wrap, cap); return fig;
}
