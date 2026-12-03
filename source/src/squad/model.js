// Squad transponder and location pins in the app: plain logic, no DOM. Same rules as omniglass.org (public/opslive.js).
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const parse = (t) => { try { return JSON.parse(t); } catch { return null; } };
const txt = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n) : '');
const int = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);

export function newCode(rand = Math.random) { let s = ''; for (let i = 0; i < 6; i++) s += ALPHA[Math.floor(rand() * ALPHA.length)]; return s; }
export function cleanCode(v) { const c = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return /^[A-Z0-9]{6}$/.test(c) ? c : ''; }
export const showCode = (c) => (c ? `${c.slice(0, 3)}-${c.slice(3)}` : '');

/** What the app tells the squad, from its own snapshot: shard, the place the game last announced, armistice, session K/D. */
export function beatBody(code, snap) {
  const l = snap?.live || null, w = l?.where || null;
  return { op: 'beat', code, shard: txt(snap?.shard?.current, 64), place: txt(w?.name, 60), armistice: w?.armistice === true, kills: int(l?.kills), deaths: int(l?.deaths) };
}
export function parseSquad(text) {
  const j = parse(text);
  const members = (Array.isArray(j?.members) ? j.members : []).slice(0, 13).map((m) => ({
    name: txt(m?.name, 64) || 'Pilot', me: m?.me === true, shard: txt(m?.shard, 64), place: txt(m?.place, 60), armistice: m?.armistice === true,
    kills: int(m?.kills), deaths: int(m?.deaths), at: Number(m?.at) || 0, live: m?.live === true }));
  return { code: cleanCode(j?.code), members };
}
const ago = (ms) => { const m = Math.round(ms / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
const shortShard = (s) => { const p = s.split('_'); return p.length > 2 ? `${p[1]} · ${p[p.length - 1]}` : s; };
/** One member as an overlay-style line {label, detail, tone}. */
export function memberLine(m, myShard, now = Date.now()) {
  const where = [m.place || 'place not announced', m.armistice ? 'armistice' : '', m.shard ? (!m.me && myShard && m.shard === myShard ? 'same shard' : `shard ${shortShard(m.shard)}`) : ''].filter(Boolean).join(' · ');
  return { label: m.name + (m.me ? ' (you)' : ''), detail: `${where} · K ${m.kills} D ${m.deaths} · ${m.live ? ago(now - m.at) : `offline ${ago(now - m.at)}`}`, tone: m.live ? (!m.me && myShard && m.shard === myShard ? 'good' : 'info') : 'warn' };
}

export function parsePins(text) {
  const j = parse(text);
  const pins = (Array.isArray(j?.pins) ? j.pins : []).map((p) => ({ name: txt(p?.name, 80), sys: Number.isInteger(p?.sys) ? p.sys : null, note: txt(p?.note, 60) })).filter((p) => p.name).slice(0, 30);
  const rows = (Array.isArray(j?.rows) ? j.rows : []).map((r) => ({ name: txt(r?.name, 80), where: txt(r?.where, 120), d: typeof r?.d === 'number' && r.d >= 0 ? r.d : null, same: r?.same === true, other: r?.other === true })).filter((r) => r.name);
  const places = (Array.isArray(j?.places) ? j.places : []).filter((p) => typeof p === 'string').map((p) => txt(p, 80)).slice(0, 4000);
  return { pins, rows: rows.length ? rows : pins.map((p) => ({ name: p.name, where: '', d: null, same: false, other: false })), here: txt(j?.here, 80) || null, places, updated: Number(j?.updated) || 0 };
}
export function pinLine(r) {
  return { label: r.name, detail: [r.where, r.same ? 'same orbit' : r.d != null ? `${r.d} Gm` : r.other ? 'other system' : ''].filter(Boolean).join(' · '), tone: r.same ? 'good' : 'info' };
}
export function togglePin(pins, name) {
  const n = txt(name, 80); if (!n) return pins;
  return pins.some((p) => p.name === n) ? pins.filter((p) => p.name !== n) : [...pins, { name: n, sys: null, note: '' }].slice(0, 30);
}
