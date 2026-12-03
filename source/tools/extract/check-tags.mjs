// Compares our contract tags with another list (for example an scmdb missions CSV) so we can see how far they agree.
//   node tools/extract/check-tags.mjs <missions.csv> [channel]     (reads out/<channel>/Game2.dcb and global.ini; default live)
// Matching is by contractor and title. Read-only; prints a table and changes nothing.
import { readFileSync } from 'node:fs';
import { DataCore } from '../dcb/reader.js';
import { parseIni } from './locations.js';
import { collectFlags } from './missions.js';

export const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
export function parseCsv(t) {
  const rows = []; let row = [], cur = '', q = false; t = String(t).replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; } else if (c === '\n') { row.push(cur.replace(/\r$/, '')); rows.push(row); row = []; cur = ''; } else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  const head = rows[0] || [];
  return rows.slice(1).map((r) => Object.fromEntries(head.map((k, i) => [k, r[i] ?? ''])));
}
/** rows: CSV rows with Contractor, Title, Tags; ours: [{contractor, title, illegal, chain, once}]. Returns counts per tag. */
export function compare(rows, ours) {
  const by = new Map();
  for (const o of ours) { const k = norm(o.contractor) + '|' + norm(o.title); if (!by.has(k)) by.set(k, []); by.get(k).push(o); }
  const WANT = { illegal: 'illegal', chain: 'chain', once: 'unique' };
  const out = { matched: 0, rows: rows.length };
  for (const t of Object.keys(WANT)) out[t] = { both: 0, onlyTheirs: 0, onlyOurs: 0, neither: 0 };
  for (const r of rows) {
    const mine = by.get(norm(r.Contractor) + '|' + norm(r.Title)); if (!mine) continue;
    out.matched++;
    const tags = new Set(String(r.Tags).split('|').map((s) => s.trim()).filter(Boolean));
    for (const [t, theirs] of Object.entries(WANT)) {
      const a = tags.has(theirs), b = mine.some((x) => x[t]);
      out[t][a && b ? 'both' : a ? 'onlyTheirs' : b ? 'onlyOurs' : 'neither']++;
    }
  }
  return out;
}

if (process.argv[1] && process.argv[1].endsWith('check-tags.mjs')) {
  const [csv, channel = 'live'] = process.argv.slice(2);
  if (!csv) { console.log('usage: node tools/extract/check-tags.mjs <missions.csv> [live|ptu]'); process.exit(2); }
  const dc = new DataCore(readFileSync(`out/${channel}/Game2.dcb`));
  const ini = parseIni(readFileSync(`out/${channel}/global.ini`, 'utf8'));
  const r = compare(parseCsv(readFileSync(csv, 'utf8')), collectFlags(dc, ini));
  console.log(`${r.matched} of ${r.rows} list rows matched a contract by contractor and title`);
  for (const t of ['illegal', 'chain', 'once']) console.log(t.padEnd(8), `agree on ${r[t].both} tagged and ${r[t].neither} untagged; only in their list: ${r[t].onlyTheirs}; only in ours: ${r[t].onlyOurs}`);
}
