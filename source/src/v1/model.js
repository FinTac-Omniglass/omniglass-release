// OmniGlass OS v1.0 window: pure helpers for the event stream tags, the TODAY ribbon, the session sidebar and themes.
// No DOM here (tested). The page code is in src/v1/shell.js.

// The same themes as omniglass.org, with the same ids and names. group: the heading they sit under in the picker.
export const THEMES = [
  ['royal-bureau', 'Royal Bureau'],
  ['drake-hazard', 'Hazard Orange · Drake', 'Ship maker MFDs'],
  ['aegis-navy', 'Navy Strike · Aegis', 'Ship maker MFDs'],
  ['origin-gilt', 'Gilded Graphite · Origin', 'Ship maker MFDs'],
  ['rsi-blue', 'Roberts Blue · RSI', 'Ship maker MFDs'],
  ['misc-teal', 'Hullwork Teal · MISC', 'Ship maker MFDs'],
  ['anvil-olive', 'Olive Drab · Anvil', 'Ship maker MFDs'],
  ['crusader-sky', 'Cloudline Sky · Crusader', 'Ship maker MFDs'],
  ['argo-utility', 'Workhorse Yellow · Argo', 'Ship maker MFDs'],
  ['banu-violet', 'Souli Violet · Banu', 'Ship maker MFDs'],
];
// Names this app used before it matched the website, and the four themes the website retired (Bureau amber became
// Royal Bureau; Polar ice, Reactor phosphor and Night ops red went): a saved choice carries over to Royal Bureau.
const OLD_THEMES = { 'crusader-ice': 'royal-bureau', 'drake-phosphor': 'royal-bureau', 'bureau-amber': 'royal-bureau', 'polar-ice': 'royal-bureau', 'reactor-phosphor': 'royal-bureau', 'night-ops-red': 'royal-bureau' };
export const cleanTheme = (t) => { const k = OLD_THEMES[t] || t; return THEMES.some(([id]) => id === k) ? k : 'royal-bureau'; };

/** The kind label at the start of an event row, e.g. Hostile down, and its colour class. */
export function eventTag(ev) {
  switch (ev?.type) {
    case 'vehicle_destroyed':
      if (ev.ownShip) return { tag: 'Ship lost', cls: 'bad' };
      if (ev.ownKill) return ev.ownerId === '0' ? { tag: 'Hostile down', cls: 'kill' } : { tag: 'PvP kill', cls: 'pvp' };
      return { tag: 'Destroyed', cls: 'info' };
    case 'incapacitated': return ev.dead ? { tag: 'Died', cls: 'bad' } : { tag: 'Downed', cls: 'bad' };
    case 'blueprint': return { tag: 'Blueprint', cls: 'good' };
    case 'awarded': return { tag: 'Paid', cls: 'good' };
    case 'contract_accepted': return { tag: 'Contract', cls: 'info' };
    case 'contract_seen': return { tag: 'Screenshot', cls: 'info' };
    case 'mission_end': return ev.completion === 'Complete' ? { tag: 'Mission done', cls: 'good' } : { tag: 'Mission ' + String(ev.completion || 'ended').toLowerCase(), cls: 'warn' };
    case 'shard': return { tag: 'Shard', cls: 'info' };
    case 'jurisdiction': return { tag: 'Location change', cls: 'loc' };
    case 'armistice_enter': case 'armistice_exit': return { tag: 'Armistice', cls: 'loc' };
    case 'login': case 'character': return { tag: 'Login', cls: 'info' };
    case 'session_start': case 'session_end': return { tag: 'Session', cls: 'info' };
    case 'spawned': return { tag: 'Spawn', cls: 'info' };
    default: return { tag: 'Log', cls: 'info' };
  }
}

/** The seven TODAY cells from summarize(events, { today: true }). */
export function ribbonCells(s) {
  s = s || {};
  return [
    { k: 'Blueprints', v: s.blueprints | 0, cls: 'amber' },
    { k: 'Contracts', v: s.contracts | 0, cls: 'amber' },
    { k: 'Missions', v: s.missionsDone | 0, cls: 'amber' },
    { k: 'PvP kills', v: s.playerKills | 0, cls: 'green' },
    { k: 'PvE kills', v: s.enemyKills | 0, cls: 'green' },
    { k: 'Ships lost', v: s.shipsLost | 0, cls: 'red' },
    { k: 'Deaths', v: s.deaths | 0, cls: 'red' },
  ];
}

/** The Today group of the Events board: six numbers, kills with their PvE / PvP split underneath. Same counts as ribbonCells. */
export function todayCells(s) {
  s = s || {};
  const pve = s.enemyKills | 0, pvp = s.playerKills | 0;
  return [
    { k: 'Missions', v: s.missionsDone | 0 },
    { k: 'Contracts', v: s.contracts | 0 },
    { k: 'Blueprints', v: s.blueprints | 0 },
    { k: 'Kills', v: pve + pvp, sub: pve + pvp ? `PvE ${pve} · PvP ${pvp}` : '' },
    { k: 'Ships lost', v: s.shipsLost | 0, tone: s.shipsLost ? 'bad' : '' },
    { k: 'Deaths', v: s.deaths | 0, tone: s.deaths ? 'bad' : '' },
  ];
}

/** Kill/death ticker numbers for the sidebar and overlay. kd is null when there are no deaths yet. */
export function killDeath(s) {
  const pve = s?.enemyKills | 0, pvp = s?.playerKills | 0, d = s?.deaths | 0, k = pve + pvp;
  return { pve, pvp, deaths: d, kills: k, kd: d ? Math.round((k / d) * 10) / 10 : null, share: k + d ? k / (k + d) : 0 };
}

/** The sync pill text in the top bar: "Synced · LIVE 4.10.3 · 0 waiting". */
export function syncPill({ linked, syncOn, pending, error, channel, build }) {
  const state = error ? 'Error' : !linked ? 'Not linked' : !syncOn ? 'Sending off' : pending ? 'Syncing' : 'Synced';
  const cls = error ? 'bad' : !linked || !syncOn ? 'warn' : pending ? 'busy' : 'ok';
  const ch = String(channel || 'live').toUpperCase() + (build ? ' ' + build : '');
  return { text: `${state} · ${ch} · ${pending | 0} waiting`, cls, open: !!error || !linked };
}
