// Every name the player sees for the Field Notes module lives here, so renaming is a one-line change. The player can also rename the
// three names that appear inside the game's text (the label on added lines and the two blueprint tags) from Settings; they are kept on this PC only.
export const DEFAULTS = Object.freeze({ module: 'Field Notes', owned: '[BP owned]', fresh: '[BP new]' });
export const LABELS = {
  module: DEFAULTS.module,
  master: 'Apply Field Notes to my game',
  sections: { blueprintMarks: 'Reputation on titles', missionDetail: 'Mission detail', stats: 'Ship & gear stats', upkeep: 'Upkeep' },
  // tags appended to names in the game's text
  tags: { owned: DEFAULTS.owned, fresh: DEFAULTS.fresh }
};
export const MAX_LABEL = 24;
export const labelsKey = 'og.fieldNotes.labels';

/** A name the player typed, made safe for the game's text file: no control characters, no < > { } \ ~ % (they would break colour tags,
 *  the "{}" placeholder, the game's line breaks or its own fill-in codes), one space between words, at most 24 characters. Empty when nothing is left. */
export const cleanLabel = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>{}\\~%]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL).trim();

export const labelsNow = () => ({ module: LABELS.module, owned: LABELS.tags.owned, fresh: LABELS.tags.fresh });

/** Set the three names. Anything empty or unusable falls back to the default. Returns what is now in force. */
export function setLabels(p = {}) {
  LABELS.module = cleanLabel(p?.module) || DEFAULTS.module;
  LABELS.tags.owned = cleanLabel(p?.owned) || DEFAULTS.owned;
  LABELS.tags.fresh = cleanLabel(p?.fresh) || DEFAULTS.fresh;
  return labelsNow();
}

/** The saved names (JSON text) as a plain object; junk gives {}. */
export function parseLabels(text) { try { const j = JSON.parse(text); return j && typeof j === 'object' && !Array.isArray(j) ? j : {}; } catch { return {}; } }
