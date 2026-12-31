// Screenshot walk of every screen, Practice mode plus the real example, at both widths. Owner: checker.
// Not part of `npm run e2e`: WALK=1 PORT=<port> npx playwright test e2e/walk.spec.ts
// Shots (viewport, not full page: what one screen shows) and words.json go to test-results/round-4/. words.json counts the
// visible words outside header, footer and nav, on the first screen ("fold") and on the whole page, sheets closed.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, grillThrough, guard, publishBody, rpc, shim, VIEWPORTS, visitAndJoin } from './helpers';

const DIR = path.resolve(import.meta.dirname, '../test-results/round-4');
test.skip(!process.env.WALK, 'the screenshot walk runs only with WALK=1');
test.describe.configure({ timeout: 600_000 });

const visibleWords = (page: Page) =>
  page.evaluate(() => {
    const count = (foldOnly: boolean) => {
      let n = 0;
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let t = walker.nextNode(); t; t = walker.nextNode()) {
        const el = t.parentElement;
        const s = t.textContent?.trim();
        if (!el || !s || el.closest('header, footer, nav, script, style, .sr, [aria-hidden="true"], dialog')) continue;
        // closed <details> and opacity 0 count as hidden
        if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true }) || el.closest('details:not([open]) > :not(summary)')) continue;
        const r = document.createRange();
        r.selectNodeContents(t);
        const boxes = [...r.getClientRects()].filter((b) => b.width > 0 && b.height > 0);
        if (!boxes.length || (foldOnly && !boxes.some((b) => b.bottom > 0 && b.top < innerHeight && b.right > 0 && b.left < innerWidth))) continue;
        n += s.split(/\s+/).length;
      }
      return n;
    };
    return { fold: count(true), page: count(false) };
  });

for (const viewport of VIEWPORTS)
  test(`every screen at ${viewport.width}`, async ({ browser, request }) => {
    const w = viewport.width;
    mkdirSync(DIR, { recursive: true });
    const errors: string[] = [];
    const guards: Awaited<ReturnType<typeof guard>>[] = [];
    const words: Record<string, { fold: number; page: number }> = {};
    const open = async () => {
      const ctx = await browser.newContext({ viewport });
      guards.push(await guard(ctx));
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && errors.push(`${page.url()}: ${m.text().slice(0, 300)}`));
      return page;
    };
    /** One screen as the visitor sees it; words counted unless a sheet is open. */
    const snap = async (p: Page, name: string) => {
      await p.waitForTimeout(400); // let pops and slides settle
      await p.screenshot({ path: path.join(DIR, `${name}-${w}.png`), caret: 'initial' });
      if (!(await p.locator('dialog[open]').count())) words[name] = await visibleWords(p);
    };
    const sheet = async (p: Page, label: string, name: string) => {
      await p.getByRole('button', { name: label, exact: true }).first().click();
      await expect(p.locator('dialog[open]')).toBeVisible();
      await snap(p, name);
      await p.locator('dialog[open]').getByRole('button', { name: 'Close' }).click();
    };

    const s = await open();
    const click = (name: string | RegExp) => s.getByRole('button', { name }).first().click();
    await s.goto('/');
    await snap(s, '01-home');

    // Studio, Practice mode.
    await s.goto('/studio/');
    await expect(s.getByRole('heading', { name: 'Practice first' })).toBeVisible();
    await snap(s, '02-key');
    await sheet(s, 'Bring your Anthropic key', '02b-key-sheet');
    await click(/Practice with canned answers/);
    await s.getByLabel(/Your idea in 1-3 sentences/).waitFor();
    await snap(s, '03-idea');
    await sheet(s, 'Practice', '03b-practice-sheet');
    await s.getByLabel(/Your idea in 1-3 sentences/).fill('Reminders and a small hold fee for independent hair stylists who lose bookings to no-shows.');
    await click('Who and price');
    await s.getByLabel(/Who has the problem/).fill('Independent hair stylists');
    await s.getByLabel(/Planned price/).fill('$12 a month');
    await snap(s, '03c-who-sheet');
    await s.locator('dialog[open]').getByRole('button', { name: 'Close' }).click();
    await click(/Grill Me on this idea/);
    await grillThrough(
      s,
      async (n) => (n <= 2 ? snap(s, `03d-grill-${n}`) : undefined),
      () => snap(s, '03e-grill-summary'),
    );
    await s.waitForTimeout(700);
    await snap(s, '04-research');
    await s.getByRole('button', { name: /Write the launch kit/ }).waitFor({ timeout: 120_000 });
    for (let i = 1; i <= 4; i++) {
      await snap(s, `05-brief-${i}`);
      if (i < 4) await click('Next');
    }

    await click(/Write the launch kit/);
    await s.getByRole('heading', { name: 'A or B?' }).waitFor({ timeout: 120_000 });
    await snap(s, '06-pages');
    await sheet(s, 'Post and ads', '06b-post-sheet');

    await click(/Seat 200 simulated people/);
    await s.waitForTimeout(2000);
    await snap(s, '07-rehearsal-2s');
    await s.getByRole('button', { name: /Fix the pitch/ }).waitFor({ timeout: 300_000 });
    await snap(s, '07b-rehearsal-done');
    await s.locator('.crowd-cell').nth(7).click();
    await expect(s.locator('dialog[open]')).toBeVisible();
    await snap(s, '07c-person');
    await s.locator('dialog[open]').getByRole('button', { name: 'Close' }).click();
    await sheet(s, 'Why not', '07d-why-not');
    await sheet(s, 'Feed', '07e-feed');
    await sheet(s, 'A vs B', '07f-a-vs-b');
    await sheet(s, 'Cost', '07g-cost');

    await click(/Fix the pitch/);
    await expect(s.getByRole('heading', { name: 'Fix the pitch' })).toBeVisible();
    await snap(s, '08-fix');
    const accept = s.getByRole('button', { name: 'Accept this edit' });
    if (await accept.count()) await accept.first().click();
    await snap(s, '08b-fix-after-accept');
    await click(/Re-run with the same crowd/);
    await s.getByRole('button', { name: /See what changed/ }).waitFor({ timeout: 300_000 });
    await click(/See what changed/);
    await expect(s.getByRole('heading', { name: 'Who moved?' })).toBeVisible();
    await snap(s, '09-who-moved');

    await click(/Freeze the forecast/);
    await s.getByRole('heading', { name: 'Freeze it' }).waitFor();
    await snap(s, '10-freeze');
    await s.getByRole('button', { name: /^Freeze the forecast$/ }).click();
    await s.waitForTimeout(1200);
    await snap(s, '10b-freezing');
    const publish = s.getByRole('button', { name: /Publish both versions/ });
    await expect(publish).toBeEnabled({ timeout: 300_000 });
    await snap(s, '10c-ticket');

    await publish.click();
    await expect(s.getByText('Published and waiting for approval.', { exact: false })).toBeVisible({ timeout: 30_000 });
    await snap(s, '11-published');
    const statsLink = (await s.locator('p.token').innerText()).trim();
    const publicUrl = (await s.locator('.links a').first().getAttribute('href'))!;
    const slug = publicUrl.match(/\/p\/([a-z0-9-]+)\//)![1];

    // Pages site: admin, the live test page, two visitors, owner stats.
    const admin = await open();
    await admin.goto(`${shim}/admin/`);
    await admin.getByLabel('Admin token').fill(ADMIN);
    await admin.getByRole('button', { name: 'Show pages' }).click();
    await admin.locator('article').filter({ hasText: `/p/${slug}/` }).getByRole('button', { name: 'Approve' }).click();
    await expect(admin.getByRole('status')).toContainText('Approved: live until');
    await snap(admin, '20-admin');
    const v1 = await open();
    const v2 = await open();
    await v1.goto(publicUrl);
    await expect(v1.getByText('Not built yet.')).toBeVisible();
    await snap(v1, '21-live-page');
    await Promise.all([visitAndJoin(v1, publicUrl, `one-${w}@example.org`), visitAndJoin(v2, `${publicUrl}?s=friends`, `two-${w}@example.org`)]);
    const owner = await open();
    await owner.goto(statsLink);
    await expect(owner.getByText('2 of 200 real visitors so far')).toBeVisible();
    await owner.waitForTimeout(1500); // the circles grow in
    await snap(owner, '22-owner-stats');

    // The result in the studio.
    await click('Get the report');
    await expect(s.getByRole('heading', { level: 1, name: 'Too few visitors for a real rate yet.' })).toBeVisible({ timeout: 60_000 });
    await s.waitForTimeout(1200);
    await snap(s, '12-result');
    await click('Details');
    await expect(s.locator('.report')).toContainText('Real: 2 visitors, 2 sign-ups.');
    await snap(s, '12b-report');
    await s.locator('dialog[open]').getByRole('button', { name: 'Close' }).click();

    // The ended page.
    const ends = new Date(Date.now() + 16_000).toISOString();
    const short = await rpc<{ slug: string }>(request, 'publish_page', await publishBody({ p_admin_token: ADMIN, p_slug: `walk-ends-${w}-${Date.now() % 1e6}`, p_ends_at: ends }));
    const shortUrl = `${shim}/p/${short.slug}/`;
    await Promise.all([visitAndJoin(v1, shortUrl, `one-${w}@example.org`), visitAndJoin(v2, shortUrl, `two-${w}@example.org`)]);
    await v1.waitForTimeout(Math.max(0, Date.parse(ends) - Date.now() + 1000));
    await v1.reload();
    await expect(v1.getByRole('heading', { name: /^Test ended / })).toBeVisible();
    await v1.waitForTimeout(1200); // the real circle grows in after the simulated one
    await snap(v1, '23-ended');
    await v1.goto(`${shim}/privacy/`);
    await snap(v1, '24-pages-privacy');
    await v1.goto(`${shim}/p/no-such-page/`);
    await snap(v1, '25-unavailable');

    // The real example and the other studio pages (same browser as the run, so My runs lists it).
    await s.goto('/examples/');
    await snap(s, '13-examples');
    await s.goto('/examples/test-screening/');
    await snap(s, '14-ex-idea');
    await sheet(s, 'Details', '14b-ex-details');
    await s.locator('#crowd').scrollIntoViewIfNeeded();
    await s.waitForTimeout(2000);
    await snap(s, '14c-ex-crowd');
    await s.locator('#crowd .crowd-cell').nth(3).click();
    await expect(s.locator('dialog[open]')).toBeVisible();
    await snap(s, '14d-ex-person');
    await s.locator('dialog[open]').getByRole('button', { name: 'Close' }).click();
    await sheet(s, 'Worries', '14e-ex-worries');
    await s.locator('#forecast').scrollIntoViewIfNeeded();
    await s.waitForTimeout(1500);
    await snap(s, '14f-ex-forecast');
    await s.locator('#end-h').scrollIntoViewIfNeeded();
    await snap(s, '14g-ex-end');
    for (const [url, name] of [
      ['/calibration/', '15-calibration'],
      ['/about/', '16-about'],
      ['/runs/', '17-my-runs'],
      ['/privacy/', '18-privacy'],
    ]) {
      await s.goto(url);
      await snap(s, name);
    }
    await s.emulateMedia({ reducedMotion: 'reduce' });
    await s.goto('/');
    await snap(s, '19-home-reduced');

    writeFileSync(path.join(DIR, `words-${w}.json`), `${JSON.stringify(words, null, 1)}\n`);
    expect(errors, 'page and console errors').toEqual([]);
    for (const g of guards) {
      expect(g.leaks).toEqual([]);
      expect(g.external).toEqual([]);
    }
  });
