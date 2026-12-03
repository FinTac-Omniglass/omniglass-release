// "Wallet" box: type your in-game balance; it is saved to your omniglass.org profile (the website's Wallet check) and the
// spending since your last check is worked out here. Linked PCs only. Text nodes only.
import { parseAmount, parseWallet, sinceLast, screenshotsDir, shotReadings } from './model.js';
import { screenEvents, screenRanks } from '../screens/events.js';

const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n || 0).toLocaleString('en-US');
const when = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function initWalletPanel({ link, getEvents, getBook, invoke, getLogPath, onScreen, getLadders, onRanks }) {
  let list = [], msg = '';
  function paint() {
    const linked = link.status().linked;
    $('wlBox').classList.toggle('hidden', !linked);
    if (!linked) return;
    $('wlMsg').textContent = msg;
    const cur = list[0], r = sinceLast(list, getEvents(), getBook());
    $('wlNow').textContent = cur ? `Balance ${fmt(cur.auec)} aUEC · checked ${when(cur.at)}` : 'No balance saved yet. Type the balance shown in your mobiGlas.';
    $('wlSpent').textContent = r
      ? `Since ${when(r.from)}: ${fmt(list[1].auec)} + ${r.est ? '~' : ''}${fmt(r.income)} income the app saw − ${fmt(cur.auec)} now = ${r.est ? '~' : ''}${fmt(r.spent)} aUEC spent. The website's Economy ledger adds this check too, counting what you logged there.`
      : '';
  }
  async function load(body) {
    const r = await link.walletCall(body);
    if (r.status === 200) { list = parseWallet(r.body); msg = ''; }
    else if (r.status === 400) msg = 'That amount was not accepted.';
    else if (r.status) msg = 'Could not reach your profile right now.';
    paint();
    return r.status === 200;
  }
  $('wlForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const n = parseAmount($('wlInput').value);
    if (n == null) { msg = 'Type your balance, e.g. 1,234,567 or 1.2m.'; paint(); return; }
    $('wlGo').disabled = true;
    if (await load({ add: { auec: n } })) { $('wlInput').value = ''; msg = list.length > 1 ? 'Saved to your profile.' : 'Saved. Your next check shows what you spent since this one.'; paint(); }
    $('wlGo').disabled = false;
  });
  // Wallet screen reader: new mobiGlas screenshots (the game's screenshot key) are read on this PC and their balance is saved.
  const RKEY = 'og.wallet.reader.v1';
  const rd = (() => { try { return JSON.parse(localStorage.getItem(RKEY) || 'null') || {}; } catch { return {}; } })();
  if (typeof rd.on !== 'boolean') rd.on = true;
  if (!(rd.since > 0)) rd.since = Date.now(); // only screenshots taken from now on
  const saveRd = () => { try { localStorage.setItem(RKEY, JSON.stringify(rd)); } catch { /* storage blocked */ } };
  saveRd();
  $('wlShots').checked = rd.on;
  $('wlShots').addEventListener('change', () => { rd.on = $('wlShots').checked; if (rd.on) rd.since = Date.now(); saveRd(); scan(); });
  let busy = false;
  async function scan() {
    if (!rd.on || busy || !invoke) return;
    const linked = link.status().linked;
    const dir = screenshotsDir(getLogPath?.());
    if (!dir) { $('wlShotState').textContent = 'Set your Game.log path to read screenshots.'; return; }
    busy = true;
    try {
      const found = await invoke('wallet_scan', { dir, since: rd.since });
      const r = shotReadings(found, rd.since);
      if (linked) for (const x of r.readings) await link.walletCall({ add: { auec: x.auec, at: x.at } });
      rd.since = r.last; saveRd();
      // Other mobiGlas screens in the same screenshots (contracts so far): events for the app's list and the website.
      const evs = screenEvents(found);
      if (evs.length && onScreen) onScreen(evs);
      const ranks = screenRanks(found, getLadders ? getLadders() : []);
      if (ranks.length && onRanks) await onRanks(ranks);
      const rk = ranks.filter((x) => x.career !== 'standing').pop();
      if (rk) $('wlShotState').textContent = `Read your rank from a screenshot: ${rk.faction} ${rk.career} — ${rk.rank}.`;
      else if (evs.length) $('wlShotState').textContent = `Read ${evs.length === 1 ? 'a contract' : evs.length + ' contracts'} from your screenshots: ${evs[evs.length - 1].title}.`;
      else if (r.readings.length && !linked) $('wlShotState').textContent = 'Wallet read, but not saved: link this PC (status pill, top right) to keep wallet readings.';
      else if (r.readings.length) {
        const last = r.readings[r.readings.length - 1];
        $('wlShotState').textContent = `Read ${fmt(last.auec)} aUEC from your screenshot at ${when(last.at)}.`;
        await load({});
      } else if (r.seen) $('wlShotState').textContent = `No wallet found in your last screenshot (${when(r.last)}). Take it with the mobiGlas open.`;
    } catch (e) { $('wlShotState').textContent = 'Could not read screenshots: ' + String(e).slice(0, 120); }
    busy = false;
  }
  // Read screenshots again (after an update to the reader, or a shot it missed). Same screenshot = no duplicates.
  $('wlShotsAgain').addEventListener('click', () => { rd.since = Date.now() - 7 * 86400000; saveRd(); $('wlShotState').textContent = 'Reading the last 7 days of screenshots…'; scan(); });
  setInterval(scan, 20000);
  paint();
  return { refresh: () => { scan(); return link.status().linked ? load({}) : paint(); }, paint };
}
