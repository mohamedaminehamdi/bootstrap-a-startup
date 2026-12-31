// The main flow against the PRODUCTION static builds (PROD=1 npm run e2e; e2e/serve-prod.mjs builds and serves them with
// the /p/* rewrite and the host headers). Owner: integrator. A key run, because practice runs publish only in dev:
// a fake key, and api.anthropic.com answered in the browser with the mock's answers (fakeAnthropic). Fails on any CSP
// violation, console error, request off localhost, or key header sent anywhere but api.anthropic.com.
// Then scripts/snapshot.mjs against the shim, and the baked ended page read with JavaScript off.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Browser } from '@playwright/test';
import { ADMIN, fakeAnthropic, grillThrough, guard, port, publishBody, rpc, shim, shot, SHOTS, VIEWPORTS, visitAndJoin } from './helpers';

test.describe.configure({ timeout: 900_000 });
const api = `http://127.0.0.1:${port + 100}`; // the Data API's own origin (same server as the pages site, other host)
const KEY = 'sk-ant-api03-e2e-fake-key-0000000000000000000000000000000000000000';

test('the host headers are set on both sites', async ({ request }) => {
  for (const u of ['/', '/studio/', `${shim}/`, `${shim}/p/whatever/`, `${shim}/stats/`, `${shim}/privacy/`]) {
    const r = await request.get(u);
    expect(r.headers()['content-security-policy'], u).toContain("frame-ancestors 'none'");
    if (u.startsWith(shim)) expect(r.headers()['x-robots-tag'], u).toBe('noindex');
  }
  for (const u of [`${shim}/p/whatever/`, `${shim}/privacy/`]) expect((await request.get(u)).status(), u).toBe(200); // the rewrite; a real copy
  expect((await request.get(`${shim}/nope/`)).status()).toBe(404);
  const html = (await (await request.get('/studio/')).text()).replaceAll('&#x27;', "'"); // React escapes the quotes
  expect(html).toMatch(/http-equiv="Content-Security-Policy"[^>]*connect-src 'self' https:\/\/api\.anthropic\.com http:\/\/127\.0\.0\.1:\d+/);
  // scripts/csp-hash.mjs: the studio meta lists its inline scripts' hashes, never 'unsafe-inline'
  expect(html.match(/http-equiv="Content-Security-Policy" content="[^"]*?(script-src [^;"]*)/)![1]).toMatch(/^script-src 'self'( 'sha256-[A-Za-z0-9+/]+=*')+$/);
});

test('every exported studio page runs its inline scripts under its own hashed CSP', async ({ browser }) => {
  const pages: Record<string, string[]> = JSON.parse(readFileSync(path.resolve(import.meta.dirname, '..', `dist-${port}`, 'studio-csp.json'), 'utf8'));
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => console.error(`CSP blocked ${e.blockedURI} (${e.violatedDirective})`)));
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(`${page.url()}: ${m.text().slice(0, 300)}`));
  for (const f of Object.keys(pages)) {
    await page.goto(`/${f.replace(/index\.html$/, '')}`, { waitUntil: 'networkidle' });
    expect(await page.evaluate(() => Array.isArray((self as { __next_f?: unknown }).__next_f)), `${f}: inline scripts ran`).toBe(true);
  }
  expect(errors, 'page, console and CSP errors').toEqual([]);
  await ctx.close();
});

for (const viewport of VIEWPORTS) {
  test(`production build: key run to "Test ended" at ${viewport.width} wide`, async ({ browser, request }) => {
    const w = viewport.width;
    const guards: Awaited<ReturnType<typeof guard>>[] = [];
    const open = async (b: Browser, opts: { js?: boolean } = {}) => {
      const ctx = await b.newContext({ viewport, javaScriptEnabled: opts.js ?? true });
      guards.push(await guard(ctx));
      await ctx.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => console.error(`CSP blocked ${e.blockedURI} (${e.violatedDirective})`)));
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
      return { ctx, page, errors };
    };
    const studio = await open(browser);
    const calls = await fakeAnthropic(studio.ctx);
    const s = studio.page;
    const click = (name: string | RegExp) => s.getByRole('button', { name }).first().click();

    await s.goto('/studio/');
    await click('Bring your Anthropic key');
    await s.getByLabel('Anthropic API key').fill(KEY);
    await click('Use this key');
    await s.getByLabel(/Your idea in 1-3 sentences/).fill('Reminders and a small hold fee for independent hair stylists who lose bookings to no-shows.');
    await click('Who and price');
    await s.getByLabel(/Who has the problem/).fill('Independent hair stylists');
    await s.getByLabel(/Planned price/).fill('$12 a month');
    await s.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await click(/Grill Me on this idea/);
    await grillThrough(s);
    await s.getByRole('button', { name: /Write the launch kit/ }).waitFor({ timeout: 300_000 });
    await click(/Write the launch kit/);
    await s.getByRole('heading', { name: 'A or B?' }).waitFor({ timeout: 300_000 });
    await click(/Seat 200 simulated people/);
    await s.getByRole('button', { name: /Fix the pitch/ }).waitFor({ timeout: 600_000 });
    await click(/Fix the pitch/);
    await click('Skip the re-run and freeze'); // the dev flow covers the re-run
    await s.getByRole('button', { name: /^Freeze the forecast$/ }).click();
    const publish = s.getByRole('button', { name: /Publish both versions/ });
    await expect(publish).toBeEnabled({ timeout: 600_000 });

    await publish.click();
    await expect(s.getByText('Published and waiting for approval.', { exact: false })).toBeVisible({ timeout: 60_000 });
    const statsLink = (await s.locator('p.token').innerText()).trim();
    const publicUrl = (await s.locator('.links a').first().getAttribute('href'))!;
    const slug = publicUrl.match(/\/p\/([a-z0-9-]+)\//)![1];
    expect(statsLink).toMatch(new RegExp(`^${shim}/stats/#${slug}\\.`));

    const admin = await open(browser);
    await admin.page.goto(`${shim}/admin/`);
    await admin.page.getByLabel('Admin token').fill(ADMIN);
    await admin.page.getByRole('button', { name: 'Show pages' }).click();
    await admin.page.locator('article').filter({ hasText: `/p/${slug}/` }).getByRole('button', { name: 'Approve' }).click();
    await expect(admin.page.getByRole('status')).toContainText('Approved: live until');
    await shot(admin.page, 'prod-14-admin');
    await admin.page.goto(`${shim}/privacy/`); // the pages site's privacy page, with its fonts under the header CSP
    await expect(admin.page.getByRole('heading', { name: 'Privacy', level: 1 })).toBeVisible();
    await shot(admin.page, 'prod-16-pages-privacy');

    const v1 = await open(browser);
    const v2 = await open(browser);
    await v1.page.goto(publicUrl);
    await expect(v1.page.getByText('Not built yet.')).toBeVisible();
    await shot(v1.page, 'prod-07-public-page');
    await Promise.all([visitAndJoin(v1.page, publicUrl, `one-${w}@example.org`), visitAndJoin(v2.page, `${publicUrl}?s=friends`, `two-${w}@example.org`)]);

    const owner = await open(browser);
    await owner.page.goto(statsLink);
    await expect(owner.page.getByText('2 of 200 real visitors so far')).toBeVisible();
    await shot(owner.page, 'prod-09-owner-stats');

    await click('Get the report');
    await expect(s.getByRole('heading', { level: 1, name: 'Too few visitors for a real rate yet.' })).toBeVisible({ timeout: 120_000 });
    await click('Details');
    await expect(s.locator('.report')).toContainText('Real: 2 visitors, 2 sign-ups.', { timeout: 120_000 });
    await s.locator('.report').scrollIntoViewIfNeeded();
    await shot(s, 'prod-10-report');

    // Expiry. The page ends 40 s after publishing, to leave room for two joins on a slow machine.
    const ends = new Date(Date.now() + 40_000).toISOString();
    const short = await rpc<{ slug: string }>(request, 'publish_page', await publishBody({ p_admin_token: ADMIN, p_slug: `e2e-prod-${w}-${Date.now() % 1e6}`, p_ends_at: ends }));
    const shortUrl = `${shim}/p/${short.slug}/`;
    await Promise.all([visitAndJoin(v1.page, shortUrl, `one-${w}@example.org`), visitAndJoin(v2.page, shortUrl, `two-${w}@example.org`)]);
    await v1.page.waitForTimeout(Math.max(0, Date.parse(ends) - Date.now() + 1000));
    await v1.page.reload();
    await expect(v1.page.getByRole('heading', { name: /^Test ended / })).toBeVisible();
    await expect(v1.page.getByRole('button', { name: 'Join the waitlist' })).toHaveCount(0);
    await shot(v1.page, 'prod-08-test-ended');

    // Snapshot against the shim, baked into this build; the baked page reads with JavaScript off and has no script.
    execFileSync(process.execPath, ['scripts/snapshot.mjs'], {
      cwd: path.resolve(import.meta.dirname, '..'),
      env: { ...process.env, VITE_DATA_API_URL: api, VITE_PUBLISHABLE_KEY: 'hpk_v1.local', ADMIN_TOKEN: ADMIN, PORT: String(port), SNAPSHOT_FILE: path.join(SHOTS, `snapshot-${w}.json`) },
    });
    const html = await (await request.get(shortUrl)).text();
    expect(html).not.toMatch(/<script/i);
    const off = await open(browser, { js: false });
    await off.page.goto(shortUrl);
    const text = await off.page.locator('body').innerText();
    for (const want of ['Test ended', 'What real visitors did', 'Version A:', 'What the simulation guessed beforehand', 'The report', 'The two versions', 'Simulated people are not real people'])
      expect(text, want).toContain(want);
    await shot(off.page, 'prod-15-baked-ended-js-off');

    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((c) => c.key === KEY && c.url.startsWith('https://api.anthropic.com/v1/'))).toBe(true);
    for (const p of [studio, admin, v1, v2, owner, off]) expect(p.errors, 'page, console and CSP errors').toEqual([]);
    for (const g of guards) {
      expect(g.leaks, 'key headers off api.anthropic.com').toEqual([]);
      expect(g.external, 'requests to other origins').toEqual([]);
    }
  });
}
