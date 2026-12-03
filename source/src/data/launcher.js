// Reads what the RSI Launcher log says about your installs: which channel you launched last, where each channel is installed, and the
// public version label of each ("4.10.3-live.13165946": version, channel and changelist). Pure parsing; the app reads the file.
const LAUNCH = /\[Launcher::launch\] Launching Star Citizen ([A-Z][A-Z0-9-]*) from \((.+?)\)\s*$/;
const PATCHED = /\[PatcherPhase\] Delta update completed \(SC ([A-Z][A-Z0-9-]*) (\d+(?:\.\d+)+)-([a-z-]+)\.(\d+)\) in (.+?)\s*$/;
const MAX_DIR = 260;

/** Parse the end of the launcher log. Later lines win. Returns { last: {channel, dir} | null, installs: { LIVE: {version, tag, changelist, dir}, ... } }. */
export function parseLauncher(text) {
  const installs = {}; let last = null;
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const m = raw.match(/"\[main\]\[(?:info|error)\] *": *"(.*)"\s*\}?,?\s*$/);
    const line = (m ? m[1] : raw).replace(/\\\\/g, '\\');
    let x;
    if ((x = line.match(LAUNCH))) { if (x[2].length <= MAX_DIR) last = { channel: x[1], dir: x[2] }; }
    else if ((x = line.match(PATCHED))) {
      if (x[5].length <= MAX_DIR) installs[x[1]] = { version: x[2], tag: x[3], changelist: x[4], dir: x[5] };
    }
  }
  // a launch line also tells us a folder, even if the log has no patcher line for it
  if (last && !installs[last.channel]) installs[last.channel] = { version: '', tag: '', changelist: '', dir: last.dir };
  else if (last && installs[last.channel] && !installs[last.channel].dir) installs[last.channel].dir = last.dir;
  return { last, installs };
}

/** The Game.log path for a channel, or '' when the launcher has not told us where that channel lives. */
export const gameLogFor = (info, channel) => { const d = info?.installs?.[String(channel).toUpperCase()]?.dir; return d ? d.replace(/[\\/]+$/, '') + '\\Game.log' : ''; };

/** One short line for the data bar. */
export function describeInstall(info, channel) {
  const i = info?.installs?.[String(channel).toUpperCase()];
  if (!i) return '';
  return i.version ? `Installed ${channel.toUpperCase()}: ${i.version} (changelist ${i.changelist})` : `Installed ${channel.toUpperCase()}: found, version not in the launcher log`;
}
