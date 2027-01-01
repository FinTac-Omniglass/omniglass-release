// Field Notes, kept up to date once the player has said yes. Pure helpers: no storage, no game access, easy to test.
export const autoKey = 'og.fieldNotes.auto';       // 'true' once the player chose automatic updates
export const offeredKey = 'og.fieldNotes.offered'; // 'yes' or 'no' once the one-time question was answered
export const sigKey = (channel) => `og.fieldNotes.sig.${String(channel || '').toUpperCase()}`;

/** The one-time question after linking: only when linked, Field Notes is off, and it was never answered. */
export const offerDue = ({ linked, on, offered } = {}) => !!linked && !on && offered !== 'yes' && offered !== 'no';

/** A short fingerprint of what would be written (FNV-1a over every key and value, in order). Same text, same fingerprint. */
export function signature(adds) {
  const list = Array.isArray(adds) ? adds : [];
  let h = 0x811c9dc5;
  const feed = (s) => { for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } };
  for (const [k, v] of list) { feed(String(k)); feed('\u0001'); feed(String(v)); feed('\u0002'); }
  return `${list.length}:${h.toString(16)}`;
}

/** The switches that are always on while this PC is linked to a profile: Field Notes itself, automatic updates and every section. */
export const FORCED_SWITCHES = ['fnOn', 'fnAuto', 'fnMarks', 'fnBp', 'fnNames', 'fnDetail', 'fnStats', 'fnComp', 'fnRep', 'fnColors'];
/** Field Notes is forced on exactly when the PC is linked. */
export const forcedOn = ({ linked } = {}) => !!linked;

/** What was last written: the text's fingerprint and, when the launcher log gives it, the game build it was merged into. */
export const written = (sig, game) => (game ? `${sig}@${game}` : sig);

/** Should the text file be rewritten now? Only when Field Notes and automatic updates are on, the game is closed, the data is loaded, and
 *  either what would be written differs from what was last written for this channel, or the game's file no longer carries it (a game patch
 *  or Verify Files puts the original text back), or the game was patched since (the file holds the older build's text, which leaves new
 *  contracts blank). Text that another tool put there is never replaced without the player pressing Apply. */
export function autoDue({ on, auto, dir, known, running, adds, last, applied, foreign, game, paused } = {}) {
  if (paused) return { go: false, why: 'paused' };
  if (!on || !auto) return { go: false, why: 'off' };
  if (!dir) return { go: false, why: 'no-install' };
  if (!known) return { go: false, why: 'status-unknown' };
  if (running) return { go: false, why: 'game-running' };
  if (foreign) return { go: false, why: 'other-text' };
  if (!Array.isArray(adds) || !adds.length) return { go: false, why: 'nothing' };
  const sig = signature(adds);
  if (applied === false) return { go: true, why: 'missing', sig };
  const [lastSig, lastGame = ''] = String(last ?? '').split('@');
  if (sig === lastSig) return game && game !== lastGame ? { go: true, why: 'patched', sig } : { go: false, why: 'same', sig };
  return { go: true, why: 'changed', sig };
}
