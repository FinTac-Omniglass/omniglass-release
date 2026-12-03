import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { needsOf, score, rankLasers, rankModules, shipsBySize, tipsFor, fxText, fxTone } from '../src/mining/advice.js';

const gear = { lasers: [
  { key: 'A1', name: 'Arbor', size: 1, slots: 2, fx: { instability: -35, window: 40, resistance: 25 } },
  { key: 'H1', name: 'Helix', size: 1, slots: 3, fx: { window: -40, resistance: -30 } },
  { key: 'K1', name: 'Klein', size: 1, slots: 1, fx: { instability: 35, resistance: -45 } },
  { key: 'A2', name: 'Arbor II', size: 2, slots: 3, fx: { instability: -35, window: 40, resistance: 25 } }],
modules: [
  { key: 'm1', name: 'Rime', kind: 'active', charges: 10, vehicle: false, fx: { resistance: -24.8, shatter: -10 } },
  { key: 'm2', name: 'Focus', kind: 'passive', charges: 0, vehicle: false, fx: { window: 30 } },
  { key: 'm3', name: 'Focus III', kind: 'passive', charges: 0, vehicle: false, fx: { window: 40 } },
  { key: 'm4', name: 'Brandt', kind: 'active', charges: 5, vehicle: false, fx: { resistance: 15.5, shatter: -30 } },
  { key: 'm5', name: 'ROC Module', kind: 'active', charges: 0, vehicle: true, fx: { rate: 20 } }],
ships: [
  { key: 'P', name: 'MISC Prospector', size: 1, lasers: [{ size: 1, key: 'A1', count: 1 }] },
  { key: 'P2', name: 'MISC Prospector Alliance', size: 1, lasers: [{ size: 1, key: 'H1', count: 1 }] },
  { key: 'M', name: 'Argo MOLE', size: 2, lasers: [{ size: 2, key: 'A2', count: 3 }] }] };
const quant = { name: 'Quantainium', resistance: 0.95, instability: 1000, window: { thin: 2.3 }, explosion: 260 };
const copper = { name: 'Copper', resistance: -0.7, instability: 50, window: { thin: -0.9 }, explosion: -20 };

test('needs: volatile, hard, narrow and blast flags come from the ore numbers', () => {
  assert.deepEqual([needsOf(quant).volatile, needsOf(quant).hard, needsOf(quant).narrow, needsOf(quant).blast], [true, true, true, true]);
  assert.deepEqual([needsOf(copper).volatile, needsOf(copper).easy, needsOf(copper).narrow], [false, true, false]);
});
test('lasers: the ore decides the order, and sizes stay apart', () => {
  const q = rankLasers(gear, quant, 3);
  assert.equal(q[1][0].name, 'Arbor'); assert.equal(q[2].length, 1);
  assert.ok(q[1][0].why.includes('instability'));
  assert.ok(score(gear.lasers[2].fx, needsOf(quant)) < score(gear.lasers[0].fx, needsOf(quant))); // Klein raises instability
});
test('modules: one per family, vehicle mods left out, helpful ones only', () => {
  const m = rankModules(gear, quant);
  assert.deepEqual(m.passive.map((x) => x.name), ['Focus III']); assert.deepEqual(m.active.map((x) => x.name), ['Rime']);
  assert.ok(![...m.passive, ...m.active].some((x) => x.vehicle || x.name === 'Brandt'));
});
test('ships: grouped by laser size with variants folded into the base ship', () => {
  const s = shipsBySize(gear);
  assert.deepEqual(s[1].map((x) => x.name), ['MISC Prospector']); assert.deepEqual(s[2], [{ name: 'Argo MOLE', count: 3 }]);
});
test('tips: volatile and hard ores say so; easy ores do not; empty gear still works', () => {
  const t = tipsFor(quant, gear, [{ deposit: 'Asteroid (P-Type)', max: 50 }]);
  assert.ok(t.some((x) => /Volatile/.test(x)) && t.some((x) => /Hard to crack/.test(x)) && t.some((x) => /Asteroid \(P-Type\)/.test(x)));
  assert.ok(tipsFor(copper, gear).some((x) => /Easy to crack/.test(x)));
  assert.ok(Array.isArray(tipsFor(quant, null)));
});
test('effect text and tone', () => {
  assert.equal(fxText({ resistance: -30, window: 60 }), '−30% resistance · +60% charge window'); assert.equal(fxText({}), 'No stat changes');
  assert.equal(fxTone('resistance', -30), 'good'); assert.equal(fxTone('instability', 10), 'bad'); assert.equal(fxTone('rate', 20), '');
});
const real = '/home/claude/build/gear.json';
test('real LIVE gear: Quantainium gets an S1 and S2 laser and a ship list', { skip: !existsSync(real) }, () => {
  const g = JSON.parse(readFileSync(real, 'utf8'));
  const r = rankLasers(g, { resistance: 0.95, instability: 1000, window: { thin: 2.3 }, explosion: 260 });
  assert.ok(r[1].length && r[2].length); assert.ok(Object.keys(shipsBySize(g)).length >= 3);
});
test('ships: variants fold in whatever the letter case', () => {
  const g = { ships: [{ name: 'Argo MOLE', lasers: [{ size: 2, key: 'a', count: 3 }] }, { name: 'ARGO MOLE Alliance', lasers: [{ size: 2, key: 'b', count: 3 }] }] };
  assert.deepEqual(shipsBySize(g)[2].map((x) => x.name), ['Argo MOLE']);
});
