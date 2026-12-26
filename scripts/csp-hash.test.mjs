// The studio's exported HTML runs no inline script its own meta CSP does not hash. Owner: security.
// Reads the last `npm run build` for this PORT (dist-<PORT>/studio); skipped when that build predates scripts/csp-hash.mjs
// (no studio-csp.json next to it), since `npm run check` runs the tests before the build.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { hashPage, htmlFiles, problems, studioDir } from './csp-hash.mjs';

const dir = studioDir();
const built = existsSync(path.join(dir, '..', 'studio-csp.json'));

it('catches unsafe-inline and unhashed inline scripts, and hashPage fixes both', () => {
  const page = `<head><meta http-equiv="Content-Security-Policy" content="default-src &#x27;none&#x27;; script-src &#x27;self&#x27; &#x27;unsafe-inline&#x27;"/></head><script src="/a.js"></script><script>self.x=1</script>`;
  expect(problems(page)).toEqual(["script-src allows 'unsafe-inline'", expect.stringMatching(/^inline script 'sha256-.+' is not in the CSP$/)]);
  expect(problems(hashPage(page))).toEqual([]);
  expect(problems(hashPage(page).replace('self.x=1', 'self.x=2'))).toHaveLength(1);
  expect(problems('<script>alert(1)</script>')).toEqual(['no meta CSP']);
});

it.skipIf(!built)("every exported studio page: no 'unsafe-inline' scripts, every inline script hashed", () => {
  const files = htmlFiles(dir);
  expect(files.length).toBeGreaterThan(5);
  for (const f of files) expect(problems(readFileSync(path.join(dir, f), 'utf8')), f).toEqual([]);
});
