// "Supply Run" box: your omniglass.org shopping list, still to buy, by shop. It shows whichever is newer: the list an open
// omniglass.org page handed over through the local bridge (no sign-in needed), or the one read from your profile. Text nodes only.
import { stillToBuy } from './model.js';
import { cleanSupply, fromEntries, pickSupply, supplyLines } from '../supply/model.js';

const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };

const PKEY = 'og.supply.v1';
const readPushed = () => { try { return cleanSupply(JSON.parse(localStorage.getItem(PKEY) || 'null')); } catch { return null; } };

export function initLoadwishPanel({ link, onLines }) {
  let last = { ok: false, list: [], updated: 0, message: '' }, pushed = readPushed();

  function current() { return pickSupply(pushed, last.ok ? fromEntries(last.list, last.updated) : null); }
  function paint() {
    const box = $('lwList'), cur = current(), linked = link.status().linked;
    $('lwBox').classList.toggle('hidden', !linked && !pushed);
    onLines?.({ lines: supplyLines(cur, 12), left: cur ? cur.left : 0, more: cur ? Math.max(0, cur.lines - 12) + cur.more : 0 });
    box.textContent = '';
    if (!cur) {
      $('lwState').textContent = last.message || (linked ? (last.ok ? 'Nothing to buy. On omniglass.org press + List in Item Finder, or send a build from the Avionics Lab cart.' : 'Not read yet.') : 'Open omniglass.org with the Desktop Bridge connected to hand your shopping list over.');
      return;
    }
    $('lwState').textContent = `${cur.lines} thing${cur.lines === 1 ? '' : 's'} to buy at ${cur.stops.length} shop${cur.stops.length === 1 ? '' : 's'} · ${fmt(cur.left)} aUEC`
      + (cur.more ? ` · ${cur.more} more not shown` : '')
      + (cur.source === 'browser' ? ` · from your browser ${cur.at ? new Date(cur.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}` : ` · from your profile${last.updated ? `, updated ${new Date(last.updated).toLocaleString()}` : ''}`);
    for (const g of cur.stops) {
      const sec = el('div', 'lwStop');
      sec.appendChild(el('div', 'lwShop', g.shop + (g.where ? ` — ${g.where}` : '') + (g.sys ? ` (${g.sys})` : '')));
      const ul = el('ul');
      for (const l of g.lines) {
        const li = el('li');
        li.appendChild(el('span', null, `${l.name}${l.qty > 1 ? ` ×${l.qty}` : ''}`));
        li.appendChild(el('span', 'hint', `${l.from}${l.price == null ? '' : ` · ${fmt(l.price * l.qty)} aUEC`}`));
        ul.appendChild(li);
      }
      sec.appendChild(ul); box.appendChild(sec);
    }
  }

  async function refresh() {
    if (!link.status().linked) { paint(); return; }
    $('lwRefresh').disabled = true;
    last = await link.loadwish().catch(() => ({ ok: false, list: [], updated: 0, message: 'Could not read your shopping list.' }));
    $('lwRefresh').disabled = false;
    paint();
  }
  /** A page handed the list over through the local bridge. */
  function receive(raw) {
    const s = cleanSupply(raw); if (!s) return;
    pushed = { ...s, at: s.at || Date.now() };
    try { localStorage.setItem(PKEY, JSON.stringify({ ...raw, at: pushed.at })); } catch { /* storage blocked */ }
    paint();
  }

  $('lwRefresh').addEventListener('click', refresh);
  paint();
  return { refresh, paint, receive, list: () => last.list, stillToBuy: () => stillToBuy(last.list) };
}
