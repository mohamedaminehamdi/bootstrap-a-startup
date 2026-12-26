import { defineConfig } from 'vitest/config';

// Tests live next to their code or in tests/. e2e/ is Playwright's (npm run e2e).
export default defineConfig({
  test: {
    include: ['{src,tests,skills,scripts,db,templates,pages-site}/**/*.test.{ts,tsx,mjs}'],
    environment: 'node',
    testTimeout: 20_000,
  },
});
