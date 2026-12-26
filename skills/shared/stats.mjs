// Every number the studio and the Claude Code pack show. Zero dependencies (browsers, Node 22+, the pack).
// Owner: engine builder. Spec §7 "numbers are code", amendment fixes 3 and 8. Models never write a number.
//
//   Simulated side: Wilson 95% ranges per round, the paired exact test (McNemar) for A vs B and for round 1 vs round 2,
//   the frozen forecast pooled over repeats with the min-max range ("simulation noise").
//   Real side: counts only under 50 visitors per variant, "early" until 200 pooled, then the level check.
//   Winner: "chance B beats A" from a beta-binomial (uniform priors), called at 95%, with the visitors still needed.

export const ALPHA = 0.05;
export const CALL_AT = 0.95;
export const JOIN = 5; // judge anchor that counts as "joined"
export const STAGE = { countsOnlyBelow: 50, comparableFrom: 200 };

const round6 = (x) => Math.round(x * 1e6) / 1e6;

// ---------- Distributions ----------
/** ln Γ(x), Lanczos (g = 7, n = 9). Good to ~1e-13 for x > 0. */
function lgamma(x) {
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
  x -= 1;
  let a = c[0];
  const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += c[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}
const lbeta = (a, b) => lgamma(a) + lgamma(b) - lgamma(a + b);
const lchoose = (n, k) => lgamma(n + 1) - lgamma(k + 1) - lgamma(n - k + 1);

/** Wilson score range. n = 0 gives the honest [0, 1]. */
export function wilson(k, n, z = 1.96) {
  if (!n) return { low: 0, mid: 0, high: 1 };
  const p = k / n;
  const z2 = z * z;
  const d = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / d;
  return { low: round6(Math.max(0, centre - half)), mid: round6(p), high: round6(Math.min(1, centre + half)) };
}

/** Exact two-sided McNemar: binomial(onlyA + onlyB, 1/2) on the discordant pairs. */
export function mcnemar(onlyA, onlyB) {
  const n = onlyA + onlyB;
  if (!n) return 1;
  const k = Math.min(onlyA, onlyB);
  let tail = 0;
  for (let i = 0; i <= k; i++) tail += Math.exp(lchoose(n, i) - n * Math.LN2);
  return round6(Math.min(1, 2 * tail));
}

/** P(rate B > rate A) with Beta(1 + signups, 1 + misses) on each side (exact sum; counts are rounded to integers). */
export function chanceBBeatsA(a, b) {
  const aA = 1 + Math.round(a.joined), bA = 1 + Math.round(a.shown - a.joined);
  const aB = 1 + Math.round(b.joined), bB = 1 + Math.round(b.shown - b.joined);
  let total = 0;
  for (let i = 0; i < aB; i++) total += Math.exp(lbeta(aA + i, bA + bB) - Math.log(bB + i) - lbeta(1 + i, bB) - lbeta(aA, bA));
  return round6(Math.min(1, Math.max(0, total)));
}

/** Extra visitors (both variants together) until the chance passes 95% either way if today's rates hold.
 *  0 = already called. null = no visitors yet, rates level, or more than `cap` would be needed. */
export function visitorsStillNeeded(a, b, callAt = CALL_AT, cap = 200_000) {
  if (!a.shown || !b.shown) return null;
  const called = (m) => {
    const c = chanceBBeatsA(
      { shown: a.shown + m, joined: a.joined + (a.joined / a.shown) * m },
      { shown: b.shown + m, joined: b.joined + (b.joined / b.shown) * m },
    );
    return c >= callAt || c <= 1 - callAt;
  };
  if (called(0)) return 0;
  if (a.joined / a.shown === b.joined / b.shown) return null;
  let hi = 50;
  while (!called(hi)) if ((hi *= 2) > cap / 2) return null;
  let lo = hi === 50 ? 0 : hi / 2; // called(lo) is false
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (called(mid)) hi = mid;
    else lo = mid;
  }
  return hi * 2;
}

// ---------- Simulated rounds ----------
const verdictAB = (onlyA, onlyB, p) => (p < ALPHA ? (onlyB > onlyA ? 'B' : 'A') : 'no-clear-winner');

/** Van Westendorp: the acceptable range between the "marginal cheapness" and "marginal expensiveness" crossings.
 *  Fewer than `min` answers -> null (the UI labels it the weakest signal). */
export function vanWestendorp(answers, min = 10) {
  if (answers.length < min) return null;
  const grid = [...new Set(answers.flatMap((a) => [a.tooCheap, a.bargain, a.expensive, a.tooExpensive]))].sort((x, y) => x - y);
  const share = (f) => answers.filter(f).length / answers.length;
  const low = grid.find((p) => share((a) => a.bargain < p) >= share((a) => a.tooCheap >= p));
  const high = grid.find((p) => share((a) => a.tooExpensive <= p) >= share((a) => a.expensive > p));
  if (low === undefined || high === undefined || low > high) return null;
  return { low, high, answers: answers.length };
}

/**
 * The round's tally, from Phase A reactions only (feed replies are never counted).
 * @param {Array<{personaId: string, variant: 'A'|'B', anchor: number|null, objection: string|null, price: object|null}>} reactions
 * @param {string[]} objectionTags fixed tag order (OBJECTIONS)
 * @param {(r: {personaId: string}) => boolean} [countsObjection] which reactions count toward objections and price
 *   (the engine passes target people only: "not for me" from people outside the audience is expected, not a fix)
 */
export function tallyRound(reactions, objectionTags, countsObjection = () => true) {
  const side = (v) => {
    const rx = reactions.filter((r) => r.variant === v);
    const judged = rx.filter((r) => r.anchor !== null);
    const joined = judged.filter((r) => r.anchor === JOIN).length;
    return { shown: rx.length, judged: judged.length, joined, interested: judged.filter((r) => r.anchor === 4).length, joinRate: wilson(joined, judged.length) };
  };
  const joinedBy = (v) => new Map(reactions.filter((r) => r.variant === v && r.anchor !== null).map((r) => [r.personaId, r.anchor === JOIN]));
  const a = joinedBy('A'), b = joinedBy('B');
  let onlyA = 0, onlyB = 0;
  for (const [id, ja] of a) {
    if (!b.has(id)) continue;
    if (ja && !b.get(id)) onlyA++;
    if (!ja && b.get(id)) onlyB++;
  }
  const p = mcnemar(onlyA, onlyB);
  const voiced = reactions.filter(countsObjection);
  const objections = objectionTags
    .map((tag) => ({ tag, count: voiced.filter((r) => r.objection === tag).length }))
    .filter((o) => o.count > 0)
    .sort((x, y) => y.count - x.count);
  return {
    A: side('A'),
    B: side('B'),
    paired: { onlyA, onlyB, p, verdict: verdictAB(onlyA, onlyB, p) },
    objections,
    price: vanWestendorp(voiced.filter((r) => r.price).map((r) => r.price)),
  };
}

/** Round 2 vs round 1 for one variant, same people: who moved toward joining and who moved away (paired exact test). */
export function roundChange(round1, round2, variant) {
  const before = new Map(round1.filter((r) => r.variant === variant && r.anchor !== null).map((r) => [r.personaId, r.anchor === JOIN]));
  let toward = 0, away = 0;
  for (const r of round2) {
    if (r.variant !== variant || r.anchor === null || !before.has(r.personaId)) continue;
    const was = before.get(r.personaId), now = r.anchor === JOIN;
    if (!was && now) toward++;
    if (was && !now) away++;
  }
  const p = mcnemar(toward, away);
  return { toward, away, p, verdict: p < ALPHA ? (toward > away ? 'better' : 'worse') : 'no-clear-change' };
}

// ---------- Forecast ----------
/** Pooled rate with the min-max of the repeats as its range. Raw, never "corrected". */
export function pool(repeats) {
  const shown = repeats.reduce((s, r) => s + r.shown, 0);
  const joined = repeats.reduce((s, r) => s + r.joined, 0);
  const rates = repeats.map((r) => (r.shown ? r.joined / r.shown : 0));
  const low = round6(Math.min(...rates)), high = round6(Math.max(...rates));
  return { shown, joined, rate: { low, mid: Math.min(high, Math.max(low, round6(shown ? joined / shown : 0))), high } };
}

/**
 * The forecast draft sent to publish_page.
 * The repeats are the same people several times, so the chance uses per-person counts (pooled / repeats), not 3x the people.
 * A winner needs both: the chance past 95% and repeat ranges that do not overlap (KB §3: overlap = "no clear winner").
 * ponytail: per-person averaging is a simple deflation; a per-person random-effects model is the upgrade if it matters.
 */
export function buildForecast({ model, personaCount, fingerprints, repeats, target }) {
  const A = pool(repeats.map((r) => r.A)), B = pool(repeats.map((r) => r.B));
  const per = (p) => ({ shown: p.shown / repeats.length, joined: p.joined / repeats.length });
  const chance = chanceBBeatsA(per(A), per(B));
  const winner = chance >= CALL_AT && B.rate.low > A.rate.high ? 'B' : chance <= 1 - CALL_AT && A.rate.low > B.rate.high ? 'A' : 'none';
  return {
    model,
    personaCount,
    fingerprints,
    repeats,
    rates: { A: A.rate, B: B.rate },
    chanceBBeatsA: chance,
    winner,
    target,
  };
}

// ---------- Real side and the report ----------
export function realStage(a, b) {
  if (Math.min(a.visitors, b.visitors) < STAGE.countsOnlyBelow) return 'counts-only';
  return a.visitors + b.visitors < STAGE.comparableFrom ? 'early' : 'comparable';
}

/** "Wide" = the real range's top is more than 2.5x its bottom (or the bottom is 0). */
const isWide = (r) => r.low === 0 || r.high > 2.5 * r.low;

/**
 * The report (ReportSchema) from the frozen forecast and the page's aggregates. Only nextTests is model text.
 * @param {{ forecast: object, real: {A: {visitors: number, signups: number}, B: {visitors: number, signups: number}},
 *           bySource: Array<{source: string, visitors: number, signups: number}>, flagged: number, capturedAt: string, nextTests?: string }} x
 */
/** Both versions pooled over the repeats, min-max range: the level the report checks. */
export const pooledRate = (forecast) => pool(forecast.repeats.map((r) => ({ shown: r.A.shown + r.B.shown, joined: r.A.joined + r.B.joined }))).rate;

export function buildReport({ forecast, real, bySource, flagged, capturedAt, nextTests = '' }) {
  const sim = pooledRate(forecast);
  const stage = realStage(real.A, real.B);
  const visitors = real.A.visitors + real.B.visitors, signups = real.A.signups + real.B.signups;
  const realRange = stage === 'counts-only' ? null : wilson(signups, visitors);
  let verdict = 'not-yet';
  if (stage === 'comparable') {
    if (sim.mid > realRange.high) verdict = 'ran-hot';
    else if (sim.mid < realRange.low) verdict = 'ran-cold';
    else verdict = isWide(realRange) ? 'within-range-wide' : 'within-range';
  }
  const a = { shown: real.A.visitors, joined: real.A.signups }, b = { shown: real.B.visitors, joined: real.B.signups };
  const chance = a.shown && b.shown ? chanceBBeatsA(a, b) : null;
  const realWinner = chance === null ? null : chance >= CALL_AT ? 'B' : chance <= 1 - CALL_AT ? 'A' : null;
  return {
    capturedAt,
    real,
    bySource,
    flagged,
    stage,
    level: { simulated: sim, real: realRange, verdict },
    winner: {
      chanceBBeatsA: chance,
      callAt: CALL_AT,
      visitorsStillNeeded: realWinner ? 0 : visitorsStillNeeded(a, b),
      realWinner,
      simPicked: forecast.winner,
      verdict: realWinner === null ? 'not-called-yet' : realWinner === forecast.winner ? 'yes' : 'no',
    },
    target: { rate: forecast.target, hit: stage === 'counts-only' ? null : signups / visitors >= forecast.target },
    nextTests,
  };
}

/**
 * The report straight from a page_stats result (src/contracts/api.ts PageStats): the studio's report step and the owner
 * stats page use the same numbers. Flagged and voided views/sign-ups are never counted, only reported.
 * @param {{ forecast: object, variants: {A: {views: number, signups: number}, B: {views: number, signups: number}},
 *           bySource: Array<{source: string, variant: 'A'|'B', views: number, signups: number}>,
 *           flagged: {views: number, signups: number}, voided: {views: number, signups: number} }} stats
 * @param {{ capturedAt: string, nextTests?: string }} opts
 */
export function reportFromPageStats(stats, { capturedAt, nextTests = '' }) {
  const counts = (c) => ({ visitors: c.views, signups: Math.min(c.signups, c.views) });
  const bySource = new Map();
  for (const s of stats.bySource) {
    const t = bySource.get(s.source) ?? { views: 0, signups: 0 };
    bySource.set(s.source, { views: t.views + s.views, signups: t.signups + s.signups });
  }
  return buildReport({
    forecast: stats.forecast,
    real: { A: counts(stats.variants.A), B: counts(stats.variants.B) },
    bySource: [...bySource].map(([source, c]) => ({ source, ...counts(c) })).sort((a, b) => b.visitors - a.visitors).slice(0, 20),
    flagged: stats.flagged.views + stats.flagged.signups + stats.voided.views + stats.voided.signups,
    capturedAt,
    nextTests,
  });
}

/** The verdict sentences for the owner stats page, from one page_stats result. */
export const pageStatsLines = (stats, capturedAt = new Date().toISOString()) => reportLines(reportFromPageStats(stats, { capturedAt }), stats.forecast, { ended: Boolean(stats.endedAt) });

// ---------- Wording (KB §3). Filled templates only; "simulated" and a range next to every simulated number. ----------
/** 0.035 -> "3.5%", 0.12 -> "12%". */
export const fmtPct = (x) => {
  const v = x * 100;
  return `${v < 10 ? (Math.round(v * 10) / 10).toFixed(1).replace(/\.0$/, '') : Math.round(v)}%`;
};
/** A chance never prints as 100% or 0%: 0.997 -> ">99%", 0.003 -> "<1%". */
export const fmtChance = (x) => (x >= 0.995 ? '>99%' : x <= 0.005 ? '<1%' : fmtPct(x));
/** {low: .04, high: .08} -> "4% to 8%" (the studio, the pages site and the pack write ranges the same way). */
export const fmtRange = (r) => `${fmtPct(r.low)} to ${fmtPct(r.high)}`;

/** The frozen forecast in words. Every simulated number names its version (or both versions pooled) and carries its range:
 *  "both versions, pooled 7.6% (7.4% to 7.9%); version A 8.6% (8.2% to 9.6%); version B 6.6% (5.5% to 7.6%)". */
export const simRatesText = (forecast) =>
  [['both versions, pooled', pooledRate(forecast)], ['version A', forecast.rates.A], ['version B', forecast.rates.B]]
    .map(([label, r]) => `${label} ${fmtPct(r.mid)} (${fmtRange(r)})`)
    .join('; ');

// ---------- Dates: one plain format everywhere, in UTC, times labelled. No Intl: browsers disagree on the comma. ----------
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n) => String(n).padStart(2, '0');
/** "Mon 4 Jan 2027" (UTC). */
export const fmtDate = (iso) => {
  const d = new Date(iso);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};
/** "Mon 4 Jan 2027, 14:05 UTC". */
export const fmtTime = (iso) => {
  const d = new Date(iso);
  return `${fmtDate(iso)}, ${two(d.getUTCHours())}:${two(d.getUTCMinutes())} UTC`;
};

/** "Variant A: simulated join intent 7% (4–11%)" for a round tally side. */
export const simRateLine = (variant, side) => `Variant ${variant}: simulated join intent ${fmtPct(side.joinRate.mid)} (${fmtRange(side.joinRate)})`;

const LEVEL_WORDS = {
  'ran-hot': 'The simulation ran hot this time.',
  'ran-cold': 'The simulation ran cold this time.',
  'within-range': 'The simulation was within range.',
  'within-range-wide': 'The simulation was within range, but the range is wide.',
  'not-yet': `We compare levels from ${STAGE.comparableFrom} visitors.`,
};

/** The report's sentences, level check first (amendment fix 3). `ended`: the test is over, so no "so far" or "more visitors". */
export function reportLines(report, forecast, { ended = false } = {}) {
  const r = report;
  const soFar = ended ? '' : ' so far';
  const visitors = r.real.A.visitors + r.real.B.visitors, signups = r.real.A.signups + r.real.B.signups;
  const lines = [
    `Simulated join rate from ${forecast.personaCount} simulated people, ${forecast.repeats.length} runs (the range is simulation noise): ${simRatesText(forecast)}. Simulated people usually react more warmly than real ones.`,
  ];
  if (r.stage === 'counts-only')
    lines.push(`Real${soFar}: A ${r.real.A.signups} of ${r.real.A.visitors} visitors joined, B ${r.real.B.signups} of ${r.real.B.visitors}.`);
  else
    lines.push(`Real: ${signups} of ${visitors} visitors joined, ${fmtPct(signups / visitors)} (likely range ${fmtRange(r.level.real)})${r.stage === 'early' ? ', early' : ''}. ${LEVEL_WORDS[r.level.verdict]}`);
  // The one "chance B beats A" a report shows: from real visitors. The simulation's side is its pick, not a second chance.
  const w = r.winner;
  const picked = w.simPicked === 'none' ? 'no clear winner' : w.simPicked;
  // Spec §7: counts only, no percentages, under 50 visitors per version (this also covers a version with no visitors).
  if (r.stage === 'counts-only')
    lines.push(
      ended
        ? `The test ended with too few visitors to compare the versions (we compare from ${STAGE.countsOnlyBelow} visitors per version). The simulation picked ${picked}.`
        : `Too few visitors to compare the versions yet. We show rates and compare from ${STAGE.countsOnlyBelow} visitors per version. The simulation picked ${picked}.`,
    );
  else if (w.realWinner)
    lines.push(`Chance B beats A with real visitors: ${fmtChance(w.chanceBBeatsA)} (we call it at 95%). ${w.realWinner} did better with real visitors. Did the simulation pick the winner? ${w.verdict === 'yes' ? 'Yes' : 'No'} (it picked ${picked}).`);
  else {
    const more = ended
      ? 'The test ended before that was settled.'
      : w.visitorsStillNeeded === null
        ? 'The two rates are close, so more visitors may not settle it.'
        : `About ${w.visitorsStillNeeded} more visitors would settle it if the current rates hold.`;
    lines.push(`Chance B beats A with real visitors: ${fmtChance(w.chanceBBeatsA)} (we call it at 95%). ${more} The simulation picked ${picked}.`);
  }
  lines.push(`Target ${fmtPct(r.target.rate)}: ${r.target.hit === null ? (ended ? 'too few visitors to measure' : 'not measured yet') : r.target.hit ? `hit${soFar}` : `missed${soFar}`}.`);
  if (r.bySource.length) lines.push(`Traffic: ${r.bySource.map((s) => `${s.source} ${s.visitors}`).join(', ')}.`);
  if (r.flagged) lines.push(`Flagged and not counted: ${r.flagged}.`);
  lines.push('What this means: use the simulation to compare pitches, not to predict your exact sign-up rate.');
  lines.push('Simulated people are not real people. The forecast is a guess, logged before the page went live.');
  return lines;
}
