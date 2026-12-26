// scripts/snapshot.mjs against the real migrations on PGlite (no port). Owner: deploy prep.
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { DEV_ADMIN_TOKEN, handleRpc, openDb } from './dev-rpc.mjs';
import { bakePage, fetchSnapshot } from './snapshot.mjs';
import { EXAMPLE_COPY, fingerprint } from '../src/contracts/template';
import { findBannedCopy } from '../src/contracts/copy';

const H = { apikey: 'hpk_v1.local' };
const B = { ...EXAMPLE_COPY, headline: 'Saturday no-shows cost you a day of rent' };
const INDEX = '<html><head><meta http-equiv="Content-Security-Policy" content="x"><title>Test page</title><script type="module" crossorigin src="/assets/i.js"></script></head><body><div id="root"></div></body></html>';
let db;

const call = async (fn, body) => {
  const r = await handleRpc(db, fn, body, H);
  if (r.status !== 200) throw new Error(`${fn} ${r.status} ${JSON.stringify(r.json)}`);
  return r.json;
};
/** fetch() as the Data API would answer it, straight into the shim's handler. */
const fakeFetch = async (url, init) => {
  const r = await handleRpc(db, new URL(url).pathname.split('/').pop(), JSON.parse(init.body), init.headers);
  return new Response(JSON.stringify(r.json), { status: r.status });
};

beforeAll(async () => {
  db = await openDb();
  const forecast = {
    model: 'mock-crowd', personaCount: 200,
    fingerprints: { A: await fingerprint(EXAMPLE_COPY), B: await fingerprint(B) },
    repeats: [{ A: { shown: 100, joined: 7 }, B: { shown: 100, joined: 9 } }],
    rates: { A: { low: 0.05, mid: 0.07, high: 0.1 }, B: { low: 0.06, mid: 0.09, high: 0.12 } },
    chanceBBeatsA: 0.71, winner: 'none', target: 0.05,
  };
  const page = { p_title: 'Chairside test', p_copy_a: EXAMPLE_COPY, p_copy_b: B, p_template_version: 1, p_forecast: forecast };
  await call('publish_page', { ...page, p_admin_token: DEV_ADMIN_TOKEN, p_slug: 'meta-ended' });
  await call('publish_page', { ...page, p_admin_token: DEV_ADMIN_TOKEN, p_slug: 'meta-live' });
  await call('publish_page', page); // a stranger's page: never in the snapshot
  for (const n of [1, 2, 3]) await call('open_page', { p_slug: 'meta-ended', p_visitor_id: `visitor-${String(n).padStart(12, '0')}` });
  await db.query(`update private.visitors set first_at = first_at - interval '1 minute'`);
  const v = (await db.query(`select variant from private.visitors where visitor_id = 'visitor-000000000001'`)).rows[0].variant;
  await call('join_waitlist', { p_slug: 'meta-ended', p_visitor_id: 'visitor-000000000001', p_email: 'someone@example.org', p_consent: true });
  await db.query(`update private.pages set expires_at = now() - interval '1 second' where slug = 'meta-ended'`);
  db.joinedVariant = v;
}, 60_000);
afterAll(() => db?.close());

it('keeps showcase pages only, validates them, and never sends the token over plain http', async () => {
  const snap = await fetchSnapshot({ baseUrl: 'http://localhost:1', publishableKey: 'hpk_v1.local', adminToken: DEV_ADMIN_TOKEN, fetchImpl: fakeFetch });
  expect(snap.pages.map((p) => [p.slug, p.status]).sort()).toEqual([['meta-ended', 'ended'], ['meta-live', 'live']]);
  expect(JSON.stringify(snap)).not.toContain(createHash('sha256').update('someone@example.org').digest('hex').slice(0, 16));
  await expect(fetchSnapshot({ baseUrl: 'http://backend.example', publishableKey: 'k', adminToken: DEV_ADMIN_TOKEN })).rejects.toThrow(/plain http/);
  await expect(fetchSnapshot({ baseUrl: 'http://localhost:1', publishableKey: 'k', adminToken: 'short' })).rejects.toThrow(/malformed/);
});

it('bakes an ended page as static text: final numbers, report lines, escaped copy, no script', async () => {
  const snap = await fetchSnapshot({ baseUrl: 'http://localhost:1', publishableKey: 'hpk_v1.local', adminToken: DEV_ADMIN_TOKEN, fetchImpl: fakeFetch });
  const ended = snap.pages.find((p) => p.slug === 'meta-ended');
  const html = bakePage(INDEX, ended, snap.capturedAt);
  expect(html).not.toMatch(/<script/);
  expect(html).toContain('Content-Security-Policy');
  expect(html).toContain('Test ended');
  // Counts only under 50 visitors (spec §7): no percentage on a handful of people.
  expect(html).toMatch(new RegExp(`Version ${db.joinedVariant}: 1 of \\d visitors joined`));
  expect(html).not.toMatch(/visitors joined[^<]*%|of \d \(\d+%\)/);
  expect(html).toContain('too few visitors to compare the versions');
  expect(html).not.toContain('Chance B beats A'); // no chance from a handful of visitors
  expect(html).toContain('Saturday no-shows cost you a day of rent');
  const text = html.replace(/<[^>]+>/g, ' ');
  expect(findBannedCopy(text)).toEqual([]);
  // The server refuses markup in copy; escape anyway.
  const odd = { ...ended, copy: { ...ended.copy, B: { ...ended.copy.B, headline: 'A <b>bold</b> & "quoted" line' } } };
  expect(bakePage(INDEX, odd, snap.capturedAt)).toContain('A &#60;b&#62;bold&#60;/b&#62; &#38; &#34;quoted&#34; line');
  expect(() => bakePage(INDEX, { ...snap.pages[0], slug: '../x' }, snap.capturedAt)).toThrow(/bad slug/);
  expect(() => bakePage('<html></html>', snap.pages[0], snap.capturedAt)).toThrow(/changed shape/);
});
