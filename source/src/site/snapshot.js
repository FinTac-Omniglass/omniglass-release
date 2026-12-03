import { shardHistory } from '../shard/model.js';
// The read-only picture of your local data that the app hands to the website window. Pure, so it can be tested.
// It holds only what the app already knows from your own Game.log and the ranks you chose: no tokens, no file paths.
export const MAX_NAMES = 1500, MAX_RECENT = 20, MAX_CONTRACTS = 60;
const END = { Complete: 'done', Fail: 'failed', Abandon: 'abandoned' };
const text = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

export function buildSnapshot({ events = [], choices = {}, describe, dataBuild = '', channel = 'live', profileLinked = false, badShards = [], now = Date.now() }) {
  const seen = new Set(), blueprints = [];
  for (const e of events) {
    if (e?.type !== 'blueprint' || typeof e.name !== 'string') continue;
    const n = text(e.name, 120); if (n && !seen.has(n) && blueprints.length < MAX_NAMES) { seen.add(n); blueprints.push(n); }
  }
  const recent = [];
  for (let i = events.length - 1; i >= 0 && recent.length < MAX_RECENT; i--) {
    const d = describe(events[i]);
    if (d) recent.push({ label: text(d.label, 60), detail: text(d.detail, 120), tone: text(d.tone, 10), ts: text(events[i].ts, 40) });
  }
  // Contracts from your log: one entry per mission id, newest first, with where it ended up.
  const byId = new Map();
  for (const e of events) {
    if (e?.type === 'contract_accepted' && typeof e.missionId === 'string' && typeof e.title === 'string') {
      byId.set(e.missionId, { id: text(e.missionId, 60), title: text(e.title, 120), blueprint: !!e.blueprint, rep: text(e.rep, 60), state: 'active', at: text(e.ts, 40) });
    } else if (e?.type === 'mission_end' && byId.has(e.missionId)) byId.get(e.missionId).state = END[e.completion] || 'failed';
  }
  const contracts = [...byId.values()].slice(-MAX_CONTRACTS).reverse();
  const ranks = {};
  for (const [id, rank] of Object.entries(choices || {}).slice(0, 200)) if (typeof rank === 'string' && rank) ranks[text(id, 120)] = text(rank, 60);
  // Combat totals from your own log, the same counting the app's summary uses. Numbers only.
  const combat = { kills: 0, npcKills: 0, pvpKills: 0, lost: 0, downed: 0 };
  for (const e of events) {
    if (e?.type === 'vehicle_destroyed' && e.ownKill && !e.ownShip) { combat.kills++; if (e.ownerId === '0') combat.npcKills++; else if (typeof e.ownerId === 'string' && e.ownerId) combat.pvpKills++; }
    else if (e?.type === 'vehicle_destroyed' && e.ownShip) combat.lost++;
    else if (e?.type === 'incapacitated') combat.downed++;
  }
  // The server shard you are on and the last few you joined (ids only, as the game writes them).
  const sh = shardHistory(events);
  const flagged = !!sh.current && (badShards || []).some((x) => x && x.shard === sh.current);
  const shard = { current: sh.current ? text(sh.current, 64) : '', flagged, recent: sh.list.slice(-5).reverse().map((r) => ({ id: text(r.shard, 64), joins: r.joins, last: text(r.last, 40) })) };
  // Where you are (the last jurisdiction the game announced, plus armistice) and when this game session started.
  let where = null, armistice = false, start = '', session = { kills: 0, deaths: 0, lost: 0, missions: 0, contracts: 0, auec: 0 };
  for (let i = events.length - 1; i >= 0; i--) { const e = events[i]; if (e?.type === 'session_start') { start = text(e.ts, 40); break; } }
  for (const e of events) {
    if (e?.type === 'jurisdiction' && typeof e.name === 'string') { where = { name: text(e.name, 60), at: text(e.ts, 40) }; armistice = false; }
    else if (e?.type === 'armistice_enter') armistice = true; else if (e?.type === 'armistice_exit') armistice = false;
    if (start && String(e?.ts || '') < start) continue;
    if (e?.type === 'vehicle_destroyed' && e.ownKill && !e.ownShip) session.kills++;
    else if (e?.type === 'vehicle_destroyed' && e.ownShip) session.lost++;
    else if (e?.type === 'incapacitated') session.deaths++;
    else if (e?.type === 'mission_end' && e.completion === 'Complete') session.missions++;
    else if (e?.type === 'contract_accepted') session.contracts++;
    // aUEC the game reported awarding this session (contract payouts it logs), for aUEC per hour on the website.
    else if (e?.type === 'awarded' && Number.isInteger(e.auec) && e.auec > 0) session.auec += e.auec;
  }
  const live = { start, where: where ? { ...where, armistice } : null, ...session };
  return { v: 1, app: 'omniglass-desktop', channel: channel === 'ptu' ? 'ptu' : 'live', dataBuild: text(dataBuild, 40), updated: new Date(now).toISOString(), blueprints, ranks, recent, contracts, combat, shard, live, profileLinked: profileLinked === true };
}
