// Static studio pages: readable with JavaScript off, and the round-1 screenshots. Owner: integrator.
import { expect, test } from '@playwright/test';
import { APP } from '../src/config/app';
import { guard, shot, VIEWPORTS } from './helpers';

test.describe('JavaScript off', () => {
  test.use({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  const want: Record<string, string[]> = {
    '/': ['Screen your idea for', 'Watch a real run', 'Simulated people are not real people'],
    // Without JavaScript every Details sheet reads inline (pages.css, @media (scripting: none)).
    '/examples/test-screening/': ['Real run', 'Watch the crowd', 'would join', 'Too close to call', 'The idea and the research'],
    '/examples/no-key-pass/': ['Placeholder data', 'would join', 'The simulation ran hot this time', 'Forecast against real'],
    '/calibration/': ['Forecast vs real', 'Picked the winner?', 'ran hot', 'How to read it'],
    '/about/': ['IdeaStress', 'IdeaForge AI', 'GreenSignal', 'CrowdCheck', 'Expected Parrot', 'MiroShark', 'IdeaProof', 'Auxos', 'Lumina'],
  };
  for (const [url, words] of Object.entries(want))
    test(`${url} reads fully without JavaScript`, async ({ page }) => {
      await page.goto(url);
      const text = await page.locator('body').innerText();
      for (const w of words) expect(text, w).toContain(w);
    });
});

for (const viewport of VIEWPORTS)
  test.describe(`screenshots at ${viewport.width}`, () => {
    test.use({ viewport });
    test('home, an example mid-replay, calibration, about', async ({ page, context }) => {
      const g = await guard(context);
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1, name: APP.name })).toBeVisible();
      await shot(page, '01-home');

      // The real run's crowd plays once when it scrolls into view (about 5 s at real speed).
      await page.goto('/examples/test-screening/');
      await page.locator('#crowd').scrollIntoViewIfNeeded();
      await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
      await page.waitForTimeout(1500);
      await shot(page, '02-example-mid-replay');

      await page.goto('/calibration/');
      await shot(page, '11-calibration');
      await page.goto('/about/');
      await shot(page, '12-about');
      expect(errors, 'console errors (hydration and others)').toEqual([]);
      expect(g.leaks).toEqual([]);
      expect(g.external).toEqual([]);
    });
  });
