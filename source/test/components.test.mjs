import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shapeComponent } from '../tools/extract/components.js';
import { componentStats, parseComponents } from '../src/fieldnotes/componentStats.js';
import { SECTIONS, enabledSources, buildAdditions } from '../src/fieldnotes/model.js';
const js = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
const run = readFileSync(new URL('../tools/extract/run.mjs', import.meta.url), 'utf8');

const base = { nameKey: 'item_NameX', descKey: 'item_DescX', size: 2, grade: 2 };
test('extractor: each component kind keeps its own figures and drops what it cannot say', () => {
  const s = shapeComponent({ ...base, type: 'Shield', shield: { hp: 10560, regen: 2112, delay: 5.75, downed: 11.5 }, uses: { Power: 4 } });
  assert.deepEqual(s, { t: 'shield', key: 'item_NameX', desc: 'item_DescX', size: 2, grade: 2, hp: 10560, regen: 2112, delay: 5.75, downed: 11.5, power: 4 });
  assert.deepEqual(shapeComponent({ ...base, type: 'Cooler', makes: { Coolant: 34 }, uses: { Power: 3 } }), { t: 'cooler', key: 'item_NameX', desc: 'item_DescX', size: 2, grade: 2, cooling: 34, power: 3 });
  assert.equal(shapeComponent({ ...base, type: 'PowerPlant', makes: { Power: 28 } }).out, 28);
  const q = shapeComponent({ ...base, type: 'QuantumDrive', qd: { speed: 161410896, spool: 4.400000095367432, cooldown: 11.899999618530273 } });
  assert.equal(q.speed, 161410896); assert.equal(q.spool, 4.4); assert.equal(q.cooldown, 11.9);
  assert.equal(shapeComponent({ ...base, type: 'Shield', shield: { hp: 0 } }), null);
  assert.equal(shapeComponent({ ...base, type: 'Cooler', makes: {} }), null);
  assert.equal(shapeComponent({ ...base, nameKey: 'LOC_PLACEHOLDER', type: 'PowerPlant', makes: { Power: 5 } }), null);
  assert.equal(shapeComponent({ ...base, descKey: '', type: 'PowerPlant', makes: { Power: 5 } }), null);
  assert.equal(shapeComponent({ ...base, type: 'Radar', makes: { Power: 5 } }), null);
});
test('component stats: one line on the description; junk in the data file is dropped', () => {
  const c = parseComponents(JSON.stringify({ build: '4.10.3', components: [
    { t: 'shield', desc: 'item_Desc_S', hp: 10560, regen: 2112, delay: 5.75, downed: 11.5, power: 4 },
    { t: 'cooler', desc: 'item_Desc_C', cooling: 34, power: 3 },
    { t: 'power', desc: 'item_Desc_P', out: 28 },
    { t: 'qdrive', desc: 'item_Desc_Q', speed: 161410896, spool: 4.4, cooldown: 11.9 },
    { t: 'qdrive', desc: 'bad key', speed: 5 }, { t: 'weapon', desc: 'item_Desc_W', hp: 5 }, { t: 'shield', desc: 'item_Desc_Z', hp: 0 }, { t: 'power', desc: 'item_Desc_Y', out: -3 }, null,
  ] }));
  assert.equal(c.items.length, 4); assert.equal(c.build, '4.10.3');
  const r = Object.fromEntries(componentStats({ components: c }));
  const head = '{}\\n\\n--- Field Notes ---\\n';
  assert.equal(r.item_Desc_S, head + 'Max HP: 10,560 | Regen: 2,112 HP/s\\nRegen delay: 5.75 s | Downed delay: 11.5 s\\nPower draw: 4');
  assert.equal(r.item_Desc_C, head + 'Cooling: 34 | Power draw: 3');
  assert.equal(r.item_Desc_P, head + 'Power output: 28');
  assert.equal(r.item_Desc_Q, head + 'Speed: 161.4 Mm/s | Spool: 4.4 s | Cooldown: 11.9 s');
  assert.deepEqual(parseComponents('not json'), { build: '', items: [] }); assert.deepEqual(parseComponents('{"items":[]}').items, []); assert.deepEqual(componentStats({}), []);
});
test('component stats are their own switch, built into the additions, and travel in the weapons file (no new store file)', () => {
  assert.ok(SECTIONS.componentStats); assert.equal(enabledSources({ componentStats: false }).includes(SECTIONS.componentStats), false);
  const adds = buildAdditions({ components: parseComponents(JSON.stringify({ components: [{ t: 'power', desc: 'item_Desc_P', out: 28 }] })) }, enabledSources({}));
  assert.equal(adds.length, 1); assert.equal(adds[0][0], 'item_Desc_P');
  assert.match(html, /id="fnComp" type="checkbox" checked> Ship component stats/);
  assert.match(js, /componentStats: 'fnComp'/); assert.match(js, /parseComponents\(/); assert.match(js, /components,/);
  assert.match(run, /items, components, names, illegal \}\)/);
});
