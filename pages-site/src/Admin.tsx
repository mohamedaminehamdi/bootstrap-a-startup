// Tiny admin view: /admin/. Owner: content builder (was the server builder's). The admin token is typed in and kept in memory only (never stored, never
// in a URL). Every action is an RPC that checks the token's hash on the server; this page only saves typing.
import { useState, type FormEvent } from 'react';
import type { RpcResult } from '../../src/contracts/api';
import { errorText, formatTime, ofTotal, plural, rpc } from './lib';
import { SiteFoot } from './Privacy';

type Page = RpcResult<'admin_list_pages'>['pages'][number];

function VoidWindow({ token, slug, onDone }: { token: string; slug: string; onDone: (msg: string) => void }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  return (
    <form
      className="site-row"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          const r = await rpc('admin_void_window', { p_admin_token: token, p_slug: slug, p_from: new Date(from).toISOString(), p_to: new Date(to).toISOString() });
          onDone(`Voided ${r.voided.views} visits and ${r.voided.signups} sign-ups on ${slug}.`);
        } catch (err) {
          onDone(errorText(err));
        }
      }}
    >
      <label className="site-field">
        From (your local time)
        <input type="datetime-local" required value={from} onChange={(e) => setFrom(e.target.value)} />
      </label>
      <label className="site-field">
        To (your local time)
        <input type="datetime-local" required value={to} onChange={(e) => setTo(e.target.value)} />
      </label>
      <button type="submit" disabled={!from || !to}>
        Void this window
      </button>
    </form>
  );
}

function PageCard({ p, token, act }: { p: Page; token: string; act: (run: () => Promise<string>) => void }) {
  return (
    <article className="site-card">
      <h2>
        {p.title} <span className="site-badge" data-status={p.status}>{p.status}</span> {p.showcase && <span className="site-badge">showcase</span>}
      </h2>
      <p className="site-small">
        <a href={`/p/${p.slug}/`}>/p/{p.slug}/</a> · joined A {ofTotal(p.variants.A.signups, p.variants.A.views)}, B{' '}
        {ofTotal(p.variants.B.signups, p.variants.B.views)} · reports {p.reports}
      </p>
      <div className="site-row">
        {p.status === 'pending' && (
          <button type="button" onClick={() => act(async () => `Approved: live until ${formatTime((await rpc('approve_page', { p_admin_token: token, p_slug: p.slug })).expiresAt)}.`)}>
            Approve
          </button>
        )}
        {p.status !== 'taken-down' && (
          <button
            type="button"
            className="site-quiet"
            onClick={() => act(async () => `Now ${(await rpc('admin_hide_page', { p_admin_token: token, p_slug: p.slug, p_hidden: p.status !== 'hidden' })).status}.`)}
          >
            {p.status === 'hidden' ? 'Show again' : 'Hide'}
          </button>
        )}
        {p.status !== 'taken-down' && p.status !== 'ended' && (
          <button type="button" className="site-danger" onClick={() => act(async () => `Taken down at ${formatTime((await rpc('take_down_page', { p_slug: p.slug, p_token: token })).endedAt)}.`)}>
            Take down
          </button>
        )}
      </div>
      <details className="site-details">
        <summary>Details</summary>
        <p className="site-small">
          Published {formatTime(p.publishedAt)}
          {p.expiresAt && `, ends ${formatTime(p.expiresAt)}`}. Flagged {plural(p.flagged.views, 'visit')}, {plural(p.flagged.signups, 'sign-up')}; voided{' '}
          {plural(p.voided.views, 'visit')}, {plural(p.voided.signups, 'sign-up')}.
        </p>
        {(['A', 'B'] as const).map((v) => (
          <div key={v} className="site-copy">
            <p>
              <strong>
                {v}: {p.copy[v].productName}
              </strong>{' '}
              {p.copy[v].headline}
            </p>
            <p>{p.copy[v].subhead}</p>
            <ul>
              {p.copy[v].benefits.map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
            <p>
              For: {p.copy[v].audience}
              {p.copy[v].price && ` · Price: ${p.copy[v].price}`}
            </p>
          </div>
        ))}
        <h3>Void a time window (bot traffic)</h3>
        <VoidWindow token={token} slug={p.slug} onDone={(msg) => act(async () => msg)} />
      </details>
    </article>
  );
}

export function Admin() {
  const [token, setToken] = useState('');
  const [pages, setPages] = useState<Page[] | null>(null);
  const [message, setMessage] = useState('');

  async function load(e?: FormEvent) {
    e?.preventDefault();
    try {
      setPages((await rpc('admin_list_pages', { p_admin_token: token })).pages);
    } catch (err) {
      setPages(null);
      setMessage(errorText(err));
    }
  }
  async function act(run: () => Promise<string>) {
    try {
      setMessage(await run());
      await load();
    } catch (err) {
      setMessage(errorText(err));
    }
  }

  return (
    <>
      <main className="site">
        <p className="site-kicker">
          <span className="tag tag-lg">Test pages</span>
        </p>
        <h1>Admin.</h1>
        <form className="site-row" onSubmit={load}>
          <label className="site-field">
            Admin token
            <input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value.trim())} />
          </label>
          <button type="submit" disabled={token.length < 32}>
            {pages ? 'Refresh' : 'Show pages'}
          </button>
        </form>
        <p className="site-small" role="status">{message}</p>
        {pages && !pages.length && <p className="site-lines">No pages yet.</p>}
        {pages?.map((p) => <PageCard key={p.slug} p={p} token={token} act={act} />)}
      </main>
      <SiteFoot />
    </>
  );
}
