// Read-only audit: why some blueprint contracts get no reputation number.
//   node tools/extract/rep-audit.mjs [out/live]
// Prints how many reward contracts have: one legacy amount, several equal, several different, a calculated result, or none.
import { readFileSync } from 'node:fs';
import { DataCore } from '../dcb/reader.js';
import { parseIni, loc } from './locations.js';

const OUT = process.argv[2] || 'out/live';
const dc = new DataCore(readFileSync(`${OUT}/Game2.dcb`));
const ini = parseIni(readFileSync(`${OUT}/global.ini`, 'utf8'));
const records = [...dc.records()];
const byId = new Map(records.map((r) => [r.id, r]));
const walk = (v, d = 0) => {
  if (Array.isArray(v)) return v.map((x) => walk(x, d));
  if (v && typeof v === 'object') {
    if (v.$ptr) return d > 16 ? null : { _t: v.$ptr[0], ...walk(dc.deref(v), d + 1) };
    if (v.$ref !== undefined) return v;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, d)]));
  }
  return v;
};
const arr = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const amount = (p) => { const r = byId.get(p?.$ref); if (!r) return null; const a = dc.recordData(r, 2)?.reputationAmount; return Number.isFinite(a) ? a : null; };
const kinds = new Map(), samples = new Map(), types = new Map();
const bump = (k, sample) => { kinds.set(k, (kinds.get(k) || 0) + 1); if (!samples.has(k) && sample) samples.set(k, sample); };
for (const r of records.filter((x) => x.name.startsWith('ContractGenerator.'))) {
  const gen = walk(dc.recordData(r, 2));
  for (const h of arr(gen.generators)) for (const c of arr(h.contracts)) {
    const results = arr(c.contractResults?.contractResults);
    if (!results.some((x) => x.blueprintPool)) continue;
    for (const x of results) types.set(x._t, (types.get(x._t) || 0) + 1);
    const leg = results.filter((x) => x._t === 'ContractResult_LegacyReputation');
    const calc = results.filter((x) => x._t === 'ContractResult_CalculatedReputation');
    const amts = leg.map((l) => amount(l.contractResultReputationAmounts?.reward));
    const set = [...new Set(amts)];
    const name = c.debugName || h.debugName || r.name;
    let k;
    if (leg.length && set.length === 1 && Number.isFinite(set[0])) k = leg.length === 1 ? 'one legacy amount' : 'several legacy, same amount';
    else if (leg.length) k = 'several legacy, DIFFERENT amounts';
    else if (calc.length) k = 'calculated reputation only';
    else k = 'no reputation result at all';
    bump(k, name + (leg.length ? ' amounts=' + JSON.stringify(amts) : ''));
    if (k === 'calculated reputation only' && !samples.has('calc node')) samples.set('calc node', JSON.stringify(calc[0]).slice(0, 700));
    if (k === 'several legacy, DIFFERENT amounts' && !samples.has('diff node')) samples.set('diff node', JSON.stringify(leg.map((l) => ({ amt: amount(l.contractResultReputationAmounts?.reward), flags: Object.keys(l).filter((q) => /outcome|result|complet|fail|abandon|expire/i.test(q)).map((q) => [q, l[q]]) }))).slice(0, 900));
  }
}
console.log('Reward-contract result types:'); for (const [t, n] of [...types].sort((a, b) => b[1] - a[1])) console.log(' ', n, t);
console.log('\nReputation per reward contract:'); for (const [k, n] of [...kinds].sort((a, b) => b[1] - a[1])) console.log(' ', n, k, '   e.g.', samples.get(k));
if (samples.has('calc node')) console.log('\nCalculated node sample:\n ', samples.get('calc node'));
if (samples.has('diff node')) console.log('\nDifferent-amounts sample:\n ', samples.get('diff node'));
