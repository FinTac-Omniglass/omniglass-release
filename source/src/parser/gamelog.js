// Game.log parser. Pure functions, no file or network access, so it runs in the
// Tauri web view, in Node, and in tests. Verified against build 4.10.200.58746
// (see claude/game-log-findings-4.10.2.md). Patterns can change every patch:
// anything unrecognised is ignored, never guessed.

const LINE = /^<(\d{4}-\d{2}-\d{2}T[\d:.]+Z)> (?:\[(\w+)\] )?(?:<([^>]+)> ?)?(.*)$/;

export function parseLine(raw) {
  const m = LINE.exec(raw.replace(/\r$/, ''));
  if (!m) return null; // continuation lines and blank lines
  return { ts: m[1], level: m[2] || '', event: m[3] || '', text: m[4], raw };
}

const stripTags = (s) => s.replace(/<[^>]+>/g, '');

// "Contract Accepted:  Bounty Assignment: X <EM4>[BP]</EM4> <EM4>[4,000-8,000 Rep]</EM4>: "
export function parseContractTitle(note) {
  const flags = {
    blueprint: /<EM4>\[BP\]<\/EM4>/.test(note),
    rep: (/<EM4>\[([\d,]+\s*[–-]\s*[\d,]+) Rep\]<\/EM4>/.exec(note) || [])[1] || null,
  };
  const title = stripTags(note)
    .replace(/^Contract Accepted:\s*/, '')
    .replace(/\[BP\]/g, '')
    .replace(/\[[\d,]+\s*[–-]\s*[\d,]+ Rep\]/g, '')
    .replace(/[:\s]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { title, ...flags };
}

const NOTE = /Added notification "(.*)" \[\d+\] to queue\. New queue size: \d+, MissionId: \[([0-9a-f-]+)\]/;
const DEDUPE_MS = 60000;

export function createParser() {
  const st = { own: null, handle: null, shard: null, missions: new Map(), seenBp: new Map() };

  // true the first time `key` is seen within DEDUPE_MS (the game repeats notifications)
  function once(key, ts) {
    const t = Date.parse(ts);
    const last = st.seenBp.get(key);
    if (last !== undefined && t - last < DEDUPE_MS) return false;
    st.seenBp.set(key, t);
    return true;
  }

  function feed(raw) {
    const l = parseLine(raw);
    if (!l) return [];
    const { ts, event, text } = l;
    let m;

    if (!event) {
      if ((m = /^FileVersion: (\S+)/.exec(text))) return [{ type: 'session_start', ts, build: m[1] }];
      if (/^\[CSessionManager::OnClientSpawned\] Spawned!/.test(text)) return [{ type: 'spawned', ts }];
      return [];
    }

    switch (event) {
      case 'Legacy login response':
        if ((m = /User Login Success - Handle\[([^\]]+)\]/.exec(text))) {
          st.handle = m[1];
          return [{ type: 'login', ts, handle: m[1] }];
        }
        return [];

      case 'AccountLoginCharacterStatus_Character':
        if ((m = /geid (\d+) - accountId (\d+) - name (\S+) - state (\S+)/.exec(text))) {
          if (m[4] === 'STATE_CURRENT') st.own = m[1];
          return [{ type: 'character', ts, geid: m[1], name: m[3], current: m[4] === 'STATE_CURRENT' }];
        }
        return [];

      // Since 4.10.3: your own death is logged as an actor state change, e.g. when your ship is destroyed with you in it
      // (seen 16-19 Nov 2026: F8C, Galaxy and Marauder losses). Often no "Incapacitated" notice comes with it. Counted once:
      // an incapacitation within a minute either side is the same death. Other players' deaths are ignored.
      case '[ActorState] Dead': {
        if (!(m = /Actor '[^']*' \[(\d+)\]/.exec(text)) || !st.own || m[1] !== st.own) return [];
        const t = Date.parse(ts);
        if (st.downAt !== undefined && Math.abs(t - st.downAt) <= 60000) return [];
        if (st.deadAt !== undefined && t - st.deadAt <= 60000) return [];
        st.deadAt = t;
        return [{ type: 'incapacitated', ts, dead: true }];
      }

      case 'SHUDEvent_OnNotification': {
        const n = NOTE.exec(text);
        if (!n) return [];
        const note = n[1];
        if ((m = /^Received Blueprint:\s*(.*?):?\s*$/.exec(note))) {
          const name = m[1].trim();
          const t = Date.parse(ts);
          const last = st.seenBp.get(name);
          if (last !== undefined && t - last < DEDUPE_MS) return [];
          st.seenBp.set(name, t);
          return [{ type: 'blueprint', ts, name }];
        }
        // A real incapacitation is the "Emergency Services" notice followed within seconds by
        // "Incapacitated:". The second notice alone also appears with no incapacitation
        // (seen once at 11:40:57 on 2026-11-16, player confirmed they were not down).
        if (note.startsWith('Standby, Local Emergency Services')) {
          st.emergencyAt = Date.parse(ts);
          return [];
        }
        if (note.startsWith('Incapacitated:')) {
          const t = Date.parse(ts);
          if (st.emergencyAt === undefined || t - st.emergencyAt > 10000) return [];
          st.emergencyAt = undefined;
          // The same death is sometimes also logged as an actor death a moment before (see '[ActorState] Dead').
          if (st.deadAt !== undefined && Math.abs(t - st.deadAt) <= 60000) return [];
          st.downAt = t;
          return [{ type: 'incapacitated', ts }];
        }
        // Money the game pays you directly, e.g. "Awarded 500 aUEC: " (seen 2026-11 logs). Contract payouts are not logged.
        if ((m = /^Awarded ([\d,]+) aUEC/.exec(note))) {
          const auec = Number(m[1].replace(/,/g, ''));
          return Number.isInteger(auec) && auec > 0 ? [{ type: 'awarded', ts, auec }] : [];
        }
        if ((m = /^Entered (.+) Jurisdiction:/.exec(note))) {
          return once('\u0000jur' + m[1], ts) ? [{ type: 'jurisdiction', ts, name: m[1] }] : [];
        }
        if (note.startsWith('Entering Armistice Zone')) {
          return once('\u0000armistice', ts) ? [{ type: 'armistice_enter', ts }] : [];
        }
        if (note.startsWith('Contract Accepted:')) {
          const c = parseContractTitle(note);
          st.missions.set(n[2], c.title);
          return [{ type: 'contract_accepted', ts, missionId: n[2], ...c }];
        }
        return [];
      }

      case 'EndMission':
        if ((m = /MissionId\[([0-9a-f-]+)\] .*CompletionType\[(\w+)\]/.exec(text))) {
          return [{ type: 'mission_end', ts, missionId: m[1], title: st.missions.get(m[1]) || null, completion: m[2] }];
        }
        return [];

      case 'Vehicle Destroyed':
        if ((m = /Vehicle '([^']+)' \[(\d+)\] class '([^']+)' \(owner player \[(\d+)\], driver \[(\d+)\]\) destroyed: reason \[(\w+)\].*killer '([^']*)' \[(\d+)\]/.exec(text))) {
          return [{
            type: 'vehicle_destroyed', ts, vehicleId: m[2], ship: m[3], ownerId: m[4],
            reason: m[6], killer: m[7], killerId: m[8],
            ownShip: st.own !== null && m[4] === st.own,
            ownKill: st.own !== null && m[8] === st.own,
          }];
        }
        return [];

      case 'Calculate Route':
        if ((m = /Projected Start Location is (.+?) for route to destination (\S+)/.exec(text))) {
          return [{ type: 'route', ts, from: m[1], to: m[2] }];
        }
        return [];

      case 'Player Selected Quantum Target - Local':
        if ((m = /selected point (\S+) as their destination/.exec(text))) {
          return [{ type: 'quantum_target', ts, code: m[1] }];
        }
        return [];

      case 'Update Inventory Location':
        if ((m = /Landing \[(\d+)\] -> \[(\d+)\]\. Location \[(\d+)\] -> \[(\d+)\]/.exec(text))) {
          return [{ type: 'location_change', ts, landing: { from: m[1], to: m[2] }, location: { from: m[3], to: m[4] } }];
        }
        return [];

      case 'CEntityComponentShipListProvider::SetVehicleSpawningInformations':
        if ((m = /VehicleEntityId: \[(\d+)\]/.exec(text))) return [{ type: 'ship_pull', ts, vehicleId: m[1] }];
        return [];

      case 'CEntityComponentShipListProvider::SetVehicleSpawnedInformations':
        if ((m = /VehicleEntityId: \[(\d+)\]/.exec(text))) return [{ type: 'ship_spawned', ts, vehicleId: m[1] }];
        return [];

      case 'LandingArea_UnregisterFromExternalSystems_StowingVehicle':
        if ((m = /\] (\w+) \[\d+\] - Attempting to stow current vehicle \[(\d+)\]/.exec(text))) {
          return [{ type: 'ship_stowed', ts, area: m[1], vehicleId: m[2] }];
        }
        return [];

      case 'AttachmentReceived':
        if ((m = /Attachment\[([^,\]]+), [^,\]]+, (\d+)\] Status\[(\w+)\] Port\[(\w+)\]/.exec(text))) {
          return [{ type: 'gear', ts, item: m[1], itemId: m[2], port: m[4], status: m[3] }];
        }
        return [];

      // Since 4.10.3: the server shard you joined. Only the shard id is kept, never the address or port.
      case 'Join PU':
        if ((m = /\bshard\[([A-Za-z0-9_-]{3,64})\]/.exec(text))) { st.shard = m[1]; return [{ type: 'shard', ts, shard: m[1], join: true }]; }
        return [];

      case 'Update Shard Id':
        if ((m = /New Shard Id: ([A-Za-z0-9_-]{3,64})/.exec(text)) && m[1] !== st.shard) { st.shard = m[1]; return [{ type: 'shard', ts, shard: m[1], join: false }]; }
        return [];

      case 'SystemQuit':
        return [{ type: 'session_end', ts, reason: (/reason=([^,]+)/.exec(text) || [])[1] || '' }];

      default:
        return [];
    }
  }

  return { feed, state: st };
}

export function parseLog(text) {
  const p = createParser();
  const out = [];
  for (const line of text.split('\n')) for (const e of p.feed(line)) out.push(e);
  return out;
}
