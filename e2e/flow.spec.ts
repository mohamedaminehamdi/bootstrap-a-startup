// The whole flow on the mock provider against the dev RPC shim, at desktop and phone width. Owner: integrator.
// practice key -> idea -> Grill Me -> research -> brief -> launch kit -> round 1 -> fix and re-run -> freeze -> publish as a stranger
// (pending) -> admin approves -> two real visitors join after 5 s -> owner stats -> studio report -> expiry ("Test ended").
import { expect, test, type Browser } from '@playwright/test';
import { ADMIN, grillThrough, guard, publishBody, rpc, shim, shot, VIEWPORTS, visitAndJoin } from './helpers';

test.describe.configure({ timeout: 360_000 });

for (const viewport of VIEWPORTS) {
  test(`whole flow at ${viewport.width} wide`, async ({ browser, request }) => {
    const w = viewport.width;
    const guards: Awaited<ReturnType<typeof guard>>[] = [];
    const open = async (b: Browser) => {
      const ctx = await b.newContext({ viewport });
      guards.push(await guard(ctx));
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
      return { ctx, page, errors };
    };
    const studio = await open(browser);
    const s = studio.page;
    const click = (name: string | RegExp) => s.getByRole('button', { name }).first().click();

    // Key step: the no-key practice path.
    await s.goto('/studio/');
    await expect(s.getByRole('heading', { name: 'Practice first' })).toBeVisible();
    await expect(s.getByRole('button', { name: 'Bring your Anthropic key' })).toBeVisible();
    await shot(s, '03-key-step');
    await click(/Practice with canned answers/);

    // Idea -> research -> brief. Who and price sit behind a sticker.
    await s.getByLabel(/Your idea in 1-3 sentences/).fill('Reminders and a small hold fee for independent hair stylists who lose bookings to no-shows.');
    await click('Who and price');
    await s.getByLabel(/Who has the problem/).fill('Independent hair stylists');
    await s.getByLabel(/Planned price/).fill('$12 a month');
    await s.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await click(/Grill Me on this idea/);
    // Grill Me: one question per screen with a suggested answer, then the summary to confirm.
    await expect(s.getByRole('heading', { name: /Who has this problem most/ })).toBeVisible({ timeout: 60_000 });
    await grillThrough(s, undefined, async () => {
      await expect(s.getByRole('heading', { name: /what I understood/ })).toBeVisible();
      await expect(s.getByRole('textbox', { name: 'Price', exact: true })).toHaveValue('$12 a month');
      await shot(s, '03b-grill-summary');
    });
    await s.getByRole('button', { name: /Write the launch kit/ }).waitFor({ timeout: 120_000 });
    // The brief is a deck of cards: step to the complaint picker.
    await click('Next');
    await click('Next');
    await expect(s.getByRole('heading', { name: 'Real complaints' })).toBeVisible();
    await expect(s.getByRole('checkbox').first()).toBeChecked();

    // Launch kit: two variants.
    await click(/Write the launch kit/);
    await s.getByRole('heading', { name: 'A or B?' }).waitFor({ timeout: 120_000 });
    await expect(s.getByText('Version A').first()).toBeVisible();
    await expect(s.getByText('Version B').first()).toBeVisible();

    // Round 1, mid-run.
    await click(/Seat 200 simulated people/);
    await s.waitForTimeout(4000);
    await shot(s, '04-rehearsal-mid-run');
    await s.getByRole('button', { name: /Fix the pitch/ }).waitFor({ timeout: 300_000 });

    // Fix and re-run once.
    await click(/Fix the pitch/);
    await expect(s.getByRole('heading', { name: 'Fix the pitch' })).toBeVisible();
    const accept = s.getByRole('button', { name: 'Accept this edit' });
    if (await accept.count()) await accept.first().click();
    await shot(s, '05-fix-and-rerun');
    await click(/Re-run with the same crowd/);
    await s.getByRole('button', { name: /See what changed/ }).waitFor({ timeout: 300_000 });
    await click(/See what changed/);
    await expect(s.getByRole('heading', { name: 'Who moved?' })).toBeVisible();
    await shot(s, '05b-round-diff');

    // Freeze (3 repeats, simulation noise).
    await click(/Freeze the forecast/);
    await s.getByRole('heading', { name: 'Freeze it' }).waitFor();
    await s.getByRole('button', { name: /^Freeze the forecast$/ }).click();
    const publish = s.getByRole('button', { name: /Publish both versions/ });
    await expect(publish).toBeEnabled({ timeout: 300_000 });
    await expect(s.getByText(/simulation noise/i).first()).toBeVisible();
    await shot(s, '06-freeze-card');

    // Publish as a stranger: pending until the admin approves.
    await publish.click();
    await expect(s.getByText('Published and waiting for approval.', { exact: false })).toBeVisible({ timeout: 30_000 });
    const statsLink = (await s.locator('p.token').innerText()).trim();
    const publicUrl = (await s.locator('.links a').first().getAttribute('href'))!;
    const slug = publicUrl.match(/\/p\/([a-z0-9-]+)\//)![1];
    expect(statsLink).toMatch(new RegExp(`^${shim}/stats/#${slug}\\.`));

    const visitor0 = await open(browser);
    await visitor0.page.goto(publicUrl);
    await expect(visitor0.page.getByText('This test page is not available.')).toBeVisible(); // pending pages are not public

    // Admin approves with the admin token.
    const admin = await open(browser);
    await admin.page.goto(`${shim}/admin/`);
    await admin.page.getByLabel('Admin token').fill(ADMIN);
    await admin.page.getByRole('button', { name: 'Show pages' }).click();
    const card = admin.page.locator('article').filter({ hasText: `/p/${slug}/` });
    await card.getByRole('button', { name: 'Approve' }).click();
    await expect(admin.page.getByRole('status')).toContainText('Approved: live until');

    // Two real visitors, each in their own browser; each waits past the 5 s rule and joins with consent.
    const v1 = await open(browser);
    const v2 = await open(browser);
    await v1.page.goto(publicUrl);
    await expect(v1.page.getByText('Not built yet.')).toBeVisible();
    await shot(v1.page, '07-public-page');
    await Promise.all([visitAndJoin(v1.page, publicUrl, `one-${w}@example.org`), visitAndJoin(v2.page, `${publicUrl}?s=friends`, `two-${w}@example.org`)]);

    // Owner stats: both sign-ups count.
    const owner = await open(browser);
    await owner.page.goto(statsLink);
    await expect(owner.page.getByText('Live: real visitors can see it.')).toBeVisible();
    await expect(owner.page.getByText('2 of 200 real visitors so far')).toBeVisible();
    // A version nobody landed on reads "no visitors yet", never "0 of 0" (variants are assigned at random).
    await expect(owner.page.getByText(/^Real so far: A (\d of \d visitors joined|no visitors yet), B (\d of \d|no visitors yet)/).first()).toBeVisible();
    await expect(owner.page.getByText('Flagged: 0 visits and 0 sign-ups', { exact: false }).first()).toBeVisible();
    await shot(owner.page, '09-owner-stats');

    // The report in the studio: the frozen forecast next to what real visitors did. The verdict line, details behind a sticker.
    await s.getByRole('button', { name: 'Get the report' }).click();
    await expect(s.getByRole('heading', { level: 1, name: 'Too few visitors for a real rate yet.' })).toBeVisible({ timeout: 60_000 });
    await shot(s, '10a-result');
    await click('Details');
    await expect(s.getByRole('heading', { name: 'How far off was the level?' })).toBeVisible();
    await expect(s.locator('.report')).toContainText('Real: 2 visitors, 2 sign-ups.');
    await expect(s.locator('.report')).toContainText('Simulated people are not real people.');
    await s.locator('.report').scrollIntoViewIfNeeded();
    await shot(s, '10-report');

    // Expiry: a page that ends 16 s from now (the admin can set the end; the server clock decides) says "Test ended".
    const ends = new Date(Date.now() + 16_000).toISOString();
    const short = await rpc<{ slug: string; status: string }>(request, 'publish_page', await publishBody({ p_admin_token: ADMIN, p_slug: `e2e-ends-${w}-${Date.now() % 1e6}`, p_ends_at: ends }));
    expect(short.status).toBe('live');
    const shortUrl = `${shim}/p/${short.slug}/`;
    await Promise.all([visitAndJoin(v1.page, shortUrl, `one-${w}@example.org`), visitAndJoin(v2.page, shortUrl, `two-${w}@example.org`)]);
    await v1.page.waitForTimeout(Math.max(0, Date.parse(ends) - Date.now() + 1000));
    await v1.page.reload();
    await expect(v1.page.getByRole('heading', { name: /^Test ended / })).toBeVisible();
    await expect(v1.page.getByText('What the simulation guessed beforehand')).toBeVisible();
    await expect(v1.page.getByText(/simulated$/).first()).toBeVisible();
    await shot(v1.page, '08-test-ended');
    await expect(v1.page.getByRole('button', { name: 'Join the waitlist' })).toHaveCount(0);

    for (const p of [studio, visitor0, admin, v1, v2, owner]) expect(p.errors, 'page and console errors').toEqual([]);
    for (const g of guards) {
      expect(g.leaks, 'key headers off api.anthropic.com').toEqual([]);
      expect(g.external, 'requests to other origins').toEqual([]);
    }
  });
}
