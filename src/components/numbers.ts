// Display helpers and the live (in-round) counts the rehearsal shows before code's final tally arrives. Owner: UI builder.
// Every number shown is computed here or by the engine's stats code, never by a model.
// ponytail: wilson() duplicates the formula stats.mjs will hold; import it from skills/shared/stats.mjs once that exists.
import { OBJECTIONS, type Persona, type RateRange, type Reaction, type Run } from '@/contracts/run';
import { fmtDate as sharedDate, fmtPct, fmtRange, fmtTime as sharedTime } from '../../skills/shared/stats.mjs';

// Percentages, ranges and dates come from stats.mjs, so the studio, the pages site and the pack write them the same way.
export const pct = (x: number): string => fmtPct(x);
export const rangeText = (r: RateRange): string => fmtRange(r);
/** A chance never reads as certain: ">99%" and "<1%" at the ends. */
export const chancePct = (x: number): string => (x >= 0.995 ? '>99%' : x <= 0.005 ? '<1%' : fmtPct(x));
export const usd = (x: number) => `$${x.toFixed(2)}`;
/** A p-value as people read it: never "p = 0.00". */
export const pText = (p: number) => (p < 0.01 ? 'p < 0.01' : `p = ${p.toFixed(2)}`);
export const host = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
};

/** "Mon 4 Jan 2027" (UTC). */
export const fmtDate = (iso: string): string => sharedDate(iso);
/** "4 Jan" (UTC): the Frozen stamp. */
export const dayMonth = (iso: string): string => sharedDate(iso).split(' ').slice(1, 3).join(' ');
/** "Mon 4 Jan 2027, 14:05 UTC". */
export const fmtTime = (iso: string): string => sharedTime(iso);

/** 95% Wilson score interval. */
export function wilson(k: number, n: number): RateRange {
  if (!n) return { low: 0, mid: 0, high: 0 };
  const z = 1.96;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { low: Math.max(0, c - h), mid: p, high: Math.min(1, c + h) };
}

export type SeatState = 'joined' | 'interested' | 'asked' | 'passed' | 'judging' | 'other' | 'empty';
export const SEAT_LABEL: Record<SeatState, string> = {
  joined: 'would join',
  interested: 'interested',
  asked: 'asked a question',
  passed: 'scrolled past',
  judging: 'reacted, being scored',
  other: 'not the target',
  empty: 'waiting',
};
/** Judge anchors to seat colours: 5 joined, 4 interested, 3 asked, 1-2 scrolled past; non-target people are grey. */
export function seatState(p: Persona, r: Reaction | undefined): SeatState {
  if (!r) return 'empty';
  if (!p.target) return 'other';
  if (r.anchor === null) return 'judging';
  return r.anchor === 5 ? 'joined' : r.anchor === 4 ? 'interested' : r.anchor === 3 ? 'asked' : 'passed';
}

export const OBJECTION_LABEL: Record<(typeof OBJECTIONS)[number], string> = {
  price: 'price',
  trust: 'trust',
  'have-a-tool': 'already have a tool',
  'not-for-me': 'not for me',
  unclear: 'unclear',
  timing: 'timing',
  privacy: 'privacy',
  other: 'other',
};

/** Counts over the reactions shown so far (the final tally replaces these when the round ends). */
export function liveCounts(reactions: Reaction[]) {
  const by = { A: { judged: 0, joined: 0 }, B: { judged: 0, joined: 0 } };
  const anchors = new Map<string, { A?: number; B?: number }>();
  const objections = new Map<string, number>();
  for (const r of reactions) {
    if (r.anchor !== null) {
      by[r.variant].judged++;
      if (r.anchor === 5) by[r.variant].joined++;
      anchors.set(r.personaId, { ...anchors.get(r.personaId), [r.variant]: r.anchor });
    }
    if (r.objection) objections.set(r.objection, (objections.get(r.objection) ?? 0) + 1);
  }
  let onlyA = 0;
  let onlyB = 0;
  for (const a of anchors.values()) {
    if (a.A === undefined || a.B === undefined) continue;
    if (a.A === 5 && a.B !== 5) onlyA++;
    if (a.B === 5 && a.A !== 5) onlyB++;
  }
  return {
    A: { ...by.A, rate: wilson(by.A.joined, by.A.judged) },
    B: { ...by.B, rate: wilson(by.B.joined, by.B.judged) },
    onlyA,
    onlyB,
    objections: [...objections].map(([tag, count]) => ({ tag: tag as (typeof OBJECTIONS)[number], count })).sort((a, b) => b.count - a.count),
  };
}

export const isPlaceholder = (run: Pick<Run, 'id'>) => run.id.startsWith('placeholder-');
