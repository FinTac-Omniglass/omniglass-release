// Who a contract spawns: hostiles, friendlies and objectives, with counts, for the "Mission details" lines Field Notes adds.
//
// Adapted from Smart Citizen 3.0.0 by Osiris DevWorks, LLC ("Smart Citizen", https://robertsspaceindustries.com/spectrum/community/SC/forum/50172/thread/better-in-game-info-on-missions-blueprints-and-ite), licensed under the Apache License 2.0
// (see third_party/smart-citizen/LICENSE and NOTICE). Taken from its scripts/generate_enhancements_ini.py: the spawn-group keyword table
// (classify_spawn_group), the player-relative wrapper fallback (_WRAPPER_HOSTILE_FALLBACK), skipping turrets and unknown groups, and the
// "Label xN" lines. Changes made here: ported to JavaScript; reads our DataCore records instead of unforged XML; a ship slot or NPC group
// with several weighted options counts its largest option (they are alternatives) instead of adding them all up.
//
// The game does not say whether a spawn group is friend or foe; the group's internal name is the only hint, so this is a best reading.

export const HOSTILE = 'h', FRIENDLY = 'f', OBJECTIVE = 'o', UNKNOWN = 'u';
// [text found in the lower-cased group name, 'ship' | 'npc' | null for both, bucket, label]. Earlier rows win.
export const KEYWORDS = [
  // highly specific compound names
  ['shiptodefend', 'ship', FRIENDLY, 'Ships to Defend'], ['ship to defend', 'ship', FRIENDLY, 'Ships to Defend'],
  ['escortship', 'ship', FRIENDLY, 'Escort Wings'], ['escort ship', 'ship', FRIENDLY, 'Escort Wings'],
  ['salvageable', 'ship', FRIENDLY, 'Salvageable Ships'], ['recipientship', 'ship', FRIENDLY, 'Recipient'], ['recipient', 'ship', FRIENDLY, 'Recipient'],
  ['friendlyship', 'ship', FRIENDLY, 'Friendlies'], ['interdiction', 'ship', HOSTILE, 'Interdiction Ships'],
  ['acepilotship', 'ship', HOSTILE, 'Ace Pilots'], ['acepilot', 'ship', HOSTILE, 'Ace Pilots'], ['ace pilot', 'ship', HOSTILE, 'Ace Pilots'],
  ['heist', 'ship', HOSTILE, 'Heist Target'], ['security ships', 'ship', HOSTILE, 'Security Forces'], ['security_ships', 'ship', HOSTILE, 'Security Forces'],
  ['initialenemies', 'ship', HOSTILE, 'Hostile Wave'],
  // hostile factions and creatures
  ['pirate', null, HOSTILE, 'Pirates'], ['bandit', null, HOSTILE, 'Bandits'], ['xeno', 'ship', HOSTILE, 'Xeno Threat'], ['vulture', 'ship', HOSTILE, 'Xeno Threat'],
  ['ninetails', null, HOSTILE, 'Nine Tails'], ['nine tails', null, HOSTILE, 'Nine Tails'], ['nine_tails', null, HOSTILE, 'Nine Tails'],
  ['mauler', 'ship', HOSTILE, 'Maulers'], ['polaris', 'ship', HOSTILE, 'Polaris'], ['prospector', 'ship', HOSTILE, 'Prospectors'], ['kopion', null, HOSTILE, 'Kopions'],
  ['private security', 'npc', HOSTILE, 'Private Security'], ['privatesecurity', 'npc', HOSTILE, 'Private Security'], ['privsec', 'npc', HOSTILE, 'Private Security'],
  // civilians and hostages
  ['civilian', null, FRIENDLY, 'Civilians'], ['civillian', null, FRIENDLY, 'Civilians'], ['civs', 'npc', FRIENDLY, 'Civilians'], ['civ', 'npc', FRIENDLY, 'Civilians'],
  ['hostage', 'npc', FRIENDLY, 'Hostages'],
  // objects to deal with
  ['probe ', 'ship', OBJECTIVE, 'Probe'], ['probe1', 'ship', OBJECTIVE, 'Probe'], ['probe2', 'ship', OBJECTIVE, 'Probe'], ['probe3', 'ship', OBJECTIVE, 'Probe'],
  // "allies" of the target in an ambush are hostile to the player
  ['allies', 'ship', HOSTILE, 'Hostile Allies'], ['ally', 'ship', HOSTILE, 'Hostile Allies'],
  // NPC roles
  ['boss', 'npc', HOSTILE, 'Boss'], ['backup', 'npc', HOSTILE, 'Backup'], ['juggernaut', null, HOSTILE, 'Juggernauts'], ['sniper', 'npc', HOSTILE, 'Snipers'],
  ['cqc', 'npc', HOSTILE, 'CQC'], ['soldier', 'npc', HOSTILE, 'Soldiers'], ['techie', 'npc', HOSTILE, 'Technicians'], ['techi', 'npc', HOSTILE, 'Technicians'],
  ['tech', 'npc', HOSTILE, 'Technicians'], ['captain', 'npc', HOSTILE, 'Captain'], ['sentry', 'npc', HOSTILE, 'Sentries'], ['guard', 'npc', HOSTILE, 'Guards'],
  ['grunt', 'npc', HOSTILE, 'Grunts'], ['attacker', 'npc', HOSTILE, 'Attackers'],
  // generic hostile words
  ['target', null, HOSTILE, 'Targets'], ['reinforcement', null, HOSTILE, 'Reinforcements'], ['reinforcments', null, HOSTILE, 'Reinforcements'],
  ['enemy', null, HOSTILE, 'Hostiles'], ['enemies', null, HOSTILE, 'Hostiles'], ['hostile', null, HOSTILE, 'Hostiles'], ['defender', null, HOSTILE, 'Defenders'],
  // waves and tiers roll up
  ['wave', 'ship', HOSTILE, 'Hostile Wave'],
  ['level ', 'npc', HOSTILE, 'Hostiles'], ['lightspawn', 'npc', HOSTILE, 'Hostiles'], ['mediumspawn', 'npc', HOSTILE, 'Hostiles'], ['heavyspawn', 'npc', HOSTILE, 'Hostiles'],
  ['basic', 'npc', HOSTILE, 'Hostiles'], ['easy', 'npc', HOSTILE, 'Hostiles'], ['medium', 'npc', HOSTILE, 'Hostiles'], ['hard', 'npc', HOSTILE, 'Hostiles'],
  ['exterior', 'npc', HOSTILE, 'Hostiles'], ['defence', 'npc', HOSTILE, 'Hostiles'], ['building', 'npc', HOSTILE, 'Hostiles'], ['spawncloset', 'npc', HOSTILE, 'Hostiles'],
  // generic friendly words (lowest priority)
  ['escort', null, FRIENDLY, 'Escorts'], ['friendly', null, FRIENDLY, 'Friendlies'], ['protect', null, FRIENDLY, 'Protected'],
];
// Property names that always mean "hostile to the player", used only when the group's own name says nothing.
export const WRAPPER_HOSTILE = [['hostileshipspawn', 'Hostiles'], ['hostilespawn', 'Hostiles'], ['targetspawn', 'Targets'], ['eliminate', 'Hostiles'], ['boss', 'Boss']];

/** [bucket, label] for a spawn group's name; `wrapper` is the mission property that holds it (a fallback when the name says nothing). */
export function classify(name, kind, wrapper = '') {
  const n = String(name || '').toLowerCase();
  for (const [text, k, bucket, label] of KEYWORDS) if ((k === null || k === kind) && n.includes(text)) return [bucket, label];
  const w = String(wrapper || '').toLowerCase();
  for (const [text, label] of WRAPPER_HOSTILE) if (w.includes(text)) return [HOSTILE, label];
  return [UNKNOWN, 'Unknown'];
}

const arr = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const num = (v) => (Number.isFinite(v) ? v : 0);

/** How many of a ship group fly: each ship slot counts its largest option (options are weighted alternatives). */
export function shipCount(group) { return arr(group?.ships).reduce((t, s) => t + Math.max(0, ...arr(s.options).map((o) => num(o.concurrentAmount))), 0); }
/** How many of an NPC group come: the spawn limit, else the at-once limit, of its largest option; else an "x 3" in the group's name. */
export function npcCount(group) {
  let best = 0;
  for (const o of arr(group?.options)) {
    const a = o.autoSpawnSettings || {}; const v = num(a.maxSpawns) > 0 ? a.maxSpawns : num(a.maxConcurrentSpawns) > 0 ? a.maxConcurrentSpawns : 0;
    best = Math.max(best, v);
  }
  if (best > 0) return best;
  const m = /x\s*(\d+)/i.exec(String(group?.Name || ''));
  return m ? Number(m[1]) : 0;
}

/** One contract's roster from its mission property overrides: { h: { label: n }, f: {...}, o: {...} } (unknown and turrets left out). */
export function rosterOf(props) {
  const out = { [HOSTILE]: {}, [FRIENDLY]: {}, [OBJECTIVE]: {} };
  const add = (b, label, n) => { if (n > 0 && out[b]) out[b][label] = (out[b][label] || 0) + n; };
  for (const p of arr(props)) {
    const t = p.value?._t, wrapper = p.missionVariableName || '';
    if (t === 'MissionPropertyValue_ShipSpawnDescriptions') for (const g of arr(p.value.spawnDescriptions)) {
      if (/turret/i.test(g.Name || '')) continue; // turrets are not a crew you fight
      const [b, label] = classify(g.Name, 'ship', wrapper); add(b, label, shipCount(g));
    } else if (t === 'MissionPropertyValue_NPCSpawnDescriptions') for (const g of arr(p.value.spawnDescriptions)) {
      const [b, label] = classify(g.Name, 'npc', wrapper); add(b, label, npcCount(g));
    }
  }
  return out;
}

/** Merge rosters of contracts that share one description: the largest count per label (the hardest variant). */
export function mergeMax(into, src) {
  for (const b of [HOSTILE, FRIENDLY, OBJECTIVE]) for (const [label, n] of Object.entries(src?.[b] || {})) { into[b] ||= {}; if (n > (into[b][label] || 0)) into[b][label] = n; }
  return into;
}
export const isEmpty = (r) => ![HOSTILE, FRIENDLY, OBJECTIVE].some((b) => Object.keys(r?.[b] || {}).length);
