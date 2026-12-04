// Turns a parser event into a short line for the window. Returns null for events that
// are too noisy to list (spawn gear, other players' ships being destroyed, ...).
import { humanizeShip } from './humanize.js';
import { humanArea, humanShard, humanPlace } from './events/tidy.js';
import { payout } from './rewards/model.js';
// Contract payouts: set by the main window when your values and the game-data rewards arrive (see rewards/model.js).
let book = null;
export function setPayBook(b) { book = b || null; }
const money = (n) => `${Number(n).toLocaleString('en-US')} aUEC`;
const RESULT = { Complete: 'completed', Fail: 'failed', Abandon: 'abandoned' };

export function describe(ev) {
  switch (ev.type) {
    case 'session_start':
      return { label: 'Game started', detail: 'Build ' + ev.build, tone: 'info' };
    case 'login':
      return { label: 'Logged in', detail: ev.handle, tone: 'info' };
    case 'spawned':
      return { label: 'Spawned', detail: '', tone: 'info' };
    case 'incapacitated':
      return ev.dead ? { label: 'You died', detail: '', tone: 'bad' } : { label: 'Incapacitated', detail: '', tone: 'bad' };
    case 'awarded':
      return { label: 'Awarded', detail: `${Number(ev.auec).toLocaleString('en-US')} aUEC`, tone: 'good' };
    case 'blueprint':
      return { label: 'Blueprint received', detail: ev.name, tone: 'good' };
    case 'contract_accepted': {
      const bits = [ev.title];
      if (ev.blueprint) bits.push('blueprint reward');
      if (ev.rep) bits.push(ev.rep + ' rep');
      return { label: 'Contract accepted', detail: bits.join(' · '), tone: ev.blueprint ? 'good' : 'info' };
    }
    case 'contract_seen': {
      const bits = [ev.title];
      if (Number.isInteger(ev.reward)) bits.push((ev.approx ? '~' : '') + money(ev.reward));
      if (ev.left) bits.push(ev.left + ' left');
      for (const c of ev.cargo || []) bits.push(`${c.scu} SCU ${c.item}${c.from || c.to ? ' ' + (c.from || '?') + ' → ' + (c.to || '?') : ''}`);
      const what = ev.state === 'offer' ? 'Contract offer' : 'Contract';
      return { label: what + (ev.listed ? ' (screenshot list)' : ' (screenshot)'), detail: bits.join(' · '), tone: 'info' };
    }
    case 'mission_end': {
      const p = ev.completion === 'Complete' ? payout(ev.title, book) : null;
      const pay = p ? (p.kind === 'set' ? ` · ${money(p.auec)} (your value)` : ` · ~${money(p.auec)} (game data)`) : '';
      return {
        label: 'Mission ' + (RESULT[ev.completion] || ev.completion.toLowerCase()),
        detail: (ev.title || '') + pay,
        tone: ev.completion === 'Complete' ? 'good' : 'warn',
      };
    }
    case 'vehicle_destroyed':
      if (ev.ownShip) return { label: 'Your ship destroyed', detail: humanizeShip(ev.ship).text, tip: ev.ship, tone: 'bad' };
      if (ev.ownKill) return { label: ev.ownerId === '0' ? 'Enemy ship destroyed' : 'Player ship destroyed', detail: humanizeShip(ev.ship).text, tip: ev.ship, tone: 'good' };
      return null;
    case 'shard':
      return { label: ev.join ? 'Joined shard' : 'Shard changed', detail: humanShard(ev.shard), tone: 'info', tip: ev.shard };
    case 'jurisdiction':
      return { label: 'Entered jurisdiction', detail: ev.name, tone: 'info' };
    case 'armistice_enter':
      return { label: 'Armistice zone', detail: 'combat prohibited', tone: 'info' };
    case 'route':
      return { label: 'Route plotted', detail: humanPlace(ev.from) + ' → ' + humanPlace(ev.to), tone: 'info', tip: ev.from + ' → ' + ev.to };
    case 'quantum_target':
      return { label: 'Quantum target', detail: humanPlace(ev.code), tone: 'info', tip: ev.code };
    case 'location_change':
      // The ids are the game's internal numbers, so they are kept for the tooltip only.
      return { label: 'Location changed', detail: 'moved to another area', tone: 'info', tip: 'landing ' + ev.landing.to + ' · location ' + ev.location.to };
    case 'ship_pull':
      return { label: 'Ship requested', detail: '#' + ev.vehicleId, tone: 'info' };
    case 'ship_spawned':
      return { label: 'Ship ready', detail: '#' + ev.vehicleId, tone: 'info' };
    case 'ship_stowed':
      return { label: 'Ship stowed', detail: humanArea(ev.area), tone: 'info', tip: ev.area };
    case 'session_end':
      return { label: 'Game closed', detail: ev.reason, tone: 'info' };
    default:
      return null;
  }
}

// Totals for the summary line above the list. Pass { today: true } to count only events from the player's current local day.
export function summarize(events, opts = {}) {
  const s = { blueprints: 0, contracts: 0, missionsDone: 0, kills: 0, deaths: 0, shipsLost: 0, playerKills: 0, enemyKills: 0 };
  // A ship destroyed by you counts as a player kill when a player owned it and as an enemy kill when the computer did (owner id 0).
  const day = opts.today ? new Date(opts.now || Date.now()).toDateString() : null;
  for (const e of events) {
    if (day && new Date(e.ts).toDateString() !== day) continue;
    if (e.type === 'blueprint') s.blueprints++;
    else if (e.type === 'contract_accepted') s.contracts++;
    else if (e.type === 'mission_end' && e.completion === 'Complete') s.missionsDone++;
    else if (e.type === 'vehicle_destroyed' && e.ownKill) { s.kills++; if (e.ownerId === '0') s.enemyKills++; else s.playerKills++; }
    else if (e.type === 'vehicle_destroyed' && e.ownShip) s.shipsLost++;
    else if (e.type === 'incapacitated') s.deaths++;
  }
  return s;
}
