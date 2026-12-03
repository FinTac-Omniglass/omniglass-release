import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIni, loc, buildLocations, slugOf } from '../tools/extract/locations.js';

const ini = parseIni('﻿a_name=Alpha Station\r\nb_name,P=Beta Moon\r\nsys=Stanton\r\nc_name=Gamma City\r\n');
const ref = (id) => ({ $ref: id, i: 0 });
const obj = (id, name, data) => ({ id, name: `StarMapObject.${name}`, data: { amenities: [], hideInStarmap: false, respawnLocationType: 'None', ...data } });
const raw = {
  objects: [
    obj('s', 'Sys', { name: '@sys', type: ref('t-sys') }),
    obj('m', 'Moon1', { name: '@b_name', type: ref('t-moon'), parent: ref('s'), jurisdiction: ref('j1') }),
    obj('c', 'Moon1_City', { name: '@c_name', type: ref('t-lz'), parent: ref('m'), amenities: [ref('a1'), ref('a2'), ref('a1')], respawnLocationType: 'Other' }),
    obj('x', 'Unnamed_TEMPLATE', { name: '@missing_key', type: ref('t-lz') }),
  ],
  types: new Map([['t-sys', { name: 'SolarSystem' }], ['t-moon', { name: 'Moon' }], ['t-lz', { name: 'LandingZone' }]]),
  amenities: new Map([['a1', { name: 'Garage' }], ['a2', { name: 'Hangar XL' }]]),
  factions: new Map(), jurisdictions: new Map([['j1', 'Hurston']]),
};

test('ini: parses BOM, CRLF and ,P suffixes; loc() resolves @keys and hides unset ones', () => {
  assert.equal(ini.get('a_name'), 'Alpha Station');
  assert.equal(ini.get('b_name'), 'Beta Moon');
  assert.equal(loc(ini, '@a_name'), 'Alpha Station');
  assert.equal(loc(ini, '@LOC_UNINITIALIZED'), '');
  assert.equal(loc(ini, '@nope'), '');
  assert.equal(loc(ini, 'plain'), 'plain');
  assert.equal(loc(ini, ''), '');
});

test('locations: names, type, system, path and inherited jurisdiction', () => {
  const l = Object.fromEntries(buildLocations(raw, ini).map((x) => [x.key, x]));
  assert.equal(l.Moon1_City.name, 'Gamma City');
  assert.equal(l.Moon1_City.type, 'LandingZone');
  assert.equal(l.Moon1_City.system, 'Stanton');
  assert.deepEqual(l.Moon1_City.path, ['Stanton', 'Beta Moon']);
  assert.equal(l.Moon1_City.parent, 'Moon1');
  assert.equal(l.Moon1_City.jurisdiction, 'Hurston', 'inherited from the moon');
  assert.equal(l.Sys.system, 'Stanton');
  assert.equal(l.Sys.path.length, 0);
});

test('locations: services are de-duplicated and get stable slugs', () => {
  const c = buildLocations(raw, ini).find((x) => x.key === 'Moon1_City');
  assert.deepEqual(c.amenities, ['Garage', 'Hangar XL']);
  assert.deepEqual(c.services, ['asop', 'hangar-xl']);
  assert.equal(c.respawn, 'Other');
  assert.equal(slugOf('Something New (Test)'), 'something-new-test');
});

test('locations: a missing English name falls back to the record key and is flagged; templates are flagged', () => {
  const x = buildLocations(raw, ini).find((y) => y.key === 'Unnamed_TEMPLATE');
  assert.equal(x.name, 'Unnamed_TEMPLATE'); assert.equal(x.named, false); assert.equal(x.template, true);
});

test('locations: a parent loop cannot hang the builder', () => {
  const loop = { ...raw, objects: [obj('p', 'A', { type: ref('t-lz'), parent: ref('q') }), obj('q', 'B', { type: ref('t-lz'), parent: ref('p') })] };
  assert.equal(buildLocations(loop, ini).length, 2);
});

import { siteLocations, siteServices } from '../tools/extract/locations.js';
test('site file: keeps named, visible places with services; maps services to site keys; merges duplicates', () => {
  const mk = (o) => ({ name: 'X', named: true, hidden: false, template: false, type: 'LandingZone', system: 'Stanton', body: 'Beta Moon', jurisdiction: 'Hurston', services: [], ...o });
  const out = siteLocations([
    mk({ name: 'Gamma City', services: ['hangar-xl', 'pad-m', 'asop', 'freight-elevator', 'clinic', 'shop-armor'] }),
    mk({ name: 'Gamma City', services: ['refinery'] }),
    mk({ name: 'Hidden Clinic', hidden: true, services: ['clinic'] }),
    mk({ name: 'Nothing Here', services: [] }),
    mk({ name: 'Unnamed', named: false, services: ['food'] }),
  ], '4.10.2');
  assert.equal(out.build, '4.10.2'); assert.equal(out.places.length, 1);
  const p = out.places[0];
  assert.equal(p.n, 'Gamma City'); assert.equal(p.k, 'City'); assert.equal(p.b, 'Beta Moon');
  assert.deepEqual(p.svc, ['fpsshop', 'freight', 'garage', 'hangar', 'hangar-xl', 'medical', 'pad', 'pad-m', 'refinery']);
  assert.deepEqual(siteServices(['unknown-thing']), []);
});
