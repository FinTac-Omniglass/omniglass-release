// The contract list on the left of mobiGlas › Contracts (Offers or Accepted): one row per contract with its title, rank range,
// contractor, a short reward ("80k") and the time left. Input: OCR lines [{t, x, y, w, h}] in fractions of the 16:9 box, from
// the list area (x below 0.33). Output: [{ title, rep, by, reward, approx, left }]. The reward is the list's rounded figure, so
// it is marked approx; opening a contract gives the exact one (contract.js). Category headers and the cut-off last row are skipped.

const LIST_MAX_X = 0.33;
const SKIP = /^(MARK\s+ALL\s+READ|[-—–_.\s]*)$/i;

/** "80k" -> 80000, "1.2m" -> 1200000, "53,750" -> 53750. OCR may read 0 as O. Null when it is not a reward. */
export function shortMoney(s) {
  const raw = String(s || '').trim();
  if (/\s/.test(raw.replace(/^[^\d]+/, '')) || /\d\s*[hs]\b/i.test(raw)) return null; // "1h 12m", "59m 30s" are times
  const t = raw.replace(/[oO](?=\d)|(?<=\d)[oO]/g, '0').replace(/^[¤¢©@$\s]+/, '');
  let m = /^(\d{1,4}(?:\.\d{1,2})?)\s*([kKmM])$/.exec(t);
  if (m) { const n = Math.round(Number(m[1]) * (/[mM]/.test(m[2]) ? 1e6 : 1e3)); return n > 0 && n < 1e10 ? { n, approx: true } : null; }
  m = /^(\d{1,3}(?:[,.]\d{3})+|\d{3,9})$/.exec(t);
  if (m) { const n = Number(m[1].replace(/[,.]/g, '')); return n > 0 && n < 1e10 ? { n, approx: false } : null; }
  return null;
}

/** "lh Sm" / "1h 11m" / "59m 30s" -> "1h 5m" / "1h 11m" / "59m 30s"; null when it is not a time. OCR reads 1 as l or I, 5 as S. */
export function timeLeft(s) {
  const t = String(s || '').trim().replace(/(^|\s)[lI|](?=[\dlI|]*[hms]\b)/g, '$11').replace(/(?<=\d)[lI|]/g, '1').replace(/(?<=\s|^)S(?=m\b|s\b)/g, '5')
    .replace(/(?<=\d|\s|^)[lI|](?=\d)/g, '1');
  const m = /^(?:(\d{1,2})\s*h)?\s*(?:(\d{1,2})\s*m)?\s*(?:(\d{1,2})\s*s)?$/i.exec(t);
  if (!m || (!m[1] && !m[2] && !m[3])) return null;
  return [m[1] && m[1] + 'h', m[2] && m[2] + 'm', m[3] && m[3] + 's'].filter(Boolean).join(' ');
}

function titleCase(s) {
  const small = new Set(['a', 'an', 'and', 'for', 'of', 'the', 'to', 'in', 'on', 'at', 'by']);
  return s.toLowerCase().split(' ').map((w, i) => (i && small.has(w) ? w : w.replace(/^[a-z]/, (c) => c.toUpperCase()))).join(' ')
    .replace(/\b(Ii|Iii|Iv)\b/g, (x) => x.toUpperCase());
}

/** The rows of the list. */
export function readContractList(lines) {
  if (!Array.isArray(lines)) return [];
  const L = lines.filter((l) => l && typeof l.t === 'string' && Number.isFinite(l.x) && Number.isFinite(l.y) && l.x < LIST_MAX_X && l.y > 0.15 && l.y < 0.9)
    .map((l) => ({ ...l, t: l.t.replace(/\s+/g, ' ').trim() })).filter((l) => l.t && !SKIP.test(l.t));
  const rightEdge = Math.max(0, ...L.map((l) => l.x + (l.w || 0)));
  const isRight = (l) => l.x > rightEdge - 0.075; // the reward and time column, at the row's right edge
  const anchors = L.filter((l) => isRight(l) && shortMoney(l.t)).sort((a, b) => a.y - b.y);
  const out = [];
  anchors.forEach((a, i) => {
    // A row: title lines from just above the reward, the contractor about 0.03 below it. A category header between two rows
    // sits further down than that, so it is never part of a row.
    const top = a.y - 0.022, bottom = Math.min(i + 1 < anchors.length ? anchors[i + 1].y - 0.022 : 1, a.y + 0.045);
    const rowLines = L.filter((l) => l.y >= top && l.y < bottom);
    const left = rowLines.filter((l) => !isRight(l));
    if (left.length < 2) return; // a header or a cut-off row
    // Lines at the same height are one line, read left to right (OCR sometimes splits "JUNIOR RANK" from "DIRECT MEDIUM").
    const merged = [];
    left.sort((p, q) => p.y - q.y || p.x - q.x).forEach((l) => {
      const last = merged[merged.length - 1];
      if (last && Math.abs(last.y - l.y) < 0.007) { last.parts.push(l); last.parts.sort((p, q) => p.x - q.x); } else merged.push({ y: l.y, parts: [l] });
    });
    const texts = merged.map((m) => m.parts.map((p) => p.t).join(' '));
    const by = texts.length >= 2 ? texts.pop() : '';
    let head = texts.join(' ');
    head = head.replace(/\s*[[{(|]\s*BP\b[^\]})|]*[\]})|]?\s*\*?/gi, ' '); // Field Notes' blueprint tag, brackets often misread
    const rep = /[[{(|]\s*(\d{1,6})\s*-\s*(\d{1,6})\s*REP/i.exec(head);
    head = head.replace(/\s*[[{(|]\s*\d{1,6}\s*-\s*\d{0,6}\s*(REP)?\s*[\]})|!1]?\s*$/i, '').replace(/\s*[[{(|]\s*\d{1,6}(\s*\/\s*\d{1,6})*\s*REP\s*[\]})|!1]?\s*$/i, '').replace(/\s*[[{(|][^\]})]*$/, '').replace(/[|]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (head.length < 6 || !/[A-Z]{3}/.test(head)) return;
    const money = shortMoney(a.t);
    const t = rowLines.filter((l) => isRight(l) && l !== a).map((l) => timeLeft(l.t)).find(Boolean) || '';
    out.push({
      // OCR can drop the dash where it splits a line: "Junior Rank Direct Medium..." -> "Junior Rank - Direct Medium...".
      title: titleCase(head).replace(/^(\w+ Rank)\s+(?!-)/, '$1 - ').slice(0, 160),
      rep: rep ? rep[1] + '-' + rep[2] : '',
      by: titleCase(by.replace(/[^A-Za-z0-9 &'.-]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, 80),
      reward: money.n,
      approx: money.approx,
      left: t,
    });
  });
  return out.slice(0, 30);
}
