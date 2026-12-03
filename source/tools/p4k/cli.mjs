// Small command line for the p4k reader. Read-only: it never writes inside the game folder.
//   node tools/p4k/cli.mjs info
//   node tools/p4k/cli.mjs list "Data/Localization/*/global.ini"
//   node tools/p4k/cli.mjs get "Data/Localization/english/global.ini" out/global.ini
// The archive path comes from SC_P4K or the default install folder.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { P4k } from './reader.js';

const path = process.env.SC_P4K || 'C:/Program Files/Roberts Space Industries/StarCitizen/LIVE/Data.p4k';
const [cmd, a, b] = process.argv.slice(2);
const t0 = Date.now();
const p4k = new P4k(path).load();
try {
  if (cmd === 'info') {
    const m = {};
    for (const e of p4k.entries) m[e.method] = (m[e.method] || 0) + 1;
    console.log(`entries ${p4k.entries.length}, methods ${JSON.stringify(m)}, indexed in ${Date.now() - t0} ms`);
  } else if (cmd === 'list') {
    const hits = p4k.find(a || '*');
    for (const e of hits.slice(0, 200)) console.log(`${String(e.usize).padStart(11)}  ${e.name}`);
    console.log(`${hits.length} match(es)${hits.length > 200 ? ', first 200 shown' : ''}`);
  } else if (cmd === 'get' && a && b) {
    const t1 = Date.now();
    const bytes = p4k.read(a);
    mkdirSync(dirname(b), { recursive: true });
    writeFileSync(b, bytes);
    console.log(`wrote ${bytes.length} bytes to ${b} (CRC verified, ${Date.now() - t1} ms)`);
  } else {
    console.log('usage: info | list <glob> | get <name> <outfile>');
    process.exitCode = 2;
  }
} catch (err) {
  console.error('ERROR:', err.message);
  process.exitCode = 1;
} finally {
  p4k.close();
}
