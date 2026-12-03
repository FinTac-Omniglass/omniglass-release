// The Blueprints tab. Text nodes only. Maths in model.js.
import { parseBlueprints, ownedNames, search, typesOf, gradesOf, contractsFor, TAG_LABEL, slotLabel, chanceStep, rowSummary } from './model.js';
import { parseImport, recognise, toJson, toCsv } from './owned.js';

const $ = (id) => document.getElementById(id);
const node = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const SHOWN = 150;
const LABEL = { open: 'CAN TAKE', locked: 'LOCKED', unset: 'SET RANK', owned: 'OWNED', none: 'NO CONTRACT' };
const TONE = { open: 'good', locked: 'bad', unset: 'dim', owned: 'good', none: 'dim' };

export async function initBlueprintPanel({ invoke, getEvents, getLadders, getChoices, watch = { has: () => false, toggle: async () => {} }, owned: ownedApi = null, gotoRank = () => {} }) {
  let data = { build: '', items: [] }, sel = '';

  async function reload() {
    const text = await invoke('read_store', { name: 'app-blueprints.json' }).catch(() => null);
    data = { build: '', items: [], tr: {}, sp: {}, tn: {}, rd: {} };
    if (text) { try { data = parseBlueprints(text); } catch (e) { $('bpMsg').textContent = e.message; } }
    const sel = $('bpType'), cur = sel.value;
    sel.textContent = '';
    const all = node('option', null, 'Any type'); all.value = ''; sel.append(all);
    for (const t of typesOf(data.items)) { const o = node('option', null, slotLabel(t)); o.value = t; sel.append(o); }
    sel.value = typesOf(data.items).includes(cur) ? cur : '';
    const gs = $('bpGrade'), gcur = gs.value; gs.textContent = '';
    const gall = node('option', null, 'Any grade'); gall.value = ''; gs.append(gall);
    for (const g of gradesOf(data.items)) { const o = node('option', null, 'Grade ' + g); o.value = g; gs.append(o); }
    gs.value = gradesOf(data.items).includes(gcur) ? gcur : '';
    paint();
  }

  const chance = (p) => { const w = node('span', 'dropCell'); const bar = node('span', `chance s${chanceStep(p)}`); bar.append(node('i')); w.append(bar, node('span', 'num', p > 0 ? `${Math.round(p * 100)}%` : '–')); return w; };
  function star(i, big) {
    const on = watch.has(i.key), w = node('button', (big ? 'watchBtn' : 'star') + (on ? ' on' : ''), big ? (on ? '★ Watching' : '☆ Watch') : (on ? '★' : '☆'));
    w.type = 'button'; w.setAttribute('aria-pressed', String(on)); w.title = on ? 'Watching: shown on the HUD overlay. Click to stop.' : 'Watch: show this blueprint on the HUD overlay';
    w.addEventListener('click', async (e) => { e.stopPropagation(); await watch.toggle(i.key); paint(); });
    return w;
  }
  function paint() {
    const list = $('bpList'), side = $('bpInspect'); list.textContent = ''; side.textContent = '';
    $('bpEmpty').classList.toggle('hidden', data.items.length > 0);
    list.parentElement.classList.toggle('hidden', !data.items.length);
    if (!data.items.length) { $('bpCount').textContent = ''; return; }
    const owned = ownedApi ? new Set(ownedApi.map().keys()) : ownedNames(getEvents()), ladders = getLadders(), choices = getChoices();
    const hits = search(data.items, { q: $('bpQ').value, type: $('bpType').value, grade: $('bpGrade').value, notOwned: $('bpNot').checked, onlyOwned: $('bpOwn').checked, owned, onlyContracts: $('bpOnly').checked });
    $('bpCount').textContent = `${hits.length} shown · ${owned.size} owned${data.build ? ` · build ${data.build}` : ''}`;
    $('bpQ').placeholder = `Search ${data.items.length.toLocaleString()} blueprints`;
    const shown = hits.slice(0, SHOWN);
    if (!shown.some((i) => i.key === sel)) sel = shown[0]?.key || '';
    const table = node('table', 'data-table'), thead = node('thead'), hr = node('tr');
    for (const h of ['', 'Blueprint', 'Type', 'Grade', 'Top drop', 'Status']) hr.append(node('th', null, h));
    thead.append(hr); const tb = node('tbody'); table.append(thead, tb);
    let picked = null, pickedCs = [];
    for (const i of shown) {
      const cs = contractsFor(i, ladders, choices), has = owned.has(i.key), sum = rowSummary(cs, has);
      const tr = node('tr', i.key === sel ? 'is-selected' : ''); tr.tabIndex = 0; tr.setAttribute('aria-selected', String(i.key === sel));
      const c0 = node('td', 'cStar'); if (!has) c0.append(star(i, false));
      const st = node('td'); st.append(node('span', `tagSq ${TONE[sum.state]}`, LABEL[sum.state]));
      const drop = node('td'); if (cs.length) drop.append(chance(sum.top));
      tr.append(c0, node('td', 'cName', i.n), node('td', 'dim', slotLabel(i.t)), node('td', 'num', i.g || '–'), drop, st);
      const pick = () => { sel = i.key; paint(); };
      tr.addEventListener('click', pick); tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
      tb.append(tr);
      if (i.key === sel) { picked = i; pickedCs = cs; }
    }
    list.append(table);
    if (hits.length > SHOWN) list.append(node('p', 'hint pad', `${hits.length - SHOWN} more. Narrow the search.`));
    if (!hits.length) { list.append(node('p', 'hint pad', 'No blueprint matches.')); return; }
    inspect(side, picked, pickedCs, owned.has(picked.key), ladders);
  }
  // The right-hand pane: one blueprint and every contract that can reward it, split by whether you can take it now.
  function inspect(side, i, cs, has, ladders) {
    const head = node('div', 'inHead'), t = node('div');
    t.append(node('h3', 'inTitle', i.n), node('p', 'inSub', [slotLabel(i.t), i.g ? `Grade ${i.g}` : ''].filter(Boolean).join(' · ')));
    head.append(t, has ? node('span', 'tagSq good', 'OWNED') : star(i, true));
    side.append(head);
    if (!cs.length) { side.append(node('p', 'hint', 'No contract in the game files rewards this one.')); return; }
    const groups = [['open', 'Available now'], ['unset', 'Set your rank to check'], ['locked', 'Rank-gated']];
    for (const [state, title] of groups) {
      const rows = cs.filter((c) => c.state === state); if (!rows.length) continue;
      side.append(node('h4', `inH ${TONE[state]}`, `${title} (${rows.length})`));
      const ul = node('ul', 'drops');
      for (const c of rows) {
        const li = node('li', TONE[state]);
        const top = node('div', 'dropTop'); top.append(node('b', null, c.t), chance(c.p));
        const meta = node('div', 'dropMeta');
        meta.append(node('span', null, [c.c, c.w].filter(Boolean).join(' · ')));
        for (const tag of c.f) meta.append(node('span', 'tagSq ' + (tag === 'illegal' ? 'bad' : 'dim'), TAG_LABEL[tag]));
        li.append(top, meta);
        for (const n of c.need) {
          const l = ladders.find((x) => x.id === n.l);
          const b = node('button', 'linkish', `${l ? l.faction + ' · ' : ''}${n.r} →`); b.type = 'button'; b.title = 'Open this faction in Reputation';
          b.addEventListener('click', () => gotoRank(n.l));
          const row = node('div', 'dropNeed'); row.append(node('span', 'dim', 'Needs '), b); li.append(row);
        }
        ul.append(li);
      }
      side.append(ul);
    }
  }

  // "Owned only" and "Not received yet" are opposites: switching one on switches the other off
  $('bpOwn').addEventListener('change', () => { if ($('bpOwn').checked) $('bpNot').checked = false; });
  $('bpNot').addEventListener('change', () => { if ($('bpNot').checked) $('bpOwn').checked = false; });
  for (const id of ['bpQ', 'bpType', 'bpGrade', 'bpOwn', 'bpNot', 'bpOnly']) $(id).addEventListener(id === 'bpQ' ? 'input' : 'change', paint);
  for (const b of $('bpSeg').querySelectorAll('button')) b.addEventListener('click', () => {
    const f = b.dataset.f;
    $('bpOwn').checked = f === 'own'; $('bpNot').checked = f === 'not'; $('bpOnly').checked = f === 'only';
    for (const x of $('bpSeg').querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
    paint();
  });
  $('bpBackupBtn').addEventListener('click', () => { const d = $('bpBackup'); d.open = !d.open; $('bpBackupBtn').setAttribute('aria-expanded', String(d.open)); });
  $('bpPick').addEventListener('click', () => $('bpFile').click());
  // Export and import. Imports only add; names the blueprint data does not know are listed and skipped.
  const say = (t, warn = false) => { $('bpShareMsg').textContent = t; $('bpShareMsg').className = 'hint' + (warn ? ' warn' : ''); };
  const exportAs = async (fmt) => {
    if (!ownedApi) return;
    const text = fmt === 'csv' ? toCsv(ownedApi.map()) : toJson(ownedApi.map(), data.build);
    $('bpText').value = text;
    try { await navigator.clipboard.writeText(text); say(`${ownedApi.map().size} blueprints exported as ${fmt.toUpperCase()} and copied. Paste it into a file to keep it.`); }
    catch { say(`${ownedApi.map().size} blueprints exported as ${fmt.toUpperCase()}. Select the text and copy it.`); }
  };
  $('bpExpJson').addEventListener('click', () => exportAs('json'));
  $('bpExpCsv').addEventListener('click', () => exportAs('csv'));
  $('bpFile').addEventListener('change', async () => {
    const f = $('bpFile').files?.[0]; if (!f) return;
    if (f.size > 2_000_000) { say('That file is too large to be a blueprint list.', true); return; }
    $('bpText').value = await f.text(); say(`Loaded ${f.name}. Press Import to add it.`); $('bpFile').value = '';
  });
  $('bpImport').addEventListener('click', async () => {
    if (!ownedApi) return;
    try {
      const { known, unknown } = recognise(parseImport($('bpText').value), data.items);
      const added = await ownedApi.add(known);
      say(`${added} new blueprint${added === 1 ? '' : 's'} added${known.length - added ? `, ${known.length - added} already owned` : ''}${unknown.length ? `, ${unknown.length} not recognised and skipped (first: ${unknown.slice(0, 3).join(', ')})` : ''}.`, unknown.length > 0);
      paint();
    } catch (e) { say(e.message, true); }
  });

  await reload();
  return { reload, paint, select: (key) => { sel = key; paint(); }, items: () => data.items, titleRep: () => data.tr || {}, spawns: () => data.sp || {}, titleNotes: () => data.tn || {}, rankDetail: () => data.rd || {} };
}
