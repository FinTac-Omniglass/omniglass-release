import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coverage, titlePay, brokerPay, shapeBroker, requiredRank } from '../tools/extract/missions.js';
import { parseBlueprints } from '../src/blueprints/model.js';
import { blueprintMarks } from '../src/fieldnotes/blueprintMarks.js';
test('reputation per title: one amount, several amounts joined with a slash, penalties and zero ignored', () => {
  const c = coverage([{ tk: 'T1', dk: 'D', bp: false, pay: [100] }, { tk: 'T2', dk: 'D', bp: false, pay: [300] }, { tk: 'T2', dk: 'D', bp: true, pay: [50] }, { tk: 'T3', dk: 'D', bp: false, pay: [-500] }, { tk: 'T4', dk: 'D', bp: false, pay: [0] }]);
  assert.deepEqual(c.r, { T1: '100', T2: '50/300' });
  const many = coverage([25, 50, 300, 50, 1000, 500].map((a) => ({ tk: 'B', dk: 'D', bp: false, pay: [a] })).concat([10, 20, 30].map((a) => ({ tk: 'C', dk: 'D', bp: false, pay: [a] }))));
  assert.deepEqual(many.r, { B: '25-1000', C: '10/20/30' }); // four or more amounts read as a range
});
test('older mission records (MissionBrokerEntry): success reputation is the first result, scopes add up, placeholders are never tagged', () => {
  const ctx = { repAmount: (p) => p, ref: (p) => p || '' };
  const A = (reward, scope) => ({ reward, reputationScope: scope });
  const e = (title, desc, ...results) => ({ title, description: desc, missionResultReputationRewards: results.map((r) => ({ reputationAmounts: r })) });
  assert.deepEqual(brokerPay(e('@T', '@D', [A(1000, 'S'), A(250, 'S'), A(500, 'R')], [], [A(-1000, 'S')]), ctx), [1250, 500]);
  assert.deepEqual(brokerPay(e('@T', '@D', [], [A(300, 'S')]), ctx), []); // only success counts
  assert.deepEqual(brokerPay(e('@T', '@D', [A(-50, 'S')]), ctx), []);
  assert.deepEqual(shapeBroker(e('@Covalex_Title', '@Covalex_Desc', [A(100, 'S')]), ctx), { tk: 'Covalex_Title', dk: 'Covalex_Desc', bp: false, pay: [100] });
  assert.deepEqual(shapeBroker(e('@LOC_PLACEHOLDER', '@LOC_EMPTY', [A(100, 'S')]), ctx), { tk: '', dk: '', bp: false, pay: [100] });
  const c = coverage([shapeBroker(e('@T1', '@D', [A(500, 'S')]), ctx), { tk: 'T1', dk: 'D', bp: true, pay: [100] }]);
  assert.deepEqual(c.r, { T1: '100/500' }); assert.deepEqual(c.d, { D: [2, 1] }); // a broker mission sharing a description marks it mixed
});

test('titles built around the player\'s rank put the reputation on the rank\'s name, exact per rank, and the shared title gets no tag', () => {
  const ini = new Map([['Haul_T', '~mission(ReputationRank) Rank - ~mission(CargoGradeToken) Cargo Haul'], ['Plain_T', 'Plain Haul']]);
  const ctx = { ini, repAmount: (p) => p, ref: (p) => p || '', standingKey: (p) => ({ s1: 'Rank_Rookie', s2: 'Rank_Junior' })[p] || '' };
  const need = (s) => ({ expression: [{ comparison: 'GreaterThanOrEqualTo', standing: s }] });
  const e = (title, s, amount) => ({ title, description: '@D', reputationRequirements: need(s), missionResultReputationRewards: [{ reputationAmounts: [{ reward: amount, reputationScope: 'S' }] }] });
  assert.equal(requiredRank(e('@Haul_T', 's2', 500), ctx), 'Rank_Junior'); assert.equal(requiredRank({}, ctx), '');
  assert.equal(shapeBroker(e('@Haul_T', 's1', 50), ctx).rank, 'Rank_Rookie');
  assert.equal(shapeBroker(e('@Plain_T', 's1', 50), ctx).rank, undefined); // a plain title keeps its own tag
  const rows = [e('@Haul_T', 's1', 50), e('@Haul_T', 's2', 500), e('@Haul_T', 's2', 500), e('@Plain_T', 's2', 300)].map((x) => shapeBroker(x, ctx));
  assert.deepEqual(coverage(rows).r, { Rank_Rookie: '50', Rank_Junior: '500', Plain_T: '300' });
});
test('success reputation: amounts in one scope add up, separate scopes stay separate, scenario points as a fallback', () => {
  const ctx = { repAmount: (p) => p, ref: (p) => p || '' };
  const L = (a, scope) => ({ _t: 'ContractResult_LegacyReputation', contractResultReputationAmounts: { reward: a, reputationScope: scope } });
  const c = (...r) => ({ contractResults: { contractResults: r } });
  assert.deepEqual(titlePay(c(L(300, 'S'), L(60, 'S')), ctx), [360]);
  assert.deepEqual(titlePay(c(L(100, 'A'), L(3200, 'B')), ctx), [100, 3200]);
  assert.deepEqual(titlePay(c(L(-500, 'S')), ctx), []);
  assert.deepEqual(titlePay(c({ _t: 'ContractResult_ScenarioProgress', PointsToAward: 225 }), ctx), [225]);
  assert.deepEqual(titlePay(c(), ctx), []);
});
test('older data files without a title list still parse', () => {
  const d = parseBlueprints(JSON.stringify({ build: 'x', tr: { T1: '100', T2: '50/300', 'bad key': '5', T9: 'x' }, items: [] }));
  assert.deepEqual(d.tr, { T1: '100', T2: '50/300' });
  assert.equal(Object.fromEntries(blueprintMarks({ items: [], titleRep: d.tr })).T2, '{} [50/300 REP]');
});
