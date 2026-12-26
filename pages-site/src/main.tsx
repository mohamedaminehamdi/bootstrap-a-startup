// Pages site entry. Owner: content builder (was the server builder's); the live page itself is templates/ and stays neutral. Routes (each is the same index.html; see vite.config.ts for the copies):
//   /p/<slug>/              a published test page: live (the shared template), ended (final numbers), unavailable or resting
//   /stats/#<slug>.<token>  owner stats (the token stays after '#': never sent to a server, a log or a Referer)
//   /admin/                 approve, hide and void, behind the admin token (typed in, kept in memory only)
import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { WaitlistPage } from '../../templates/WaitlistPage';
import { FIXED_COPY } from '../../src/contracts/template';
import { RPC, type RpcResult } from '../../src/contracts/api';
import { APP } from '../../src/config/app';
import { Admin } from './Admin';
import { ForecastDots, Stats } from './Stats';
import { errorText, formatDate, formatTime, isResting, ofTotal, rpc, simText, siteLines, stored } from './lib';
import { Privacy, SiteFoot } from './Privacy';
import { pageStatsLines } from '../../skills/shared/stats.mjs';
import './site.css';

type Ended = Extract<RpcResult<'open_page'>, { status: 'ended' }>;
const REASONS = RPC.report_page.args.shape.p_reason.options;
const REASON_TEXT: Record<(typeof REASONS)[number], string> = {
  'scam-or-phishing': 'Scam or phishing',
  'hateful-or-harmful': 'Hateful or harmful',
  illegal: 'Illegal',
  impersonation: 'Pretends to be someone else',
  spam: 'Spam',
  other: 'Something else',
};

function Note({ children }: { children: React.ReactNode }) {
  return (
    <>
      <main className="site site-pink">
        <p className="site-kicker">
          <span className="tag tag-lg">{APP.name}</span>
        </p>
        <p className="site-state">{children}</p>
      </main>
      <SiteFoot />
    </>
  );
}

const NO_FLAGS = { views: 0, signups: 0 };

function EndedPage({ page }: { page: Ended }) {
  const f = page.final;
  useEffect(() => {
    document.title = f ? `${f.title}: test ended` : 'Test ended';
  }, [f]);
  const runs = f?.forecast.repeats.length ?? 0;
  // FIXED_COPY.ended: "Test ended {date}. The rest...". The heading keeps the date on one line; the rest is small print.
  const [before, after] = FIXED_COPY.ended.split('{date}');
  const cut = after.indexOf('. ') + 1;
  const rest = cut ? after.slice(cut).trim() : '';
  const lines = f ? siteLines(pageStatsLines({ bySource: [], flagged: NO_FLAGS, voided: NO_FLAGS, ...f, endedAt: page.endedAt }, page.endedAt), f.variants, true) : [];
  return (
    <>
      <main className="site">
        <p className="site-kicker">
          <span className="tag tag-lg">{f ? f.title : 'Test page'}</span>
        </p>
        <h1>
          {before}
          <span className="nowrap">
            {formatDate(page.endedAt)}
            {cut ? after.slice(0, cut) : after}
          </span>
        </h1>
        {f && (
          <>
            <p className="site-sub">What the simulation guessed beforehand</p>
            <ForecastDots variants={{ A: f.variants.A, B: f.variants.B }} forecast={f.forecast} />
            <ul className="site-lines">
              {/* slice(1, 3): the real line and the winner line; the simulated rates are in the circle */}
              {lines
                .slice(1, 3)
                .map((l) => (
                  <li key={l}>{l}</li>
                ))}
            </ul>
            <details className="site-details">
              <summary>Details</summary>
              <section className="site-card">
                <h2>Each version</h2>
                <ul className="site-list">
                  {(['A', 'B'] as const).map((v) => (
                    <li key={v}>
                      Version {v}: real, {ofTotal(f.variants[v].signups, f.variants[v].views)} joined. Simulated beforehand: {simText(f.forecast.rates[v], runs)}.
                    </li>
                  ))}
                </ul>
                <p>
                  {f.forecast.personaCount} simulated people ({f.forecast.model}), frozen {formatTime(f.forecast.frozenAt)}, before the page went live.
                </p>
                <ul className="site-list">
                  {lines
                    .slice(3)
                    .map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                </ul>
                <p className="site-small">Sign-ups are unverified emails. The ranges are simulation noise over {runs} runs.</p>
              </section>
            </details>
          </>
        )}
        {rest && <p className="site-small">{rest}</p>}
      </main>
      <SiteFoot />
    </>
  );
}

function ReportForm({ slug, visitorId, onClose }: { slug: string; visitorId: string; onClose: () => void }) {
  const [reason, setReason] = useState<(typeof REASONS)[number] | ''>('');
  const [details, setDetails] = useState('');
  const [state, setState] = useState<'open' | 'sending' | 'sent' | { error: string }>('open');
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView({ block: 'nearest' });
    box.current?.querySelector('select')?.focus();
  }, []);

  if (state === 'sent')
    return (
      <section className="site site-panel" ref={box} role="status">
        <p>Thanks. Someone will look at this page.</p>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </section>
    );
  return (
    <section className="site site-panel" ref={box} aria-labelledby="report-title">
      <h2 id="report-title">Report this page</h2>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!reason) return;
          setState('sending');
          try {
            await rpc('report_page', { p_slug: slug, p_visitor_id: visitorId, p_reason: reason, p_details: details.trim() });
            setState('sent');
          } catch (err) {
            setState({ error: errorText(err) });
          }
        }}
      >
        <label className="site-field">
          What is wrong?
          <select required value={reason} onChange={(e) => setReason(e.target.value as typeof reason)}>
            <option value="">Pick one</option>
            {REASONS.map((r) => (
              <option key={r} value={r}>
                {REASON_TEXT[r]}
              </option>
            ))}
          </select>
        </label>
        <label className="site-field">
          More detail (optional)
          <textarea maxLength={500} rows={3} value={details} onChange={(e) => setDetails(e.target.value)} />
        </label>
        <div className="site-row">
          <button type="submit" disabled={!reason || state === 'sending'}>
            Send report
          </button>
          <button type="button" className="site-quiet" onClick={onClose}>
            Cancel
          </button>
        </div>
        {typeof state === 'object' && <p role="alert">{state.error}</p>}
      </form>
    </section>
  );
}

function TestPage({ slug }: { slug: string }) {
  const [page, setPage] = useState<RpcResult<'open_page'> | 'loading' | 'resting'>('loading');
  const [reporting, setReporting] = useState(false);
  // Once per mount: with storage blocked, stored() makes a fresh id each call.
  const [visitorId] = useState(() => stored('visitor', () => crypto.randomUUID())!);
  const [source] = useState(() => new URLSearchParams(location.search).get('s')?.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 20) || 'direct');

  useEffect(() => {
    rpc('open_page', { p_slug: slug, p_visitor_id: visitorId, p_source: source, p_owner: stored(`owner.${slug}`) === '1' })
      .then((r) => {
        if (r.status === 'live') document.title = `${r.copy.productName}: test page`;
        setPage(r);
      })
      .catch((e) => setPage(isResting(e) ? 'resting' : { status: 'unavailable' }));
  }, [slug, visitorId, source]);

  if (page === 'loading') return <p className="site-loading">Loading the test page.</p>;
  if (page === 'resting') return <Note>{FIXED_COPY.resting}</Note>;
  if (page.status === 'ended') return <EndedPage page={page} />;
  if (page.status === 'unavailable') return <Note>{FIXED_COPY.unavailable}</Note>;
  return (
    <>
      <WaitlistPage
        copy={page.copy}
        fingerprint={page.fingerprint}
        endsOn={formatDate(page.expiresAt)}
        mode="live"
        onJoin={async (email, honeypot) => {
          await rpc('join_waitlist', { p_slug: slug, p_visitor_id: visitorId, p_email: email, p_consent: true, p_honeypot: honeypot });
        }}
        onReport={() => setReporting(true)}
      />
      {reporting && <ReportForm slug={slug} visitorId={visitorId} onClose={() => setReporting(false)} />}
      <SiteFoot />
    </>
  );
}

function App() {
  const slug = location.pathname.match(/^\/p\/([a-z0-9-]{3,40})\/?$/)?.[1];
  if (slug) return <TestPage slug={slug} />;
  if (/^\/stats\/?$/.test(location.pathname)) return <Stats />;
  if (/^\/admin\/?$/.test(location.pathname)) return <Admin />;
  if (/^\/privacy\/?$/.test(location.pathname)) return <Privacy />;
  return (
    <Note>
      Each page here tests an idea before anyone builds it. Pages end on their own; nothing is for sale.
    </Note>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
