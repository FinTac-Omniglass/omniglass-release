// New versions of OmniGlass OS: asks the app (which asks GitHub) whether a newer signed release exists, offers it at the top of the window
// once per start, and installs it over this version on request. Text nodes only; the download, signature check and install happen in the app.
const $ = (id) => document.getElementById(id);

/** "OmniGlass OS [0.2.2]", "OmniGlass OS [0.2.2 dev]" for a dev build, or plain "OmniGlass OS" when the version is unknown. */
export function appName(version, dev = false) {
  const v = typeof version === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version) ? version : '';
  return v ? `OmniGlass OS [${v}${dev ? ' dev' : ''}]` : 'OmniGlass OS';
}

/** What to tell the player about one check: { text, offer } where offer is the newer version or ''. */
export function describeCheck(r) {
  if (!r || typeof r !== 'object') return { text: 'Could not check for a new version.', offer: '' };
  const latest = typeof r.latest === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(r.latest) ? r.latest : '';
  if (!latest) return { text: `You have the newest version (${r.current || 'unknown'}).`, offer: '' };
  return { text: `OmniGlass OS ${latest} is available (you have ${r.current || 'an older version'}).`, offer: latest };
}

/** The release notes as plain text for the pop-up: no title line, headings without #, bullets as dots, at most ~1500 characters. */
export function plainNotes(md) {
  const t = String(md || '').replace(/\r\n/g, '\n').replace(/^\s*# .*\n+/, '').replace(/^#{2,6}\s*/gm, '').replace(/^\s*[-*]\s+/gm, '• ').replace(/\n{3,}/g, '\n\n').trim();
  return t.length > 1500 ? t.slice(0, 1500).replace(/\s+\S*$/, '') + '…' : t;
}

/** Whether to open the pop-up: a newer version, not the one the player chose to skip, not already shown in this run. */
export function shouldPop(latest, skipped, shown) { return !!latest && latest !== skipped && latest !== shown; }

export const RECHECK_MS = 6 * 60 * 60 * 1000; // the app stays open all session, so look again every six hours

export function initUpdates({ invoke, listen, devBuild = false, version = '', autoDelayMs = 8000 }) {
  $('updCurrent').textContent = `This is ${appName(version, devBuild)}.`;
  if (devBuild) {
    $('updCheck').disabled = true;
    $('updMsg').textContent = 'The dev build does not update itself. Install the release to use updates.';
    return;
  }
  let busy = false, offered = '', shown = '';
  const SKIP = 'og.update.skip', lsGet = () => { try { return localStorage.getItem(SKIP) || ''; } catch { return ''; } };
  const say = (t) => { $('updMsg').textContent = t; };
  const showOffer = (v) => { offered = v; $('updOfferText').textContent = `OmniGlass OS ${v} is available. Install it now? OmniGlass closes while it installs and opens again.`; $('updOffer').classList.remove('hidden'); $('updInstall').classList.remove('hidden'); };

  function popUp(v, notes) {
    shown = v;
    $('updDlgText').textContent = `OmniGlass OS ${v} is ready (you have ${version || 'an older version'}). OmniGlass closes while it installs and opens again.`;
    $('updNotes').textContent = plainNotes(notes);
    try { if (!$('updDialog').open) $('updDialog').showModal(); } catch { /* the bar below still offers it */ }
  }

  async function check(manual) {
    if (busy) return; busy = true; $('updCheck').disabled = true;
    if (manual) say('Checking GitHub for a new version…');
    try {
      const r0 = await invoke('app_update_check'); const d = describeCheck(r0);
      if (manual || d.offer) say(d.text);
      if (d.offer) { showOffer(d.offer); if (shouldPop(d.offer, lsGet(), shown)) popUp(d.offer, r0.notes); } else $('updInstall').classList.add('hidden');
    } catch (e) { if (manual) say(String(e)); }
    busy = false; $('updCheck').disabled = false;
  }

  async function install() {
    if (busy) return; busy = true;
    for (const id of ['updCheck', 'updInstall', 'updOfferYes', 'updNow', 'updLater', 'updSkip']) $(id).disabled = true;
    const note = (t) => { say(t); $('updOfferText').textContent = t; $('updDlgText').textContent = t; };
    note(`Downloading OmniGlass OS ${offered}…`);
    try { await invoke('app_update_install'); note('Installing… OmniGlass will close and open again.'); }
    catch (e) { note(String(e)); for (const id of ['updCheck', 'updInstall', 'updOfferYes', 'updNow', 'updLater', 'updSkip']) $(id).disabled = false; busy = false; }
  }

  listen('app-update-progress', (e) => { const p = Number(e.payload); if (Number.isFinite(p)) { const t = `Downloading OmniGlass OS ${offered}… ${Math.round(p)}%`; say(t); $('updOfferText').textContent = t; } }).catch(() => {});
  $('updCheck').addEventListener('click', () => check(true));
  $('updInstall').addEventListener('click', install);
  $('updOfferYes').addEventListener('click', install);
  $('updNow').addEventListener('click', install);
  $('updLater').addEventListener('click', () => $('updDialog').close()); // the bar at the top keeps offering it; asks again in six hours and next start
  $('updSkip').addEventListener('click', () => { try { localStorage.setItem(SKIP, offered); } catch { /* ignore */ } $('updDialog').close(); $('updOffer').classList.add('hidden'); });
  $('updOfferNo').addEventListener('click', () => $('updOffer').classList.add('hidden')); // asks again next start
  setTimeout(() => check(false), autoDelayMs); // at start, quietly: only a newer version is shown
  setInterval(() => check(false), RECHECK_MS);
}
