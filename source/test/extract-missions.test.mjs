import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIni } from '../tools/extract/locations.js';
import { shapeContracts, cleanTitle, shapePairs, contractFlags } from '../tools/extract/missions.js';
import { siteBlueprints } from '../tools/extract/blueprints.js';

const ini = parseIni('t_haul=Haul the Crates\r\nc_acme=Acme Couriers\r\n');
const names = { tpl: 'ContractTemplate.Hauling', pool: 'BlueprintPoolRecord.BP_MISSIONREWARD_Acme_Haul', loc: 'MissionLocality.Pyro', s: 'SReputationScopeParams.ReputationScope_Hauling', fr: 'FactionReputation.FactionReputation_Acme' };
const ctx = { ini, ref: (p) => names[p?.$ref] || '', standing: (p) => (p?.$ref === 'st' ? 'Senior' : ''), scopeName: () => 'Hauling', facName: () => 'Acme Corp' };
const gen = { name: 'ContractGenerator.Acme_Haul', generators: [{
  debugName: 'Acme_Haul', contractParams: { stringParamOverrides: [{ param: 'Contractor', value: '@c_acme' }] },
  defaultAvailability: { prerequisites: [{ minCrimeStat: 0 }, { localityAvailable: { $ref: 'loc' } }, { _t: 'ContractPrerequisite_Reputation', scope: { $ref: 's' }, factionReputation: { $ref: 'fr' }, minStanding: { $ref: 'st' } }, { _t: 'ContractPrerequisite_Reputation', exclude: true, minStanding: { $ref: 'st' } }, null] },
  contracts: [
    { debugName: 'Acme_Haul_Pyro_Easy', template: { $ref: 'tpl' }, paramOverrides: { stringParamOverrides: [{ param: 'Title', value: '@t_haul' }] },
      contractResults: { timeToComplete: 20, contractResults: [{ missionResults: [true] }, { chance: 0.5, blueprintPool: { $ref: 'pool' } }] } },
    { debugName: 'Acme_Haul_NoReward', template: { $ref: 'tpl' }, contractResults: { contractResults: [{ missionResults: [true] }] } },
    null,
  ] }] };

test('contracts: only ones that can reward a blueprint, with title, contractor, place and odds', () => {
  const rows = shapeContracts(gen, ctx);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], { gen: 'Acme_Haul', contract: 'Acme_Haul_Pyro_Easy', titleKey: 't_haul', descKey: '', title: 'Haul the Crates', contractor: 'Acme Couriers', template: 'Hauling', where: ['Pyro'], need: [{ scope: 'Hauling', scopeKey: 'ReputationScope_Hauling', fac: 'FactionReputation_Acme', facName: 'Acme Corp', rank: 'Senior' }], minutes: 20, pool: 'BP_MISSIONREWARD_Acme_Haul', chance: 0.5, illegal: false, chain: false, once: false });
});

test('contracts: a missing title falls back to the contract name, and junk input is survived', () => {
  const g = JSON.parse(JSON.stringify(gen)); delete g.generators[0].contracts[0].paramOverrides; g.generators[0].contractParams = {};
  const r = shapeContracts(g, ctx)[0];
  assert.equal(r.title, 'Acme Haul Pyro Easy'); assert.equal(r.contractor, 'Acme Haul');
  assert.deepEqual(shapeContracts({ name: 'ContractGenerator.X' }, ctx), []);
});

test('blueprint missions group by contractor, multiply the pool share by the contract chance, and keep unmapped pools', () => {
  const rows = shapeContracts(gen, ctx);
  const all = [{ id: 'g1', key: 'BP_A', name: 'Alpha', cls: 'a', type: 't', sub: '', grade: 1, sec: 1, slots: [], pools: [{ pool: 'BP_MISSIONREWARD_Acme_Haul', w: 1, of: 2 }, { pool: 'BP_REWARD_loose', w: 1, of: 1 }] }];
  const d = siteBlueprints(all, '4.10.2', rows).detail.g1.missions;
  assert.deepEqual(d.map((g) => g.label), ['Reward pool', 'Acme Couriers']);
  assert.equal(d[1].chance, 0.25); assert.deepEqual(d[1].list, [{ title: 'Haul the Crates (needs Senior)', scope: 'Pyro', count: 1 }]);
  assert.equal(siteBlueprints(all, '', rows).list[0].miss, 2);
});

test('titles: run-time name placeholders become readable words', () => {
  assert.equal(cleanTitle('Wanted: ~mission(TargetName)'), 'Wanted: the target');
  assert.equal(cleanTitle('Deliver to ~mission(DropOffLocation)  now'), 'Deliver to [drop off location] now');
  assert.equal(cleanTitle(''), '');
});

test('pairs: found in requirements and in reward results, anywhere in a contract, excluded ones skipped', () => {
  const refs = { f1: 'FactionReputation.FactionReputation_A', f2: 'FactionReputation.FactionReputation_B', s1: 'SReputationScopeParams.ReputationScope_X', s2: 'SReputationScopeParams.ReputationScope_Y' };
  const ctx = { ref: (p) => refs[p?.$ref] || '', facName: () => 'Name' };
  const node = { contracts: [
    { additionalPrerequisites: [{ _t: 'ContractPrerequisite_Reputation', factionReputation: { $ref: 'f1' }, scope: { $ref: 's1' } }, { _t: 'ContractPrerequisite_Reputation', exclude: true, factionReputation: { $ref: 'f2' }, scope: { $ref: 's2' } }] },
    { contractResults: { contractResults: [{ _t: 'ContractResult_LegacyReputation', contractResultReputationAmounts: { factionReputation: { $ref: 'f2' }, reputationScope: { $ref: 's2' } } }, { _t: 'ContractResult_CalculatedReputation', factionReputation: { $ref: 'f1' }, reputationScope: { $ref: 's1' } }, null] } },
  ] };
  const out = [...shapePairs(node, ctx).values()];
  assert.deepEqual(out.map((x) => x.fac + '|' + x.scopeKey).sort(), ['FactionReputation_A|ReputationScope_X', 'FactionReputation_B|ReputationScope_Y']);
});

test('tags: illegal and once-only from the flags (contract beats generator), chain from a completed-contract requirement', () => {
  const h = { contractParams: { boolParamOverrides: [{ param: 'Illegal', value: true }, { param: 'OnceOnly', value: true }] }, defaultAvailability: { onceOnly: false, prerequisites: [] } };
  assert.deepEqual(contractFlags(h, {}), { illegal: true, chain: false, once: true });
  assert.deepEqual(contractFlags(h, { paramOverrides: { boolParamOverrides: [{ param: 'Illegal', value: false }, { param: 'OnceOnly', value: false }] } }), { illegal: false, chain: false, once: false });
  assert.equal(contractFlags({ defaultAvailability: { onceOnly: true } }, {}).once, true);
  assert.equal(contractFlags({ defaultAvailability: { prerequisites: [{ _t: 'ContractPrerequisite_CompletedContractTags' }] } }, {}).chain, true);
  assert.equal(contractFlags({}, { additionalPrerequisites: [{ _t: 'ContractPrerequisite_CompletedContractTags' }, null] }).chain, true);
  assert.deepEqual(contractFlags({}, {}), { illegal: false, chain: false, once: false });
});
test('tags: shapeContracts carries them on each row', () => {
  const g = JSON.parse(JSON.stringify(gen)); g.generators[0].contractParams.boolParamOverrides = [{ param: 'Illegal', value: true }];
  assert.equal(shapeContracts(g, ctx)[0].illegal, true);
});
