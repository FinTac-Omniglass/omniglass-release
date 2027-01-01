// What Field Notes would change in the game's text. Each source returns a list of [key, value] pairs for the game's text file.
// Sources are added one section at a time: blueprint marks first, then mission detail and stats.
import { blueprintMarks } from './blueprintMarks.js';
import { missionDetail } from './missionDetail.js';
import { weaponStats } from './weaponStats.js';
import { componentStats } from './componentStats.js';
import { itemNames } from './itemNames.js';
/** One entry per section the player can switch on or off. */
export const SECTIONS = { blueprintMarks, missionDetail, weaponStats, componentStats, itemNames };
export const SOURCES = Object.values(SECTIONS);
/** The sources for the sections that are on: flags is { blueprintMarks: bool, missionDetail: bool, weaponStats: bool }; a missing flag means on. */
export const enabledSources = (flags = {}) => Object.entries(SECTIONS).filter(([k]) => flags[k] !== false).map(([, f]) => f);
// LOC_... keys are the game's own stand-ins for missing text, shown in many places: never add to those.
const keyOk = (k) => typeof k === 'string' && !/^LOC_/.test(k) && /^[A-Za-z0-9_.,-]{1,200}$/.test(k);
const valOk = (v) => typeof v === 'string' && v.length <= 4000 && !/[\r\n\0]/.test(v);
/** Collect every source's changes; later sources win for the same key; anything malformed is dropped. */
export function buildAdditions(ctx, sources = SOURCES) {
  const map = new Map();
  for (const src of sources) for (const [k, v] of src(ctx) || []) if (keyOk(k) && valOk(v)) map.set(k, v);
  return [...map];
}
export const storeKey = 'og.fieldNotes';
export const sectionKey = (name) => `og.fieldNotes.${name}`;
export const parseOn = (text) => text === 'true';
