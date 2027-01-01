// The game writes the names it shows into Game.log, so tags added to its text come back to us there and on screenshots. These take them
// off again before a name is compared, saved or sent. They also know the tags of other text packs, so a player who uses one of those
// still gets their blueprints counted. No imports: the log parser uses this too.

const NAME_TAG = /^\s*(?:\[(?:(?:Mil|Civ|Ind|Stl|Cmp) S\d [A-D]|EM|IR|CS|!)\]|[A-Z][a-z]{2}\/\d{1,2}\/[A-Z](?=\s))\s*/;
/** "[Mil S1 D] Tundra" -> "Tundra", and the same for "[EM] ..." and "[!] ...". Names without a tag come back unchanged. */
export const untagName = (s) => { let t = String(s ?? ''); for (let i = 0; i < 3 && NAME_TAG.test(t); i++) t = t.replace(NAME_TAG, ''); return t; };

const TITLE_TAG = /\s*\[[^\][]*\b(?:BP|REP)\b[^\][]*\]\*?/gi;
const STYLED_TAG = /\s*<EM(\d)>\s*\[[^\][]*\]\*?\s*<\/EM\1>\*?/g;
// Contract title without the tags added to it: "[BP 2 new]*", "[100/300 REP]", and anything in brackets inside a text style.
export const untagTitle = (s) => String(s ?? '').replace(STYLED_TAG, '').replace(TITLE_TAG, '');
