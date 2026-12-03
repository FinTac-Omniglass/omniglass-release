// Mining advice computed from the game's own numbers: what an ore asks of the laser (resistance, instability, charge window) and which
// lasers, modules and ships answer it. Pure functions, no I/O. The ranking is a transparent rule of thumb, not a guarantee: the reasons are shown.
const num = (v) => (Number.isFinite(v) ? v : 0);
const sign = (n) => (n > 0 ? '+' : n < 0 ? '−' : '');
export const FX_LABEL = { instability: 'Instability', window: 'Charge window', resistance: 'Resistance', rate: 'Charge rate', catastrophic: 'Overcharge speed', shatter: 'Shatter damage', cluster: 'Cluster', filter: 'Inert filter' };
export const FX_ORDER = ['resistance', 'instability', 'window', 'rate', 'catastrophic', 'shatter', 'cluster', 'filter'];
// Which direction helps the miner (+1 higher is better, -1 lower is better, 0 depends on the job).
export const FX_GOOD = { instability: -1, window: 1, resistance: -1, catastrophic: -1, rate: 0, shatter: 0, cluster: 0, filter: 1 };

/** "−30% resistance · +60% charge window" for a laser or module. */
export const fxText = (fx) => FX_ORDER.filter((k) => fx?.[k]).map((k) => `${sign(fx[k])}${Math.abs(Math.round(fx[k] * 10) / 10)}% ${FX_LABEL[k].toLowerCase()}`).join(' · ') || 'No stat changes';
/** 'good' | 'bad' | '' for one effect, for colouring. */
export const fxTone = (k, v) => { const g = FX_GOOD[k]; return !g || !v ? '' : (v > 0) === (g > 0) ? 'good' : 'bad'; };

/** What the ore demands. Thresholds are ours, picked to split the game's ores into clear groups. */
export function needsOf(el) {
  const r = num(el?.resistance), i = num(el?.instability), thin = num(el?.window?.thin), blast = num(el?.explosion);
  return { hard: r >= 0.5, easy: r <= -0.2, volatile: i >= 500, touchy: i >= 200 && i < 500, narrow: thin >= 2, blast: blast >= 200, r, i, thin, blastX: blast };
}

function weights(n) {
  return { res: n.hard ? 3 : n.easy ? 0.5 : 1.5, inst: n.volatile ? 4 : n.touchy ? 2 : 0.5, win: n.narrow ? 2.5 : 1, rate: 0.3, cat: n.volatile ? 1.5 : 0.3 };
}
/** Score one effect set against the ore. Higher is better. Resistance and instability reductions and a wider window count most. */
export function score(fx, n) {
  const w = weights(n);
  return (-num(fx?.resistance) * w.res - num(fx?.instability) * w.inst + num(fx?.window) * w.win + num(fx?.rate) * w.rate - num(fx?.catastrophic) * w.cat) / 10;
}

/** One-line reason built from the effects that matter for this ore. */
export function why(fx, n) {
  const out = [];
  if (fx.resistance && (n.hard || fx.resistance < 0)) out.push(`${fx.resistance < 0 ? 'cuts' : 'adds'} resistance ${Math.abs(fx.resistance)}%`);
  if (fx.instability && (n.volatile || n.touchy || fx.instability < 0)) out.push(`${fx.instability < 0 ? 'lowers' : 'raises'} instability ${Math.abs(fx.instability)}%`);
  if (fx.window && (n.narrow || fx.window > 0)) out.push(`${fx.window > 0 ? 'widens' : 'narrows'} the charge window ${Math.abs(fx.window)}%`);
  if (fx.catastrophic && n.volatile) out.push(`${fx.catastrophic < 0 ? 'slows' : 'speeds up'} overcharge ${Math.abs(fx.catastrophic)}%`);
  return out.slice(0, 3).join(', ');
}

/** Best lasers per size for this ore (S0 ground vehicles, S1 Prospector-class, S2 MOLE-class). */
export function rankLasers(gear, el, perSize = 2) {
  const n = needsOf(el), out = {};
  for (const l of gear?.lasers || []) (out[l.size] ||= []).push({ ...l, score: score(l.fx, n), why: why(l.fx, n) });
  for (const s of Object.keys(out)) out[s] = out[s].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, perSize);
  return out;
}

const family = (name) => name.split(/[\s-]/)[0];
/** Best modules for this ore, one per family (Focus, Focus II and Focus III count as one), split into passive and active. */
export function rankModules(gear, el, { passive = 2, active = 3 } = {}) {
  const n = needsOf(el), seen = new Set(), rows = [];
  for (const m of gear?.modules || []) { if (m.vehicle) continue; const s = score(m.fx, n); if (s > 0) rows.push({ ...m, score: s, why: why(m.fx, n) }); }
  rows.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const pick = (kind, k) => rows.filter((m) => m.kind === kind && !seen.has(`${kind}|${family(m.name)}`) && seen.add(`${kind}|${family(m.name)}`)).slice(0, k);
  return { passive: pick('passive', passive), active: pick('active', active) };
}

/** Ships grouped by laser size, with paint and event variants folded into the base ship ("Drake Golem Alliance" -> "Drake Golem"). */
export function shipsBySize(gear) {
  const names = new Set((gear?.ships || []).map((s) => s.name)), out = {};
  for (const s of gear?.ships || []) {
    const low = s.name.toLowerCase(), base = [...names].some((o) => o !== s.name && low.startsWith(o.toLowerCase() + ' ')) ? null : s;
    if (!base) continue;
    for (const size of new Set(s.lasers.map((l) => l.size))) (out[size] ||= []).push({ name: s.name, count: s.lasers.filter((l) => l.size === size).reduce((a, l) => a + l.count, 0) });
  }
  for (const k of Object.keys(out)) out[k].sort((a, b) => a.name.localeCompare(b.name));
  return out;
}
export const SIZE_NOTE = { 0: 'ground vehicles (ROC, ROC-DS)', 1: 'single-seat and small ships', 2: 'multi-crew ships' };

/** Plain-language tips from the ore's numbers, naming the best gear the data found. */
export function tipsFor(el, gear, deposits = []) {
  const n = needsOf(el), tips = [];
  const lasers = rankLasers(gear, el, 1), mods = rankModules(gear, el, { passive: 1, active: 1 });
  const top = (lasers[1] || lasers[2] || [])[0];
  if (n.volatile) tips.push(`Volatile (instability ${n.i}): the rock can burst if the charge runs past the optimal window. Favour gear that lowers instability or slows overcharge, and keep your distance.`);
  else if (n.touchy) tips.push(`Fairly touchy (instability ${n.i}): watch the charge bar, and lower instability where you can.`);
  if (n.hard) tips.push(`Hard to crack (resistance ${n.r}): it eats laser power. Pick lasers and modules that cut resistance.`);
  else if (n.easy) tips.push(`Easy to crack (resistance ${n.r}): almost any laser works, so save active module charges for harder rocks.`);
  if (n.narrow) tips.push(`Narrow charge window: a window-widening module${mods.passive[0] ? ` such as ${mods.passive[0].name}` : ''} makes it much easier to hold the charge in range.`);
  if (n.blast) tips.push(`Bursts hard (explosion ×${n.blastX}): do not stand next to a rock that is about to break.`);
  if (deposits[0]) tips.push(`Best chance: ${deposits[0].deposit} rocks, up to ${Math.round(deposits[0].max)}% of the rock (the game files' limit, not a live spawn rate).`);
  if (top) tips.push(`Starting point: ${top.name}${top.why ? ` (${top.why})` : ''}.`);
  return tips;
}
