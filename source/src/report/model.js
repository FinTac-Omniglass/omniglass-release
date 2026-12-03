// "Report a problem": a short block of facts about this PC and app to paste into a message to the developer. No player name,
// no tokens, no file contents, no log lines: only versions, screen and window sizes, and which parts of the app are on.
/** Windows version from the browser engine: platformVersion 13 and above is Windows 11 (Microsoft's documented rule). */
export function windowsName(platformVersion, ua) {
  const major = Number(String(platformVersion || '').split('.')[0]);
  if (Number.isFinite(major) && platformVersion) return major >= 13 ? 'Windows 11' : major > 0 ? 'Windows 10' : 'Windows (older than 10)';
  return /Windows NT 10\.0/.test(String(ua || '')) ? 'Windows 10 or 11' : 'not known';
}
/** Display scaling as Windows shows it (devicePixelRatio 1.25 -> 125%). */
export const scaling = (dpr) => (Number.isFinite(dpr) && dpr > 0 ? `${Math.round(dpr * 100)}%` : 'not known');

/** The report text. facts: { app, windows, engine, dpr, screen:[w,h], win:[w,h], view, linked, bridge, overlayKeys, game, when } */
export function reportText(f) {
  const lines = [
    'OmniGlass OS problem report',
    `App: ${f.app || 'not known'}`,
    `Windows: ${f.windows || 'not known'}`,
    `Web engine: ${f.engine || 'not known'}`,
    `Display scaling: ${scaling(f.dpr)}`,
    `Screen: ${Array.isArray(f.screen) ? f.screen.join(' × ') : 'not known'} · App window: ${Array.isArray(f.win) ? f.win.join(' × ') : 'not known'}`,
    `View open: ${f.view === 'web' ? 'OmniOps web (website inside the app)' : f.view === 'local' ? 'Local engine' : f.view || 'not known'}`,
    `Linked to a profile: ${f.linked ? 'yes' : 'no'} · Website bridge: ${f.bridge ? 'on' : 'off'}`,
    `Overlay keys: ${f.overlayKeys || 'not known'}`,
    `Game data: ${f.game || 'not known'}`,
    ...(f.webError ? [`Web view could not start: ${String(f.webError).slice(0, 160)}`] : []),
    `Time: ${f.when || new Date().toISOString()}`,
    '',
    'What happened (write here):',
    'What you expected:',
    'Does switching to another program and back fix it?',
  ];
  return lines.join('\n');
}
