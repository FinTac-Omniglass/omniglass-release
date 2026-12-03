// "Squad & pins" box: join or make a squad code, see your squad, and keep location pins (synced with omniglass.org).
// The app updates the squad every minute while linked, on its own (the website does not need to be open). Text nodes only.
import { newCode, cleanCode, showCode, beatBody, parseSquad, memberLine, parsePins, pinLine, togglePin } from './model.js';

const $ = (id) => document.getElementById(id);
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
const KEY = 'og.squad.app.v1';
const read = () => { try { return cleanCode(JSON.parse(localStorage.getItem(KEY) || '{}').code); } catch { return ''; } };
const write = (code) => { try { localStorage.setItem(KEY, JSON.stringify({ code })); } catch { /* storage blocked */ } };

export function initSquadPanel({ link, getSnap, onLines }) {
  let code = read(), squad = { code: '', members: [] }, pins = { pins: [], rows: [], here: null, places: [] }, msg = '', timer = null, asked = false;

  function lines() {
    const mine = squad.members.find((m) => m.me), now = Date.now();
    return { squad: code ? squad.members.filter((m) => !m.me).map((m) => memberLine(m, mine?.shard || '', now)) : [], pins: pins.rows.slice(0, 8).map(pinLine), code: showCode(code) };
  }
  function paint() {
    const linked = link.status().linked;
    $('sqBox').classList.toggle('hidden', !linked);
    onLines?.(linked ? lines() : { squad: [], pins: [], code: '' });
    if (!linked) return;
    $('sqJoinBar').classList.toggle('hidden', Boolean(code));
    $('sqInBar').classList.toggle('hidden', !code);
    $('sqCode').textContent = code ? `Squad ${showCode(code)}` : '';
    $('sqMsg').textContent = msg;
    const ul = $('sqList'); ul.textContent = '';
    const mine = squad.members.find((m) => m.me);
    for (const m of code ? squad.members : []) {
      const l = memberLine(m, mine?.shard || '', Date.now()), li = el('li', l.tone === 'warn' ? 'got' : null);
      li.appendChild(el('span', null, l.label)); li.appendChild(el('span', 'hint', l.detail)); ul.appendChild(li);
    }
    $('pinHere').textContent = pins.here ? `Measured from ${pins.here}, the place the game last announced.` : 'Distances show once the game announces where you are.';
    const pl = $('pinList'); pl.textContent = '';
    for (const r of pins.rows) {
      const l = pinLine(r), li = el('li');
      li.appendChild(el('span', null, l.label)); li.appendChild(el('span', 'hint', l.detail || '—'));
      const x = el('button', 'linkish', 'unpin'); x.type = 'button'; x.addEventListener('click', () => savePins(togglePin(pins.pins, r.name))); li.appendChild(x);
      pl.appendChild(li);
    }
    if (!pins.rows.length) pl.appendChild(el('li', 'hint', 'No pins yet. Pin your home station, a refinery or a mining spot.'));
    const dl = $('pinPlaces');
    if (dl.childElementCount !== pins.places.length) { dl.textContent = ''; for (const p of pins.places) { const o = el('option'); o.value = p; dl.appendChild(o); } }
  }

  async function beat() {
    if (!link.status().linked) return paint();
    if (!code && !asked) { asked = true; const r = await link.squad({ op: 'mine' }); const c = r.status === 200 ? cleanCode(JSON.parse(r.body || '{}').code) : ''; if (c) { code = c; write(c); } }
    if (code) {
      const r = await link.squad(beatBody(code, getSnap()));
      if (r.status === 200) { squad = parseSquad(r.body); msg = ''; }
      else msg = r.status === 409 ? 'That squad is full (12 pilots).' : r.status === 404 ? 'The website does not have squads yet.' : r.status ? 'The squad could not be updated right now.' : 'Offline: will try again.';
    }
    await refreshPins();
    paint();
  }
  async function refreshPins(body = {}) {
    const here = getSnap()?.live?.where?.name || '';
    const r = await link.pins({ ...body, here });
    if (r.status === 200) pins = parsePins(r.body);
  }
  async function savePins(list) { pins.pins = list; await refreshPins({ pins: list }); paint(); }

  function start() { clearInterval(timer); beat(); timer = setInterval(beat, 60000); }
  $('sqJoin').addEventListener('click', () => { const c = cleanCode($('sqInput').value); if (!c) { msg = 'A squad code is 6 letters and digits.'; paint(); return; } code = c; write(c); $('sqInput').value = ''; beat(); });
  $('sqMake').addEventListener('click', () => { code = newCode(); write(code); beat(); });
  $('sqLeave').addEventListener('click', async () => { const c = code; code = ''; squad = { code: '', members: [] }; write(''); asked = true; paint(); await link.squad({ op: 'leave', code: c }); });
  $('sqCopy').addEventListener('click', () => { navigator.clipboard?.writeText(showCode(code)).catch(() => {}); });
  $('pinGo').addEventListener('click', () => { const v = $('pinInput').value.trim(); if (!v) return; const hit = pins.places.find((p) => p.toLowerCase() === v.toLowerCase()); if (pins.places.length && !hit) { msg = 'Pick a location from the list.'; paint(); return; } $('pinInput').value = ''; savePins(togglePin(pins.pins, hit || v)); });
  start();
  return { refresh: beat, paint };
}
