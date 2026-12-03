// History: rebuild events from the player's archived logs (logbackups) so earlier sessions show up on the website too.
// Pure: the app asks Rust for the event lines of each archived log (scan_backups with full: true) and passes them here.
export const historyKey = (channel) => `og.history.${String(channel).toUpperCase()}`;
export const parseDoneList = (text) => { try { const a = JSON.parse(text); return Array.isArray(a) ? a.filter((x) => typeof x === 'string').slice(-400) : []; } catch { return []; } };
// Kinds worth keeping from old sessions (the rest, like spawns and jurisdictions, are only useful live).
const KEEP = new Set(['blueprint', 'contract_accepted', 'mission_end', 'vehicle_destroyed', 'incapacitated', 'awarded', 'shard']);

/** Events from archived log files, oldest first. One parser per file, so each session learns its own player id. */
export function eventsFromFiles(files, createParser) {
  const out = [];
  for (const f of files || []) {
    const p = createParser();
    for (const line of f.lines || []) for (const ev of p.feed(line)) if (KEEP.has(ev.type)) out.push(ev);
  }
  return out.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
}

/** One line for the window: what the history held. */
export function historyLine(channel, files, events, summarize) {
  const s = summarize(events);
  if (!files.length) return `${channel}: no older logs that were not read before.`;
  return `${channel}: read ${files.length} older log${files.length === 1 ? '' : 's'} · ${events.length} events · ${s.blueprints} blueprints · ${s.contracts} contracts · ${s.missionsDone} missions done · ${s.enemyKills} PvE and ${s.playerKills} PvP kills · ${s.shipsLost} ships lost · ${s.deaths} deaths.`;
}
