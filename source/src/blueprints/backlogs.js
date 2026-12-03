// Works out owned blueprints from the player's archived logs. The app asks Rust for the "Received Blueprint" lines of each
// archived log (read-only); this turns those lines into blueprint names and remembers which files were already read.
export const doneKey = (channel) => `og.oldLogs.${String(channel).toUpperCase()}`;
export const parseDone = (text) => { try { const a = JSON.parse(text); return Array.isArray(a) ? a.filter((x) => typeof x === 'string').slice(-400) : []; } catch { return []; } };
export function namesFromFiles(files, createParser) {
  const names = [];
  for (const f of files || []) {
    const p = createParser(); // one parser per file keeps its de-duplication from mixing sessions
    for (const line of f.lines || []) for (const ev of p.feed(line)) if (ev.type === 'blueprint' && ev.name) names.push(ev.name);
  }
  return names;
}
