// Worked examples for stats.mjs. Reference values are textbook results, computed independently of this file.
import { describe, expect, it } from 'vitest';
import {
  buildForecast,
  buildReport,
  chanceBBeatsA,
  fmtChance,
  fmtDate,
  fmtPct,
  fmtTime,
  mcnemar,
  pageStatsLines,
  pool,
  pooledRate,
  realStage,
  reportLines,
  roundChange,
  simRatesText,
  tallyRound,
  vanWestendorp,
  visitorsStillNeeded,
  wilson,
} from './stats.mjs';

const close = (x, y, d = 1e-4) => expect(Math.abs(x - y), `${x} vs ${y}`).toBeLessThan(d);

describe('Wilson ranges', () => {
  it('matches published values', () => {
    const a = wilson(5, 10); // 0.2366 - 0.7634
    close(a.low, 0.2366);
    close(a.high, 0.7634);
    const b = wilson(0, 10); // 0 - 0.2775
    expect(b.low).toBe(0);
    close(b.high, 0.2775);
    const c = wilson(12, 200); // 6%: 3.47% - 10.19%
    close(c.low, 0.0347);
    close(c.high, 0.1019);
    expect(wilson(0, 0)).toEqual({ low: 0, mid: 0, high: 1 });
  });
});

describe('paired exact test (McNemar)', () => {
  it('two-sided binomial on discordant pairs', () => {
    expect(mcnemar(1, 9)).toBeCloseTo((2 * 11) / 1024, 6); // 0.021484
    expect(mcnemar(5, 5)).toBe(1);
    expect(mcnemar(0, 0)).toBe(1);
    close(mcnemar(5, 14), 0.0636, 1e-3); // 19 pairs: not significant at 5%
    expect(mcnemar(2, 12)).toBeLessThan(0.05);
  });

  it('tallies a round from Phase A only, with the paired verdict', () => {
    const rx = [];
    for (let i = 0; i < 40; i++) {
      rx.push({ personaId: `P${i}`, variant: 'A', anchor: i < 2 ? 5 : 2, objection: i % 2 ? 'price' : null, price: null });
      rx.push({ personaId: `P${i}`, variant: 'B', anchor: i < 14 ? 5 : 3, objection: 'trust', price: null });
    }
    const t = tallyRound(rx, ['price', 'trust', 'other']);
    expect(t.A).toMatchObject({ shown: 40, judged: 40, joined: 2 });
    expect(t.B.joined).toBe(14);
    expect(t.paired).toMatchObject({ onlyA: 0, onlyB: 12, verdict: 'B' });
    expect(t.objections).toEqual([{ tag: 'trust', count: 40 }, { tag: 'price', count: 20 }]);
    expect(t.price).toBeNull();
  });

  it('round vs round per variant, same people', () => {
    const r1 = Array.from({ length: 30 }, (_, i) => ({ personaId: `P${i}`, variant: 'A', anchor: i < 3 ? 5 : 2 }));
    const r2 = Array.from({ length: 30 }, (_, i) => ({ personaId: `P${i}`, variant: 'A', anchor: i < 15 ? 5 : 2 }));
    expect(roundChange(r1, r2, 'A')).toMatchObject({ toward: 12, away: 0, verdict: 'better' });
    expect(roundChange(r1, r1, 'A')).toMatchObject({ toward: 0, away: 0, p: 1, verdict: 'no-clear-change' });
  });
});

describe('beta-binomial chance B beats A', () => {
  it('exact on small counts', () => {
    expect(chanceBBeatsA({ shown: 0, joined: 0 }, { shown: 0, joined: 0 })).toBeCloseTo(0.5, 6);
    // Beta(1,1) vs Beta(2,1): P = 2/3
    expect(chanceBBeatsA({ shown: 0, joined: 0 }, { shown: 1, joined: 1 })).toBeCloseTo(2 / 3, 6);
    // symmetric
    const x = chanceBBeatsA({ shown: 100, joined: 4 }, { shown: 100, joined: 9 });
    expect(chanceBBeatsA({ shown: 100, joined: 9 }, { shown: 100, joined: 4 })).toBeCloseTo(1 - x, 6);
    close(x, 0.92, 0.02); // normal approximation of 4/100 vs 9/100
  });

  it('visitors still needed: 0 when called, null when level, finite and shrinking as data grows', () => {
    expect(visitorsStillNeeded({ shown: 500, joined: 10 }, { shown: 500, joined: 60 })).toBe(0);
    expect(visitorsStillNeeded({ shown: 100, joined: 5 }, { shown: 100, joined: 5 })).toBeNull();
    expect(visitorsStillNeeded({ shown: 0, joined: 0 }, { shown: 10, joined: 1 })).toBeNull();
    const early = visitorsStillNeeded({ shown: 50, joined: 2 }, { shown: 50, joined: 4 });
    const later = visitorsStillNeeded({ shown: 100, joined: 4 }, { shown: 100, joined: 8 }); // same rates, more data
    expect(early).toBeGreaterThan(later);
    expect(later).toBeGreaterThan(0);
  });
});

describe('forecast', () => {
  const repeats = [
    { A: { shown: 196, joined: 12 }, B: { shown: 197, joined: 20 } },
    { A: { shown: 198, joined: 9 }, B: { shown: 196, joined: 22 } },
    { A: { shown: 195, joined: 14 }, B: { shown: 198, joined: 17 } },
  ];

  it('pools repeats, min-max range', () => {
    const p = pool(repeats.map((r) => r.A));
    expect(p).toMatchObject({ shown: 589, joined: 35 });
    close(p.rate.mid, 35 / 589);
    close(p.rate.low, 9 / 198);
    close(p.rate.high, 14 / 195);
  });

  it('the chance uses per-person counts, not 3x the people', () => {
    const f = buildForecast({ model: 'm', personaCount: 200, fingerprints: { A: 'a', B: 'b' }, repeats, target: 0.05 });
    const naive = chanceBBeatsA({ shown: 589, joined: 35 }, { shown: 591, joined: 59 });
    expect(f.chanceBBeatsA).toBeLessThan(naive);
    expect(['A', 'B', 'none']).toContain(f.winner);
    expect(f.rates.B.low).toBeLessThanOrEqual(f.rates.B.mid);
  });

  it('no winner while the repeat ranges overlap, even past 95% (KB §3)', () => {
    const overlap = [
      { A: { shown: 200, joined: 10 }, B: { shown: 200, joined: 30 } },
      { A: { shown: 200, joined: 20 }, B: { shown: 200, joined: 18 } },
      { A: { shown: 200, joined: 15 }, B: { shown: 200, joined: 33 } },
    ];
    const f = buildForecast({ model: 'm', personaCount: 200, fingerprints: { A: 'a', B: 'b' }, repeats: overlap, target: 0.05 });
    expect(f.chanceBBeatsA).toBeGreaterThan(0.95);
    expect(f.rates.B.low).toBeLessThan(f.rates.A.high);
    expect(f.winner).toBe('none');
    const apart = overlap.map((r) => ({ ...r, B: { shown: 200, joined: 40 } }));
    expect(buildForecast({ model: 'm', personaCount: 200, fingerprints: { A: 'a', B: 'b' }, repeats: apart, target: 0.05 }).winner).toBe('B');
  });
});

describe('real side and the report (amendment fix 3)', () => {
  const forecast = buildForecast({
    model: 'm',
    personaCount: 200,
    fingerprints: { A: 'a', B: 'b' },
    repeats: [
      { A: { shown: 200, joined: 14 }, B: { shown: 200, joined: 16 } },
      { A: { shown: 200, joined: 10 }, B: { shown: 200, joined: 24 } },
      { A: { shown: 200, joined: 10 }, B: { shown: 200, joined: 16 } },
    ],
    target: 0.05,
  });
  const report = (a, b) =>
    buildReport({ forecast, real: { A: a, B: b }, bySource: [{ source: 'friends', visitors: a.visitors + b.visitors, signups: 0 }], flagged: 0, capturedAt: '2027-01-10T10:00:00Z' });

  it('stages: counts only under 50 per variant, early under 200 pooled, then comparable', () => {
    expect(realStage({ visitors: 49, signups: 0 }, { visitors: 300, signups: 0 })).toBe('counts-only');
    expect(realStage({ visitors: 60, signups: 0 }, { visitors: 60, signups: 0 })).toBe('early');
    expect(realStage({ visitors: 100, signups: 0 }, { visitors: 100, signups: 0 })).toBe('comparable');
  });

  it('level check leads: hot, within, wide, cold, not yet', () => {
    // simulated pooled = 90/1200 = 7.5%
    expect(report({ visitors: 104, signups: 2 }, { visitors: 98, signups: 5 }).level.verdict).toBe('ran-hot'); // 3.5% (1.7-7.0)
    expect(report({ visitors: 1000, signups: 70 }, { visitors: 1000, signups: 80 }).level.verdict).toBe('within-range');
    expect(report({ visitors: 100, signups: 7 }, { visitors: 100, signups: 9 }).level.verdict).toBe('within-range-wide');
    expect(report({ visitors: 500, signups: 75 }, { visitors: 500, signups: 75 }).level.verdict).toBe('ran-cold');
    const small = report({ visitors: 20, signups: 1 }, { visitors: 25, signups: 2 });
    expect(small.level).toMatchObject({ real: null, verdict: 'not-yet' });
    expect(small.target.hit).toBeNull();
  });

  it('the winner is called at 95%, never a bare "too early"', () => {
    const open = report({ visitors: 104, signups: 2 }, { visitors: 98, signups: 5 });
    expect(open.winner).toMatchObject({ callAt: 0.95, realWinner: null, verdict: 'not-called-yet' });
    expect(open.winner.visitorsStillNeeded).toBeGreaterThan(0);
    const called = report({ visitors: 600, signups: 12 }, { visitors: 600, signups: 40 });
    expect(called.winner.realWinner).toBe('B');
    expect(called.winner.verdict).toBe(forecast.winner === 'B' ? 'yes' : 'no');
    const lines = reportLines(open, forecast);
    expect(lines[0]).toMatch(/^Simulated join rate from 200 simulated people, 3 runs \(the range is simulation noise\): both versions, pooled 7\.5% \(6\.5% to 8\.5%\); version A \d/);
    expect(lines[1]).toMatch(/^Real: 7 of 202 visitors joined, 3\.5% \(likely range 1\.7% to 7%\)\. The simulation ran hot this time\.$/);
    expect(lines[2]).toMatch(/^Chance B beats A with real visitors: \d+% \(we call it at 95%\)\. About \d+ more visitors would settle it.* The simulation picked (A|B|no clear winner)\.$/);
    expect(lines.join(' ')).not.toMatch(/too early|validated|proven|accurate|will buy/i);
    expect(lines.at(-1)).toMatch(/^Simulated people are not real people\./);
  });

  it('the owner stats page gets its verdict lines from one page_stats result', () => {
    const stats = {
      forecast: { ...forecast, id: '0b8f3c1e-7d2a-4c55-9a7e-2f1d3b4c5a6e', frozenAt: '2026-12-21T12:00:00Z' },
      variants: { A: { views: 104, signups: 2 }, B: { views: 98, signups: 5 } },
      bySource: [
        { source: 'friends', variant: 'A', views: 60, signups: 1 },
        { source: 'friends', variant: 'B', views: 60, signups: 3 },
        { source: 'cold', variant: 'A', views: 44, signups: 1 },
        { source: 'cold', variant: 'B', views: 38, signups: 2 },
      ],
      flagged: { views: 3, signups: 1 },
      voided: { views: 2, signups: 0 },
    };
    const lines = pageStatsLines(stats, '2027-01-10T10:00:00Z');
    expect(lines[0]).toMatch(/^Simulated join rate from 200 simulated people/);
    expect(lines[1]).toMatch(/^Real: 7 of 202 visitors joined.*ran hot/);
    expect(lines[2]).toMatch(/^Chance B beats A with real visitors: \d+% \(we call it at 95%\)\. About \d+ more visitors/);
    // One chance per report, and it is the real one: never a second, simulated chance next to it (item 1, round 2).
    expect(lines.join(' ').match(/Chance B beats A/g)).toHaveLength(1);
    expect(lines).toContain('Traffic: friends 120, cold 82.');
    expect(lines).toContain('Flagged and not counted: 6.');
  });

  it('every simulated number names its version (or both versions pooled) and carries its range', () => {
    expect(simRatesText(forecast)).toBe('both versions, pooled 7.5% (6.5% to 8.5%); version A 5.7% (5% to 7%); version B 9.3% (8% to 12%)');
    expect(pooledRate(forecast)).toEqual(buildReport({ forecast, real: { A: { visitors: 0, signups: 0 }, B: { visitors: 0, signups: 0 } }, bySource: [], flagged: 0, capturedAt: 'x' }).level.simulated);
  });

  it('an ended page gets its lines from the final numbers alone (no traffic, no flags)', () => {
    const final = { forecast, variants: { A: { views: 3, signups: 1 }, B: { views: 2, signups: 0 } } };
    const lines = pageStatsLines({ bySource: [], flagged: { views: 0, signups: 0 }, voided: { views: 0, signups: 0 }, ...final, endedAt: '2027-01-18T10:00:00Z' }, '2027-01-20T10:00:00Z');
    expect(lines[0]).toContain('version A 5.7% (5% to 7%)');
    expect(lines[1]).toBe('Real: A 1 of 3 visitors joined, B 0 of 2.');
    expect(lines[2]).toBe('The test ended with too few visitors to compare the versions (we compare from 50 visitors per version). The simulation picked no clear winner.');
    expect(lines.join(' ')).not.toMatch(/so far|yet|more visitors/); // the test is over
    const oneSided = pageStatsLines({ bySource: [], flagged: { views: 0, signups: 0 }, voided: { views: 0, signups: 0 }, ...final, variants: { A: { views: 0, signups: 0 }, B: { views: 2, signups: 2 } }, endedAt: '2027-01-18T10:00:00Z' });
    expect(oneSided[2]).toMatch(/^The test ended with too few visitors to compare the versions/); // not "no visitors" when B had 2
    expect(lines.join(' ')).not.toMatch(/Traffic|Flagged/);
  });

  it('counts only under 50 visitors per version: no real-side percentage, no chance (spec §7)', () => {
    const few = { bySource: [], flagged: { views: 0, signups: 0 }, voided: { views: 0, signups: 0 }, forecast, variants: { A: { views: 1, signups: 1 }, B: { views: 1, signups: 1 } } };
    const open = pageStatsLines(few, '2027-01-10T10:00:00Z');
    expect(open[1]).toBe('Real so far: A 1 of 1 visitors joined, B 1 of 1.');
    expect(open[2]).toMatch(/^Too few visitors to compare the versions yet\. We show rates and compare from 50 visitors per version\./);
    const ended = pageStatsLines({ ...few, variants: { A: { views: 2, signups: 1 }, B: { views: 1, signups: 0 } }, endedAt: '2027-01-18T10:00:00Z' });
    for (const lines of [open, ended]) {
      expect(lines.slice(1).filter((l) => !l.startsWith('Target ')).join(' ')).not.toMatch(/%/);
      expect(lines.join(' ')).not.toMatch(/Chance B beats A/);
    }
  });

  it('a chance never prints as 100% or 0%', () => {
    expect([fmtChance(0.9999), fmtChance(0.0001), fmtChance(0.76)]).toEqual(['>99%', '<1%', '76%']);
  });

  it('dates: one plain UTC format, times labelled', () => {
    expect(fmtDate('2027-01-04T23:30:00-05:00')).toBe('Tue 5 Jan 2027');
    expect(fmtTime('2026-12-21T19:31:09Z')).toBe('Mon 21 Dec 2026, 19:31 UTC');
  });

  it('formats percentages like KB §3', () => {
    expect(fmtPct(0.035)).toBe('3.5%');
    expect(fmtPct(0.06)).toBe('6%');
    expect(fmtPct(0.124)).toBe('12%');
  });
});

describe('Van Westendorp (weakest signal)', () => {
  it('needs 10 answers and returns an ordered range', () => {
    const a = Array.from({ length: 12 }, (_, i) => ({ tooCheap: 2 + (i % 3), bargain: 5 + (i % 4), expensive: 12 + (i % 5), tooExpensive: 20 + (i % 6) }));
    const r = vanWestendorp(a);
    expect(r.answers).toBe(12);
    expect(r.low).toBeLessThanOrEqual(r.high);
    expect(r.low).toBeGreaterThanOrEqual(2);
    expect(r.high).toBeLessThanOrEqual(25);
    expect(vanWestendorp(a.slice(0, 9))).toBeNull();
  });
});
