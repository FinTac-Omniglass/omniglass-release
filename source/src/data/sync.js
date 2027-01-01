// Pure helpers for downloading the game data from the site. No network or file access here, so they are easy to test.
export const CHANNELS = ['live', 'ptu'];
export const FILES = ['factions.json', 'app-blueprints.json', 'mining.json'];
// Weapon and component stats and item name tags for Field Notes. A channel may not have it: the app then keeps an empty one, so numbers
// from another channel or build never stay behind.
export const OPTIONAL_FILES = ['weapons.json'];
export const emptyFile = (build) => JSON.stringify({ v: 1, build, items: [], components: [], names: {}, illegal: {} });

/** Read the site's manifest. Understands the newer per-channel layout and the older single-build one. Throws a plain message. */
export function parseManifest(text) {
  let j; try { j = JSON.parse(text); } catch { throw new Error('The data server sent something that is not valid JSON.'); }
  if (!j || typeof j !== 'object') throw new Error('The data server sent an unexpected reply.');
  const out = {};
  if (j.channels && typeof j.channels === 'object') {
    for (const c of CHANNELS) { const x = j.channels[c]; out[c] = { build: typeof x?.build === 'string' ? x.build : '', available: !!(x && x.available && x.build) }; }
  } else {
    out.live = { build: typeof j.build === 'string' ? j.build : '', available: typeof j.build === 'string' && j.build !== '' };
    out.ptu = { build: '', available: false };
  }
  return out;
}

export const MAX_AGE_MS = 12 * 60 * 60 * 1000;

/** True when this channel's files must be downloaded: nothing saved yet, another channel saved, a different build, a file missing,
 *  or a saved copy older than 12 hours (data can be re-published under the same build). A copy with no time stamp counts as old. */
export function needed(info, meta, channel, present, now = Date.now()) {
  if (!info || !info.available) return false;
  if (!meta || meta.channel !== channel || meta.build !== info.build) return true;
  if (FILES.some((f) => !present.includes(f))) return true;
  return !(typeof meta.at === 'number') || now - meta.at > MAX_AGE_MS;
}

/** Check a downloaded file before it is saved: an object that carries the build the manifest promised. */
export function checkFile(text, build) {
  let j; try { j = JSON.parse(text); } catch { throw new Error('A downloaded file was not valid JSON.'); }
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('A downloaded file had the wrong shape.');
  if (j.build !== build) throw new Error('A downloaded file is from a different build than the server announced. Try again in a minute.');
  return j;
}

/** Point a Game.log path at the other channel's folder (…\LIVE\Game.log ↔ …\PTU\Game.log). Other paths are left alone. */
export function swapChannelPath(path, channel) {
  const to = channel === 'ptu' ? 'PTU' : 'LIVE';
  return String(path).replace(/([\\/])(LIVE|PTU)([\\/][^\\/]*)$/i, (m, a, b, c) => a + to + c);
}

export function describeState({ channel, meta, info, error }) {
  const name = channel.toUpperCase();
  if (error) return meta?.build && meta.channel === channel ? `${name} ${meta.build} (saved copy; ${error})` : `${name}: ${error}`;
  if (!info?.available) return `${name} data is not published yet.`;
  return meta?.channel === channel && meta.build === info.build ? `${name} ${info.build} (up to date)` : `${name} ${info.build}`;
}
