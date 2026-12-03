// Ship component facts from the game's entity records: shield generators, coolers, power plants and quantum drives. The numbers are the
// game's own base values at this build (before ship-specific tuning, wear or power settings). Pure shaping in shapeComponent();
// collect() does the reading. Ship guns are not covered here: their fire data is spread over several records and is not checked yet.
import { textKey } from './weapons.js';
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

export const KINDS = { Shield: 'shield', Cooler: 'cooler', PowerPlant: 'power', QuantumDrive: 'qdrive' };

/**
 * @param c  { type, nameKey, descKey, size, grade, shield: {hp, regen, delay, downed}|null, qd: {speed, spool, cooldown}|null, makes: {Power, Coolant, Shield}, uses: {Power} }
 * `makes` and `uses` are what the item generates and consumes per second, in the game's own units.
 * Returns null when there is not enough to say anything true (no text keys, or no main figure).
 */
export function shapeComponent(c) {
  const kind = KINDS[c?.type];
  if (!kind || !c.nameKey || !c.descKey || /^LOC_/.test(c.nameKey) || /^LOC_/.test(c.descKey)) return null;
  const base = { t: kind, key: c.nameKey, desc: c.descKey, size: Math.max(0, Math.round(num(c.size))), grade: Math.max(0, Math.round(num(c.grade))) };
  const power = round(num(c.uses?.Power), 2);
  if (kind === 'shield') {
    const hp = num(c.shield?.hp); if (hp <= 0 || hp > 1e7) return null;
    return { ...base, hp: round(hp, 0), regen: round(num(c.shield.regen), 1), delay: round(num(c.shield.delay), 2), downed: round(num(c.shield.downed), 2), power };
  }
  if (kind === 'cooler') {
    const cooling = num(c.makes?.Coolant); if (cooling <= 0 || cooling > 1e6) return null;
    return { ...base, cooling: round(cooling, 1), power };
  }
  if (kind === 'power') {
    const out = num(c.makes?.Power); if (out <= 0 || out > 1e5) return null;
    return { ...base, out: round(out, 1) };
  }
  const speed = num(c.qd?.speed); if (speed <= 0 || speed > 1e10) return null;
  return { ...base, speed: round(speed, 0), spool: round(num(c.qd?.spool), 2), cooldown: round(num(c.qd?.cooldown), 2) };
}

const amount = (dc, o) => { if (!o) return 0; const a = o.resourceAmountPerSecond ? dc.deref(o.resourceAmountPerSecond) : null; return num(a?.units) || num(a?.standardResourceUnits); };

export function collect(dc) {
  const out = [];
  for (const r of dc.records()) {
    if (!r.name.startsWith('EntityClassDefinition.')) continue;
    const dd = dc.recordData(r, 8);
    const comp = (t) => { const c = (dd.Components || []).find((x) => x && x.$ptr?.[0] === t); return c ? dc.deref(c) : null; };
    const att = comp('SAttachableComponentParams'); const def = att?.AttachDef;
    if (!def || !KINDS[def.Type]) continue;
    const makes = {}, uses = {};
    const res = comp('ItemResourceComponentParams');
    for (const d of res?.states?.[0]?.deltas || []) {
      const o = d ? dc.deref(d) : null; if (!o) continue;
      if (o.generation?.resource) makes[o.generation.resource] = (makes[o.generation.resource] || 0) + amount(dc, o.generation);
      if (o.consumption?.resource) uses[o.consumption.resource] = (uses[o.consumption.resource] || 0) + amount(dc, o.consumption);
    }
    const sg = comp('SCItemShieldGeneratorParams'); const qd = comp('SCItemQuantumDriveParams')?.params;
    const row = shapeComponent({
      type: def.Type, nameKey: textKey(def.Localization?.Name), descKey: textKey(def.Localization?.Description), size: def.Size, grade: def.Grade,
      shield: sg ? { hp: sg.MaxShieldHealth, regen: sg.MaxShieldRegen, delay: sg.DamagedRegenDelay, downed: sg.DownedRegenDelay } : null,
      qd: qd ? { speed: qd.driveSpeed, spool: qd.spoolUpTime, cooldown: qd.cooldownTime } : null, makes, uses,
    });
    if (row) out.push({ ...row, rec: r.name.slice(r.name.indexOf('.') + 1) });
  }
  // Several records can share one description (the game's own variants); keep the first by record name so the text file gets one line per key.
  const seen = new Map();
  for (const row of out.sort((a, b) => a.rec.localeCompare(b.rec))) if (!seen.has(row.desc)) seen.set(row.desc, row);
  return [...seen.values()].sort((a, b) => a.desc.localeCompare(b.desc));
}
