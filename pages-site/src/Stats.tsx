// Owner stats: /stats/#<slug>.<token>. Owner: content builder (was the server builder's). The token is read from the hash and sent only in the RPC body.
// Refresh is a button: the backend is never polled (Basic allowances). Opening this link marks the device as the owner's,
// so the owner's own visits to the page are not counted.
import { useCallback, useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import type { PageStats } from '../../src/contracts/api';
import { shortFingerprint } from '../../src/contracts/template';
import { RUN_LIMITS } from '../../src/config/app';
import { errorText, formatDate, formatTime, isResting, ofTotal, pct, plural, rpc, simText, siteLines, store } from './lib';
import { FIXED_COPY } from '../../src/contracts/template';
import { STAGE, fmtRange, pageStatsLines, pooledRate } from '../../skills/shared/stats.mjs';
import { SiteFoot } from './Privacy';

const STATUS_TEXT: Record<PageStats['status'], string> = {
  pending: 'Waiting for approval. A page nobody approves within 7 days is deleted.',
  live: 'Live: real visitors can see it.',
  ended: 'Ended.',
  'taken-down': 'Taken down.',
  hidden: 'Hidden while someone reviews reports about it.',
};

export function parseStatsHash(hash: string): { slug: string; token: string } | null {
  const m = hash.match(/^#([a-z0-9-]{3,40})\.([A-Za-z0-9_-]{32,128})$/);
  return m ? { slug: m[1], token: m[2] } : null;
}

function Counts({ s }: { s: PageStats }) {
  return (
    <table className="site-table">
      <caption>Each version alone</caption>
      <thead>
        <tr>
          <th scope="col">Version</th>
          <th scope="col">Real visitors who joined</th>
          <th scope="col">Simulated join rate</th>
          <th scope="col">Fingerprint</th>
        </tr>
      </thead>
      <tbody>
        {(['A', 'B'] as const).map((v) => (
          <tr key={v}>
            <th scope="row" data-label="Version">{v}</th>
            <td data-label="Real visitors who joined">{ofTotal(s.variants[v].signups, s.variants[v].views)}</td>
            <td data-label="Simulated join rate">{simText(s.forecast.rates[v], s.forecast.repeats.length)}</td>
            <td data-label="Fingerprint">
              <code>{shortFingerprint(s.forecast.fingerprints[v])}</code>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Breakdown({ caption, first, rows }: { caption: string; first: string; rows: { key: string; variant: string; views: number; signups: number }[] }) {
  if (!rows.length) return null;
  return (
    <table className="site-table">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">{first}</th>
          <th scope="col">Version</th>
          <th scope="col">Visitors</th>
          <th scope="col">Joined</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={`${r.key}.${r.variant}`}>
            <th scope="row" data-label={first}>{r.key}</th>
            <td data-label="Version">{r.variant}</td>
            <td data-label="Visitors">{r.views}</td>
            <td data-label="Joined">{r.signups}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type Counts = { A: { views: number; signups: number }; B: { views: number; signups: number } };
type Frozen = Pick<PageStats['forecast'], 'repeats' | 'frozenAt'>;

/** Forecast against real as two circles sized to the numbers (by area) and the "Frozen" stamp. Real side: counts only under
 *  50 visitors per version (spec §7), "no visitors" before anyone came. Also the ended page's lead. */
export function ForecastDots({ variants, forecast }: { variants: Counts; forecast: Frozen }) {
  const sim = pooledRate(forecast);
  const visitors = variants.A.views + variants.B.views;
  const signups = variants.A.signups + variants.B.signups;
  const rate = Math.min(variants.A.views, variants.B.views) >= STAGE.countsOnlyBelow ? signups / visitors : null;
  const top = Math.max(sim.mid, rate ?? 0) || 1;
  const k = (x: number) => Math.max(0.5, Math.sqrt(x / top)).toFixed(3);
  return (
    <div className="site-dots">
      <div className="site-circ site-circ-sim" style={{ '--k': k(sim.mid) } as CSSProperties}>
        <strong>{pct(sim.mid)}</strong>
        <span className="tag">Simulated</span>
        <small>{fmtRange(sim)}, simulated</small>
      </div>
      <div className="site-circ" style={{ '--k': rate === null ? 0.62 : k(rate) } as CSSProperties}>
        <strong>{rate === null ? (visitors ? `${signups} of ${visitors}` : '0') : pct(rate)}</strong>
        <span className="tag">{visitors ? `Real: ${plural(visitors, 'visitor')}` : 'No real visitors yet'}</span>
      </div>
      <span className="site-stamp">Frozen {formatDate(forecast.frozenAt).split(' ').slice(1, 3).join(' ')}</span>
    </div>
  );
}

export function Stats() {
  const [link] = useState(() => parseStatsHash(location.hash));
  const [stats, setStats] = useState<PageStats | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | { error: string }>('loading');
  const [confirming, setConfirming] = useState(false);

  const fetchStats = useCallback(
    (l: { slug: string; token: string }) =>
      rpc('page_stats', { p_slug: l.slug, p_token: l.token }).then(
        (s) => {
          setStats(s);
          setState('ready');
        },
        (e) => setState({ error: isResting(e) ? FIXED_COPY.resting : errorText(e) }),
      ),
    [],
  );
  const load = () => {
    if (!link) return;
    setState('loading');
    void fetchStats(link);
  };

  useEffect(() => {
    if (!link) return;
    store(`owner.${link.slug}`, '1');
    document.title = 'Test page stats';
    void fetchStats(link);
  }, [link, fetchStats]);

  if (!link)
    return (
      <>
        <main className="site">
          <p className="site-kicker">
            <span className="tag tag-lg">Test page stats</span>
          </p>
          <h1>This link is not complete.</h1>
          <p className="site-lines">Open the full stats link you got when you published.</p>
        </main>
        <SiteFoot />
      </>
    );

  const visitors = stats ? stats.variants.A.views + stats.variants.B.views : 0;
  const lines = stats ? siteLines(pageStatsLines(stats), stats.variants, Boolean(stats.endedAt)) : [];
  return (
    <>
      <main className="site">
        <p className="site-kicker">
          <span className="tag tag-lg">Test page stats</span>
        </p>
        <h1>{stats?.title ?? 'Test page stats'}</h1>
        {typeof state === 'object' && (
          <p className="site-alert" role="alert">
            {state.error}
          </p>
        )}
        {stats && (
          <>
            <p className="site-status" data-status={stats.status}>
              {STATUS_TEXT[stats.status]}
            </p>
            <ForecastDots variants={stats.variants} forecast={stats.forecast} />
            {/* the real line and the winner line; the rest is under Details */}
            <ul className="site-lines">
              {lines.slice(1, 3).map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
            <ul className="site-meta">
              <li>
                {visitors} of {RUN_LIMITS.personas} real visitors so far
              </li>
              {stats.expiresAt && (
                <li>
                  {stats.endedAt ? 'Ended' : 'Ends'} <span className="nowrap">{formatDate(stats.endedAt ?? stats.expiresAt)}</span>
                </li>
              )}
            </ul>
            <p className="site-small">
              Flagged: {plural(stats.flagged.views, 'visit')} and {plural(stats.flagged.signups, 'sign-up')}. Voided: {stats.voided.views + stats.voided.signups}. Reports:{' '}
              {stats.reports}.
            </p>
          </>
        )}
        <div className="site-row">
          <button type="button" onClick={load} disabled={state === 'loading'}>
            {state === 'loading' ? 'Loading' : 'Refresh'}
          </button>
          <a className="site-btn-quiet" href={`/p/${link.slug}/`}>
            Open the test page
          </a>
        </div>
        {stats && (
          <details className="site-details">
            <summary>Details</summary>
            <section className="site-card">
              <h2>Forecast next to real</h2>
              <ul className="site-list">
                {/* lines 1-2 are already shown above; never render the same line twice */}
                {lines.filter((_, i) => i < 1 || i > 2).map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </section>
            <section className="site-card">
              <Counts s={stats} />
              <p>
                Frozen {formatTime(stats.forecast.frozenAt)} from {stats.forecast.personaCount} simulated people ({stats.forecast.model}). The simulation
                picked {stats.forecast.winner === 'none' ? 'no clear winner' : `version ${stats.forecast.winner}`}.
              </p>
              <p className="site-small">
                The simulated ranges are simulation noise over {plural(stats.forecast.repeats.length, 'run')}. Sign-ups are unverified emails, and we never
                show them to anyone. Published {formatTime(stats.publishedAt)}.
              </p>
            </section>
            {(stats.bySource.length > 0 || stats.byDay.length > 0) && (
              <section className="site-card">
                <Breakdown caption="By where visitors came from" first="Source" rows={stats.bySource.map((r) => ({ ...r, key: r.source }))} />
                <Breakdown caption="By day (UTC)" first="Day" rows={stats.byDay.map((r) => ({ ...r, key: formatDate(r.day) }))} />
              </section>
            )}
            <section className="site-card">
              <h2>Left out of the counts</h2>
              <ul className="site-list">
                <li>
                  Flagged as too fast, over a limit, or joined without a counted visit: {plural(stats.flagged.views, 'visit')} and{' '}
                  {plural(stats.flagged.signups, 'sign-up')}
                </li>
                <li>
                  Voided by the admin: {plural(stats.voided.views, 'visit')} and {plural(stats.voided.signups, 'sign-up')}
                </li>
                <li>Reports from visitors: {stats.reports}</li>
              </ul>
            </section>
            {(stats.status === 'live' || stats.status === 'pending' || stats.status === 'hidden') && (
              <section className="site-card">
                <h2>End this test early</h2>
                <p>The page closes now, the scrambled emails are deleted and the counts stay. This cannot be undone.</p>
                {confirming ? (
                  <div className="site-row">
                    <button
                      type="button"
                      className="site-danger"
                      onClick={async () => {
                        try {
                          await rpc('take_down_page', { p_slug: link.slug, p_token: link.token });
                          setConfirming(false);
                          load();
                        } catch (e) {
                          setState({ error: errorText(e) });
                        }
                      }}
                    >
                      Yes, end it now
                    </button>
                    <button type="button" className="site-quiet" onClick={() => setConfirming(false)}>
                      Keep it running
                    </button>
                  </div>
                ) : (
                  <button type="button" className="site-quiet" onClick={() => setConfirming(true)}>
                    Take the page down
                  </button>
                )}
              </section>
            )}
          </details>
        )}
      </main>
      <SiteFoot />
    </>
  );
}
