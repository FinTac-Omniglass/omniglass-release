// OmniGlass Desktop's link to the website: pair with a one-time code, keep a device token, and send the player's own game
// events to their profile's inbox. All the network and file access goes through three functions the caller gives us
// (post, load, save), so this file is plain logic that runs the same in the window and in tests.
//
// The website only ever accepts: blueprints you receive, contracts accepted, missions ended, your own ships lost,
// incapacitations, and (for two-way sync) the names of blueprints you own and the rank you chose per reputation ladder. The token
// can add to your own inbox and read back only your wishlist names, owned blueprint names and chosen ranks.

import { Queue, BATCH } from './queue.js';
import { toInboxEvent } from './map.js';
import { parseState } from './sync.js';
import { parseLoadwish } from '../loadwish/model.js';

export const API = 'https://omniglass.org/api/companion/';
const MAX_BATCHES_PER_FLUSH = 10;
const BACKOFF_MIN_MS = 5000;
const BACKOFF_MAX_MS = 5 * 60 * 1000;
const FULL_BACKOFF_MS = 10 * 60 * 1000;

const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };
const TOKEN = /^ogd_[A-Za-z0-9_-]{20,80}$/;

/** Names from the website's wishlist reply: plain short text, at most 50. Anything odd gives an empty list. */
export function parseWishlist(text) {
  const j = parse(text);
  const list = Array.isArray(j?.wishlist) ? j.wishlist : [];
  const out = [];
  for (const w of list) { const n = typeof w?.n === 'string' ? w.n.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80) : ''; if (n && !out.includes(n)) out.push(n); if (out.length >= 50) break; }
  return out;
}

const COMBAT = new Set(['vehicle_destroyed', 'incapacitated']);

export function createLink({ post, load, save, now = Date.now }) {
  let cfg = { token: '', deviceId: '', syncOn: true, combatOn: true, linkedAt: 0, lastSentAt: 0 };
  let queue = new Queue();
  let dirty = false;
  let fails = 0, nextAt = 0, lastError = '', busy = false;

  const markDirty = () => { dirty = true; };

  async function init() {
    const c = parse(await load('link.json'));
    if (c && typeof c === 'object' && TOKEN.test(String(c.token || ''))) {
      cfg = { token: c.token, deviceId: String(c.deviceId || ''), syncOn: c.syncOn !== false, combatOn: c.combatOn !== false, linkedAt: Number(c.linkedAt) || 0, lastSentAt: Number(c.lastSentAt) || 0 };
    }
    queue = new Queue(parse(await load('queue.json')));
  }

  async function persist() {
    if (!dirty) return;
    dirty = false;
    try {
      await save('link.json', JSON.stringify(cfg));
      await save('queue.json', JSON.stringify(queue));
    } catch { dirty = true; }
  }

  const linked = () => Boolean(cfg.token);
  const active = () => linked() && cfg.syncOn;

  function status() {
    return { linked: linked(), syncOn: cfg.syncOn, combatOn: cfg.combatOn, pending: queue.pending.length, lastSentAt: cfg.lastSentAt, error: lastError, retryAt: nextAt };
  }

  // Trade a pairing code (made on the website, valid 10 minutes) for this PC's token.
  async function pair(code, deviceName = 'OmniGlass Desktop') {
    const clean = String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean.length !== 8) return { ok: false, message: 'Type the 8-character code from the website, like K7QM-2XPD.' };
    let r;
    try { r = await post(`${API}pair`, null, JSON.stringify({ code: clean, name: String(deviceName).slice(0, 40) })); }
    catch { return { ok: false, message: 'Could not reach omniglass.org. Check your connection and try again.' }; }
    const body = parse(r.body) || {};
    if (r.status === 200 && TOKEN.test(String(body.token || ''))) {
      cfg = { token: body.token, deviceId: String(body.deviceId || ''), syncOn: true, combatOn: true, linkedAt: now(), lastSentAt: 0 };
      queue.clear(); fails = 0; nextAt = 0; lastError = '';
      markDirty(); await persist();
      return { ok: true };
    }
    if (r.status === 409) return { ok: false, message: 'You already have 8 devices linked. Unlink one on the website first.' };
    if (r.status === 400) return { ok: false, message: 'That code is not valid or has run out. Make a new one on the website.' };
    return { ok: false, message: 'The website could not link this PC right now. Try again in a minute.' };
  }

  function setSync(on) { cfg.syncOn = Boolean(on); fails = 0; nextAt = 0; markDirty(); }
  // Combat (kills, ships lost, deaths) is sent unless switched off (on by default, opt-out). Never other players' names.
  function setCombat(on) { cfg.combatOn = Boolean(on); markDirty(); }

  // Forget the token and everything waiting. (Unlinking on the website works too: the next send is refused and we clear.)
  function unlink() {
    cfg = { token: '', deviceId: '', syncOn: true, combatOn: true, linkedAt: 0, lastSentAt: 0 };
    queue.clear(); fails = 0; nextAt = 0; lastError = '';
    markDirty();
  }

  // One parser event from the game log. Waits in the queue only while linked and switched on.
  function enqueue(ev) {
    if (!active()) return false;
    if (!cfg.combatOn && COMBAT.has(ev?.type)) return false;
    const mapped = toInboxEvent(ev);
    if (!mapped || !queue.add(mapped)) return false;
    markDirty();
    return true;
  }
  function enqueueAll(events) { let n = 0; for (const e of events || []) if (enqueue(e)) n++; return n; }
  // A ready-made sync event (owned_set, rank_set) from sync.js. Same rules: only while linked and switched on.
  function enqueueSync(ev) {
    if (!active() || !ev || (ev.kind !== 'owned_set' && ev.kind !== 'rank_set') || !queue.add(ev)) return false;
    markDirty();
    return true;
  }

  const backoff = () => { fails++; nextAt = now() + Math.min(BACKOFF_MAX_MS, BACKOFF_MIN_MS * 2 ** (fails - 1)); };

  // Send what is waiting, a batch at a time. Safe to call as often as you like.
  async function flush() {
    if (busy || !active() || !queue.pending.length || now() < nextAt) return { sent: 0 };
    busy = true;
    let sent = 0;
    try {
      for (let i = 0; i < MAX_BATCHES_PER_FLUSH && queue.pending.length; i++) {
        const batch = queue.next(BATCH);
        let r;
        try { r = await post(`${API}inbox`, cfg.token, JSON.stringify({ events: batch })); }
        catch { lastError = 'Offline. Will try again shortly.'; backoff(); break; }
        if (r.status === 200) {
          queue.done(batch.map((e) => e.id)); sent += batch.length;
          cfg.lastSentAt = now(); fails = 0; nextAt = 0; lastError = ''; markDirty();
        } else if (r.status === 401) {
          // Unlinked on the website: this token is dead.
          unlink(); lastError = 'This PC was unlinked on the website. Link it again to keep sending.';
          break;
        } else if (r.status === 429) {
          lastError = 'Your inbox on the website is full. Open the site so it can catch up.';
          fails++; nextAt = now() + FULL_BACKOFF_MS; break;
        } else if (r.status === 400 || r.status === 413) {
          // The website will never take this batch as it is: drop it so it cannot block everything behind it.
          queue.done(batch.map((e) => e.id)); lastError = 'The website refused a batch, so it was skipped.'; markDirty();
        } else {
          lastError = 'The website had a problem. Will try again shortly.'; backoff(); break;
        }
      }
    } finally { busy = false; }
    return { sent };
  }

  // The blueprints on your website wishlist that you have not received yet: { names: [...], ok, message }. Reads only; sends nothing of yours.
  async function wishlist() {
    if (!active()) return { ok: false, names: [], message: '' };
    let r;
    try { r = await post(`${API}wishlist`, cfg.token, '{}'); } catch { return { ok: false, names: [], message: 'Could not reach the website for your wishlist.' }; }
    if (r.status === 401) { unlink(); lastError = 'This PC was unlinked on the website. Link it again to keep sending.'; markDirty(); return { ok: false, names: [], message: lastError }; }
    if (r.status !== 200) return { ok: false, names: [], message: 'The website could not give your wishlist right now.' };
    return { ok: true, names: parseWishlist(r.body), message: '' };
  }

  // Two-way sync read-back: { ok, owned, ranks, wishlist, message }. An older website without this answer gives ok:false, and the
  // caller falls back to wishlist().
  async function state() {
    const none = { ok: false, owned: [], ranks: {}, wishlist: [], message: '' };
    if (!active()) return none;
    let r;
    try { r = await post(`${API}state`, cfg.token, '{}'); } catch { return { ...none, message: 'Could not reach the website to sync.' }; }
    if (r.status === 401) { unlink(); lastError = 'This PC was unlinked on the website. Link it again to keep sending.'; markDirty(); return { ...none, message: lastError }; }
    if (r.status !== 200) return { ...none, message: 'The website could not sync right now.' };
    return { ok: true, ...parseState(r.body), message: '' };
  }

  // Loadout wishlist (Avionics Lab builds) from your profile: { ok, list, updated, message }. Reads only.
  async function loadwish() {
    const none = { ok: false, list: [], updated: 0, message: '' };
    if (!linked()) return none;
    let r;
    try { r = await post(`${API}loadwish`, cfg.token, '{}'); } catch { return { ...none, message: 'Could not reach the website for your loadout list.' }; }
    if (r.status === 401) { unlink(); lastError = 'This PC was unlinked on the website. Link it again to keep sending.'; markDirty(); return { ...none, message: lastError }; }
    if (r.status === 404) return none; // an older website without loadout sync
    if (r.status !== 200) return { ...none, message: 'The website could not give your loadout list right now.' };
    return { ok: true, ...parseLoadwish(r.body), message: '' };
  }

  // Squad transponder and location pins: the raw answer {status, body} (the squad panel parses it). Linked only; sync on or off.
  async function call(path, body) {
    if (!linked()) return { status: 0, body: '' };
    let r;
    try { r = await post(`${API}${path}`, cfg.token, JSON.stringify(body || {})); } catch { return { status: 0, body: '' }; }
    if (r.status === 401) { unlink(); lastError = 'This PC was unlinked on the website. Link it again to keep sending.'; markDirty(); }
    return r;
  }
  const squad = (body) => call('squad', body);
  const webTimers = () => call('timers', {});
  const pins = (body) => call('pins', body);
  const rewards = () => call('rewards', {});
  const wallet = (body) => call('wallet', body || {});

  return { webTimers, squad, pins, rewards, walletCall: wallet, init, persist, status, pair, setSync, setCombat, unlink, enqueue, enqueueAll, enqueueSync, flush, wishlist, state, loadwish };
}
