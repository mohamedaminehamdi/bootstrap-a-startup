// Every RPC rule in src/contracts/api.ts (RULES), run against db/migrations on PGlite through the dev shim, as anon.
// Owner: server builder. Time rules are tested by moving rows back in time as the superuser (the server clock is never faked).
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { DEV_ADMIN_TOKEN, handleRpc, openDb } from '../scripts/dev-rpc.mjs';
import { RPC, RULES, type RpcName } from '../src/contracts/api';
import { DENY_SAMPLES, EXAMPLE_COPY, fingerprint, plainTextProblem, type Copy } from '../src/contracts/template';

const H = { apikey: 'hpk_v1.local' };
const ADMIN = DEV_ADMIN_TOKEN;
const COPY_A: Copy = EXAMPLE_COPY;
const COPY_B: Copy = { ...EXAMPLE_COPY, headline: 'Saturday no-shows cost you a day of rent' };
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const vid = (n: number | string) => `visitor-${String(n).padStart(12, '0')}`;

async function draft(a: Copy = COPY_A, b: Copy = COPY_B) {
  return {
    model: 'mock-crowd',
    personaCount: 200,
    fingerprints: { A: await fingerprint(a), B: await fingerprint(b) },
    repeats: [{ A: { shown: 100, joined: 7 }, B: { shown: 100, joined: 9 } }],
    rates: { A: { low: 0.05, mid: 0.07, high: 0.1 }, B: { low: 0.06, mid: 0.09, high: 0.12 } },
    chanceBBeatsA: 0.71,
    winner: 'none',
    target: 0.05,
  };
}

/** One call as the browser makes it: args through the contract (defaults filled), result parsed by the contract. */
function client(db: PGlite) {
  const raw = (fn: string, body: Record<string, unknown>) => handleRpc(db, fn, body, H);
  async function ok<N extends RpcName>(fn: N, args: Record<string, unknown>) {
    const r = await raw(fn, RPC[fn].args.parse(args) as Record<string, unknown>);
    if (r.status !== 200) throw new Error(`${fn} -> ${r.status} ${JSON.stringify(r.json)}`);
    return RPC[fn].result.parse(r.json) as never as import('../src/contracts/api').RpcResult<N>;
  }
  /** Skips the client-side checks, so the server's own checks are what is tested. Returns the error code. */
  async function fail(fn: string, body: Record<string, unknown>) {
    const r = await raw(fn, body);
    expect(r.status, JSON.stringify(r.json)).toBe(400);
    const j = r.json as { message: string; details: string };
    return { code: j.message, details: j.details };
  }
  const publish = async (extra: Record<string, unknown> = {}) =>
    ok('publish_page', { p_title: 'Chairside test', p_copy_a: COPY_A, p_copy_b: COPY_B, p_template_version: 1, p_forecast: await draft(), ...extra });
  const live = async (extra: Record<string, unknown> = {}) => publish({ p_admin_token: ADMIN, ...extra });
  const open = (slug: string, visitor: number | string, extra: Record<string, unknown> = {}) =>
    ok('open_page', { p_slug: slug, p_visitor_id: vid(visitor), ...extra });
  const join = (slug: string, visitor: number | string, email: string) =>
    ok('join_waitlist', { p_slug: slug, p_visitor_id: vid(visitor), p_email: email, p_consent: true });
  const stats = (slug: string, token = ADMIN) => ok('page_stats', { p_slug: slug, p_token: token });
  const ago = (table: 'visitors' | 'signups', slug: string, seconds: number) =>
    db.query(`update private.${table} set ${table === 'visitors' ? 'first_at' : 'at'} = ${table === 'visitors' ? 'first_at' : 'at'} - make_interval(secs => $2)
              where page_id = (select id from private.pages where slug = $1)`, [slug, seconds]);
  const one = async <T,>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];
  return { raw, ok, fail, publish, live, open, join, stats, ago, one };
}

let db: PGlite;
let c: ReturnType<typeof client>;
beforeAll(async () => {
  db = await openDb();
  c = client(db);
});
afterAll(() => db.close());

describe('shared rules agree with the client side', () => {
  it('the SQL fingerprint equals the JS one (EXAMPLE_COPY test vector)', async () => {
    const r = await c.one<{ fp: string }>('select private.fingerprint($1::jsonb, 1) as fp', [COPY_A]);
    expect(r.fp).toBe('4c706081ac6fe6f3a20356f5e89b1a47d64ca1a68475e3a236ecb5efb7f0a159');
    expect(r.fp).toBe(await fingerprint(COPY_A));
  });

  it('the SQL deny-list gives the same answer and message as TEXT_RULES', async () => {
    const extra = ['Book at www.chairside', 'chairside(dot)com', 'Text 0800-123-4567', 'Verify your account', 'Log in to continue', 'We are #1',
      'Risk-free for 30 days', 'Number one in salons', 'Our official app', 'Price: 1,000,000', 'Fewer no-shows. Less phone time.', 'Plans from $19 a month'];
    for (const s of [...DENY_SAMPLES.reject, ...DENY_SAMPLES.allow, ...extra]) {
      const r = await c.one<{ p: string | null }>('select private.text_problem($1) as p', [s]);
      expect(r.p, s).toBe(plainTextProblem(s));
    }
    for (const s of DENY_SAMPLES.reject) expect(plainTextProblem(s), s).not.toBeNull();
  });
});

describe('row-level security and grants', () => {
  it('anon reads no table and calls no helper; only the RPCs', async () => {
    const asAnon = (sql: string) => db.transaction(async (tx) => { await tx.exec('set local role anon'); return tx.query(sql); });
    for (const t of ['pages', 'forecasts', 'visitors', 'signups', 'reports', 'settings'])
      await expect(asAnon(`select * from private.${t}`), t).rejects.toThrow(/permission denied/);
    await expect(asAnon(`select private.sha('x')`)).rejects.toThrow(/permission denied/);
    await expect(asAnon(`select private.sweep()`)).rejects.toThrow(/permission denied/);
    const rls = await db.query<{ relname: string }>(`select relname from pg_class where relnamespace = 'private'::regnamespace and relkind = 'r' and not relrowsecurity`);
    expect(rls.rows).toEqual([]);
    const pub = await db.query(`select oid::regprocedure::text from pg_proc where pronamespace in ('public'::regnamespace, 'private'::regnamespace)
      and has_function_privilege('public', oid, 'execute')`);
    expect(pub.rows).toEqual([]);
  });
});

describe('publish_page', () => {
  it('a stranger page starts pending, is unavailable until approved, then runs 14 days', async () => {
    const p = await c.publish();
    expect(p.status).toBe('pending');
    expect(p.expiresAt).toBeNull();
    expect(new Date(p.forecast.frozenAt).getTime()).toBeLessThanOrEqual(new Date(p.publishedAt).getTime());
    // only the owner token's hash is stored
    const row = await c.one<{ owner_token_hash: string }>('select owner_token_hash from private.pages where slug = $1', [p.slug]);
    expect(row.owner_token_hash).toBe(sha(p.ownerToken));
    expect(JSON.stringify((await db.query('select * from private.pages')).rows)).not.toContain(p.ownerToken);

    expect(await c.open(p.slug, 1)).toEqual({ status: 'unavailable' });
    expect((await c.fail('approve_page', { p_admin_token: 'wrong-token-wrong-token-wrong-token', p_slug: p.slug })).code).toBe('not-allowed');
    expect((await c.fail('approve_page', { p_admin_token: p.ownerToken, p_slug: p.slug })).code).toBe('not-allowed');
    const a = await c.ok('approve_page', { p_admin_token: ADMIN, p_slug: p.slug });
    const days = (new Date(a.expiresAt).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(RULES.strangerDays - 0.01);
    expect(days).toBeLessThan(RULES.strangerDays + 0.01);
    expect((await c.open(p.slug, 1)).status).toBe('live');
  });

  it('rejects copy the template rules forbid, on the server', async () => {
    const base = { p_title: 'Chairside test', p_copy_a: COPY_A, p_copy_b: COPY_B, p_template_version: 1, p_forecast: await draft() };
    const bad = async (copy: unknown) => c.fail('publish_page', { ...base, p_copy_a: copy });
    expect(await bad({ ...COPY_A, headline: 'Visit chairside.com for no-show help' })).toEqual({ code: 'invalid-copy', details: 'A.headline: Links are not allowed.' });
    expect((await bad({ ...COPY_A, subhead: 'Email hello@chairside for help today' })).details).toBe('A.subhead: Email addresses are not allowed.');
    expect((await bad({ ...COPY_A, benefits: ['<script>x</script>', 'b two b', 'c three c'] })).details).toBe('A.benefits.0: Markup is not allowed.');
    expect((await bad({ ...COPY_A, audience: 'Call 020 7946 0958 now' })).details).toBe('A.audience: Long runs of digits are not allowed.');
    expect((await bad({ ...COPY_A, headline: 'Find us at chairside dot com today' })).details).toBe('A.headline: Links are not allowed.');
    expect((await bad({ ...COPY_A, headline: 'Enter your password to win a prize' })).code).toBe('invalid-copy');
    expect((await bad({ ...COPY_A, headline: 'The first salon tool of its kind' })).details).toBe('A.headline: Claims like this are not allowed on test pages.'); // copy-lint-ok
    expect((await bad({ ...COPY_A, headline: 'x'.repeat(91) })).details).toBe('A.headline: Use at most 90 characters.');
    expect((await bad({ ...COPY_A, benefits: ['only two', 'benefits'] })).details).toBe('A.benefits: Write exactly 3 benefits.');
    expect((await bad({ ...COPY_A, cta: 'Buy now' })).details).toBe('A: The page copy has missing or extra fields.');
    expect((await bad({ ...COPY_A, price: 9 })).details).toBe('A.price: Fill this in as text.');
    expect((await bad(42)).code).toBe('invalid-copy');
    expect((await c.fail('publish_page', { ...base, p_template_version: 2 })).code).toBe('template-version');
    expect((await c.fail('publish_page', { ...base, p_title: 'x' })).code).toBe('bad-request');
  });

  it('refuses a forecast made for other copy, or in the wrong shape', async () => {
    const base = { p_title: 'Chairside test', p_copy_a: COPY_A, p_copy_b: COPY_B, p_template_version: 1 };
    expect((await c.fail('publish_page', { ...base, p_forecast: await draft(COPY_A, COPY_A) })).code).toBe('fingerprint-mismatch');
    expect((await c.fail('publish_page', { ...base, p_forecast: { ...(await draft()), rates: { A: { low: 0.2, mid: 0.1, high: 0.3 }, B: { low: 0, mid: 0, high: 0 } } } })).code).toBe('bad-request');
    expect((await c.fail('publish_page', { ...base, p_forecast: { ...(await draft()), repeats: [] } })).code).toBe('bad-request');
    expect((await c.fail('publish_page', { ...base, p_forecast: { ...(await draft()), winner: 'C' } })).code).toBe('bad-request');
  });

  it('only the admin picks a slug or an end date; a wrong admin token is refused', async () => {
    const base = { p_title: 'Chairside test', p_copy_a: COPY_A, p_copy_b: COPY_B, p_template_version: 1, p_forecast: await draft() };
    expect((await c.fail('publish_page', { ...base, p_slug: 'my-page' })).code).toBe('bad-request');
    expect((await c.fail('publish_page', { ...base, p_ends_at: '2027-01-20T00:00:00Z' })).code).toBe('bad-request');
    expect((await c.fail('publish_page', { ...base, p_admin_token: 'wrong-token-wrong-token-wrong-token' })).code).toBe('not-allowed');
  });

  it('showcase pages go live at once, may run to 12 Feb 2027 and no later, and keep unique slugs', async () => {
    const s = await c.live({ p_slug: 'showcase-one', p_ends_at: RULES.showcaseLatestEnd });
    expect(s.status).toBe('live');
    expect(s.expiresAt).toBe('2027-02-13T07:59:59.000Z');
    expect((await c.open('showcase-one', 1)).status).toBe('live');
    const base = { p_title: 'Chairside test', p_copy_a: COPY_A, p_copy_b: COPY_B, p_template_version: 1, p_forecast: await draft(), p_admin_token: ADMIN };
    expect((await c.fail('publish_page', { ...base, p_slug: 'showcase-two', p_ends_at: '2027-02-13T08:00:00Z' })).code).toBe('bad-request');
    expect((await c.fail('publish_page', { ...base, p_slug: 'showcase-one' })).details).toBe('slug: That address is taken.');
  });

  it('the kill switch stops everyone; after 14 Jan only the admin publishes', async () => {
    await db.query(`update private.settings set value = 'false' where key = 'publishing_enabled'`);
    expect((await c.raw('publish_page', RPC.publish_page.args.parse({ p_title: 'Chairside test', p_copy_a: COPY_A, p_copy_b: COPY_B, p_template_version: 1, p_forecast: await draft(), p_admin_token: ADMIN }))).json).toMatchObject({ message: 'publishing-closed' });
    await db.query(`update private.settings set value = 'true' where key = 'publishing_enabled'`);
    await db.query(`update private.settings set value = to_jsonb((now() - interval '1 second')::text) where key = 'stranger_publish_until'`);
    try {
      const r = await c.raw('publish_page', RPC.publish_page.args.parse({ p_title: 'Chairside test', p_copy_a: COPY_A, p_copy_b: COPY_B, p_template_version: 1, p_forecast: await draft() }));
      expect(r.json).toMatchObject({ message: 'publishing-closed' });
      expect((await c.live()).status).toBe('live');
    } finally {
      await db.query(`update private.settings set value = to_jsonb($1::text) where key = 'stranger_publish_until'`, [RULES.strangerPublishUntil]);
    }
  });

  it('the frozen forecast is stored as sent, with the server clock, and cannot be changed', async () => {
    const p = await c.live();
    const st = await c.stats(p.slug, p.ownerToken);
    expect(st.forecast).toEqual({ ...(await draft()), id: p.forecast.id, frozenAt: p.forecast.frozenAt });
    await expect(db.query(`update private.forecasts set draft = draft || '{"winner":"B"}' where id = $1`, [p.forecast.id])).rejects.toThrow(/not-allowed/);
    await expect(db.query(`update private.forecasts set frozen_at = now() where id = $1`, [p.forecast.id])).rejects.toThrow(/not-allowed/);
    await expect(db.query(`update private.pages set copy_a = copy_b where slug = $1`, [p.slug])).rejects.toThrow(/not-allowed/);
    const fns = await db.query<{ n: string }>(`select count(*)::text as n from pg_proc where pronamespace in ('public'::regnamespace, 'private'::regnamespace) and prosrc ~* 'update\\s+private\\.forecasts'`);
    expect(fns.rows[0].n).toBe('0');
  });
});

describe('open_page', () => {
  it('splits visitors between A and B, sticky per visitor id; the owner is shown a page but not counted', async () => {
    const p = await c.live();
    const seen = { A: 0, B: 0 };
    const first = new Map<number, string>();
    for (let i = 0; i < 100; i++) {
      const r = await c.open(p.slug, `split${i}`);
      if (r.status !== 'live') throw new Error('not live');
      seen[r.variant]++;
      first.set(i, r.variant);
      expect(r.fingerprint).toBe(await fingerprint(r.variant === 'A' ? COPY_A : COPY_B));
      expect(r.copy).toEqual(r.variant === 'A' ? COPY_A : COPY_B);
    }
    expect(seen.A).toBeGreaterThan(25); // binomial(100, 0.5): outside 26..74 has odds below 1e-6
    expect(seen.B).toBeGreaterThan(25);
    for (let i = 0; i < 10; i++) expect((await c.open(p.slug, `split${i}`)) as { variant: string }).toMatchObject({ variant: first.get(i) });
    await c.open(p.slug, 'owner-device', { p_owner: true });
    const st = await c.stats(p.slug);
    expect(st.variants.A.views + st.variants.B.views).toBe(100);
    expect(st.variants.A.views).toBe(seen.A);
  });

  it(`counts ${RULES.viewsPerPagePerMinute} views per page per minute and flags the rest`, async () => {
    const p = await c.live();
    for (let i = 0; i <= RULES.viewsPerPagePerMinute; i++) await c.open(p.slug, `burst${i}`);
    let st = await c.stats(p.slug);
    expect(st.variants.A.views + st.variants.B.views).toBe(RULES.viewsPerPagePerMinute);
    expect(st.flagged.views).toBe(1);
    await c.ago('visitors', p.slug, 61);
    await c.open(p.slug, 'after-the-minute');
    st = await c.stats(p.slug);
    expect(st.variants.A.views + st.variants.B.views).toBe(RULES.viewsPerPagePerMinute + 1);
  });

  it('records the share source, and unknown slugs are unavailable', async () => {
    const p = await c.live();
    await c.open(p.slug, 'src1', { p_source: 'friends' });
    await c.open(p.slug, 'src2');
    const st = await c.stats(p.slug);
    expect(st.bySource.map((s) => s.source).sort()).toEqual(['direct', 'friends']);
    expect(st.byDay.reduce((n, d) => n + d.views, 0)).toBe(2);
    expect(await c.open('no-such-page', 1)).toEqual({ status: 'unavailable' });
    expect((await c.fail('open_page', { p_slug: p.slug, p_visitor_id: 'short' })).code).toBe('bad-request');
  });
});

describe('join_waitlist', () => {
  it('needs consent and a real-looking email', async () => {
    const p = await c.live();
    expect((await c.fail('join_waitlist', { p_slug: p.slug, p_visitor_id: vid(1), p_email: 'a@b.co', p_consent: false })).code).toBe('bad-request');
    expect((await c.fail('join_waitlist', { p_slug: p.slug, p_visitor_id: vid(1), p_email: 'not-an-email', p_consent: true })).code).toBe('invalid-email');
    expect((await c.fail('join_waitlist', { p_slug: 'no-such-page', p_visitor_id: vid(1), p_email: 'a@b.co', p_consent: true })).code).toBe('not-found');
  });

  it(`counts a sign-up only ${RULES.joinMinSeconds} s after the same visitor's view, by the server clock`, async () => {
    const p = await c.live();
    await c.open(p.slug, 'fast');
    expect(await c.join(p.slug, 'fast', 'fast@example.org')).toEqual({ ok: true }); // too soon: stored as flagged
    await c.open(p.slug, 'patient');
    await c.ago('visitors', p.slug, RULES.joinMinSeconds + 1);
    await c.join(p.slug, 'patient', 'patient@example.org');
    await c.join(p.slug, 'never-opened', 'ghost@example.org'); // no view at all: flagged
    const st = await c.stats(p.slug);
    expect(st.variants.A.signups + st.variants.B.signups).toBe(1);
    expect(st.flagged.signups).toBe(2);
  });

  it('keeps one salted hash per email per page, never the email; honeypot hits are dropped', async () => {
    const p = await c.live();
    await c.open(p.slug, 'hash');
    await c.ago('visitors', p.slug, 10);
    await c.join(p.slug, 'hash', 'Someone@Example.org');
    // the server trims and lowercases too (raw call: the client would already have refused the spaces)
    expect((await c.raw('join_waitlist', { p_slug: p.slug, p_visitor_id: vid('hash'), p_email: '  someone@example.org ', p_consent: true, p_honeypot: '' })).status).toBe(200);
    await c.ok('join_waitlist', { p_slug: p.slug, p_visitor_id: vid('hash'), p_email: 'bot@example.org', p_consent: true, p_honeypot: 'filled' });
    const rows = (await db.query<{ email_hash: string }>('select s.* from private.signups s join private.pages p on p.id = s.page_id where p.slug = $1', [p.slug])).rows;
    expect(rows).toHaveLength(1);
    const { salt } = await c.one<{ salt: string }>('select salt from private.pages where slug = $1', [p.slug]);
    expect(rows[0].email_hash).toBe(sha(salt + 'someone@example.org'));
    expect(JSON.stringify(rows)).not.toMatch(/example\.org/i);
  });

  it(`caps counted sign-ups at ${RULES.signupsPerPagePerMinute} a minute and ${RULES.signupsPerPage} a page`, async () => {
    const p = await c.live();
    for (let i = 0; i <= RULES.signupsPerPagePerMinute; i++) await c.open(p.slug, `cap${i}`);
    await c.ago('visitors', p.slug, 10);
    for (let i = 0; i <= RULES.signupsPerPagePerMinute; i++) await c.join(p.slug, `cap${i}`, `cap${i}@example.org`);
    let st = await c.stats(p.slug);
    expect(st.variants.A.signups + st.variants.B.signups).toBe(RULES.signupsPerPagePerMinute);
    expect(st.flagged.signups).toBe(1);

    await db.query(`insert into private.signups (page_id, visitor_id, variant, source, email_hash, counted, at)
      select id, 'filler', 'A', 'direct', md5(g::text), true, now() - interval '1 hour' from private.pages, generate_series(1, $2::int) g where slug = $1`,
      [p.slug, RULES.signupsPerPage - RULES.signupsPerPagePerMinute]);
    await c.ago('signups', p.slug, 120);
    await c.open(p.slug, 'late');
    await c.ago('visitors', p.slug, 10);
    await c.join(p.slug, 'late', 'late@example.org');
    st = await c.stats(p.slug);
    expect(st.flagged.signups).toBe(2);
  });
});

describe('expiry, take-down and clean-up', () => {
  it('an ended page shows its end date and final numbers, takes no sign-ups, and loses its email hashes', async () => {
    const p = await c.live();
    await c.open(p.slug, 'end1');
    await c.ago('visitors', p.slug, 10);
    await c.join(p.slug, 'end1', 'end1@example.org');
    await db.query(`update private.pages set expires_at = now() - interval '1 second' where slug = $1`, [p.slug]);
    const r = await c.open(p.slug, 'end2');
    if (r.status !== 'ended') throw new Error(r.status);
    const fin = r.final!;
    expect(fin.variants.A.views + fin.variants.B.views).toBe(1); // end2 came after the end: not counted
    expect(fin.variants.A.signups + fin.variants.B.signups).toBe(1);
    expect(fin.forecast).toMatchObject({ model: 'mock-crowd', personaCount: 200, frozenAt: p.forecast.frozenAt });
    expect(fin.forecast.repeats.length).toBeGreaterThan(0); // the report lines need the repeats
    expect((await c.fail('join_waitlist', { p_slug: p.slug, p_visitor_id: vid('end1'), p_email: 'x@example.org', p_consent: true })).code).toBe('not-live');
    expect((await c.fail('report_page', { p_slug: p.slug, p_visitor_id: vid('end1'), p_reason: 'spam', p_details: '' })).code).toBe('not-live');
    await c.ok('ping', {});
    const left = await c.one<{ n: string }>('select count(email_hash)::text as n from private.signups s join private.pages p on p.id = s.page_id where p.slug = $1', [p.slug]);
    expect(left.n).toBe('0');
    const st = await c.stats(p.slug, p.ownerToken);
    expect(st.status).toBe('ended');
    expect(st.variants.A.signups + st.variants.B.signups).toBe(1); // counts stay
    expect(fin.title).toBe(st.title);
  });

  it('the owner takes a page down with the stats token; hashes go at once', async () => {
    const p = await c.live();
    await c.open(p.slug, 'td1');
    await c.join(p.slug, 'td1', 'td1@example.org');
    expect((await c.fail('take_down_page', { p_slug: p.slug, p_token: 'x'.repeat(64) })).code).toBe('not-allowed');
    const t = await c.ok('take_down_page', { p_slug: p.slug, p_token: p.ownerToken });
    expect(t.status).toBe('taken-down');
    expect(await c.open(p.slug, 'td2')).toEqual({ status: 'ended', endedAt: t.endedAt, final: null });
    const left = await c.one<{ n: string }>('select count(email_hash)::text as n from private.signups s join private.pages p on p.id = s.page_id where p.slug = $1', [p.slug]);
    expect(left.n).toBe('0');
  });

  it(`pending pages nobody approved in ${RULES.pendingDays} days are deleted with their forecast`, async () => {
    const p = await c.publish();
    await db.query(`update private.pages set published_at = now() - interval '8 days' where slug = $1`, [p.slug]);
    await c.ok('ping', {});
    expect(await c.one('select 1 from private.pages where slug = $1', [p.slug])).toBeUndefined();
    expect(await c.one('select 1 from private.forecasts where id = $1', [p.forecast.id])).toBeUndefined();
  });
});

describe('reports and admin', () => {
  it(`${RULES.reportsToHide} distinct reports hide a stranger page until the admin looks`, async () => {
    const p = await c.publish();
    await c.ok('approve_page', { p_admin_token: ADMIN, p_slug: p.slug });
    const report = (v: string) => c.ok('report_page', { p_slug: p.slug, p_visitor_id: vid(v), p_reason: 'spam' });
    await report('r1');
    await report('r1');
    await report('r2');
    expect((await c.open(p.slug, 'look')).status).toBe('live');
    await report('r3');
    expect(await c.open(p.slug, 'look')).toEqual({ status: 'unavailable' });
    expect((await c.stats(p.slug)).status).toBe('hidden');
    expect(await c.ok('admin_hide_page', { p_admin_token: ADMIN, p_slug: p.slug, p_hidden: false })).toEqual({ slug: p.slug, status: 'live' });
    await report('r4'); // older reports were reviewed: one more does not hide it again
    expect((await c.open(p.slug, 'look')).status).toBe('live');
    expect((await c.stats(p.slug)).reports).toBe(4);
  });

  it('a showcase page is only marked for review, never hidden by reports', async () => {
    const p = await c.live();
    for (const v of ['s1', 's2', 's3', 's4']) await c.ok('report_page', { p_slug: p.slug, p_visitor_id: vid(v), p_reason: 'other', p_details: 'looks odd' });
    expect((await c.open(p.slug, 'look')).status).toBe('live');
    expect(await c.one('select needs_review from private.pages where slug = $1', [p.slug])).toEqual({ needs_review: true });
  });

  it('the admin voids a time window; those rows leave the counts and show as voided', async () => {
    const p = await c.live();
    await c.open(p.slug, 'old');
    await c.ago('visitors', p.slug, 3600);
    await c.open(p.slug, 'bot1');
    await c.open(p.slug, 'bot2');
    await c.join(p.slug, 'bot1', 'bot1@example.org');
    const from = new Date(Date.now() - 600_000).toISOString();
    const to = new Date(Date.now() + 60_000).toISOString();
    expect((await c.fail('admin_void_window', { p_admin_token: p.ownerToken, p_slug: p.slug, p_from: from, p_to: to })).code).toBe('not-allowed');
    expect(await c.ok('admin_void_window', { p_admin_token: ADMIN, p_slug: p.slug, p_from: from, p_to: to })).toEqual({ voided: { views: 2, signups: 1 } });
    const st = await c.stats(p.slug);
    expect(st.variants.A.views + st.variants.B.views).toBe(1);
    expect(st.voided).toEqual({ views: 2, signups: 1 });
    expect(st.flagged.signups).toBe(0);
  });

  it('page_stats needs the owner or admin token; the admin list carries copy and parses', async () => {
    const p = await c.publish();
    expect((await c.fail('page_stats', { p_slug: p.slug, p_token: 'y'.repeat(64) })).code).toBe('not-allowed');
    expect((await c.stats(p.slug, p.ownerToken)).status).toBe('pending');
    expect((await c.fail('admin_list_pages', { p_admin_token: p.ownerToken })).code).toBe('not-allowed');
    const list = await c.ok('admin_list_pages', { p_admin_token: ADMIN });
    const mine = list.pages.find((x) => x.slug === p.slug)!;
    expect(mine.copy).toEqual({ A: COPY_A, B: COPY_B });
    expect(JSON.stringify(list)).not.toMatch(/owner_token|salt|email_hash/);
  });
});

describe('caps (fresh database)', () => {
  it(`${RULES.strangerLiveCap} pending+live stranger pages at once, ${RULES.publishPerHour} publishes an hour; the admin skips both`, async () => {
    const fresh = await openDb();
    const f = client(fresh);
    try {
      const made = [];
      for (let i = 0; i < RULES.strangerLiveCap; i++) made.push(await f.publish());
      const r = await f.raw('publish_page', RPC.publish_page.args.parse({ p_title: 'Chairside test', p_copy_a: COPY_A, p_copy_b: COPY_B, p_template_version: 1, p_forecast: await draft() }));
      expect(r.json).toMatchObject({ message: 'cap-reached' });
      expect((await f.live()).status).toBe('live');
      for (const p of made) await f.ok('take_down_page', { p_slug: p.slug, p_token: p.ownerToken });
      for (let i = RULES.strangerLiveCap + 1; i < RULES.publishPerHour; i++) {
        const p = await f.publish();
        await f.ok('take_down_page', { p_slug: p.slug, p_token: p.ownerToken });
      }
      const late = await f.raw('publish_page', RPC.publish_page.args.parse({ p_title: 'Chairside test', p_copy_a: COPY_A, p_copy_b: COPY_B, p_template_version: 1, p_forecast: await draft() }));
      expect(late.json).toMatchObject({ message: 'rate-limited' });
      expect((await f.live()).status).toBe('live');
    } finally {
      await fresh.close();
    }
  }, 60_000);
});
