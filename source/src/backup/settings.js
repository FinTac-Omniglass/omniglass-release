// One file that holds your settings: the blueprints you own, your watch list, your chosen ranks and your window settings.
// Your profile link (and its token) is never included. Pure functions; the app does the reading and writing.
export const BACKUP_FILES = ['owned.json', 'watch.json', 'reputation.json', 'settings.json'];
const MAX_FILE = 600_000, MAX_TOTAL = 2_000_000;

/** `files` is { 'owned.json': text|null, ... }. Returns the text of the backup. */
export function buildBackup(files, now = new Date()) {
  const out = {};
  for (const n of BACKUP_FILES) { const t = files?.[n]; if (typeof t === 'string' && t.trim() && t.length <= MAX_FILE) { try { out[n] = JSON.parse(t); } catch { /* skip a damaged file */ } } }
  return JSON.stringify({ app: 'omniglass-desktop', kind: 'settings-backup', v: 1, at: now.toISOString(), files: out }, null, 1);
}

/** Read a backup. Returns { files: { name: text } } holding only the known files, or { error }. */
export function parseBackup(text) {
  if (typeof text !== 'string' || !text.trim()) return { error: 'Nothing to restore: paste a backup or choose a file.' };
  if (text.length > MAX_TOTAL) return { error: 'That is too big to be a settings backup.' };
  let j; try { j = JSON.parse(text); } catch { return { error: 'That is not a settings backup (not valid JSON).' }; }
  if (!j || j.kind !== 'settings-backup' || j.v !== 1 || !j.files || typeof j.files !== 'object') return { error: 'That is not a settings backup from this app.' };
  const files = {};
  for (const n of BACKUP_FILES) {
    const v = j.files[n];
    if (v === undefined) continue;
    if (v === null || typeof v !== 'object') return { error: `The backup's ${n} is not in the expected shape.` };
    const t = JSON.stringify(v);
    if (t.length > MAX_FILE) return { error: `The backup's ${n} is too big.` };
    files[n] = t;
  }
  if (!Object.keys(files).length) return { error: 'The backup holds none of the files this app saves.' };
  return { files };
}
