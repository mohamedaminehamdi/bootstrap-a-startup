// Calibration snapshot and baked showcase pages (amendment fix 1: judges need no backend). Owner: deploy prep.
//   fetch  admin_list_pages -> docs/snapshot/pages.json (commit it). Keeps SHOWCASE pages that went live (live or ended);
//          stranger pages never leave the backend.
//   bake   docs/snapshot/pages.json -> <pages build>/p/<slug>/index.html for every ENDED page (real HTML text, no script:
//          readable by curl, with JavaScript off, and while the backend sleeps) and <pages build>/calibration.json.
//          A live page is not baked: it would show a sign-up count to visitors mid-test. Run bake after every pages build
//          (vite empties the folder).
// VITE_DATA_API_URL=https://... VITE_PUBLISHABLE_KEY=... ADMIN_TOKEN=... node scripts/snapshot.mjs [fetch] [bake]
// No step named = both. PORT=<n> bakes into dist-<n>/pages, like the build. The admin token is never printed.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// SNAPSHOT_FILE=<path> keeps test snapshots (e2e against the local shim) out of the committed file.
export const SNAPSHOT_FILE = process.env.SNAPSHOT_FILE ? path.resolve(process.env.SNAPSHOT_FILE) : path.join(root, 'docs', 'snapshot', 'pages.json');

// The contracts use extensionless relative imports (bundler style); Node's type stripping needs the '.ts'.
registerHooks({
  resolve(spec, ctx, next) {
    try {
      return next(spec, ctx);
    } catch (e) {
      if (e.code === 'ERR_MODULE_NOT_FOUND' && spec.startsWith('.') && !path.extname(spec)) return next(`${spec}.ts`, ctx);
      throw e;
    }
  },
});
const { RPC } = await import('../src/contracts/api.ts');
const { FIXED_COPY } = await import('../src/contracts/template.ts');
const { APP } = await import('../src/config/app.ts');
const { fmtDate: day, fmtPct, fmtTime: time, pageStatsLines, STAGE } = await import('../skills/shared/stats.mjs');
const { shortFingerprint } = await import('../skills/shared/fingerprint.mjs');

const SLUG = /^[a-z0-9-]{3,40}$/; // also keeps the output path inside p/

/** admin_list_pages -> the snapshot object. Validates the whole answer against the contract. */
export async function fetchSnapshot({ baseUrl, publishableKey, adminToken, fetchImpl = fetch }) {
  if (!baseUrl) throw new Error('Set VITE_DATA_API_URL to the Data API endpoint.');
  const u = new URL(`${baseUrl.replace(/\/$/, '')}/rest/rpc/admin_list_pages`); // as src/rpc/client.ts builds it
  if (u.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(u.hostname)) throw new Error('Refusing to send the admin token over plain http.');
  const args = RPC.admin_list_pages.args.safeParse({ p_admin_token: adminToken });
  if (!args.success) throw new Error('ADMIN_TOKEN is missing or malformed (32-128 of A-Z a-z 0-9 _ -).');
  const res = await fetchImpl(u, { method: 'POST', headers: { apikey: publishableKey, 'content-type': 'application/json' }, body: JSON.stringify(args.data) });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`admin_list_pages answered ${res.status}: ${json?.message ?? ''} ${json?.details ?? ''}`.trim());
  const { pages } = RPC.admin_list_pages.result.parse(json);
  return {
    capturedAt: new Date().toISOString(),
    pages: pages.filter((p) => p.showcase && (p.status === 'live' || p.status === 'ended')),
  };
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const ofTotal = (k, n) => (n >= STAGE.countsOnlyBelow ? `${k} of ${n} (${fmtPct(k / n)})` : `${k} of ${n}`); // counts only below 50 (spec §7)
const range = (r) => (r.low === r.high ? fmtPct(r.mid) : `${fmtPct(r.low)} to ${fmtPct(r.high)} (middle ${fmtPct(r.mid)})`);

/** One ended page as static HTML, built on the pages site's own index.html (its CSP meta, noindex and inlined CSS). */
export function bakePage(indexHtml, page, capturedAt) {
  if (!SLUG.test(page.slug)) throw new Error(`bad slug ${JSON.stringify(page.slug)}`);
  const f = page.forecast;
  const ab = ['A', 'B'];
  const li = (items) => `<ul class="site-list">${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
  const version = (v) => {
    const c = page.copy[v];
    return [
      `<h3>Version ${v}, fingerprint ${esc(shortFingerprint(f.fingerprints[v]))}</h3><div class="site-copy">`,
      `<p><strong>${esc(c.productName)}</strong></p><p><strong>${esc(c.headline)}</strong></p><p>${esc(c.subhead)}</p>`,
      li(c.benefits),
      `<p>${esc(FIXED_COPY.audienceLabel)} ${esc(c.audience)}</p>`,
      c.price ? `<p>${esc(FIXED_COPY.priceLabel)} ${esc(c.price)}</p>` : '',
      '</div>',
    ].join('');
  };
  // As the live ended page (pages-site/src/main.tsx): the fixed line's first sentence is the heading, the rest the lede.
  const ended = FIXED_COPY.ended.replace('{date}', day(page.endedAt ?? page.expiresAt));
  const cut = ended.indexOf('. ') + 1;
  const card = (...html) => `<section class="site-card">${html.join('')}</section>`;
  const body = [
    '<main class="site">',
    `<p class="site-kicker">${esc(page.copy.A.productName)}</p>`,
    `<h1>${esc(cut ? ended.slice(0, cut) : ended)}</h1>`,
    cut ? `<p class="site-lede">${esc(ended.slice(cut).trim())}</p>` : '',
    card(
      '<h2>What real visitors did</h2>',
      li(ab.map((v) => `Version ${v}: ${ofTotal(Math.min(page.variants[v].signups, page.variants[v].views), page.variants[v].views)} visitors joined the waitlist.`)),
    ),
    card(
      '<h2>What the simulation guessed beforehand</h2>',
      `<p>Simulated join rate from ${f.personaCount} simulated people (${esc(f.model)}), logged ${esc(time(f.frozenAt))}:</p>`,
      li(ab.map((v) => `Version ${v}: ${range(f.rates[v])} simulated`)),
    ),
    card('<h2>The report</h2>', li(pageStatsLines(page, capturedAt))),
    card('<h2>The two versions</h2>', ab.map(version).join('')),
    '<p class="site-small">Simulated people are not real people. The forecast is a guess, logged before the page went live. Sign-ups are unverified emails.</p>',
    `<p class="site-small">Final numbers from a snapshot taken ${esc(time(capturedAt))}.</p>`,
    '</main>',
    `<footer class="site-foot"><span>Test pages made with ${esc(APP.name)}.</span> <a href="/privacy/">Privacy</a></footer>`,
  ].join('\n');
  const swaps = [
    [/<script\b[^>]*><\/script>\s*/g, ''], // static page: no script at all
    [/<title>[^<]*<\/title>/, `<title>${esc(page.copy.A.productName)}: test ended</title>`],
    [/<div id="root"><\/div>/, `<div id="root">\n${body}\n</div>`],
  ];
  return swaps.reduce((html, [re, to]) => {
    if (html.search(re) < 0) throw new Error(`pages index.html changed shape: no match for ${re}`);
    return html.replace(re, () => to);
  }, indexHtml);
}

/** Writes the calibration data and one folder per ended page into the pages build. Returns the baked slugs. */
export async function bake(snapshot, distDir) {
  const indexHtml = await readFile(path.join(distDir, 'index.html'), 'utf8').catch(() => {
    throw new Error(`${distDir}/index.html not found: run the pages build first (npm run build).`);
  });
  const ended = snapshot.pages.filter((p) => p.status === 'ended');
  for (const p of ended) {
    const dir = path.join(distDir, 'p', p.slug);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'index.html'), bakePage(indexHtml, p, snapshot.capturedAt));
  }
  await writeFile(path.join(distDir, 'calibration.json'), JSON.stringify(snapshot));
  return ended.map((p) => p.slug);
}

async function main() {
  const steps = process.argv.slice(2);
  const run = (s) => !steps.length || steps.includes(s);
  if (run('fetch')) {
    // The committed file feeds the public calibration log: never fill it from a local or test backend.
    if (!process.env.SNAPSHOT_FILE && !process.env.VITE_DATA_API_URL?.startsWith('https:'))
      throw new Error('Not an https backend: set SNAPSHOT_FILE=<path> so test data stays out of docs/snapshot/pages.json.');
    const snap = await fetchSnapshot({
      baseUrl: process.env.VITE_DATA_API_URL,
      publishableKey: process.env.VITE_PUBLISHABLE_KEY,
      adminToken: process.env.ADMIN_TOKEN,
    });
    await mkdir(path.dirname(SNAPSHOT_FILE), { recursive: true });
    await writeFile(SNAPSHOT_FILE, `${JSON.stringify(snap, null, 2)}\n`);
    console.log(`snapshot: ${snap.pages.length} showcase page(s) -> ${path.relative(root, SNAPSHOT_FILE)}`);
  }
  if (run('bake')) {
    const snap = JSON.parse(await readFile(SNAPSHOT_FILE, 'utf8'));
    const dist = path.join(root, process.env.PORT ? `dist-${process.env.PORT}` : 'dist', 'pages');
    const slugs = await bake(snap, dist);
    console.log(`baked: ${slugs.length ? slugs.map((s) => `p/${s}/`).join(', ') : 'no ended page yet'} + calibration.json -> ${path.relative(root, dist)}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  await main().catch((e) => {
    console.error(`snapshot: ${e.message}`);
    process.exit(1);
  });
}
