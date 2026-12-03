import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIni } from '../tools/extract/locations.js';
import { shapeFaction, shapeScope, buildLadders } from '../tools/extract/factions.js';

const ini = parseIni('f_name=Acme Corp\r\nscope_name=Hauling\r\nr1=Rookie\r\nr2=Master\r\n');
const names = { f2: 'Faction.Faction_Lawful_Rival', f3: 'Faction.Faction_Special_X', rep: 'FactionReputation.FactionReputation_Acme', s1: 'SReputationStandingParams.A', s2: 'SReputationStandingParams.B' };
const standings = { s1: { name: 'Rookie', min: 50, gated: false }, s2: { name: 'Master', min: 237750, gated: true } };
const ctx = { ini, ref: (p) => names[p?.$ref] || '', standing: (p) => standings[p?.$ref] || null, fallbackName: () => 'Fallback Name' };

test('faction: localized name, type, allies, enemies and reputation link', () => {
  const f = shapeFaction({ name: 'Faction.Faction_Lawful_Acme' }, { name: '@f_name', factionType: 'Lawful', alliedFactions: [{ $ref: 'f2' }], enemyFactions: [{ $ref: 'f3' }, { $ref: 'gone' }, null], factionReputationRef: { $ref: 'rep' } }, ctx);
  assert.deepEqual(f, { key: 'Faction_Lawful_Acme', name: 'Acme Corp', type: 'Lawful', allies: ['Faction_Lawful_Rival'], enemies: ['Faction_Special_X'], rep: 'FactionReputation_Acme' });
});
test('faction: an unlocalized name falls back, a bare record survives', () => {
  const f = shapeFaction({ name: 'Faction.Faction_Bare' }, { name: '@LOC_UNINITIALIZED' }, ctx);
  assert.equal(f.name, 'Fallback Name'); assert.deepEqual(f.allies, []); assert.equal(f.rep, '');
});
test('scope: ladder of standings with minimums, unknown standings dropped', () => {
  const s = shapeScope({ name: 'SReputationScopeParams.ReputationScope_Hauling' }, { scopeName: 'Hauling', displayName: '@scope_name', standingMap: { reputationCeiling: 367601, standings: [{ $ref: 's1' }, { $ref: 's2' }, { $ref: 'nope' }] } }, ctx);
  assert.deepEqual(s, { key: 'ReputationScope_Hauling', name: 'Hauling', ceiling: 367601, standings: [{ name: 'Rookie', min: 50, gated: false }, { name: 'Master', min: 237750, gated: true }] });
});

test('ladders: one per faction and scope that contracts gate on, labelled by faction, placeholder scope names replaced', () => {
  const scopes = [
    { key: 'ReputationScope_Standing', name: 'Standing', ceiling: 10, standings: [{ name: 'Jr. Contractor', min: 1, gated: false }] },
    { key: 'ReputationScope_Ship_Combat', name: '<= PLACEHOLDER =>', ceiling: 5, standings: [{ name: 'Applicant', min: 0, gated: false }] },
    { key: 'ReputationScope_Unused', name: 'Unused', ceiling: 1, standings: [] },
  ];
  const rows = [
    { need: [{ scopeKey: 'ReputationScope_Standing', fac: 'FactionReputation_A', facName: 'Acme', rank: 'Jr. Contractor' }] },
    { need: [{ scopeKey: 'ReputationScope_Standing', fac: 'FactionReputation_A', facName: 'Acme', rank: 'Sr. Contractor' }, { scopeKey: 'ReputationScope_Ship_Combat', fac: 'FactionReputation_B', facName: 'Beta', rank: 'Applicant' }] },
    { need: [{ scopeKey: 'Gone', fac: 'X', rank: 'Y' }] }, { need: [] }, {},
  ];
  const l = buildLadders(scopes, rows);
  assert.deepEqual(l.map((x) => [x.faction, x.scope]), [['Acme', 'Standing'], ['Beta', 'Ship Combat']]);
  assert.deepEqual(l[0].used.sort(), ['Jr. Contractor', 'Sr. Contractor']);
  assert.equal(l[0].standings.length, 1);
});

test('ladders: pairs from rewards open a ladder even when no blueprint contract gates on it', () => {
  const scopes = [{ key: 'ReputationScope_Hauling', name: 'Hauling', ceiling: 9, standings: [{ name: 'Rookie', min: 0, gated: false }] }];
  const l = buildLadders(scopes, [], [{ scopeKey: 'ReputationScope_Hauling', fac: 'FactionReputation_Z', facName: 'Zed' }, { scopeKey: 'Nope', fac: 'Q' }]);
  assert.equal(l.length, 1); assert.deepEqual(l[0].used, []); assert.equal(l[0].faction, 'Zed');
});
