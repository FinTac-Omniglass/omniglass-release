// The shared look of Field Notes text: a "--- Field Notes ---" heading, then rows of "Label: value | Label: value" with gold labels.
// "{}" stands for the game's own text (the app wraps it when it writes the file). Lines are joined with the two characters \n the game uses.
import { LABELS } from './labels.js';
import { tint } from './colors.js';

export const head = (c) => tint(c, 'gold', `--- ${LABELS.module} ---`);
export const label = (c, text) => tint(c, 'gold', `${text}:`);
/** rows: array of rows; each row is an array of [label, value] pairs. Empty values are left out, and so are empty rows. */
export const rowText = (c, pairs) => pairs.filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${label(c, k)} ${v}`).join(' | ');
export const statBlock = (c, rows) => '{}\\n\\n' + [head(c), ...rows.map((r) => rowText(c, r)).filter(Boolean)].join('\\n');
