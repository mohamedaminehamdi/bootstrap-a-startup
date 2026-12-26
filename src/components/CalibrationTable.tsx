// The calibration log: one sticker row per page that went live, its frozen forecast against what real visitors did.
// Owner: content builder. Built from the committed example runs (frozen forecast plus report snapshot), so it renders as
// static HTML while the backend sleeps. Counts only, no rate, under 50 real visitors per version (spec §7).
import Link from 'next/link';
import type { Example } from './examples';
import { isPlaceholder, pct, rangeText } from './numbers';
import { Tag } from './ui/Sticker';
import { pooledRate } from '../../skills/shared/stats.mjs';

const LEVEL = { 'ran-hot': 'ran hot', 'ran-cold': 'ran cold', 'within-range': 'within range', 'within-range-wide': 'within range (wide)', 'not-yet': 'too early' } as const;
const PICKED = { yes: 'yes', no: 'no', 'not-called-yet': 'too early' } as const;

export function CalibrationTable({ items }: { items: Example[] }) {
  const live = items.filter((e) => e.run.published && e.run.forecast?.frozen);
  if (!live.length) return <p className="cal-empty">No page has gone live yet.</p>;
  return (
    <ul className="cal-rows">
      {live.map(({ slug, run }) => {
        const sim = pooledRate(run.forecast!);
        const r = run.report;
        const visitors = r ? r.real.A.visitors + r.real.B.visitors : 0;
        const signups = r ? r.real.A.signups + r.real.B.signups : 0;
        return (
          <li key={slug} className="cal-row">
            <h2>
              <Link href={`/examples/${slug}/`}>{run.variants?.A.copy.productName ?? slug}</Link> {isPlaceholder(run) && <Tag>Placeholder data</Tag>}
            </h2>
            <dl>
              <div>
                <dt>
                  <Tag>Simulated</Tag>
                </dt>
                <dd>
                  {pct(sim.mid)} <small>{rangeText(sim)}</small>
                </dd>
              </div>
              <div>
                <dt>Real: {visitors} visitors</dt>
                <dd>{r?.stage !== 'counts-only' && r?.level.real ? pct(r.level.real.mid) : `${signups} of ${visitors}`}</dd>
              </div>
              <div>
                <dt>Picked the winner?</dt>
                <dd>
                  <span className="cal-v" data-v={r?.winner.verdict === 'yes' ? 'yes' : r?.winner.verdict === 'no' ? 'no' : undefined}>
                    {r ? PICKED[r.winner.verdict] : 'too early'}
                  </span>
                </dd>
              </div>
              <div>
                <dt>Level</dt>
                <dd>
                  <span className="cal-v" data-v={r?.level.verdict === 'ran-hot' ? 'hot' : undefined}>
                    {r ? LEVEL[r.level.verdict] : 'too early'}
                  </span>
                </dd>
              </div>
            </dl>
          </li>
        );
      })}
    </ul>
  );
}
