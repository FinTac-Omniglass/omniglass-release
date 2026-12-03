// Factions and reputation ladders from the game database. Derived names and numbers only.
import { loc } from './locations.js';

const keyOf = (recordName) => recordName.slice(recordName.indexOf('.') + 1);
const arr = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

export function shapeFaction(rec, d, ctx) {
  return {
    key: keyOf(rec.name), name: loc(ctx.ini, d.name) || ctx.fallbackName(rec), type: d.factionType || '',
    allies: arr(d.alliedFactions).map((p) => ctx.ref(p)).filter(Boolean).map(keyOf),
    enemies: arr(d.enemyFactions).map((p) => ctx.ref(p)).filter(Boolean).map(keyOf),
    rep: ctx.ref(d.factionReputationRef) ? keyOf(ctx.ref(d.factionReputationRef)) : '',
  };
}

export function shapeScope(rec, d, ctx) {
  const sm = d.standingMap || {};
  return {
    key: keyOf(rec.name), name: loc(ctx.ini, d.displayName) || d.scopeName || keyOf(rec.name), ceiling: sm.reputationCeiling ?? null,
    standings: arr(sm.standings).map((p) => ctx.standing(p)).filter(Boolean),
  };
}

export function collect(dc, ini) {
  const records = [...dc.records()];
  const byId = new Map(records.map((r) => [r.id, r]));
  const ref = (p) => (p && p.$ref !== undefined ? byId.get(p.$ref)?.name || '' : '');
  const data = (r) => dc.recordData(r, 2);
  const standing = (p) => { const r = byId.get(p?.$ref); if (!r) return null; const d = data(r); return { name: loc(ini, d.displayName) || d.name || keyOf(r.name), min: d.minReputation ?? null, gated: !!d.gated }; };
  const repName = new Map();
  for (const r of records) if (r.name.startsWith('FactionReputation.')) repName.set(r.name, loc(ini, data(r).displayName));
  const ctx = { ini, ref, standing, fallbackName: (rec) => repName.get(ref(data(rec).factionReputationRef)) || keyOf(rec.name).replace(/^Faction_(Reputation_)?/, '').replace(/_/g, ' ') };
  const factions = [], scopes = [];
  for (const r of records) {
    if (r.name.startsWith('Faction.') && !/TEMPLATE/.test(r.name)) factions.push(shapeFaction(r, data(r), ctx));
    else if (r.name.startsWith('SReputationScopeParams.')) scopes.push(shapeScope(r, data(r), ctx));
  }
  return { factions, scopes };
}

/**
 * One ladder per (faction reputation, scope) pair that contracts actually gate on, with the scope's standings.
 * Scope records have duplicate or placeholder names, so a ladder is labelled by the faction that uses it.
 * @param scopes  output of shapeScope
 * @param rows    mission rows whose `need` entries carry { scopeKey, fac, facName, rank }
 */
export function buildLadders(scopes, rows, pairs = []) {
  const byKey = new Map(scopes.map((s) => [s.key, s]));
  const tidy = (t) => t.replace(/^(MissionProvider)?ReputationScope_?/, '').replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  const pretty = (s) => (/PLACEHOLDER/i.test(s.name) || !s.name ? tidy(s.key) : tidy(s.name));
  const found = new Map();
  const open = (n) => { const sc = byKey.get(n.scopeKey); if (!sc || !n.fac) return null; const id = `${n.fac}|${n.scopeKey}`; if (!found.has(id)) found.set(id, { id, faction: n.facName || n.fac, scope: pretty(sc), ceiling: sc.ceiling, standings: sc.standings, used: new Set() }); return found.get(id); };
  for (const n of pairs) open(n);
  for (const r of rows) for (const n of r.need || []) {
    const l = open(n); if (l) l.used.add(n.rank);
  }
  return [...found.values()].map((l) => ({ ...l, used: [...l.used] })).sort((a, b) => a.faction.localeCompare(b.faction) || a.scope.localeCompare(b.scope));
}
