// The Events tab: filter the list you see, and turn it into text you can keep. Pure functions; the window does the drawing.
export const TONES = ['good', 'warn', 'bad', 'info'];
const MAX_ROWS = 400, MAX_Q = 60;

/** Rows to show, newest first. `describe` turns an event into {label, detail, tone} or null (skipped). */
export function filterEvents(events, describe, { q = '', tone = '' } = {}) {
  const needle = String(q ?? '').trim().toLowerCase().slice(0, MAX_Q);
  const want = TONES.includes(tone) ? tone : '';
  const rows = [];
  for (let i = (events?.length ?? 0) - 1; i >= 0 && rows.length < MAX_ROWS; i--) {
    const d = describe(events[i]);
    if (!d) continue;
    if (want && d.tone !== want) continue;
    if (needle && !`${d.label} ${d.detail}`.toLowerCase().includes(needle)) continue;
    rows.push({ e: events[i], d });
  }
  return collapseBursts(rows);
}

/** Location changes less than 15 s apart (a landing or an elevator ride logs several) become one row, "+N more". Rows are newest first. */
export function collapseBursts(rows, ms = 15000) {
  const out = [];
  for (const r of rows) {
    const last = out[out.length - 1];
    if (last && r.e.type === 'location_change' && last.e.type === 'location_change' && Math.abs(Date.parse(last.firstTs) - Date.parse(r.e.ts)) <= ms) {
      last.n = (last.n || 1) + 1;
      last.firstTs = r.e.ts;
      last.d = { ...last.d, detail: `${last.base} (+${last.n - 1} more)`, tip: (last.d.tip || last.base) };
      continue;
    }
    out.push(r.e.type === 'location_change' ? { ...r, firstTs: r.e.ts, base: r.d.detail } : r);
  }
  return out;
}

/** Plain text, oldest first, one line each. Your handle on "Logged in" lines is left out so the text is safe to share. */
export function eventsToText(rows, clock) {
  return [...rows].reverse().map(({ e, d }) => {
    const detail = d.label === 'Logged in' ? '' : d.detail;
    return [clock(e.ts), d.label, detail].filter(Boolean).join('  ');
  }).join('\n');
}
