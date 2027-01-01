// Ship part stats for the website's Avionics Lab, read from the game's entity records and keyed by record id (the same ids the
// Lab's part list uses). Covers shield generators, ship guns, power plants, coolers and quantum drives: the game's own base values
// at this build, before ship-specific tuning, wear or power settings. Pure shaping in shapeLabPart(); collect() does the reading.
import { fireData } from './weapons.js';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

export const LAB_KINDS = { Shield: 'shield', WeaponGun: 'gun', PowerPlant: 'power', Cooler: 'cooler', QuantumDrive: 'qdrive', Missile: 'missile', Radar: 'radar' };
// The order of the game's per-signal arrays (ESignatureType in the game data): radar sensitivity and piercing.
export const SIGNALS = ['infrared', 'electromagnetic', 'cross_section', 'db', 'resource'];
// The order of the game's per-damage-type arrays (shield resistance and absorption).
export const DAMAGE_TYPES = ['physical', 'energy', 'distortion', 'thermal', 'biochemical', 'stun'];
const pair = (o) => [round(num(o?.Min), 3), round(num(o?.Max), 3)];

/**
 * @param p { id, type, sub, size, grade, health, shield, fire, capacitor, makes, qd }
 * Returns null when there is not enough to say anything true for that part.
 */
export function shapeLabPart(p) {
  const kind = LAB_KINDS[p?.type];
  if (!kind || !/^[0-9a-f-]{36}$/.test(String(p.id || ''))) return null;
  if (kind === 'gun' && p.sub !== 'Gun' && p.sub !== 'Rocket') return null;
  const base = { id: p.id, t: kind, size: Math.max(0, Math.round(num(p.size))), grade: Math.max(0, Math.round(num(p.grade))) };
  if (num(p.health) > 0) base.hp = round(num(p.health), 1);
  if (kind === 'shield') {
    const s = p.shield; const hp = num(s?.MaxShieldHealth);
    if (!(hp > 0 && hp < 1e7)) return null;
    const res = (s.ShieldResistance || []).map(pair), abs = (s.ShieldAbsorption || []).map(pair);
    if (res.length !== DAMAGE_TYPES.length || abs.length !== DAMAGE_TYPES.length) return null;
    return { ...base, shield: {
      hp: round(hp, 0), regen: round(num(s.MaxShieldRegen), 1), decay: round(num(s.DecayRatio), 3),
      delay: round(num(s.DamagedRegenDelay)), downed: round(num(s.DownedRegenDelay)),
      reserve: { init: round(num(s.ReservePoolInitialHealthRatio), 3), max: round(num(s.ReservePoolMaxHealthRatio), 3), regen: round(num(s.ReservePoolRegenRateRatio), 3), drain: round(num(s.ReservePoolDrainRateRatio), 3) },
      res, abs } };
  }
  if (kind === 'gun') {
    const f = p.fire; const modes = f?.modes || [];
    const dmg = {}; let alpha = 0;
    // A shot's damage is its direct hit plus its explosion (distortion cannons and some others do all their damage by explosion).
    for (const t of DAMAGE_TYPES) { const k = 'Damage' + t[0].toUpperCase() + t.slice(1); const v = num(f?.ammo?.damage?.[k]) + num(f?.ammo?.explosion?.[k]); if (v >= 0.01) { dmg[t] = round(v); alpha += v; } }
    // Beams: damage per second while held, no shots.
    const beam = p.alt?.beam;
    if (beam) {
      const dps = {}; let total = 0;
      for (const t of DAMAGE_TYPES) { const v = num(beam.dps?.['Damage' + t[0].toUpperCase() + t.slice(1)]); if (v >= 0.01) { dps[t] = round(v); total += v; } }
      if (!(total > 0)) return null;
      return { ...base, gun: { beam: { dps, total: round(total), full: round(num(beam.full), 1), zero: round(num(beam.zero), 1), heat: round(num(beam.heat), 3) } } };
    }
    // Charged weapons (mass drivers, tachyon cannons) and one-step sequences fire at a rate the mode list does not give.
    const alt = !modes.length && p.alt && (p.alt.charged || p.alt.single);
    const best = modes.reduce((a, m) => (num(m.fireRate) > num(a?.fireRate) ? m : a), null) || (alt ? { fireRate: alt.rate, pellets: alt.pellets || 1, heat: alt.heat } : null);
    const mul = alt && p.alt.charged ? Math.max(1, num(p.alt.charged.mul) || 1) : 1;
    alpha *= mul; for (const t of Object.keys(dmg)) dmg[t] = round(dmg[t] * mul);
    if (!(alpha > 0) || !best || !(num(best.fireRate) > 0)) return null;
    const pellets = Math.max(1, Math.round(num(best.pellets) || 1));
    const out = { ...base, gun: { dmg, pellets, alpha: round(alpha * pellets), rpm: round(num(best.fireRate), 1),
      speed: round(num(f.ammo?.speed), 1), life: round(num(f.ammo?.lifetime), 3), mag: Math.max(0, Math.round(num(f.mag))) } };
    if (alt && p.alt.charged) out.gun.charge = { time: round(num(p.alt.charged.time), 3), cooldown: round(num(p.alt.charged.cooldown), 3), mul: round(mul, 3) };
    if (best.barrels > 1) out.gun.barrels = best.barrels;
    // Guns that fire a sequence of shots (several barrels, alternating rates): the game's records give more than one reading of the
    // rate. rpmFirst is the first step's own rate, the figure the wiki and the 4.10.3 Lab use; rpm is the sequence average.
    if (best.uneven) { out.gun.uneven = true; if (num(best.altRate) > 0) out.gun.rpmAlt = round(num(best.altRate), 1); }
    if (num(best.first) > 0 && Math.abs(num(best.first) - num(best.fireRate)) > 0.05) out.gun.rpmFirst = round(num(best.first), 1);
    const h = f.heat;
    if (h && num(h.max) > 0 && num(best.heat) > 0) out.gun.heat = { perShot: round(num(best.heat), 3), max: round(num(h.max), 2), cool: round(num(h.cool), 3), delay: round(num(h.delay), 3), fix: round(num(h.fix), 3) };
    const c = p.capacitor;
    if (c && num(c.maxAmmoLoad) > 0) out.gun.cap = { max: round(num(c.maxAmmoLoad)), regen: round(num(c.maxRegenPerSec), 3), cooldown: round(num(c.regenerationCooldown), 3), cost: round(num(c.regenerationCostPerBullet)), requested: round(num(c.requestedAmmoLoad)) };
    return out;
  }
  if (kind === 'missile') {
    const m = p.missile, t = m?.targetingParams || {}, g = m?.GCSParams || {};
    const dmg = {}; let total = 0;
    for (const k of DAMAGE_TYPES) { const v = num(p.missileDamage?.['Damage' + k[0].toUpperCase() + k.slice(1)]); if (v >= 0.01) { dmg[k] = round(v); total += v; } }
    if (!m || !(total > 0)) return null;
    return { ...base, missile: { dmg, total: round(total), sig: String(t.trackingSignalType || ''), lock: round(num(t.lockTime)), rmin: round(num(t.lockRangeMin), 0),
      rmax: round(num(t.lockRangeMax), 0), ang: round(num(t.lockingAngle)), speed: round(num(g.linearSpeed), 1), life: round(num(m.maxLifetime)), arm: round(num(m.armTime)) } };
  }
  if (kind === 'radar') {
    const r = p.radar, sd = r?.signatureDetection || [];
    if (!r || sd.length < SIGNALS.length) return null;
    const sens = {}, pierce = {};
    SIGNALS.forEach((k, i) => { sens[k] = round(num(sd[i]?.sensitivity), 3); pierce[k] = round(num(sd[i]?.piercing), 3); });
    return { ...base, radar: { sens, pierce, cooldown: round(num(r.pingProperties?.cooldownTime)), aimMin: round(num(r.aimAssist?.distanceMinAssignment), 1),
      aimMax: round(num(r.aimAssist?.distanceMaxAssignment), 1), aimBuffer: round(num(r.aimAssist?.outsideRangeBufferDistance), 1) } };
  }
  if (kind === 'power') { const g = num(p.makes?.Power); return g > 0 && g < 1e5 ? { ...base, gen: round(g, 1) } : null; }
  if (kind === 'cooler') { const g = num(p.makes?.Coolant); return g > 0 && g < 1e6 ? { ...base, cool: round(g, 1) } : null; }
  const q = p.qd; const speed = num(q?.driveSpeed);
  return speed > 0 && speed < 1e10 ? { ...base, qd: { speed: round(speed, 0), spool: round(num(q.spoolUpTime)), cooldown: round(num(q.cooldownTime)) } } : null;
}

/** How a gun fires when the shared mode reader gives no rate: charged shots, a one-step sequence, or a beam. */
export function altFire(dc, wp) {
  for (const a of wp.fireActions || []) {
    const t = a?.$ptr?.[0], f = a ? dc.deref(a) : null; if (!f) continue;
    if (t === 'SWeaponActionFireBeamParams') return { beam: { dps: f.damagePerSecond ? dc.deref(f.damagePerSecond) : null, full: f.fullDamageRange, zero: f.zeroDamageRange, heat: f.heatPerSecond } };
    if (t === 'SWeaponActionFireChargedParams') {
      const w = f.weaponAction ? dc.deref(f.weaponAction) : null; const l = w?.launchParams ? dc.deref(w.launchParams) : null;
      const cycle = num(f.chargeTime) + num(f.cooldownTime);
      if (cycle > 0) return { charged: { rate: 60 / cycle, time: f.chargeTime, cooldown: f.cooldownTime, mul: f.maxChargeModifier?.damageMultiplier, heat: w?.heatPerShot, pellets: l?.pelletCount } };
    }
    if (t === 'SWeaponActionSequenceParams' && (f.sequenceEntries || []).length === 1) {
      const w = f.sequenceEntries[0].weaponAction ? dc.deref(f.sequenceEntries[0].weaponAction) : null; const l = w?.launchParams ? dc.deref(w.launchParams) : null;
      if (num(w?.fireRate) > 0) return { single: { rate: w.fireRate, heat: w.heatPerShot, pellets: l?.pelletCount } };
    }
  }
  return null;
}

const amount = (dc, o) => { if (!o) return 0; const a = o.resourceAmountPerSecond ? dc.deref(o.resourceAmountPerSecond) : null; return num(a?.units) || num(a?.standardResourceUnits); };

export function collect(dc) {
  const recs = [...dc.records()], byId = new Map(recs.map((r) => [r.id, r]));
  const compOf = (dd, t) => { const c = (dd.Components || []).find((x) => x && x.$ptr?.[0] === t); return c ? dc.deref(c) : null; };
  const out = [];
  for (const r of recs) {
    if (!r.name.startsWith('EntityClassDefinition.')) continue;
    const dd = dc.recordData(r, 8);
    const comp = (t) => compOf(dd, t);
    const def = comp('SAttachableComponentParams')?.AttachDef;
    if (!def || !LAB_KINDS[def.Type]) continue;
    const raw = { id: r.id, type: def.Type, sub: def.SubType, size: def.Size, grade: def.Grade, health: comp('SHealthComponentParams')?.Health };
    if (def.Type === 'Shield') raw.shield = comp('SCItemShieldGeneratorParams');
    else if (def.Type === 'WeaponGun') {
      const wp = comp('SCItemWeaponComponentParams'); if (!wp) continue;
      raw.fire = fireData(dc, byId, dd, wp, comp, compOf);
      raw.capacitor = wp.weaponRegenConsumerParams ? dc.deref(wp.weaponRegenConsumerParams) : null;
      raw.alt = altFire(dc, wp);
    } else if (def.Type === 'QuantumDrive') raw.qd = comp('SCItemQuantumDriveParams')?.params;
    else if (def.Type === 'Missile') { raw.missile = comp('SCItemMissileParams'); const d = raw.missile?.explosionParams?.damage; raw.missileDamage = d ? dc.deref(d) : null; }
    else if (def.Type === 'Radar') raw.radar = comp('SCItemRadarComponentParams');
    else {
      raw.makes = {};
      for (const d of comp('ItemResourceComponentParams')?.states?.[0]?.deltas || []) {
        const o = d ? dc.deref(d) : null;
        if (o?.generation?.resource) raw.makes[o.generation.resource] = (raw.makes[o.generation.resource] || 0) + amount(dc, o.generation);
      }
    }
    const row = shapeLabPart(raw);
    if (row) out.push(row);
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/** Each ship's stock armor, from its default loadout (the item on hardpoint_armor or hardpoint_armour), keyed by the ship's record id. */
export function shapeArmor(id, health, a, mul) {
  if (!/^[0-9a-f-]{36}$/.test(String(id || '')) || !a || !(num(health) > 0)) return null;
  const pick = (o) => ({ phys: round(num(o?.DamagePhysical), 3), energy: round(num(o?.DamageEnergy), 3), dist: round(num(o?.DamageDistortion), 3) });
  const m = pick(mul);
  return { id, armor: { hp: round(num(health), 0), phys: m.phys, energy: m.energy, dist: m.dist, defl: pick(a.armorDeflection?.deflectionValue), pen: pick(a.armorPenetrationResistance?.penetrationAbsorptionForType),
    sig: { ir: round(num(a.signalInfrared), 3), em: round(num(a.signalElectromagnetic), 3), cs: round(num(a.signalCrossSection), 3) } } };
}

export function collectArmor(dc) {
  const recs = [...dc.records()], byName = new Map(recs.map((r) => [r.name, r])), byId = new Map(recs.map((r) => [r.id, r]));
  const compOf = (dd, t) => { const c = (dd.Components || []).find((x) => x && x.$ptr?.[0] === t); return c ? dc.deref(c) : null; };
  const out = [];
  for (const r of recs) {
    if (!r.name.startsWith('EntityClassDefinition.')) continue;
    const dd = dc.recordData(r, 4);
    if (!(dd.Components || []).some((c) => c?.$ptr?.[0] === 'VehicleComponentParams')) continue;
    const lo = compOf(dd, 'SEntityComponentDefaultLoadoutParams')?.loadout; const man = lo ? dc.deref(lo) : null;
    // A loadout entry names its item by class name or by record reference.
    const e = (man?.entries || []).find((x) => x && /^hardpoint_armou?r$/i.test(String(x.itemPortName || '')) && (x.entityClassName || x.entityClassReference?.$ref));
    const ar = e && (e.entityClassName ? byName.get('EntityClassDefinition.' + e.entityClassName) : byId.get(e.entityClassReference.$ref)); if (!ar) continue;
    const ad = dc.recordData(ar, 8), ap = compOf(ad, 'SCItemVehicleArmorParams');
    const row = shapeArmor(r.id, compOf(ad, 'SHealthComponentParams')?.Health, ap, ap?.damageMultiplier ? dc.deref(ap.damageMultiplier) : null);
    if (row) out.push({ ...row, cls: ar.name.slice(ar.name.indexOf('.') + 1) });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}
