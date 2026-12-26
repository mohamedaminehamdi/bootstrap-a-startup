// Owner: integrator. Headless only. PORT is the integrator's base port: studio on PORT, RPC shim + pages site on PORT+100.
import { defineConfig } from '@playwright/test';

const port = Number(process.env.PORT ?? 4304);

// PROD=1: e2e/prod.spec.ts against the production static builds (e2e/serve-prod.mjs builds them first, then serves them
// with the host's rewrite and headers). Otherwise every other spec against `npm run dev`.
const prod = process.env.PROD === '1';

export default defineConfig({
  testDir: 'e2e',
  ...(prod ? { testMatch: /prod\.spec\.ts$/ } : { testIgnore: /prod\.spec\.ts$/ }),
  outputDir: 'test-results/e2e-artifacts', // never the bare test-results/: Playwright empties its outputDir
  workers: 2,
  reporter: 'list',
  use: { baseURL: `http://localhost:${port}`, headless: true },
  webServer: {
    command: prod ? 'node e2e/serve-prod.mjs --build' : 'node scripts/dev.mjs',
    env: { PORT: String(port) },
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    timeout: prod ? 900_000 : 180_000,
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
