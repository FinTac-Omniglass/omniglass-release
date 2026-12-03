// OmniGlass OS v1.0 window: pure helpers for the event stream tags, the TODAY ribbon, the session sidebar and themes.
// No DOM here (tested). The page code is in src/v1/shell.js.

// The same themes as omniglass.org, with the same ids and names. group: the heading they sit under in the picker.
export const THEMES = [
  ['bureau-amber', 'Bureau amber'],
  ['polar-ice', 'Polar ice'],
  ['reactor-phosphor', 'Reactor phosphor'],
  ['night-ops-red', 'Night ops red'],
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
// Names this app used before it matched the website; a saved choice keeps working.
const OLD_THEMES = { 'crusader-ice': 'polar-ice', 'drake-phosphor': 'reactor-phosphor' };
export const cleanTheme = (t) => { const k = OLD_THEMES[t] || t; return THEMES.some(([id]) => id === k) ? k : 'bureau-amber'; };

/** The bracket tag at the start of an event row, e.g. [HOSTILE DOWN], and its colour class. */
export function eventTag(ev) {
  switch (ev?.type) {
    case 'vehicle_destroyed':
      if (ev.ownShip) return { tag: 'SHIP LOST', cls: 'bad' };
      if (ev.ownKill) return ev.ownerId === '0' ? { tag: 'HOSTILE DOWN', cls: 'kill' } : { tag: 'PVP KILL', cls: 'pvp' };
      return { tag: 'DESTROYED', cls: 'info' };
    case 'incapacitated': return ev.dead ? { tag: 'DIED', cls: 'bad' } : { tag: 'DOWNED', cls: 'bad' };
    case 'blueprint': return { tag: 'BLUEPRINT', cls: 'good' };
    case 'awarded': return { tag: 'PAID', cls: 'good' };
    case 'contract_accepted': return { tag: 'CONTRACT', cls: 'info' };
    case 'contract_seen': return { tag: 'SCREENSHOT', cls: 'info' };
    case 'mission_end': return ev.completion === 'Complete' ? { tag: 'MISSION DONE', cls: 'good' } : { tag: 'MISSION ' + String(ev.completion || 'ENDED').toUpperCase(), cls: 'warn' };
    case 'shard': return { tag: 'SHARD', cls: 'info' };
    case 'jurisdiction': return { tag: 'LOCATION CHANGE', cls: 'loc' };
    case 'armistice_enter': case 'armistice_exit': return { tag: 'ARMISTICE', cls: 'loc' };
    case 'login': case 'character': return { tag: 'LOGIN', cls: 'info' };
    case 'session_start': case 'session_end': return { tag: 'SESSION', cls: 'info' };
    case 'spawned': return { tag: 'SPAWN', cls: 'info' };
    default: return { tag: 'LOG', cls: 'info' };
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

/** Kill/death ticker numbers for the sidebar and overlay. kd is null when there are no deaths yet. */
export function killDeath(s) {
  const pve = s?.enemyKills | 0, pvp = s?.playerKills | 0, d = s?.deaths | 0, k = pve + pvp;
  return { pve, pvp, deaths: d, kills: k, kd: d ? Math.round((k / d) * 10) / 10 : null, share: k + d ? k / (k + d) : 0 };
}

/** The sync pill text in the top bar: "SYNCED · LIVE 4.10.3 · 0 WAITING". */
export function syncPill({ linked, syncOn, pending, error, channel, build }) {
  const state = error ? 'ERROR' : !linked ? 'NOT LINKED' : !syncOn ? 'SENDING OFF' : pending ? 'SYNCING' : 'SYNCED';
  const cls = error ? 'bad' : !linked || !syncOn ? 'warn' : pending ? 'busy' : 'ok';
  const ch = String(channel || 'live').toUpperCase() + (build ? ' ' + build : '');
  return { text: `${state} · ${ch} · ${pending | 0} WAITING`, cls, open: !!error || !linked };
}
