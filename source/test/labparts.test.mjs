import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shapeLabPart, shapeArmor, DAMAGE_TYPES, SIGNALS } from '../tools/extract/labparts.js';

const ID = '80ab18bb-9bc2-4e4f-a407-06c28e69bea7';
const run = readFileSync(new URL('../tools/extract/run.mjs', import.meta.url), 'utf8');
const refresh = readFileSync(new URL('../tools/extract/refresh.mjs', import.meta.url), 'utf8');
const pairs = (v) => DAMAGE_TYPES.map(() => ({ Min: v[0], Max: v[1] }));

test('lab parts: a shield keeps HP, regen, delays, reserve pool and both per-type arrays in game order', () => {
  const s = shapeLabPart({ id: ID, type: 'Shield', size: 1, grade: 1, health: 170, shield: {
    MaxShieldHealth: 2625, MaxShieldRegen: 642.2000122, DecayRatio: 0.25, DamagedRegenDelay: 4.4000001, DownedRegenDelay: 8.1999998,
    ReservePoolInitialHealthRatio: 1, ReservePoolMaxHealthRatio: 1, ReservePoolRegenRateRatio: 1, ReservePoolDrainRateRatio: 2.5,
    ShieldResistance: pairs([0.4000000059, 0.5]), ShieldAbsorption: pairs([0, 0.8000000119]) } });
  assert.deepEqual(s, { id: ID, t: 'shield', size: 1, grade: 1, hp: 170, shield: { hp: 2625, regen: 642.2, decay: 0.25, delay: 4.4, downed: 8.2,
    reserve: { init: 1, max: 1, regen: 1, drain: 2.5 }, res: DAMAGE_TYPES.map(() => [0.4, 0.5]), abs: DAMAGE_TYPES.map(() => [0, 0.8]) } });
  // Without all six damage types, or without HP, nothing true can be said.
  assert.equal(shapeLabPart({ id: ID, type: 'Shield', shield: { MaxShieldHealth: 10, ShieldResistance: [], ShieldAbsorption: [] } }), null);
  assert.equal(shapeLabPart({ id: ID, type: 'Shield', shield: { MaxShieldHealth: 0, ShieldResistance: pairs([0, 0]), ShieldAbsorption: pairs([0, 0]) } }), null);
});

test('lab parts: a gun adds direct-hit and explosion damage, keeps the fastest mode and its capacitor or heat', () => {
  const fire = { modes: [{ fireRate: 100, pellets: 1 }, { fireRate: 350, pellets: 1, heat: 0 }], mag: 0,
    ammo: { speed: 1196, lifetime: 1.8099999, damage: { DamageEnergy: 218.3000031 }, explosion: { DamageDistortion: 5 } } };
  const g = shapeLabPart({ id: ID, type: 'WeaponGun', sub: 'Gun', size: 2, grade: 1, health: 850, fire,
    capacitor: { maxAmmoLoad: 25, maxRegenPerSec: 3, regenerationCooldown: 1.98000002, regenerationCostPerBullet: 60, requestedAmmoLoad: 3750 } });
  assert.deepEqual(g.gun, { dmg: { energy: 218.3, distortion: 5 }, pellets: 1, alpha: 223.3, rpm: 350, speed: 1196, life: 1.81, mag: 0,
    cap: { max: 25, regen: 3, cooldown: 1.98, cost: 60, requested: 3750 } });
  // A distortion cannon does all its damage by explosion; a value too small to show is not counted.
  const d = shapeLabPart({ id: ID, type: 'WeaponGun', sub: 'Gun', fire: { modes: [{ fireRate: 100 }], ammo: { damage: { DamageDistortion: 0.00009 }, explosion: { DamageDistortion: 81 } } } });
  assert.deepEqual(d.gun.dmg, { distortion: 81 });
  // Ballistic: heat from the gun and heat per shot from the fastest mode; pellets multiply the alpha.
  const b = shapeLabPart({ id: ID, type: 'WeaponGun', sub: 'Gun', fire: { modes: [{ fireRate: 60, pellets: 8, heat: 0.5 }], mag: 2040,
    heat: { max: 100, cool: 26.7, delay: 0.165, fix: 0.75 }, ammo: { speed: 900, lifetime: 1.39, damage: { DamagePhysical: 101.09 } } } });
  assert.equal(b.gun.alpha, 808.72); assert.equal(b.gun.mag, 2040);
  assert.deepEqual(b.gun.heat, { perShot: 0.5, max: 100, cool: 26.7, delay: 0.165, fix: 0.75 });
});

test('lab parts: a sequence gun keeps the first step rate the Lab uses beside the average', () => {
  const g = shapeLabPart({ id: ID, type: 'WeaponGun', sub: 'Gun', fire: { modes: [{ name: 'Sequence', fireRate: 526.829, altRate: 765.957, first: 800, barrels: 3, uneven: true }],
    ammo: { speed: 1390, lifetime: 2.3, damage: { DamageEnergy: 232.75 } } } });
  assert.equal(g.gun.rpm, 526.8); assert.equal(g.gun.rpmFirst, 800); assert.equal(g.gun.rpmAlt, 766); assert.equal(g.gun.barrels, 3); assert.equal(g.gun.uneven, true);
});

test('lab parts: other kinds, and what is left out', () => {
  assert.deepEqual(shapeLabPart({ id: ID, type: 'PowerPlant', size: 1, grade: 2, makes: { Power: 16 } }), { id: ID, t: 'power', size: 1, grade: 2, gen: 16 });
  assert.deepEqual(shapeLabPart({ id: ID, type: 'Cooler', makes: { Coolant: 34 } }), { id: ID, t: 'cooler', size: 0, grade: 0, cool: 34 });
  assert.deepEqual(shapeLabPart({ id: ID, type: 'QuantumDrive', qd: { driveSpeed: 189309104, spoolUpTime: 4.6, cooldownTime: 11.4 } }).qd, { speed: 189309104, spool: 4.6, cooldown: 11.4 });
  assert.equal(shapeLabPart({ id: ID, type: 'WeaponGun', sub: 'Tractor', fire: { modes: [{ fireRate: 1 }], ammo: { damage: { DamageEnergy: 1 } } } }), null);
  assert.equal(shapeLabPart({ id: ID, type: 'WeaponGun', sub: 'Gun', fire: { modes: [], ammo: { damage: { DamageEnergy: 1 } } } }), null);
  assert.equal(shapeLabPart({ id: 'not-an-id', type: 'PowerPlant', makes: { Power: 1 } }), null);
  assert.equal(shapeLabPart({ id: ID, type: 'Radar' }), null);
});

test('lab parts: the extractor step exists and the refresh runs it', () => {
  assert.match(run, /what === 'lab-parts'/);
  assert.match(run, /lab-parts\.json/);
  assert.match(refresh, /'lab-parts'/);
});

test('lab parts: charged guns, one-step sequences and beams', () => {
  const ammo = { speed: 1155, lifetime: 2.6, damage: { DamagePhysical: 486 } };
  const c = shapeLabPart({ id: ID, type: 'WeaponGun', sub: 'Gun', fire: { modes: [], ammo }, alt: { charged: { rate: 60 / 30, time: 10, cooldown: 20, mul: 2 } } });
  assert.equal(c.gun.alpha, 972); assert.equal(c.gun.rpm, 2); assert.deepEqual(c.gun.charge, { time: 10, cooldown: 20, mul: 2 }); assert.deepEqual(c.gun.dmg, { physical: 972 });
  const r = shapeLabPart({ id: ID, type: 'WeaponGun', sub: 'Rocket', fire: { modes: [], ammo: { speed: 700, lifetime: 3, explosion: { DamagePhysical: 150 } } }, alt: { single: { rate: 60, heat: 11 } } });
  assert.equal(r.gun.alpha, 150); assert.equal(r.gun.rpm, 60); assert.equal(r.gun.charge, undefined);
  const b = shapeLabPart({ id: ID, type: 'WeaponGun', sub: 'Gun', fire: { modes: [], ammo: null }, alt: { beam: { dps: { DamageEnergy: 30870 }, full: 1000, zero: 2500, heat: 7 } } });
  assert.deepEqual(b.gun, { beam: { dps: { energy: 30870 }, total: 30870, full: 1000, zero: 2500, heat: 7 } });
  // A mode the shared reader found wins over the fallback.
  const m = shapeLabPart({ id: ID, type: 'WeaponGun', sub: 'Gun', fire: { modes: [{ fireRate: 300 }], ammo }, alt: { single: { rate: 60 } } });
  assert.equal(m.gun.rpm, 300);
});

test('lab parts: missiles keep explosion damage and targeting; radar keeps the game signal order', () => {
  const ms = shapeLabPart({ id: ID, type: 'Missile', size: 3, missileDamage: { DamagePhysical: 11025 }, missile: { maxLifetime: 30, armTime: 1.5,
    targetingParams: { trackingSignalType: 'CrossSection', lockTime: 3, lockRangeMin: 50, lockRangeMax: 25000, lockingAngle: 12 }, GCSParams: { linearSpeed: 450 } } });
  assert.deepEqual(ms.missile, { dmg: { physical: 11025 }, total: 11025, sig: 'CrossSection', lock: 3, rmin: 50, rmax: 25000, ang: 12, speed: 450, life: 30, arm: 1.5 });
  assert.deepEqual(SIGNALS, ['infrared', 'electromagnetic', 'cross_section', 'db', 'resource']);
  const sd = [0.8, 0.7, 0.6, 0, 1].map((v, i) => ({ sensitivity: v, piercing: i === 4 ? 1 : 0.25 }));
  const rd = shapeLabPart({ id: ID, type: 'Radar', radar: { signatureDetection: sd, pingProperties: { cooldownTime: 2.5 }, aimAssist: { distanceMinAssignment: 845, distanceMaxAssignment: 1105, outsideRangeBufferDistance: 60 } } });
  assert.deepEqual(rd.radar.sens, { infrared: 0.8, electromagnetic: 0.7, cross_section: 0.6, db: 0, resource: 1 });
  assert.equal(rd.radar.aimMax, 1105);
  assert.equal(shapeLabPart({ id: ID, type: 'Radar', radar: { signatureDetection: sd.slice(0, 3) } }), null);
  assert.equal(shapeLabPart({ id: ID, type: 'Missile', missile: {}, missileDamage: {} }), null);
});

test('lab parts: ship armor keeps HP, damage multipliers, deflection, penetration and signal modifiers', () => {
  const a = shapeArmor(ID, 3036, { signalInfrared: 1.13, signalElectromagnetic: 1.13, signalCrossSection: 1.13,
    armorDeflection: { deflectionValue: { DamagePhysical: 18, DamageEnergy: 16, DamageDistortion: 0 } },
    armorPenetrationResistance: { penetrationAbsorptionForType: { DamagePhysical: 1, DamageEnergy: 1, DamageDistortion: 0 } } },
  { DamagePhysical: 0.75, DamageEnergy: 0.6000000238, DamageDistortion: 1 });
  assert.deepEqual(a, { id: ID, armor: { hp: 3036, phys: 0.75, energy: 0.6, dist: 1, defl: { phys: 18, energy: 16, dist: 0 }, pen: { phys: 1, energy: 1, dist: 0 }, sig: { ir: 1.13, em: 1.13, cs: 1.13 } } });
  assert.equal(shapeArmor(ID, 0, {}, {}), null);
  assert.equal(shapeArmor('x', 10, {}, {}), null);
});
