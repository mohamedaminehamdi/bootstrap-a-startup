// The public page's fixed lines, and the key-leak rule. Owner: integrator. The real Anthropic API is never called:
// every request off localhost is intercepted, and api.anthropic.com answers with a canned 401.
import { expect, test } from '@playwright/test';
import { FIXED_COPY } from '../src/contracts/template';
import { ADMIN, guard, publishBody, rpc, shim } from './helpers';

const KEY_CODE = /x-api-key|anthropic-dangerous-direct-browser-access|api\.anthropic\.com|sk-ant-/i; // matched on code, comments stripped
const KEY_MODULE = /\/src\/(llm|providers\/|engine\/)/; // dev serves modules one by one

test('the public page shows the not-built note and the consent line, and joining needs consent', async ({ page, request }) => {
  const { slug } = await rpc<{ slug: string }>(request, 'publish_page', await publishBody({ p_admin_token: ADMIN, p_slug: `e2e-note-${Date.now() % 1e6}` }));
  await page.goto(`${shim}/p/${slug}/`);
  await expect(page.getByText(FIXED_COPY.notBuiltTitle)).toBeVisible();
  await expect(page.getByText(FIXED_COPY.notBuiltBody)).toBeVisible();
  await expect(page.getByText(FIXED_COPY.consent)).toBeVisible();
  await page.getByLabel('Your email').fill('someone@example.org');
  await expect(page.getByRole('button', { name: 'Join the waitlist' })).toBeDisabled();
  await page.getByLabel('I agree to the above').check();
  await expect(page.getByRole('button', { name: 'Join the waitlist' })).toBeEnabled();
  // The note sits above the fold, next to the button.
  const note = await page.getByText(FIXED_COPY.notBuiltTitle).boundingBox();
  expect(note!.y).toBeLessThan(page.viewportSize()!.height);
});

test('the pages site never loads key code', async ({ page, request }) => {
  const { slug } = await rpc<{ slug: string }>(request, 'publish_page', await publishBody({ p_admin_token: ADMIN, p_slug: `e2e-keys-${Date.now() % 1e6}` }));
  const scripts: Promise<string>[] = [];
  page.on('response', (r) => {
    if (r.request().resourceType() === 'script') scripts.push(r.text().then((t) => (KEY_CODE.test(t.replace(/^\s*\/\/.*$/gm, '')) || KEY_MODULE.test(r.url()) ? r.url() : ''), () => ''));
  });
  for (const p of [`/p/${slug}/`, '/stats/#nope', '/admin/', '/p/no-such-page/']) {
    await page.goto(shim + p);
    await page.waitForLoadState('networkidle');
  }
  expect(scripts.length).toBeGreaterThan(0);
  expect((await Promise.all(scripts)).filter(Boolean)).toEqual([]);
});

test('a pasted key goes only to api.anthropic.com', async ({ page, context }) => {
  const g = await guard(context);
  const anthropic: { url: string; key: string | undefined }[] = [];
  // Registered after guard(), so it wins for this host: answer as Anthropic would for a bad key, never touching the network.
  await context.route('https://api.anthropic.com/**', (route) => {
    anthropic.push({ url: route.request().url(), key: route.request().headers()['x-api-key'] });
    return route.fulfill({
      status: 401,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }),
    });
  });
  const fake = 'sk-ant-api03-e2e-fake-key-0000000000000000000000000000000000000000';
  await page.goto('/studio/');
  await page.getByRole('button', { name: 'Bring your Anthropic key' }).click();
  await page.getByLabel('Anthropic API key').fill(fake);
  await page.getByRole('button', { name: 'Check key' }).click();
  await expect(page.locator('.field-error')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Use this key' }).click();
  await page.getByLabel(/Your idea in 1-3 sentences/).fill('Reminders and a small hold fee for independent hair stylists who lose bookings to no-shows.');
  await page.getByRole('button', { name: /Grill Me on this idea/ }).click();
  await expect(page.locator('.error-box')).toBeVisible({ timeout: 60_000 });

  expect(anthropic.length).toBeGreaterThan(0);
  expect(anthropic.every((r) => r.key === fake && r.url.startsWith('https://api.anthropic.com/v1/'))).toBe(true);
  expect(g.leaks).toEqual([]);
  expect(g.external).toEqual([]);
  // The key is not written into the saved run either.
  const saved = await page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const req = indexedDB.open('ts.runs');
        req.onerror = () => resolve('');
        req.onsuccess = () => {
          const db = req.result;
          const names = [...db.objectStoreNames];
          if (!names.length) return resolve('');
          const tx = db.transaction(names, 'readonly');
          const out: unknown[] = [];
          for (const n of names) tx.objectStore(n).getAll().onsuccess = (e) => out.push((e.target as IDBRequest).result);
          tx.oncomplete = () => resolve(JSON.stringify(out));
        };
      }),
  );
  expect(saved).not.toContain(fake);
});
