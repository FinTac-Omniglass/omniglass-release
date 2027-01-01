// Blueprints you own, kept between sessions. The log only lists what you received in the current session, so the app saves what it
// has seen and merges imports into the same list (add-only: an import never removes anything). Pure functions, no I/O.
import { norm } from './model.js';
import { untagName } from '../fieldnotes/untag.js';

export const MAX_NAMES = 5000;
const clean = (s) => (typeof s === 'string' ? untagName(s).replace(/\s+/g, ' ').trim().slice(0, 100) : '');

/** Saved list: Map of normalised key -> display name. */
export function parseOwned(text) {
  const m = new Map();
  try { for (const n of (JSON.parse(text)?.names ?? [])) { const c = clean(n); if (c && m.size < MAX_NAMES) m.set(norm(c), c); } } catch { /* empty or damaged: start empty */ }
  return m;
}
export const serializeOwned = (map) => JSON.stringify({ v: 1, names: [...map.values()] });

/** Names the log says you received. */
export function fromEvents(events) {
  const m = new Map();
  for (const e of events) if (e && e.type === 'blueprint' && e.name) { const c = clean(e.name); if (c) m.set(norm(c), c); }
  return m;
}

/** Add names to a list. Returns the new list and how many were new. */
export function merge(map, names) {
  const out = new Map(map); let added = 0;
  for (const n of names) { const c = clean(n), k = norm(c); if (c && k && !out.has(k) && out.size < MAX_NAMES) { out.set(k, c); added++; } }
  return { map: out, added };
}

const sorted = (map) => [...map.values()].sort((a, b) => a.localeCompare(b));
export const toJson = (map, build = '') => JSON.stringify({ app: 'omniglass-desktop', v: 1, build: String(build).slice(0, 30), names: sorted(map) }, null, 2);
export const toCsv = (map) => ['name', ...sorted(map).map((n) => `"${n.replace(/"/g, '""')}"`)].join('\r\n');

function splitCsv(line) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ',' || c === ';' || c === '\t') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur); return out;
}

/** Names from pasted or loaded text: our JSON or CSV, a plain list, or other tools' JSON that has a list of names. Throws a plain message. */
export function parseImport(text) {
  const t = String(text ?? '').replace(/^﻿/, '').trim();
  if (!t) throw new Error('There is nothing to import. Paste a list or choose a file.');
  let names = null;
  if (t[0] === '{' || t[0] === '[') {
    let j; try { j = JSON.parse(t); } catch { throw new Error('That looks like JSON but could not be read.'); }
    const pick = (x) => (typeof x === 'string' ? x : x && typeof x === 'object' ? (x.name ?? x.n ?? x.blueprint ?? x.item ?? '') : '');
    const list = Array.isArray(j) ? j : ['names', 'blueprints', 'owned', 'items'].map((k) => j?.[k]).find(Array.isArray);
    if (!list) throw new Error('No list of blueprint names was found in that JSON.');
    names = list.map(pick);
  } else {
    const rows = t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map(splitCsv);
    const head = rows[0].map((c) => c.trim().toLowerCase());
    const col = head.findIndex((c) => /^(name|blueprint|item)$/.test(c));
    names = (col >= 0 ? rows.slice(1) : rows).map((r) => r[col >= 0 ? col : 0]);
  }
  const seen = new Set(), out = [];
  for (const n of names) { const c = clean(n); if (c && !seen.has(norm(c)) && out.length < MAX_NAMES) { seen.add(norm(c)); out.push(c); } }
  if (!out.length) throw new Error('No blueprint names were found in that text.');
  return out;
}

/** Split imported names into ones the blueprint data knows and ones it does not. With no data loaded, everything is accepted. */
export function recognise(names, items) {
  if (!items.length) return { known: names, unknown: [] };
  const keys = new Set(items.map((i) => i.key));
  return { known: names.filter((n) => keys.has(norm(n))), unknown: names.filter((n) => !keys.has(norm(n))) };
}
