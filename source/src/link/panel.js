// The "Link to my profile" box in the window. Text nodes only. All the work is in client.js; this wires it to the page.
import { createLink } from './client.js';

const $ = (id) => document.getElementById(id);
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export async function initLinkPanel({ invoke, getEvents }) {
  const link = createLink({
    post: (url, bearer, body) => invoke('http_post', { url, bearer, body }),
    load: (name) => invoke('read_store', { name }).catch(() => null),
    save: (name, text) => invoke('write_store', { name, text }),
  });
  await link.init();

  let note = '', armed = false, working = false;

  // Extra status from the website link (pages connected), set by main.js.
  let bridgeNote = '';
  function paint() {
    const s = link.status();
    $('linkOut').classList.toggle('hidden', s.linked);
    $('linkOff').classList.toggle('hidden', !s.linked);
    $('linkSync').checked = s.syncOn;
    $('linkCombat').checked = s.combatOn; $('linkCombat').disabled = !s.syncOn;
    const last = s.lastSentAt ? `last sent ${clock(s.lastSentAt)}` : 'nothing sent yet';
    const prof = s.linked ? (s.syncOn ? `Linked to your profile · ${s.pending} waiting · ${last}` : 'Linked to your profile, sending is off') : 'Not linked to a profile yet';
    $('linkState').textContent = [bridgeNote, prof].filter(Boolean).join(' · ');
    $('linkState').className = 'linkState' + (s.linked ? ' ok' : '');
    $('linkTitle').textContent = s.linked ? 'Linked with omniglass.org' : 'Link with omniglass.org';
    $('linkOff').textContent = armed ? 'Really unlink?' : 'Unlink this PC';
    $('linkMsg').textContent = note || s.error;
    $('linkMsg').className = 'hint' + ((note || s.error) ? ' warn' : '');
  }

  async function tick() {
    await link.flush();
    await link.persist();
    paint();
  }

  $('linkGo').addEventListener('click', async () => {
    if (working) return;
    working = true; $('linkGo').disabled = true; note = '';
    const r = await link.pair($('linkCode').value, 'OmniGlass Desktop');
    working = false; $('linkGo').disabled = false;
    if (r.ok) { $('linkCode').value = ''; link.enqueueAll(getEvents()); await link.persist(); tick(); }
    else note = r.message;
    paint();
  });
  $('linkCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('linkGo').click(); });

  $('linkSync').addEventListener('change', async () => {
    link.setSync($('linkSync').checked);
    if ($('linkSync').checked) link.enqueueAll(getEvents());
    await link.persist(); tick();
  });

  $('linkCombat').addEventListener('change', async () => {
    link.setCombat($('linkCombat').checked);
    if ($('linkCombat').checked) link.enqueueAll(getEvents());
    await link.persist(); tick();
  });

  $('linkOff').addEventListener('click', async () => {
    if (!armed) { armed = true; paint(); setTimeout(() => { armed = false; paint(); }, 3000); return; }
    armed = false; link.unlink(); note = 'Unlinked. Also unlink this PC on the website if you want it gone from your device list.';
    await link.persist(); paint();
  });

  // Called when the website, connected over the local link and signed in, hands over a one-time profile code.
  async function pairFromSite(code) {
    if (working || link.status().linked) return false;
    working = true; note = '';
    const r = await link.pair(code, 'OmniGlass Desktop');
    working = false;
    if (r.ok) { link.enqueueAll(getEvents()); await link.persist(); tick(); note = ''; }
    else note = r.message;
    paint();
    return r.ok;
  }

  setInterval(tick, 5000);
  setInterval(paint, 2000);
  paint();
  link.pairFromSite = pairFromSite;
  link.setBridgeNote = (t) => { bridgeNote = t || ''; paint(); };
  return link;
}
