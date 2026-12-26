// Skeleton smoke test. Owner: integrator (extend freely). Studio on PORT, RPC shim + pages site on PORT+100.
import { expect, test } from '@playwright/test';
import { APP } from '../src/config/app';

const shim = `http://localhost:${Number(process.env.PORT ?? 4304) + 100}`;

// The page template itself is checked on a live page in keys-and-pages.spec.ts. Here: the home's idea box starts Practice.
test('home: the idea box opens a practice run on the typed idea', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: APP.name })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Watch a real run' })).toBeVisible();
  await page.getByLabel('Your idea').fill('A shared tool library for parents swapping kids kit.');
  await page.getByRole('button', { name: /^Go/ }).click();
  await expect(page).toHaveURL(/\/studio\/\?practice=1&idea=A%20shared%20tool/);
});

test('rpc shim answers ping and the pages site loads', async ({ request, page }) => {
  await expect.poll(async () => (await request.post(`${shim}/rest/rpc/ping`, { headers: { apikey: 'hpk_v1.local' }, data: {} })).status(), { timeout: 30_000 }).toBe(200);
  await page.goto(`${shim}/p/no-such-page/`);
  await expect(page.getByText('This test page is not available.')).toBeVisible();
});
