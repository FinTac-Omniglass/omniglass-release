// Contracts that can reward a blueprint, from the game's ContractGenerator records: who offers them, what they are called,
// where they are available and the odds of the blueprint. Pure shaping in shapeContracts(); collect() does the reading.
import { rosterOf, mergeMax, isEmpty } from './spawns.js';
import { loc } from './locations.js';

const keyOf = (recordName) => recordName.slice(recordName.indexOf('.') + 1);
const arr = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const humanize = (s) => String(s || '').replace(/[_]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
/** The game fills names in at run time (~mission(TargetName)); show a readable stand-in. */
export const cleanTitle = (t) => String(t || '').replace(/~mission\((\w+)\)/g, (_, k) => (k === 'TargetName' ? 'the target' : '[' + k.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase() + ']')).replace(/\s+/g, ' ').trim();
const boolParam = (list, name) => { const p = arr(list).find((x) => x.param === name); return p ? p.value : undefined; };
const strParam = (list, name) => { const p = arr(list).find((x) => x.param === name); return p ? p.value : ''; };
/** The text key a title points at ("@Foxwell_Patrol_Title_001" -> "Foxwell_Patrol_Title_001"), or '' when the title is not a key. */
export const textKey = (v) => (typeof v === 'string' && /^@[A-Za-z0-9_.,-]{1,200}$/.test(v) ? v.slice(1) : '');

/**
 * The tags the game files can tell us about a contract (checked against scmdb's list, 997 missions, on 4.10.3):
 *   illegal: the Illegal flag, set on the contract or its generator (matched exactly)
 *   chain:   the contract needs an earlier contract completed (found every one scmdb tags, plus some it does not)
 *   once:    the OnceOnly flag (catches only part of what scmdb calls unique)
 */
export function contractFlags(h, c) {
  const gp = h.contractParams?.boolParamOverrides, cp = c.paramOverrides?.boolParamOverrides, av = h.defaultAvailability || {};
  const flag = (n) => boolParam(cp, n) ?? boolParam(gp, n);
  const pres = [...arr(av.prerequisites), ...arr(c.additionalPrerequisites)];
  return {
    illegal: flag('Illegal') === true,
    chain: pres.some((p) => p._t === 'ContractPrerequisite_CompletedContractTags'),
    once: flag('OnceOnly') === true || av.onceOnly === true,
  };
}

/**
 * The reputation a contract pays. One reputation result gives that amount (its outcome flags only say which variant it belongs to; checked
 * against another community list, 34 of 36 and 273 of 276 contracts of two such groups agree). Several results with different amounts
 * are not settled by the data, so those give null rather than a guess; several with the same amount give that amount.
 */
export function repOf(c, ctx) {
  const leg = arr(c.contractResults?.contractResults).filter((r) => r._t === 'ContractResult_LegacyReputation');
  if (!leg.length) return null;
  const amounts = [...new Set(leg.map((l) => ctx.repAmount?.(l.contractResultReputationAmounts?.reward)))];
  return amounts.length === 1 && Number.isFinite(amounts[0]) ? amounts[0] : null;
}

/**
 * Every reputation payout of a contract, one per scope: [{ s: scope name, a: amount, b?: the higher amount when that scope has two }].
 * Several scopes are several real payouts (for example a faction and a region); two amounts in ONE scope are variants of the outcome.
 */
export function repList(c, ctx) {
  const leg = arr(c.contractResults?.contractResults).filter((r) => r._t === 'ContractResult_LegacyReputation');
  const by = new Map();
  for (const l of leg) {
    const ra = l.contractResultReputationAmounts, a = ctx.repAmount?.(ra?.reward);
    if (!Number.isFinite(a)) continue;
    const sk = ctx.ref?.(ra?.reputationScope) || '', s = ctx.scopeName?.(ra?.reputationScope) || humanize(keyOf(sk || 'x.'));
    if (!by.has(sk)) by.set(sk, { s, v: [] });
    by.get(sk).v.push(a);
  }
  return [...by.values()].map(({ s, v }) => { const lo = Math.min(...v), hi = Math.max(...v); return lo === hi ? { s, a: lo } : { s, a: lo, b: hi }; }).sort((x, y) => (y.b ?? y.a) - (x.b ?? x.a));
}

/**
 * @param gen  { name, generators: [ { debugName, contractParams, defaultAvailability, contracts: [...] } ] } (pointers resolved, refs left as { $ref })
 * @param ctx  { ini, ref(ptr) -> record name or '' }
 */
export function shapeContracts(gen, ctx) {
  const out = [];
  for (const h of arr(gen.generators)) {
    const gp = h.contractParams?.stringParamOverrides;
    const localities = arr(h.defaultAvailability?.prerequisites).map((p) => ctx.ref(p.localityAvailable)).filter(Boolean).map((n) => humanize(keyOf(n)));
    for (const c of arr(h.contracts)) {
      const results = arr(c.contractResults?.contractResults).filter((r) => r.blueprintPool);
      if (!results.length) continue;
      const cp = c.paramOverrides?.stringParamOverrides;
      const titleRaw = strParam(cp, 'Title') || strParam(gp, 'Title');
      const descRaw = strParam(cp, 'Description') || strParam(gp, 'Description');
      const title = cleanTitle(loc(ctx.ini, titleRaw));
      const contractor = loc(ctx.ini, strParam(cp, 'Contractor') || strParam(gp, 'Contractor'));
      const template = ctx.ref(c.template);
      const need = [];
      for (const pr of [...arr(h.defaultAvailability?.prerequisites), ...arr(c.additionalPrerequisites)]) {
        if (pr._t !== 'ContractPrerequisite_Reputation' || pr.exclude) continue;
        const min = ctx.standing?.(pr.minStanding);
        if (!min) continue;
        const sk = ctx.ref(pr.scope), fk = ctx.ref(pr.factionReputation);
        need.push({ scope: ctx.scopeName?.(pr.scope) || '', scopeKey: sk ? keyOf(sk) : '', fac: fk ? keyOf(fk) : '', facName: ctx.facName?.(pr.factionReputation) || '', rank: min });
      }
      const rep = repOf(c, ctx), reps = repList(c, ctx);
      for (const r of results) {
        const pool = ctx.ref(r.blueprintPool);
        if (!pool) continue;
        out.push({
          gen: keyOf(gen.name), contract: c.debugName || '', titleKey: textKey(titleRaw), descKey: textKey(descRaw), title: title || humanize(c.debugName || h.debugName || keyOf(gen.name)),
          contractor: contractor || humanize(h.debugName || keyOf(gen.name)), template: template ? keyOf(template) : '',
          where: [...new Set(localities)], need, minutes: Number.isFinite(c.contractResults?.timeToComplete) ? c.contractResults.timeToComplete : null,
          pool: keyOf(pool), chance: typeof r.chance === 'number' ? r.chance : 1, ...(rep !== null ? { rep } : {}), ...(reps.length > 1 || reps.some((e) => e.b !== undefined) ? { reps } : {}), ...contractFlags(h, c),
        });
      }
    }
  }
  return out;
}

function prepare(dc, ini) {
  const records = [...dc.records()];
  const byId = new Map(records.map((r) => [r.id, r]));
  const walk = (v, d = 0) => {
    if (Array.isArray(v)) return v.map((x) => walk(x, d));
    if (v && typeof v === 'object') {
      if (v.$ptr) return d > 16 ? null : { _t: v.$ptr[0], ...walk(dc.deref(v), d + 1) };
      if (v.$ref !== undefined) return v;
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, d)]));
    }
    return v;
  };
  const standing = (p) => { const r = byId.get(p?.$ref); if (!r) return ''; const d = dc.recordData(r, 2); return loc(ini, d.displayName) || d.name || keyOf(r.name); };
  const scopeName = (p) => { const r = byId.get(p?.$ref); if (!r) return ''; const d = dc.recordData(r, 2); return loc(ini, d.displayName) || d.scopeName || keyOf(r.name); };
  const facName = (p) => { const r = byId.get(p?.$ref); if (!r) return ''; const d = dc.recordData(r, 1); return loc(ini, d.displayName) || humanize(keyOf(r.name).replace(/^FactionReputation_(Lawful_|Unlawful_)?/, '')); };
  const repAmount = (p) => { const r = byId.get(p?.$ref); if (!r) return null; const a = dc.recordData(r, 2)?.reputationAmount; return Number.isFinite(a) ? a : null; };
  // the text key of a standing's display name ("RepStanding_TransportGuild_Rank2", which reads "Junior")
  const standingKey = (p) => { const r = byId.get(p?.$ref); return r ? textKey(dc.recordData(r, 2)?.displayName) : ''; };
  const ctx = { ini, standing, standingKey, scopeName, facName, repAmount, ref: (p) => (p && p.$ref !== undefined ? byId.get(p.$ref)?.name || '' : '') };
  const generators = () => records.filter((r) => r.name.startsWith('ContractGenerator.')).map((r) => ({ name: r.name, ...walk(dc.recordData(r, 2)) }));
  // the older mission records (hauling, bounties, XenoThreat, mercenary and many more); the ones marked not for release never show in game
  const brokers = () => records.filter((r) => r.name.startsWith('MissionBrokerEntry.')).map((r) => dc.recordData(r, 3)).filter((d) => d && !d.notForRelease).map((d) => walk(d));
  return { ctx, generators, brokers };
}

export function collect(dc, ini) {
  const { ctx, generators } = prepare(dc, ini);
  return generators().flatMap((g) => shapeContracts(g, ctx));
}

/**
 * Every (faction reputation, scope) pair that contracts either gate on or pay out in, across ALL contracts.
 * Returns [{ scopeKey, fac, facName }]. Pure part: shapePairs().
 */
export function shapePairs(node, ctx, out = new Map()) {
  if (Array.isArray(node)) { for (const x of node) shapePairs(x, ctx, out); return out; }
  if (!node || typeof node !== 'object') return out;
  let fr = null, sc = null;
  if (node._t === 'ContractPrerequisite_Reputation' && !node.exclude) { fr = node.factionReputation; sc = node.scope; }
  else if (node._t === 'ContractResult_LegacyReputation') { fr = node.contractResultReputationAmounts?.factionReputation; sc = node.contractResultReputationAmounts?.reputationScope; }
  else if (node._t === 'ContractResult_CalculatedReputation') { fr = node.factionReputation; sc = node.reputationScope; }
  const f = ctx.ref(fr), c = ctx.ref(sc);
  if (f && c) out.set(`${keyOf(f)}|${keyOf(c)}`, { scopeKey: keyOf(c), fac: keyOf(f), facName: ctx.facName?.(fr) || '' });
  for (const v of Object.values(node)) shapePairs(v, ctx, out);
  return out;
}

export function collectPairs(dc, ini) {
  const { ctx, generators } = prepare(dc, ini);
  const out = new Map();
  for (const g of generators()) shapePairs(g, ctx, out);
  return [...out.values()];
}

/** Every contract in the game (not only blueprint rewards) with its tags, for checking our tags against another list. */
export function collectFlags(dc, ini) {
  const { ctx, generators } = prepare(dc, ini);
  const out = [];
  for (const gen of generators()) {
    for (const h of arr(gen.generators)) {
      const gp = h.contractParams?.stringParamOverrides;
      for (const c of arr(h.contracts)) {
        const cp = c.paramOverrides?.stringParamOverrides;
        out.push({
          title: cleanTitle(loc(ctx.ini, strParam(cp, 'Title') || strParam(gp, 'Title'))),
          contractor: loc(ctx.ini, strParam(cp, 'Contractor') || strParam(gp, 'Contractor')),
          ...contractFlags(h, c),
        });
      }
    }
  }
  return out;
}

/**
 * The reputation a contract pays on success, one number per reputation scope: the positive amounts of every legacy reputation result in a
 * scope are added (a contract can pay 300 on one outcome flag plus 60 base in the same scope: 360). Different scopes are separate payouts
 * and stay separate. With no legacy reputation, the scenario points it awards (PointsToAward) are used, as Smart Citizen does.
 * Checked against Star Strings' title tags for LIVE 4.10.3: 659 of 676 titles agree.
 */
export function titlePay(c, ctx) {
  const results = arr(c.contractResults?.contractResults), by = new Map();
  for (const l of results.filter((r) => r._t === 'ContractResult_LegacyReputation')) {
    const ra = l.contractResultReputationAmounts, a = ctx.repAmount?.(ra?.reward);
    if (!Number.isFinite(a) || a <= 0) continue;
    const sk = ctx.ref?.(ra?.reputationScope) || '';
    by.set(sk, (by.get(sk) || 0) + a);
  }
  if (by.size) return [...by.values()];
  for (const s of results.filter((r) => r._t === 'ContractResult_ScenarioProgress')) if (Number.isFinite(s.PointsToAward) && s.PointsToAward > 0) return [s.PointsToAward];
  return [];
}
/**
 * The older kind of mission record (MissionBrokerEntry): most hauling, bounty, XenoThreat and mercenary contracts still come from these, not from
 * contract generators. Its reputation results are listed per mission result in the game's order; the first is success (on LIVE 4.10.3: 2285
 * positive amounts there, and almost only penalties in the others). Positive amounts in one scope add up, the same rule as titlePay.
 */
export function brokerPay(e, ctx) {
  const ok = arr(e?.missionResultReputationRewards)[0], by = new Map();
  for (const a of arr(ok?.reputationAmounts)) {
    const v = ctx.repAmount?.(a.reward);
    if (!Number.isFinite(v) || v <= 0) continue;
    const sk = ctx.ref?.(a.reputationScope) || '';
    by.set(sk, (by.get(sk) || 0) + v);
  }
  return [...by.values()];
}
/** A text key that is a real line of game text (the LOC_ placeholders are not, so they are never tagged). */
const realKey = (v) => { const k = textKey(v); return /^LOC_/i.test(k) ? '' : k; };
/** The rank a broker mission asks for (its "at least this standing" requirement), as the text key of that rank's name; '' when none. */
export function requiredRank(e, ctx) {
  for (const x of arr(e?.reputationRequirements?.expression)) {
    if (x?.standing && (!x.comparison || x.comparison === 'GreaterThanOrEqualTo')) { const k = ctx?.standingKey?.(x.standing) || ''; if (k) return k; }
  }
  return '';
}
/**
 * One broker mission as a coverage row (never a blueprint reward: those come from contract generators). A title the game builds around the
 * player's rank ("~mission(ReputationRank) Rank - ~mission(CargoGradeToken) Cargo Haul", Covalex hauling) is one text line for every rank,
 * but each rank pays its own amount (LIVE 4.10.3: Rookie 50, Junior 500, Member 1000, Experienced 2000, Senior 4000, Master 8000). Those
 * rows carry the rank's name key in `rank`, so the tag goes on the rank word ("Junior [500 REP] Rank - ...") instead of a vague range.
 */
export function shapeBroker(e, ctx) {
  const tk = realKey(e?.title), row = { tk, dk: realKey(e?.description), bp: false, pay: ctx ? brokerPay(e, ctx) : [] };
  const text = tk && ctx?.ini?.get ? String(ctx.ini.get(tk) ?? '') : '';
  const rank = /~mission\(ReputationRank\)/i.test(text) ? requiredRank(e, ctx) : '';
  return rank ? { ...row, rank, rankName: String(ctx.ini.get(rank) ?? '') } : row;
}

/** Every contract of one generator, with or without a blueprint: its title and description text keys and whether it pays a blueprint. */
export function shapeCoverage(gen, ctx) {
  const out = [];
  for (const h of arr(gen.generators)) {
    const gp = h.contractParams?.stringParamOverrides;
    for (const c of arr(h.contracts)) {
      const cp = c.paramOverrides?.stringParamOverrides;
      const tk = textKey(strParam(cp, 'Title') || strParam(gp, 'Title'));
      const row = { tk, dk: textKey(strParam(cp, 'Description') || strParam(gp, 'Description')), bp: arr(c.contractResults?.contractResults).some((r) => r.blueprintPool), pay: ctx ? titlePay(c, ctx) : [] };
      // a title built around the player's rank: the amount goes on the rank's name (see shapeBroker)
      const text = tk && ctx?.ini?.get ? String(ctx.ini.get(tk) ?? '') : '';
      let rank = '';
      if (/~mission\(ReputationRank\)/i.test(text)) {
        rank = c.minStanding ? ctx.standingKey?.(c.minStanding) || '' : ''; // the contract's own rank band (hauling generators)
        if (!rank) for (const pr of [...arr(h.defaultAvailability?.prerequisites), ...arr(c.additionalPrerequisites)]) {
          if (pr?._t === 'ContractPrerequisite_Reputation' && !pr.exclude && pr.minStanding) { rank = ctx.standingKey?.(pr.minStanding) || ''; if (rank) break; }
        }
      }
      out.push(rank ? { ...row, rank, rankName: String(ctx.ini.get(rank) ?? '') } : row);
    }
  }
  return out;
}
/** { t, d }: for each title / description key, [contracts using it, contracts paying a blueprint], only where some contract pays none. */
export function coverage(rows) {
  const t = new Map(), d = new Map();
  const add = (m, k, bp) => { if (!k) return; const e = m.get(k) || [0, 0]; e[0]++; if (bp) e[1]++; m.set(k, e); };
  for (const r of rows) { add(t, r.tk, r.bp); add(d, r.dk, r.bp); }
  const mixed = (m) => Object.fromEntries([...m].filter(([, e]) => e[1] < e[0]));
  // reputation per title key, the way the game's own tags write it: "100", or "50/300" when contracts of one title differ; a title shared by
  // four or more different amounts (bounty and mercenary tiers) reads as a range, "25-1000", so every tag stays short
  const amounts = new Map();
  for (const r of rows) {
    if (r.rank || !r.tk || /^LOC_/i.test(r.tk)) continue; // LOC_UNINITIALIZED and friends are placeholders, never real text
    for (const a of r.pay || []) if (Number.isFinite(a) && a > 0) { if (!amounts.has(r.tk)) amounts.set(r.tk, new Set()); amounts.get(r.tk).add(a); }
  }
  const tag = (v) => { const s = [...v].sort((x, y) => x - y); return s.length >= 4 ? `${s[0]}-${s[s.length - 1]}` : s.join('/'); };
  const r = Object.fromEntries([...amounts].map(([k, v]) => [k, tag(v)]));
  const { ranks, tn, rd } = rankRep(rows);
  return { t: mixed(t), d: mixed(d), r: { ...r, ...ranks }, ...(Object.keys(tn).length ? { tn } : {}), ...(Object.keys(rd).length ? { rd } : {}) };
}

/**
 * Reputation for titles the game builds around the player's rank ("~mission(ReputationRank) Rank - ..."), for every faction that does it.
 * The title is one line for every rank, but the rank word is the rank's own name, so the amount goes there: "Junior [500 REP] Rank - ...".
 * Several contractors can share one ladder's rank names and pay differently (LIVE 4.10.3: Covalex, Red Wind, Dead Saints and Ling Family all
 * use the hauling ranks). The rank word carries the amount most of those contracts pay at that rank; a title whose contracts pay something
 * else gets its own note: "[100 REP]" when it always pays the same, else "[REP by rank in details]" and a line in its descriptions:
 * "Reputation by rank: Trainee 50 · Rookie 50-200 · Junior 250 ..., plus 50 to a second ladder".
 * Returns { ranks: { rank name key -> "500" }, tn: { title key -> note }, rd: { description key -> line } }.
 */
export function rankRep(rows) {
  const main = (x) => { const v = (x.pay || []).filter((a) => Number.isFinite(a) && a > 0); return v.length ? Math.max(...v) : 0; };
  const list = rows.filter((x) => x.rank && x.tk && !/^LOC_/i.test(x.tk) && main(x) > 0);
  const byTitle = new Map();
  for (const x of list) { if (!byTitle.has(x.tk)) byTitle.set(x.tk, []); byTitle.get(x.tk).push(x); }
  // Each rank word takes the amount of the busiest title that offers that rank (the contractor most of these contracts come from: Covalex),
  // its most common amount there; ties go to the lower amount.
  const size = (tk) => byTitle.get(tk).length, ranks = {};
  for (const rk of new Set(list.map((x) => x.rank))) {
    const tk = [...byTitle.keys()].filter((t) => byTitle.get(t).some((x) => x.rank === rk)).sort((a, b) => size(b) - size(a) || a.localeCompare(b))[0];
    const m = new Map(); for (const x of byTitle.get(tk)) if (x.rank === rk) m.set(main(x), (m.get(main(x)) || 0) + 1);
    ranks[rk] = String([...m].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0]);
  }
  const tn = {}, rd = {};
  const order = (a, b) => a.localeCompare(b, 'en', { numeric: true });
  for (const [tk, xs] of byTitle) {
    if (xs.every((x) => String(main(x)) === ranks[x.rank])) continue; // the rank words already tell the truth
    const rest = (x) => { const v = (x.pay || []).filter((a) => Number.isFinite(a) && a > 0); v.splice(v.indexOf(Math.max(...v)), 1); return v; }; // other ladders
    const mains = new Set(xs.map(main)), extras = new Set(xs.flatMap(rest));
    if (mains.size === 1 && !extras.size) { tn[tk] = `${[...mains][0]} REP`; continue; }
    tn[tk] = 'REP by rank in details';
    const per = new Map();
    for (const x of xs) { if (!per.has(x.rank)) per.set(x.rank, { name: x.rankName || x.rank, v: new Set() }); per.get(x.rank).v.add(main(x)); }
    const parts = [...per].sort((a, b) => order(a[0], b[0])).map(([, e]) => { const s = [...e.v].sort((a, b) => a - b); return `${e.name} ${s.length > 1 ? `${s[0]}-${s[s.length - 1]}` : s[0]}`; });
    const extra = [...extras].sort((a, b) => a - b);
    const line = `${parts.join(' · ')}${extra.length ? `, plus ${extra.join('/')} to a second ladder` : ''}`.slice(0, 300);
    for (const dk of new Set(xs.map((x) => x.dk).filter(Boolean))) rd[dk] = line;
  }
  return { ranks, tn, rd };
}
/** Who each contract description spawns (hostiles, friendlies, objectives with counts), keyed by description text key; contracts sharing a
 * description keep the largest count per kind. A contract with no spawn groups of its own uses its generator's. Method adapted from
 * Smart Citizen (Osiris DevWorks, Apache 2.0); see spawns.js and third_party/smart-citizen. */
export function collectSpawns(dc, ini) {
  const { generators, brokers } = prepare(dc, ini);
  const by = new Map();
  for (const g of generators()) for (const h of arr(g.generators)) {
    const gp = h.contractParams?.stringParamOverrides, hasSpawn = (ps) => arr(ps).some((p) => /SpawnDescriptions$/.test(p?.value?._t || ''));
    for (const c of arr(h.contracts)) {
      const dk = textKey(strParam(c.paramOverrides?.stringParamOverrides, 'Description') || strParam(gp, 'Description'));
      if (!dk) continue;
      const own = c.paramOverrides?.propertyOverrides, props = hasSpawn(own) ? own : h.contractParams?.propertyOverrides;
      const r = rosterOf(props);
      if (isEmpty(r)) continue;
      by.set(dk, mergeMax(by.get(dk) || {}, r));
    }
  }
  for (const e of brokers()) { // older mission records keep their spawn groups in their own properties
    const dk = realKey(e.description), r = dk ? rosterOf(e.properties) : null;
    if (r && !isEmpty(r)) by.set(dk, mergeMax(by.get(dk) || {}, r));
  }
  return Object.fromEntries(by);
}
export function collectCoverage(dc, ini) {
  const { ctx, generators, brokers } = prepare(dc, ini);
  return coverage([...generators().flatMap((g) => shapeCoverage(g, ctx)), ...brokers().map((e) => shapeBroker(e, ctx))]);
}
