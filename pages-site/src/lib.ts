// Shared bits of the pages site. Owner: content builder (was the server builder's). No key code may ever be imported here (ESLint + guards test).
import { APP } from '../../src/config/app';
import { createRpc, RpcError } from '../../src/rpc/client';
import { PAGES_ENV } from './env';
import { fmtPct, fmtRange, STAGE } from '../../skills/shared/stats.mjs';

export const rpc = createRpc({ baseUrl: PAGES_ENV.dataApiUrl, publishableKey: PAGES_ENV.publishableKey });

/** A paused or unreachable backend: the page says FIXED_COPY.resting instead of failing. */
export const isResting = (e: unknown) => e instanceof RpcError && (e.code === 'unreachable' || e.code === 'resting');
/** Plain words for an RPC failure; the server's details are already plain words. */
export const errorText = (e: unknown) =>
  isResting(e) ? 'The backend is resting. Try again later.' : e instanceof RpcError && e.details ? e.details : 'That did not work. Try again.';

/** localStorage under APP.storagePrefix; works (without memory) when storage is blocked. */
export function stored(key: string, make?: () => string): string | null {
  const k = `${APP.storagePrefix}.${key}`;
  try {
    const v = localStorage.getItem(k);
    if (v || !make) return v;
    const fresh = make();
    localStorage.setItem(k, fresh);
    return fresh;
  } catch {
    return make ? make() : null;
  }
}
export function store(key: string, value: string) {
  try {
    localStorage.setItem(`${APP.storagePrefix}.${key}`, value);
  } catch {
    /* storage blocked: nothing to remember */
  }
}

/** Dates, percentages and ranges come from stats.mjs, so this site, the studio and the pack write them the same way:
 *  "Mon 4 Jan 2027", "Mon 4 Jan 2027, 14:05 UTC", "7.3%". */
export { fmtDate as formatDate, fmtTime as formatTime, fmtPct as pct } from '../../skills/shared/stats.mjs';

/** "1 visit", "2 visits". */
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** "3 of 104 (2.9%)", "3 of 12", or "no visitors yet" before anyone came (never "0 of 0"). */
// Counts only below STAGE.countsOnlyBelow visitors (spec §7): no percentage on a handful of people.
export const ofTotal = (k: number, n: number) => (!n ? 'no visitors yet' : n >= STAGE.countsOnlyBelow ? `${k} of ${n} (${fmtPct(k / n)})` : `${k} of ${n}`);
/** A frozen simulated rate as every screen writes it: "8.6% (3 runs: 8.2% to 9.6%)". */
export const simText = (r: { low: number; mid: number; high: number }, runs: number) => `${fmtPct(r.mid)} (${runs} runs: ${fmtRange(r)})`;

type Counts = Record<'A' | 'B', { views: number; signups: number }>;
/** The report lines (pageStatsLines) as this site shows them: never "0 of 0". With a version that has no visitors yet, the
 *  real line becomes "Real so far: A 2 of 2 visitors joined, B no visitors yet.", or "No real visitors yet." for both. */
export function siteLines(lines: string[], v: Counts, ended: boolean) {
  if (Math.min(v.A.views, v.B.views) > 0) return lines;
  const none = ended ? 'no visitors' : 'no visitors yet';
  const real = !(v.A.views + v.B.views)
    ? ended
      ? 'No real visitors came.'
      : 'No real visitors yet.'
    : `Real${ended ? '' : ' so far'}: ${v.A.views ? `A ${v.A.signups} of ${v.A.views} visitors joined` : `A ${none}`}, ${v.B.views ? `B ${v.B.signups} of ${v.B.views}` : `B ${none}`}.`;
  return lines.map((l, i) => (i === 1 && l.startsWith('Real') ? real : l));
}
