// Command line for the DataForge reader. Read-only.
//   node tools/dcb/cli.mjs stats                 record counts per struct type
//   node tools/dcb/cli.mjs find <StructName> [text]   record names of that type, optionally containing text
//   node tools/dcb/cli.mjs dump <record name or id> [depth]   one record as JSON
// The database file comes from DCB or out/Game2.dcb (made with tools/p4k/cli.mjs get "Data/Game2.dcb" out/Game2.dcb).
import { readFileSync } from 'node:fs';
import { DataCore } from './reader.js';

const file = process.env.DCB || 'out/Game2.dcb';
const [cmd, a, b] = process.argv.slice(2);
const dc = new DataCore(readFileSync(file));
const recs = [...dc.records()];
const json = (v) => JSON.stringify(v, (k, x) => (typeof x === 'bigint' ? String(x) : x), 2);

if (cmd === 'stats') {
  const n = {};
  for (const r of recs) { const s = dc.structName(r.struct); n[s] = (n[s] || 0) + 1; }
  const rows = Object.entries(n).sort((x, y) => y[1] - x[1]);
  console.log(`${recs.length} records, ${rows.length} types`);
  for (const [s, c] of rows.slice(0, Number(b) || 80)) console.log(String(c).padStart(7), s);
} else if (cmd === 'find' && a) {
  const hits = recs.filter((r) => dc.structName(r.struct) === a && (!b || r.name.toLowerCase().includes(b.toLowerCase())));
  for (const r of hits.slice(0, 300)) console.log(r.name);
  console.log(`${hits.length} match(es)${hits.length > 300 ? ', first 300 shown' : ''}`);
} else if (cmd === 'dump' && a) {
  const r = recs.find((x) => x.name === a || x.id === a);
  if (!r) { console.error('No such record.'); process.exitCode = 1; }
  else console.log(json({ record: r, data: dc.recordData(r, Number(b) || 3) }));
} else {
  console.log('usage: stats [n] | find <StructName> [text] | dump <record name or id> [depth]');
  process.exitCode = 2;
}
