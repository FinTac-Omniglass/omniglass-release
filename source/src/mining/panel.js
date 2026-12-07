// The Minerals tab: search an ore, see what it asks of your laser, the best laser, modules and ships for it, which deposits can hold it
// and where it turns up, and pin it to the overlay. Text nodes only.
import { parseMining, depositsWith, placesWith, browse, kindsOf, groupVariants, formOf, baseName } from './model.js';
import { needsOf, rankLasers, rankModules, shipsBySize, tipsFor, fxText, fxTone, FX_LABEL, SIZE_NOTE } from './advice.js';

const $ = (id) => document.getElementById(id);
const node = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const SHIPS = 6;
const pct = (n) => `${Math.round(n * 10) / 10}`;

function stat(label, value, tone, hint) {
  const d = node('div', `stat ${tone || ''}`.trim()); const v = node('b', null, value);
  d.append(node('span', null, label), v); if (hint) d.title = hint; return d;
}
function fxLine(cls, name, fx, extra) {
  const li = node('li', cls); li.append(node('b', null, name));
  const wrap = node('span', 'fx');
  const parts = Object.keys(FX_LABEL).filter((k) => fx[k]);
  parts.forEach((k, i) => { const s = node('span', fxTone(k, fx[k]), `${fx[k] > 0 ? '+' : '−'}${Math.abs(Math.round(fx[k] * 10) / 10)}% ${FX_LABEL[k].toLowerCase()}`); wrap.append(s); if (i < parts.length - 1) wrap.append(document.createTextNode(' · ')); });
  if (!parts.length) wrap.textContent = fxText(fx);
  li.append(wrap); if (extra) li.append(node('div', 'hint', extra)); return li;
}

export async function initMiningPanel({ invoke, watch = { has: () => false, toggle: async () => {} } }) {
  let data = null;

  async function reload() {
    const text = await invoke('read_store', { name: 'mining.json' }).catch(() => null);
    data = null; $('minMsg').textContent = '';
    if (text) { try { data = parseMining(text); } catch (e) { $('minMsg').textContent = e.message; } }
    paint();
  }

  function setup(card, el) {
    const gear = data.gear, hasGear = gear.lasers.length > 0;
    if (!hasGear) { card.append(node('p', 'hint', 'Laser and module advice appears after you press "Refresh game data" once (this build adds that to the mining file).')); return; }
    const lasers = rankLasers(gear, el, 2), ships = shipsBySize(gear), mods = rankModules(gear, el);
    card.append(node('h4', null, 'Best setup for this ore'));
    for (const size of Object.keys(lasers).sort()) {
      const sec = node('div', 'setup');
      sec.append(node('div', 'setupHead', `S${size} laser · ${SIZE_NOTE[size] || ''}`));
      const fits = (ships[size] || []).slice(0, SHIPS).map((s) => (s.count > 1 ? `${s.name} (×${s.count})` : s.name));
      if (fits.length) sec.append(node('div', 'hint', `Fits: ${fits.join(', ')}${(ships[size] || []).length > SHIPS ? ` +${ships[size].length - SHIPS} more` : ''}`));
      const ul = node('ul');
      lasers[size].forEach((l, i) => ul.append(fxLine(i ? 'dim' : 'top', `${i ? '' : '★ '}${l.name}`, l.fx, `${l.slots} module slot${l.slots === 1 ? '' : 's'}${l.why ? ` · ${l.why}` : ''}`)));
      sec.append(ul); card.append(sec);
    }
    if (mods.passive.length || mods.active.length) {
      const sec = node('div', 'setup'); sec.append(node('div', 'setupHead', 'Modules (fit any laser with a free slot)'));
      const ul = node('ul');
      for (const m of mods.passive) ul.append(fxLine('top', `${m.name} · passive`, m.fx));
      for (const m of mods.active) ul.append(fxLine('top', `${m.name} · active, ${m.charges} uses`, m.fx));
      sec.append(ul); card.append(sec);
    }
  }

  // Left: one row per mineral (its forms folded together), grouped by how it is mined. Right: the picked mineral in full.
  let group = 'all', sort = 'name', sel = '';
  const GROUPS = [['all', 'All'], ['ship', 'Ship rocks'], ['hand', 'Hand & ROC'], ['watch', 'Watching']];
  const ORDER = [['name', 'Name'], ['resistance', 'Resistance'], ['instability', 'Instability']];
  const KIND = { ship: 'Ship rocks', hand: 'Hand & ROC' };
  function chips(host, list, cur, set) {
    host.textContent = '';
    for (const [id, label] of list) { const b = node('button', null, label); b.type = 'button'; b.setAttribute('aria-pressed', String(id === cur)); b.addEventListener('click', () => { set(id); paint(); }); host.append(b); }
  }
  // A number with a small fill bar behind it; share is 0 to 1.
  function bar(text, share, tone) {
    const td = node('td', 'cBar'); const track = node('span', 'micro ' + (tone || '')); const fill = node('i');
    fill.style.width = `${Math.round(Math.max(0, Math.min(1, share)) * 100)}%`; track.append(fill);
    td.append(node('span', 'num', text), track); return td;
  }
  function starBtn(g) {
    const on = g.els.some((e) => watch.has(e.key));
    const star = node('button', 'star' + (on ? ' on' : ''), on ? '★' : '☆');
    star.type = 'button'; star.title = on ? 'Watching: shown on the overlay and the Events watchlist. Click to stop.' : 'Watch: show it on the overlay and the Events watchlist';
    star.setAttribute('aria-pressed', String(on));
    star.addEventListener('click', async (e) => { e.stopPropagation(); const el = g.els.find((x) => watch.has(x.key)) || g.els[0]; await watch.toggle(el.key); paint(); });
    return star;
  }
  function paint() {
    const list = $('minList'), side = $('minInspect'); list.textContent = ''; side.textContent = '';
    $('minEmpty').classList.toggle('hidden', !!data);
    $('minTools').classList.toggle('hidden', !data);
    list.parentElement.classList.toggle('hidden', !data);
    if (!data) { $('minCount').textContent = ''; return; }
    const q = $('minQ').value.trim();
    chips($('minGroups'), GROUPS, group, (v) => { group = v; });
    chips($('minSort'), ORDER, sort, (v) => { sort = v; });
    const kinds = kindsOf(data);
    const rows = groupVariants(browse(data, { q, group, sort, watching: (k) => watch.has(k) }), kinds);
    $('minCount').textContent = `${rows.length} mineral${rows.length === 1 ? '' : 's'}${data.build ? ` · build ${data.build}` : ''}`;
    if (!rows.length) { list.append(node('p', 'hint pad', group === 'watch' ? 'Nothing watched yet. Press ☆ on a mineral to watch it.' : 'No mineral matches.')); return; }
    const key = (g) => g.els[0].key;
    if (!rows.some((g) => key(g) === sel)) sel = key(rows.find((g) => /^quantan?i/i.test(g.base)) || rows[0]);
    const maxI = Math.max(1, ...data.elements.map((e) => e.instability)), maxR = Math.max(0.01, ...data.elements.map((e) => Math.abs(e.resistance)));
    const table = node('table', 'data-table'), thead = node('thead'), hr = node('tr');
    for (const h of ['', 'Mineral', 'Resistance', 'Instability', 'Mined by']) hr.append(node('th', null, h));
    thead.append(hr); table.append(thead);
    // With the plain name order, ship rocks and hand/ROC minerals sit under their own headings.
    const sections = sort === 'name' && group === 'all' ? ['ship', 'hand'].map((k) => [KIND[k], rows.filter((g) => g.kinds[0] === k)]).filter(([, r]) => r.length) : [['', rows]];
    for (const [title, part] of sections) {
      const tb = node('tbody');
      if (title) { const tr = node('tr', 'grpRow'), th = node('th', null, `${title} · ${part.length}`); th.colSpan = 5; tr.append(th); tb.append(tr); }
      for (const g of part) {
        const el = g.els[0], n = needsOf(el);
        const tr = node('tr', key(g) === sel ? 'is-selected' : ''); tr.tabIndex = 0; tr.setAttribute('aria-selected', String(key(g) === sel));
        const c0 = node('td', 'cStar'); c0.append(starBtn(g));
        const name = node('td', 'cName'); name.append(node('span', null, g.base));
        for (const e of g.els) { const f = formOf(e.name); if (f) name.append(node('span', 'tagSq dim', f.charAt(0).toUpperCase() + f.slice(1).toLowerCase())); }
        const by = node('td'); for (const k of g.kinds) by.append(node('span', 'tagSq dim', k === 'hand' ? 'Hand / ROC' : 'Ship'));
        tr.append(c0, name, bar(`${n.r > 0 ? '+' : ''}${n.r}`, Math.abs(el.resistance) / maxR, n.hard ? 'bad' : n.easy ? 'good' : ''), bar(String(n.i), el.instability / maxI, n.volatile ? 'bad' : n.touchy ? 'warn' : 'good'), by);
        const pick = () => { sel = key(g); paint(); };
        tr.addEventListener('click', pick); tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
        tb.append(tr);
      }
      table.append(tb);
    }
    list.append(table);
    const g = rows.find((x) => key(x) === sel);
    const head = node('div', 'inHead'), t = node('div');
    t.append(node('h3', 'inTitle', g.base), node('p', 'inSub', g.kinds.map((k) => KIND[k]).join(' · ')));
    head.append(t, starBtn(g)); side.append(head);
    for (const el of g.els) {
      if (g.els.length > 1) side.append(node('h4', 'inH', el.name));
      side.append(full(el));
    }
    side.append(node('p', 'hint foot', 'Chances are what the game files allow a rock to hold, not live spawn rates.'));
  }
  // The full detail for one mineral (what it needs, best setup, deposits, places).
  function full(el) {
    const card = node('div', 'minFull');
      const n = needsOf(el);

      const st = node('div', 'stats');
      st.append(stat('Resistance', `${n.r > 0 ? '+' : ''}${n.r}`, n.hard ? 'bad' : n.easy ? 'good' : '', 'How hard the ore is to break. Higher needs more laser power; negative eases it.'));
      st.append(stat('Instability', String(n.i), n.volatile ? 'bad' : n.touchy ? 'warn' : 'good', 'How likely the rock is to burst when overcharged.'));
      st.append(stat('Charge window', `${pct((el.window.mid || 0) * 100)}% ±${pct((el.window.jitter || 0) * 100)}`, n.narrow ? 'warn' : '', n.narrow ? 'A narrow optimal window: harder to hold the charge in range.' : 'Where the optimal charge sits.'));
      if (el.explosion) st.append(stat('Explosion', `×${el.explosion}`, n.blast ? 'bad' : '', 'How violently the rock bursts.'));
      card.append(st);

      const ds = depositsWith(data, el.key);
      const tips = tipsFor(el, data.gear, ds); if (tips.length) { const ul = node('ul', 'tips'); for (const t of tips) ul.append(node('li', null, t)); card.append(ul); }
      setup(card, el);

      if (ds.length) {
        // The game files repeat the same deposit with identical numbers (per body); show each distinct row once with a count.
        const rows = new Map();
        for (const d of ds) { const k = `${d.deposit}|${d.min}|${d.max}|${d.p}`; const r = rows.get(k); if (r) r.n++; else rows.set(k, { ...d, n: 1 }); }
        const det = node('details'); det.append(node('summary', null, `Deposit types (${rows.size})`));
        const ul = node('ul');
        for (const d of rows.values()) ul.append(node('li', 'dim', `${d.deposit}: ${pct(d.min)}–${pct(d.max)}% of the rock, ${Math.round(d.p * 100)}% chance${d.n > 1 ? ` (${d.n} variants)` : ''}`));
        det.append(ul); card.append(det);
      }
      const ps = placesWith(data, el.key);
      if (ps.length) {
        const det = node('details'); det.open = true; det.append(node('summary', null, `Where it turns up (${ps.length}, best first)`));
        const ul = node('ul'); for (const p of ps.slice(0, 12)) ul.append(node('li', 'dim', p.place)); if (ps.length > 12) ul.append(node('li', 'dim', `${ps.length - 12} more`));
        det.append(ul); card.append(det);
      }
      return card;
  }

  $('minQ').addEventListener('input', paint);
  await reload();
  return { reload, paint, data: () => data };
}
