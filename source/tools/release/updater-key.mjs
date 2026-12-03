// Puts the updater's PUBLIC key into src-tauri/tauri.conf.json (the app checks every update against it). Run once after making the key pair:
//   npx tauri signer generate -w %USERPROFILE%\.tauri\omniglass.key
//   node tools/release/updater-key.mjs %USERPROFILE%\.tauri\omniglass.key.pub
// Only the .pub file goes in here. The private key and its password stay on your PC and never go into git.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** The config text with the public key set. Refuses anything that looks like a private key. */
export function setPubkey(confText, pub) {
  const key = String(pub || '').trim();
  if (/secret|private/i.test(Buffer.from(key, 'base64').toString('utf8')) || /secret key/i.test(key)) throw new Error('That is the private key. Use the .pub file.');
  if (!/^[A-Za-z0-9+/=]{40,}$/.test(key)) throw new Error('That does not look like an updater public key (.pub file).');
  const c = JSON.parse(confText);
  c.plugins = c.plugins || {}; c.plugins.updater = c.plugins.updater || {}; c.plugins.updater.pubkey = key;
  const out = JSON.stringify(c, null, 2) + '\n';
  return confText.includes('\r\n') ? out.replace(/\n/g, '\r\n') : out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  if (!file || !file.endsWith('.pub')) { console.error('Give the path of the .pub file.'); process.exit(1); }
  const conf = 'src-tauri/tauri.conf.json';
  writeFileSync(conf, setPubkey(readFileSync(conf, 'utf8'), readFileSync(file, 'utf8')));
  console.log('Updater public key set in src-tauri/tauri.conf.json. Commit that file.');
}
