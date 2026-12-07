// The Reputation tab. Text nodes only. The maths is in model.js; this reads/writes the app's small store and draws the ladders.
import { parseLadders, status, cleanChoices, pipsFor, factionCards } from './model.js';

const $ = (id) => document.getElementById(id);
const node = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

export async function initReputationPanel({ invoke, onChange = () => {}, onImported = () => {} }) {
  let data = { build: '', ladders: [] }, choices = {}, dir = '', at = {}; // at: when each ladder's rank was chosen, for two-way sync
  const load = (name) => invoke('read_store', { name }).catch(() => null);
  const save = (name, obj) => invoke('write_store', { name, text: JSON.stringify(obj) });

  async function reload() {
    const text = await load('factions.json');
    data = { build: '', ladders: [] };
    if (text) { try { data = parseLadders(text); } catch (e) { $('repMsg').textContent = e.message; } }
    choices = cleanChoices(choices, data.ladders);
    paint(); onChange();
  }

  // One card per faction: its ladders as rows (rank picker, pips, and what a blueprint contract needs). Unset ladders with nothing to
  // unlock stay a single short row. Filters and a search sit above the cards.
  let filter = 'all', sel = '';
  function ladderRow(l) {
    const st = status(l, choices[l.id] || '');
    const row = node('div', 'repRow' + (!st.rows.length && !st.set ? ' quiet' : ''));
    const top = node('div', 'repRowTop');
    top.append(node('span', 'repScope', l.scope || 'Standing'));
    const pips = node('div', 'pips'); pips.setAttribute('role', 'img'); pips.setAttribute('aria-label', st.set ? `Rank ${choices[l.id]}` : 'Rank not set');
    for (const p of pipsFor(l, choices[l.id] || '')) { const d = node('i', p.on ? 'on' : ''); d.title = p.name; pips.append(d); }
    const sel = node('select'); sel.setAttribute('aria-label', `Your rank with ${l.faction} (${l.scope})`);
    const none = node('option', null, 'Not set'); none.value = ''; sel.append(none);
    for (const s of l.standings) { const o = node('option', null, s.name); o.value = s.name; sel.append(o); }
    sel.value = choices[l.id] || '';
    sel.addEventListener('change', async () => { if (sel.value) choices[l.id] = sel.value; else delete choices[l.id]; at[l.id] = Date.now(); await save('reputation.json', { dir, choices, at }); paint(); onChange(); });
    top.append(pips, sel); row.append(top);
    if (st.rows.length) {
      const rows = node('ul', 'needs');
      for (const r of st.rows) { const li = node('li', st.set ? (r.ok ? 'good' : 'bad') : 'dim'); li.append(node('span', 'mark', st.set ? (r.ok ? 'OK' : 'Locked') : '·'), node('span', null, ` ${r.name}`)); rows.append(li); }
      row.append(node('p', 'hint', 'Blueprint contracts ask for:'), rows);
    }
    if (st.next) row.append(node('p', 'hint', `Next rank: ${st.next.name}`));
    return row;
  }
  function chips() {
    const host = $('repChips'); host.textContent = '';
    const n = factionCards(data.ladders, { filter: 'unlocks', choices }).length, r = factionCards(data.ladders, { filter: 'ranked', choices }).length;
    for (const [id, label] of [['all', `All (${factionCards(data.ladders, { choices }).length})`], ['unlocks', `Blueprint unlocks (${n})`], ['ranked', `Ranked (${r})`]]) {
      const b = node('button', null, label); b.type = 'button'; b.setAttribute('aria-pressed', String(filter === id));
      b.addEventListener('click', () => { filter = id; $('repUnlocks').checked = id === 'unlocks'; paint(); }); host.append(b);
    }
  }
  const primary = (f) => f.ladders.find((l) => /standing|hostil/i.test(l.scope)) || f.ladders[0];
  const unlockCount = (f) => f.ladders.reduce((n, l) => n + l.used.length, 0);
  // Left: one even row per faction (blueprint factions first). Right: every track of the picked faction with its unlock ladder.
  function ledgerRow(f) {
    const l = primary(f), row = node('div', 'ledRow' + (f.faction === sel ? ' is-selected' : ''));
    row.tabIndex = 0; row.setAttribute('role', 'button'); row.setAttribute('aria-pressed', String(f.faction === sel));
    const pips = node('div', 'pips'); pips.setAttribute('role', 'img'); pips.setAttribute('aria-label', choices[l.id] ? `Rank ${choices[l.id]}` : 'Rank not set');
    for (const p of pipsFor(l, choices[l.id] || '')) { const d = node('i', p.on ? 'on' : ''); d.title = p.name; pips.append(d); }
    const selEl = node('select'); selEl.setAttribute('aria-label', `Your rank with ${l.faction} (${l.scope})`);
    const none = node('option', null, 'Not set'); none.value = ''; selEl.append(none);
    for (const st of l.standings) { const o = node('option', null, st.name); o.value = st.name; selEl.append(o); }
    selEl.value = choices[l.id] || '';
    selEl.addEventListener('click', (e) => e.stopPropagation());
    selEl.addEventListener('change', async () => { if (selEl.value) choices[l.id] = selEl.value; else delete choices[l.id]; at[l.id] = Date.now(); sel = f.faction; await save('reputation.json', { dir, choices, at }); paint(); onChange(); });
    const n = unlockCount(f);
    row.append(node('b', 'ledName', f.faction), node('span', 'ledTrack', l.scope && l.scope !== 'Standing' ? l.scope : ''), pips, selEl, n ? node('span', 'tagSq amber', `${n} BP${n === 1 ? '' : 's'}`) : node('span'));
    const pick = () => { sel = f.faction; paint(); };
    row.addEventListener('click', pick); row.addEventListener('keydown', (e) => { if (e.target === row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pick(); } });
    return row;
  }
  function paint() {
    $('repDir').value = dir;
    const list = $('repList'), side = $('repInspect'); list.textContent = ''; side.textContent = '';
    $('repEmpty').classList.toggle('hidden', data.ladders.length > 0);
    $('repTools').classList.toggle('hidden', !data.ladders.length);
    list.parentElement.classList.toggle('hidden', !data.ladders.length);
    $('repBuild').textContent = data.build ? `Build ${data.build}` : '';
    if ($('repUnlocks').checked && filter === 'all') filter = 'unlocks';
    chips();
    const cards = factionCards(data.ladders, { q: $('repQ').value, filter, choices });
    $('repFilterNote').textContent = `${cards.length} faction${cards.length === 1 ? '' : 's'}`;
    $('repQ').placeholder = `Filter ${factionCards(data.ladders, { choices }).length} factions`;
    if (!cards.some((f) => f.faction === sel)) sel = cards[0]?.faction || '';
    let group = null;
    for (const f of cards) {
      if (group !== f.unlocks) { group = f.unlocks; list.append(node('div', 'grpH', f.unlocks ? 'Blueprint factions' : 'General factions')); }
      list.append(ledgerRow(f));
    }
    if (!cards.length) { if (data.ladders.length) list.append(node('p', 'hint pad', 'No faction matches.')); return; }
    const f = cards.find((x) => x.faction === sel);
    const head = node('div', 'inHead'), t = node('div'), n = unlockCount(f);
    t.append(node('h3', 'inTitle', f.faction), node('p', 'inSub', `${f.ladders.length} track${f.ladders.length === 1 ? '' : 's'}${n ? ` · ${n} blueprint contract rank${n === 1 ? '' : 's'}` : ''}`));
    head.append(t); side.append(head);
    for (const l of f.ladders) side.append(ladderRow(l));
  }

  $('repUnlocks').addEventListener('change', () => { filter = $('repUnlocks').checked ? 'unlocks' : 'all'; paint(); });
  $('repQ').addEventListener('input', paint);
  $('repImport').addEventListener('click', async () => {
    const d = $('repDir').value.trim();
    $('repMsg').textContent = '';
    if (!d) { $('repMsg').textContent = 'Type the folder that holds factions.json (the extractor writes it to the out folder).'; return; }
    try { await invoke('import_data', { dir: d, file: 'factions.json' }); dir = d;
      let bp = ''; try { await invoke('import_data', { dir: d, file: 'app-blueprints.json' }); } catch { bp = ' Blueprint data was not found: run node tools/extract/run.mjs app-blueprints.'; } try { await invoke('import_data', { dir: d, file: 'weapons.json' }); } catch { /* optional: weapon stats for Field Notes */ } await save('reputation.json', { dir, choices, at }); await reload(); await onImported(); if (data.ladders.length) $('repMsg').textContent = `Imported ${data.ladders.length} ladders.${bp}`; }
    catch (e) { $('repMsg').textContent = String(e); }
  });
  $('repDir').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('repImport').click(); });

  try { const s = JSON.parse((await load('reputation.json')) || '{}'); dir = typeof s.dir === 'string' ? s.dir : ''; choices = s.choices && typeof s.choices === 'object' ? s.choices : {}; at = s.at && typeof s.at === 'object' ? s.at : {}; } catch { /* start fresh */ }
  await reload();
  // Ranks chosen on the website that are newer than this PC's: [{ id, rank, at }]. Unknown ladders or ranks are skipped.
  async function applyRemote(list) {
    let n = 0;
    for (const { id, rank, at: when } of list || []) {
      const l = data.ladders.find((x) => x.id === id);
      if (!l || !(when > (at[id] || 0)) || (rank && !l.standings.some((s) => s.name === rank))) continue;
      if (rank) choices[id] = rank; else delete choices[id];
      at[id] = when; n++;
    }
    if (n) { await save('reputation.json', { dir, choices, at }); paint(); onChange(); }
    return n;
  }

  /** Show the faction that owns this ladder (used by the Blueprints tab's rank links). */
  function select(ladderId) { const l = data.ladders.find((x) => x.id === ladderId); if (!l) return; filter = 'all'; $('repUnlocks').checked = false; $('repQ').value = ''; sel = l.faction || l.scope; paint(); }

  return { reload, select, ladders: () => data.ladders, choices: () => choices, at: () => at, applyRemote };
}
