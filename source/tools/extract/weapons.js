// Weapon facts from the game's entity records: per-shot damage, fire rate, magazine size, projectile speed. Only handheld weapons
// (WeaponPersonal) and ship guns (WeaponGun/Gun) are covered. Pure shaping in shapeWeapon(); collect() does the reading.
export const textKey = (v) => (typeof v === 'string' && /^@[A-Za-z0-9_.,-]{1,200}$/.test(v) ? v.slice(1) : '');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
export const DAMAGE_TYPES = ['Physical', 'Energy', 'Distortion', 'Thermal', 'Biochemical', 'Stun'];

/** Sum a DamageInfo record ({DamagePhysical, DamageEnergy, ...}) and list the non-zero parts. */
export function damageOf(info) {
  const parts = {}; let total = 0;
  for (const t of DAMAGE_TYPES) { const v = num(info?.['Damage' + t]); if (v > 0) { parts[t.toLowerCase()] = round(v, 2); total += v; } }
  return { total: round(total, 2), parts };
}

/**
 * Effective fire rate of a looping sequence of single shots (repeaters, cannons: one entry per barrel). Each entry fires `rep` shots
 * and then waits for its own delay, so the gun's rate is the shots in one cycle over the time of one cycle: three barrels at 750 RPM
 * fire 750 shots a minute together, not 2250. Returns null for anything that is not plain timed shots (rocket pods count in seconds,
 * bursts and charged shots have their own rules). `uneven` is true when the entries do not all share one delay, or an entry's own
 * fire rate disagrees with its delay: the game data is then ambiguous and the page should not present a firm DPS.
 * @param entries [{ delay, unit, rep, kind, pellets, fireRate }]
 */
export function sequenceRate(entries) {
  if (!Array.isArray(entries) || !entries.length || entries.length > 16) return null;
  let shots = 0, secs = 0, pel = 0;
  for (const e of entries) {
    const rep = Math.max(1, Math.round(num(e.rep) || 1)), d = num(e.delay);
    if (e.unit !== 'RPM' || d <= 0 || !['Single', 'Rapid'].includes(e.kind)) return null;
    shots += rep; secs += rep * (60 / d); pel += rep * Math.max(1, num(e.pellets));
  }
  const first = num(entries[0].delay);
  const uneven = entries.some((e) => num(e.delay) !== first || (num(e.fireRate) > 0 && Math.abs(num(e.fireRate) - num(e.delay)) > 0.5));
  // The same cycle timed with each entry's own fire rate instead of its delay: the other reading of an ambiguous record.
  const altSecs = entries.reduce((t, e) => t + Math.max(1, Math.round(num(e.rep) || 1)) * (60 / (num(e.fireRate) > 0 ? num(e.fireRate) : num(e.delay))), 0);
  return { fireRate: (60 * shots) / secs, pellets: pel / shots, barrels: entries.length, uneven, altRate: (60 * shots) / altSecs };
}

/**
 * @param w  { nameKey, descKey, type, sub, size, grade, modes: [{ name, fireRate, pellets, barrels?, uneven?, altRate? }], mag, ammo: { speed, damage: DamageInfo } | null }
 * Returns null when there is not enough to say anything true (no name key, no fire rate or no damage).
 */
export function shapeWeapon(w) {
  if (!w?.nameKey || !w?.descKey) return null;
  const modes = (w.modes || []).filter((m) => num(m.fireRate) > 0);
  const dmg = damageOf(w.ammo?.damage), blast = damageOf(w.ammo?.explosion);
  if (!modes.length || dmg.total > 1000) return null; // a hit above 1000 is a test or placeholder record, not a real weapon
  // A shot is its direct hit plus its explosion, the same rule as the Avionics Lab (labparts.js).
  if (blast.total > 0) { for (const [k, v] of Object.entries(blast.parts)) dmg.parts[k] = round((dmg.parts[k] || 0) + v, 2); dmg.total = round(dmg.total + blast.total, 2); }
  if (dmg.total <= 0) return null;
  const best = modes.reduce((a, m) => (num(m.fireRate) * Math.max(1, num(m.pellets)) > num(a.fireRate) * Math.max(1, num(a.pellets)) ? m : a), modes[0]);
  const pellets = Math.max(1, num(best.pellets));
  const perShot = round(dmg.total * pellets, 2);
  return {
    key: w.nameKey, desc: w.descKey, type: w.type, sub: w.sub || '', size: num(w.size), grade: num(w.grade),
    perShot, parts: dmg.parts, pellets, rpm: round(num(best.fireRate), 0), dps: round((perShot * num(best.fireRate)) / 60, 1),
    ...(blast.total > 0 ? { blast: blast.total } : {}), ...(num(best.first) > 0 && Math.abs(num(best.first) - num(best.fireRate)) > 0.05 ? { rpmFirst: round(num(best.first), 0) } : {}),
    mode: String(best.name || ''), modes: modes.length, ...(best.barrels > 1 ? { barrels: best.barrels } : {}), ...(best.uneven ? { uneven: true, rpmAlt: round(num(best.altRate), 0), dpsAlt: round((perShot * num(best.altRate)) / 60, 1) } : {}), mag: Math.max(0, Math.round(num(w.mag))), speed: round(num(w.ammo?.speed), 0),
  };
}

/**
 * How a weapon fires, read from its records: fire modes (rate, pellets), magazine size and its ammo (speed, lifetime, damage).
 * Shared by the handheld weapon list and the ship part stats (labparts.js).
 */
export function fireData(dc, byId, dd, wp, own, comp) {
  const modes = (wp.fireActions || []).map((a) => {
    const f = a ? dc.deref(a) : null;
    if (f && a.$ptr?.[0] === 'SWeaponActionSequenceParams') {
      const entries = (f.sequenceEntries || []).map((e) => { const w = e.weaponAction ? dc.deref(e.weaponAction) : null; const l = w?.launchParams ? dc.deref(w.launchParams) : null; return { delay: e.delay, unit: e.unit, rep: e.repetitions, kind: e.weaponAction?.$ptr?.[0]?.replace('SWeaponActionFire', '').replace('Params', ''), pellets: l?.pelletCount ?? 1, fireRate: w?.fireRate, heat: w?.heatPerShot }; });
      const s = sequenceRate(entries);
      return s ? { name: 'Sequence', fireRate: s.fireRate, pellets: s.pellets, barrels: s.barrels, uneven: s.uneven, altRate: s.altRate, first: entries.find((e) => num(e.fireRate) > 0)?.fireRate, heat: entries.find((e) => typeof e.heat === 'number')?.heat } : null;
    }
    if (!f || f.fireRate === undefined) return null; const l = f.launchParams ? dc.deref(f.launchParams) : null; return { name: f.name, fireRate: f.fireRate, pellets: l?.pelletCount ?? 1, heat: f.heatPerShot }; }).filter(Boolean);
  let mag = 0, ammo = null;
  // Handheld weapons keep their ammo in a separate magazine record; ship guns carry the ammo parameters on the gun itself.
  const ac = byId.get(wp.ammoContainerRecord?.$ref);
  const ownC = !ac ? own('SAmmoContainerComponentParams') : null;
  if (ac || ownC?.ammoParamsRecord) {
    const acp = ac ? comp(dc.recordData(ac, 8), 'SAmmoContainerComponentParams') : ownC;
    mag = acp?.maxAmmoCount || 0;
    const ar = byId.get(acp?.ammoParamsRecord?.$ref);
    if (ar) { const ad = dc.recordData(ar, 8); const pp = ad.projectileParams ? dc.deref(ad.projectileParams) : null; const det = pp?.detonationParams ? dc.deref(pp.detonationParams) : null; const ex = det?.explosionParams?.damage ? dc.deref(det.explosionParams.damage) : null;
      ammo = { speed: ad.speed, lifetime: ad.lifetime, damage: pp?.damage ? dc.deref(pp.damage) : null, ...(ex ? { explosion: ex } : {}) }; }
  }
  const hp = wp.connectionParams?.simplifiedHeatParams ? dc.deref(wp.connectionParams.simplifiedHeatParams) : null;
  const heat = hp ? { max: hp.overheatTemperature, cool: hp.coolingPerSecond, delay: hp.timeTillCoolingStarts, fix: hp.overheatFixTime } : null;
  return { modes, mag, ammo, heat };
}

export function collect(dc) {
  const recs = [...dc.records()], byId = new Map(recs.map((r) => [r.id, r]));
  const comp = (dd, t) => { const c = (dd.Components || []).find((x) => x && x.$ptr?.[0] === t); return c ? dc.deref(c) : null; };
  const out = [];
  for (const r of recs) {
    if (!r.name.startsWith('EntityClassDefinition.')) continue;
    const dd = dc.recordData(r, 8);
    const att = comp(dd, 'SAttachableComponentParams'); const def = att?.AttachDef;
    if (!def || !((def.Type === 'WeaponPersonal' && ['Small', 'Medium', 'Large'].includes(def.SubType)) || (def.Type === 'WeaponGun' && def.SubType === 'Gun'))) continue;
    const wp = comp(dd, 'SCItemWeaponComponentParams'); if (!wp) continue;
    const { modes, mag, ammo } = fireData(dc, byId, dd, wp, (t) => comp(dd, t), comp);
    const row = shapeWeapon({ nameKey: textKey(def.Localization?.Name), descKey: textKey(def.Localization?.Description), type: def.Type, sub: def.SubType, size: def.Size, grade: def.Grade, modes, mag, ammo });
    if (row) out.push({ ...row, rec: r.name.slice(r.name.indexOf('.') + 1) });
  }
  return out;
}

/**
 * The ship guns in the shape the website reads (worker/sc-gun-rates.json): display name, size and the fire figures taken from the game's
 * own firing sequences. `uneven` guns carry a second reading (rpmAlt, dpsAlt) because the game's records disagree with each other.
 * @param items rows from collect(); ini a Map of text keys to English text
 */
export function gunRates(items, ini, build = '') {
  const guns = [];
  for (const w of items || []) {
    if (w.type !== 'WeaponGun' || !(w.dps > 0)) continue;
    const n = String(ini?.get?.(w.key) || '').trim();
    if (!n || /^@?LOC_/i.test(n)) continue;
    guns.push({ n, s: w.size, rpm: w.rpm, dps: w.dps, perShot: w.perShot, ...(w.barrels > 1 ? { barrels: w.barrels } : {}), ...(w.uneven ? { uneven: true, rpmAlt: w.rpmAlt, dpsAlt: w.dpsAlt } : {}) });
  }
  guns.sort((a, b) => a.n.localeCompare(b.n) || a.s - b.s);
  return { v: 1, build, guns };
}
