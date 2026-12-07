// The little badge in the header: does the game data this app holds match the build you have installed? Pure, so it can be tested.
// meta is data-meta.json ({ build, channel }), install is what the RSI Launcher log says ({ installs: { LIVE: { version } } }).
export const versionOf = (s) => { const m = String(s ?? '').match(/\d+(?:\.\d+)+/); return m ? m[0] : ''; };

/** Returns { tone: 'ok' | 'warn' | 'none', text, title }. */
export function syncState(meta, install) {
  const ch = String(meta?.channel || '').toUpperCase();
  const data = versionOf(meta?.build);
  if (!ch || !data) return { tone: 'none', text: 'No game data', title: 'Game data has not been downloaded yet. Press Refresh game data at the top.' };
  const have = versionOf(install?.installs?.[ch]?.version);
  if (!have) return { tone: 'none', text: `Data · ${ch} ${data}`, title: 'The launcher log does not say which build of this channel is installed, so the match cannot be checked.' };
  if (have === data) return { tone: 'ok', text: `Synced · ${ch} ${data}`, title: `Game data and the installed ${ch} build are both ${data}.` };
  return { tone: 'warn', text: `Data ${data} · game ${have}`, title: `The game data is for ${data} but ${ch} ${have} is installed. Press Refresh game data at the top.` };
}
