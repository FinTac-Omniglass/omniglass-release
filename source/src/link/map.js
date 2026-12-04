// Parser events -> what the website's inbox accepts (worker/companion-devices.js allows these five kinds).
// Only plain facts about the player's own game go out. Other players' names (a ship's killer, say) never do, and
// ships destroyed by or for other people are not sent at all.

const KINDS = new Set(['blueprint', 'contract_accepted', 'contract_seen', 'mission_end', 'vehicle_destroyed', 'incapacitated', 'awarded', 'session']);

// Small stable hash so the same game event always gets the same id, however often the log is read again.
function fnv(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

const keep = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v != null));

// -> { id, kind, at, data } or null when the event is not one to send.
export function toInboxEvent(ev) {
  if (!ev || !KINDS.has(ev.type)) return null;
  const at = Date.parse(ev.ts);
  if (!Number.isFinite(at)) return null;
  let data, seed;
  switch (ev.type) {
    case 'blueprint':
      if (!ev.name) return null;
      data = { name: ev.name }; seed = ev.name; break;
    case 'contract_accepted':
      data = keep({ title: ev.title, bp: !!ev.blueprint, rep: ev.rep, mid: ev.missionId }); seed = ev.missionId || ev.title || ''; break;
    case 'contract_seen': {
      // A contract read from the player's own screenshot: its title, reward, contractor, offer/accepted and cargo legs only.
      if (!ev.title) return null;
      const cargo = (ev.cargo || []).slice(0, 6).map((c) => keep({ item: c.item, scu: c.scu, done: c.done, from: c.from, to: c.to }));
      data = keep({ title: ev.title, reward: Number.isInteger(ev.reward) ? ev.reward : null, by: ev.by, state: ev.state, cargo: cargo.length ? cargo : null });
      // A row of the contract list: its reward is the list's rounded figure; with its rank range and time left at the shot.
      if (ev.listed) Object.assign(data, keep({ listed: true, approx: ev.approx === true, rep: ev.rep, left: ev.left }));
      seed = (ev.shot || '') + '|' + ev.title + (ev.listed ? '|row' + ev.row : ''); break;
    }
    case 'mission_end':
      data = keep({ title: ev.title, completion: ev.completion, mid: ev.missionId }); seed = ev.missionId || ''; break;
    case 'vehicle_destroyed':
      if (!ev.ownShip && !ev.ownKill) return null;
      data = keep({ vehicle: ev.ship, ownShip: !!ev.ownShip, ownKill: !!ev.ownKill, reason: ev.reason });
      // Your kills say only whether a player or the computer owned the ship (owner id 0 is the computer). No names or ids.
      if (ev.ownKill && !ev.ownShip && typeof ev.ownerId === 'string' && ev.ownerId !== '') data.pvp = ev.ownerId !== '0';
      seed = ev.vehicleId || ''; break;
    case 'incapacitated':
      data = ev.dead ? { dead: true } : {}; seed = ''; break;
    case 'session':
      // One game session: when its log started and how many minutes it ran. A longer reading of the same session gets a new id,
      // and the website keeps the longer figure.
      if (!Number.isInteger(ev.min) || ev.min < 1 || ev.min > 2880) return null;
      data = { min: ev.min }; seed = String(ev.min); break;
    case 'awarded':
      if (!Number.isInteger(ev.auec) || ev.auec <= 0) return null;
      data = { auec: ev.auec }; seed = String(ev.auec); break;
    default:
      return null;
  }
  return { id: `${ev.ts}-${ev.type}-${fnv(String(seed))}`, kind: ev.type, at, data };
}
