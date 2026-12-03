// Colours for Field Notes text. The game colours text with its own emphasis styles, written <EM1>...</EM1> to <EM4>...</EM4>, and accepts
// nothing else: other tags such as <font color> or <EM0>/<EM5> are not understood. On the contracts screen only two of the four show:
// EM4 is blue (the style the game itself uses for [BP] and [Rep] tags) and EM3 is an underline; EM1 and EM2 look like plain text.
// So there is no gold. The highlight style is a setting (blue by default), and the sample line in Settings shows every style in game.
// On by default; switch Colours off in Settings if a contract title ever shows the raw tags.
export const GOLD_STYLES = ['EM4', 'EM3', 'EM2', 'EM1', 'plain'];
export const gold = { style: 'EM4' };
/** Choose the highlight style (blue, underline or plain). Anything unknown falls back to EM4 (blue). Returns what is now in force. */
export function setGold(v) { gold.style = GOLD_STYLES.includes(v) ? v : 'EM4'; return gold.style; }
export const EM = { owned: 'EM2' };
const wrap = (style, text) => (style === 'plain' ? text : `<${style}>${text}</${style}>`);
/** Wrap `text` in the style for `kind` when colours are on: 'gold' (the highlight: labels, headings, new-blueprint tags) or 'owned'. Otherwise return it unchanged. */
export const tint = (on, kind, text) => {
  if (on !== true) return text;
  if (kind === 'owned') return wrap(EM.owned, text);
  if (kind === 'gold' || kind === 'fresh' || kind === 'head') return wrap(gold.style, text);
  return text;
};
/** One line that shows every style, so the player can see in game which one looks gold. Written only while the sample switch is on. */
export const sampleLine = () => `Colour sample: ${['EM1', 'EM2', 'EM3', 'EM4'].map((s) => wrap(s, s)).join(' ')}`;
