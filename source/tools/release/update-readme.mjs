// Puts the newest release's patch notes into the releases repository's README, between the two marker comments
//   <!-- latest-release:start -->  ...  <!-- latest-release:end -->
// Used by the release workflow after the release is published:
//   node tools/release/update-readme.mjs <README.md> <release/notes-X.Y.Z.md> <X.Y.Z> [YYYY-MM-DD]
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const START = '<!-- latest-release:start -->';
export const END = '<!-- latest-release:end -->';

/** The README section for one release: a heading with the version and date, then the notes (their headings moved down). */
export function renderLatest(version, notes, date) {
  if (!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(String(version))) throw new Error('Give the version like 1.4.2.');
  const body = String(notes || '').replace(/\r\n/g, '\n').replace(/^# .*\n+/, '').replace(/^(#{2,5}) /gm, (m, h) => h + '# ').trim();
  if (!body) throw new Error('The patch notes are empty.');
  return `## Latest release: ${version}${date ? ` <sub>(${date})</sub>` : ''}\n\n${body}\n\n[All releases and downloads](../../releases)`;
}

/** The README text with the section between the markers replaced. Throws when the markers are missing. */
export function updateReadme(readme, version, notes, date) {
  const a = readme.indexOf(START), b = readme.indexOf(END);
  if (a < 0 || b < a) throw new Error(`README has no ${START} ... ${END} markers.`);
  return readme.slice(0, a + START.length) + '\n' + renderLatest(version, notes, date) + '\n' + readme.slice(b);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [readme, notes, version, date = new Date().toISOString().slice(0, 10)] = process.argv.slice(2);
  if (!readme || !notes || !version) { console.error('usage: node update-readme.mjs <README.md> <notes.md> <version> [date]'); process.exit(2); }
  writeFileSync(readme, updateReadme(readFileSync(readme, 'utf8'), version, readFileSync(notes, 'utf8'), date));
  console.log(`README now shows ${version}.`);
}
