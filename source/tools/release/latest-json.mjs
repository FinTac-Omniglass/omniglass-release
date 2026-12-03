// Makes latest.json, the file the in-app updater reads from the newest GitHub release. Run after `npm run build` (with the signing key set):
//   node tools/release/latest-json.mjs 0.2.3
// It reads the signature the build wrote next to the installer and points at the installer's name on the release
// (OmniGlass-OS-<version>-x64-setup.exe). Upload latest.json to the same release as the installer.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const REPO = 'FinTac-Omniglass/omniglass-release';
export const assetName = (v) => `OmniGlass-OS-${v}-x64-setup.exe`;

/** The updater's manifest for one Windows release. Throws on a malformed version or signature. */
export function latestJson({ version, signature, notes = '', date = new Date().toISOString() }) {
  if (!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(String(version))) throw new Error('Give the version like 0.2.3.');
  const sig = String(signature || '').trim();
  if (!/^[A-Za-z0-9+/=]{40,}$/.test(sig)) throw new Error('The signature file is empty or not a signature. Build with TAURI_SIGNING_PRIVATE_KEY set.');
  return {
    version,
    notes: String(notes).replace(/^SHA-256:.*$/m, '').trim().slice(0, 4000),
    pub_date: date,
    platforms: { 'windows-x86_64': { signature: sig, url: `https://github.com/${REPO}/releases/download/v${version}/${assetName(version)}` } },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const v = process.argv[2];
  const sigFile = `src-tauri/target/release/bundle/nsis/OmniGlass OS_${v}_x64-setup.exe.sig`;
  if (!existsSync(sigFile)) { console.error(`${sigFile} was not found. Build first, with the updater signing key set.`); process.exit(1); }
  const noteFile = [`release/notes-${v}.md`, `release-notes-${v}.md`].find((f) => existsSync(f));
  const notes = noteFile ? readFileSync(noteFile, 'utf8') : '';
  writeFileSync('latest.json', JSON.stringify(latestJson({ version: v, signature: readFileSync(sigFile, 'utf8'), notes }), null, 2) + '\n');
  console.log(`latest.json written for ${v}. Upload it to the v${v} release with ${assetName(v)}.`);
}
