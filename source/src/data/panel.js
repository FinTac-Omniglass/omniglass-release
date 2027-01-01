// Game data: downloads the reputation and blueprint files from the site, one set per game channel (LIVE or PTU), and keeps the
// saved copy fresh. Text nodes only. The decisions are in sync.js.
import { CHANNELS, FILES, OPTIONAL_FILES, emptyFile, parseManifest, needed, checkFile, describeState } from './sync.js';
import { describeInstall } from './launcher.js';

const $ = (id) => document.getElementById(id);
const URL_BASE = 'https://omniglass.org/api/companion/data';

export async function initDataPanel({ invoke, onSynced = async () => {}, onChannel = () => {}, loadInstall = async () => null, defaultChannel = '' }) {
  let channel = 'live', busy = false, install = null;
  const read = async (name) => { try { return JSON.parse((await invoke('read_store', { name })) || 'null'); } catch { return null; } };
  const write = (name, obj) => invoke('write_store', { name, text: JSON.stringify(obj) });
  const get = async (qs) => { const r = await invoke('http_get', { url: URL_BASE + qs }); if (r.status !== 200) throw new Error(`server answered ${r.status}`); return r.body; };

  // An optional file that is not published, or is for another build, becomes an empty one. Any other failure keeps the saved copy.
  async function optional(f, build) {
    const r = await invoke('http_get', { url: `${URL_BASE}?name=${encodeURIComponent(f.replace('.json', ''))}&channel=${channel}` });
    if (r.status === 404) return emptyFile(build);
    if (r.status !== 200) throw new Error(`server answered ${r.status}`);
    try { checkFile(r.body, build); return r.body; } catch { return emptyFile(build); }
  }

  async function present() { const out = []; for (const f of FILES) if (await invoke('read_store', { name: f }).catch(() => null)) out.push(f); return out; }
  const show = (text, warn = false) => { $('dataState').textContent = text; $('dataState').className = 'hint' + (warn ? ' warn' : ''); };

  // What the launcher says is installed, and a warning when the downloaded data is for another build than the game.
  function showInstall(dataBuild) {
    const base = describeInstall(install, channel), game = install?.installs?.[channel.toUpperCase()]?.version || '';
    const stale = game && dataBuild && game !== dataBuild ? ` The data is for ${dataBuild}, so some results may be off until it is published.` : '';
    $('installState').textContent = base ? base + '.' + stale : '';
    $('installState').className = 'hint' + (stale ? ' warn' : '');
  }

  async function sync(force = false) {
    if (busy) return; busy = true; $('dataRefresh').disabled = true;
    install = (await loadInstall().catch(() => null)) || install;
    const meta = await read('data-meta.json');
    try {
      const m = parseManifest(await get(''));
      for (const c of CHANNELS) { const o = $('dataChannel').querySelector(`option[value="${c}"]`); if (o) { o.disabled = !m[c].available; o.textContent = c.toUpperCase() + (m[c].available ? ` ${m[c].build}` : ' (not published)'); } }
      const info = m[channel];
      showInstall(info.available ? info.build : '');
      if (force || needed(info, meta, channel, await present())) {
        if (info.available) {
          show(`Downloading ${channel.toUpperCase()} ${info.build}…`);
          const got = {};
          for (const f of FILES) { const text = await get(`?name=${encodeURIComponent(f.replace('.json', ''))}&channel=${channel}`); checkFile(text, info.build); got[f] = text; }
          for (const f of FILES) await invoke('write_store', { name: f, text: got[f] });
          for (const f of OPTIONAL_FILES) { try { await invoke('write_store', { name: f, text: await optional(f, info.build) }); } catch { /* offline half-way: the saved copy stays */ } }
          await write('data-meta.json', { channel, build: info.build, at: Date.now() });
          await onSynced();
          show(describeState({ channel, meta: { channel, build: info.build }, info }));
        } else show(describeState({ channel, meta, info }), true);
      } else show(describeState({ channel, meta, info }));
    } catch (e) { show(describeState({ channel, meta, error: String(e.message || e).replace(/^Error:\s*/, '') || 'could not reach the server' }), true); }
    finally { busy = false; $('dataRefresh').disabled = false; }
  }

  $('dataRefresh').addEventListener('click', () => sync(true));
  $('dataChannel').addEventListener('change', async () => {
    channel = $('dataChannel').value; await write('settings.json', { channel }); onChannel(channel); await sync();
  });

  return {
    async start() {
      const s = await read('settings.json');
      if (s && CHANNELS.includes(s.channel)) channel = s.channel;
      else if (CHANNELS.includes(defaultChannel)) channel = defaultChannel; // first run: the channel you launched last
      $('dataChannel').value = channel; onChannel(channel);
      await sync(true); // every start downloads the newest game data (what "Refresh game data" does), so nothing waits on a button
      setInterval(() => { sync().catch(() => {}); }, 30 * 60 * 1000); // keep the game data fresh while the app stays open
    }
  };
}
