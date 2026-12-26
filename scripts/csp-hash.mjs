// Post-build step, run by `npm run build` right after `next build`. Owner: security.
// Next's static export inlines per-page scripts (its RSC payload, the Turbopack bootstrap). This hashes every inline
// script of each exported studio page into that page's meta CSP, so script-src is `'self' 'sha256-...'` with no
// 'unsafe-inline'. The hashes are rebuilt on every build. It fails the build if any page is left unprotected.
// Writes dist[-<PORT>]/studio-csp.json (outside the deployed folder): page -> hashes, for audits and the unit test.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const META = /<meta http-equiv="Content-Security-Policy" content="([^"]*)"\/?>/;
const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;

/** The CSP source for every inline script, in page order. The browser hashes the text after CRLF normalisation. */
export const inlineHashes = (html) =>
  [...html.matchAll(SCRIPT)]
    .filter(([, attrs]) => !/\ssrc=/i.test(attrs))
    .map(([, , body]) => `'sha256-${createHash('sha256').update(body.replace(/\r\n?/g, '\n'), 'utf8').digest('base64')}'`);

const directives = (html) => html.match(META)?.[1].replaceAll('&#x27;', "'").split(';').map((d) => d.trim());

/** The page with its meta script-src set to 'self' plus the hash of each of its inline scripts. */
export function hashPage(html) {
  const ds = directives(html);
  if (!ds?.some((d) => d.startsWith('script-src '))) throw new Error('no meta CSP with a script-src');
  const src = ["script-src 'self'", ...new Set(inlineHashes(html))].join(' ');
  const policy = ds.map((d) => (d.startsWith('script-src ') ? src : d)).join('; ');
  return html.replace(META, () => `<meta http-equiv="Content-Security-Policy" content="${policy.replaceAll("'", '&#x27;')}"/>`);
}

/** What is wrong with one exported page: no meta CSP, 'unsafe-inline' scripts, or an inline script it does not hash. */
export function problems(html) {
  const ds = directives(html);
  if (!ds) return ['no meta CSP'];
  const src = (ds.find((d) => d.startsWith('script-src ')) ?? '').split(/\s+/);
  return [
    ...(src.includes("'unsafe-inline'") ? ["script-src allows 'unsafe-inline'"] : []),
    ...inlineHashes(html).filter((h) => !src.includes(h)).map((h) => `inline script ${h} is not in the CSP`),
  ];
}

export const studioDir = (port = process.env.PORT) => path.resolve(import.meta.dirname, '..', port ? `dist-${port}` : 'dist', 'studio');
export const htmlFiles = (dir) => readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.html')).sort();

function main() {
  const dir = studioDir();
  const out = {};
  for (const f of htmlFiles(dir)) {
    const html = hashPage(readFileSync(path.join(dir, f), 'utf8'));
    const bad = problems(html);
    if (bad.length) throw new Error(`${f}: ${bad.join('; ')}`);
    writeFileSync(path.join(dir, f), html);
    out[f] = [...new Set(inlineHashes(html))];
  }
  writeFileSync(path.join(dir, '..', 'studio-csp.json'), `${JSON.stringify(out, null, 1)}\n`);
  console.log(`[csp-hash] ${Object.keys(out).length} pages, script-src hashes only, no 'unsafe-inline'`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
