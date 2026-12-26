# Status after round 1

Integrator, Mon 21 Dec 2026. Everything below was run on this machine on the mock provider and the dev RPC shim (PGlite).
No real API key was used, the real Anthropic API was never called, and nothing was deployed.

## What runs

The whole flow, headless, at 1440x900 and 390x844, about 65 s each (`e2e/flow.spec.ts`):

1. Key step, the no-key practice path ("Practice with canned answers").
2. Idea, then research (3 tracks), then the brief with the complaint picker.
3. Launch kit: two page variants with fingerprints, a launch post and 3 ads.
4. Round 1 with 200 simulated people (screenshot taken mid-run).
5. Fix the pitch (accept a suggested edit), re-run with the same crowd, then the round 1 vs round 2 diff.
6. Freeze: 3 repeats, labelled "simulation noise".
7. Publish as a stranger. The page is `pending`, and its public link says "not available".
8. The admin approves it on `/admin/` with the admin token.
9. Two real visitors, each in their own browser. Each opens the page, waits 5.5 s and joins with consent.
10. Owner stats: 2 visitors, 2 counted sign-ups, 0 flagged, and the verdict lines.
11. The studio report: the frozen forecast next to the real numbers.
12. Expiry: a page that ends 16 s after it is published shows "Test ended {date}" with the real counts next to the frozen simulated ranges, and has no join button.

The test fails on any page error, any console error, any request off localhost, or any key header sent anywhere except `api.anthropic.com`.

Also checked: the home page, an example, calibration and about read fully with JavaScript off; the public page shows the not-built note and the consent line; the key-leak rule (below).

## Fixes made this round (small, in other owners' folders)

- **The studio report (S15) was not built.** `PublishStep` now has a card "5. The report". It takes the private stats link
  (filled in right after publishing), calls `page_stats`, then `engine.report(stats)`, and renders the existing `ReportView`.
  The owner token is still never stored in a Run. (`src/components/studio/Stages.tsx`)
- **The verdict was missing from the owner stats page.** It now has a "Forecast next to real" section from
  `pageStatsLines(stats)` in `skills/shared/stats.mjs`. The pages bundle grew from 102.7 to 105.0 KB gzipped.
  (`pages-site/src/Stats.tsx`)
- **The consent box sat under the Join button.** It now comes before the button. This order matches `pageAsText()`,
  which is what simulated people read (amendment fix 2). This is a layout change to template version 1 before its
  30 Dec freeze. No version bump, because no real page exists yet. (`templates/WaitlistPage.tsx`)
- **A white band ended under live pages.** A live page now fills the window. (`templates/waitlist.css`)
- **Example previews said "Ends the end date."** They now show the date the simulated people saw: the run's start plus
  14 days. (`src/app/examples/[slug]/page.tsx`)
- **The Next dev badge showed in screenshots.** It is off now (`devIndicators: false`, dev only). (`next.config.ts`)
- **Playwright emptied `test-results/` on every run.** Its outputDir is now `test-results/e2e-artifacts`, so
  `r1-briefs.json` and the screenshots stay. It runs with 2 workers. (`playwright.config.ts`)

## Check results

| Check | Result |
|---|---|
| `PORT=4304 npm run check` | passes (tsc, eslint, vitest, next build, vite build), about 15 s |
| Unit tests (vitest) | 88 passed, 3 skipped (91), in 8 files plus 1 skipped. Includes 29 SQL/shim tests, the llm.ts fake-SSE tests and `assertNoKeyLeak` |
| `RELEASE=1 npm test` | 1 failure, as designed: "no placeholder example runs remain". The 3 examples are placeholders |
| e2e (Playwright, headless, chromium) | **13 passed, 0 failed** in 2.2 min (`npm run e2e`, PORT 4304/4404) |
| Copy lint (banned honesty words in UI strings) | runs in `npm run check` (tests/guards.test.ts); 0 hits |
| No-innerHTML lint | runs in `npm run check` (ESLint `no-restricted-syntax`, `react/no-danger`, with a self-test in guards.test.ts); 0 hits |
| Key-leak rule | e2e: a fake key is pasted and `api.anthropic.com` is intercepted with a canned 401. The key reached only `https://api.anthropic.com/v1/*`, no other request carried `x-api-key` or `authorization`, and the key was not in IndexedDB. No request in any e2e test went off localhost. The pages site loaded no key module and no key code (every script checked on `/p/`, `/stats/`, `/admin/`); the production bundle has 0 matches |
| A/A check (amendment fix 8, mock) | one variant against itself, 20 runs: "no clear winner" in 20/20 rounds; "no clear change" in 40/40 round-vs-round comparisons |
| Studio build (static export) | 5.2 MB on disk (example pages included); 17 JS files, 266 KB gzipped in all (largest chunk 72 KB); CSS 8 KB gzipped; fonts 112 KB |
| Pages site build | `index.html` 6.9 KB (2.4 KB gzipped, CSS inlined) plus one JS bundle, 343 KB (105 KB gzipped) |

e2e files: `e2e/flow.spec.ts` (the whole flow, ×2 widths), `e2e/static.spec.ts` (with JS off, plus screenshots),
`e2e/keys-and-pages.spec.ts` (not-built note and consent, pages site without key code, key only to Anthropic),
`e2e/smoke.spec.ts`, `e2e/helpers.ts`.

## Screenshots

`test-results/round-1/`, each at 1440 and 390 wide (26 files): `01-home`, `02-example-mid-replay`, `03-key-step`,
`04-rehearsal-mid-run`, `05-fix-and-rerun`, `05b-round-diff`, `06-freeze-card`, `07-public-page`, `08-test-ended`,
`09-owner-stats`, `10-report`, `11-calibration`, `12-about`. The suite writes them again on every run.

Looked at and left for round 2 (none is broken):
- The pages site (public page, stats, ended) uses plain styling and does not match the studio's look. The ended page has
  no product name: `final` carries no title, so adding one is a contract change.
- The owner stats page shows two "Chance B beats A" numbers. The frozen-forecast paragraph says "with simulated people".
  The verdict line comes from real visitors but does not say so (`reportLines` in stats.mjs).
- Date formats differ: the studio preview says "Mon 4 Jan 2027", the live page says "Mon, 4 Jan 2027".
- During a round, the Numbers panel says "waiting, 0 of 0" until the judge step lands, while the objection counts already move.
- On a phone, the stepper shows 3 of 7 steps and scrolls sideways inside itself, and the seat grid touches the panel's right edge.
- The home hero grid is unlit in the screenshot. Check whether it should show lit seats.

## Gaps against the spec (amendment first) and the red team

| Item | State |
|---|---|
| Fix 1: ended pages stay useful; showcase pages baked into the static pages site | The ended state works (date, counts, frozen ranges). It does not show the report lines (level check, winner). **Not built:** baked showcase pages and a snapshot script (`admin_list_pages` → a committed JSON) |
| S3 calibration log from a committed snapshot of live pages | Reads the example runs today (placeholder rows). Needs the same snapshot as above |
| Fix 6: per-IP buckets | Not built. It depends on whether SQL can see the client IP (below) |
| Fix 7: guard the Basic allowances (`deploy --prebuilt`, BCU) | No Amplify project yet: no `amplify.jsonc`, no rewrites (`/p/*` → `/index.html` 200, 404 fallback), no headers (`frame-ancestors 'none'`, `X-Robots-Tag: noindex`). Waits on the user's AWS setup |
| §8 keys: strict CSP | The pages site has a meta CSP. **The studio has no CSP.** Next's inline RSC scripts need hashes or `'unsafe-inline'` in a static export, so set it as an Amplify custom header with `connect-src 'self' https://api.anthropic.com <data-api>` |
| Fix 10: no "$1.10" / "under 15 min" until measured | Respected in the copy. Nothing is measured yet |
| Fix 11 / 9 / 13 / 2 / 3 / 4 / 5 | Built and covered: run.json schema check, 7-day key, IndexedDB resume, $3 stop, Check key with search, drawer wording, "you opened this page from a link" with the whole page, report leads with the level check plus the chance line, hashed emails only, the approval gate |
| Fix 12: full neighbour list | All 9 names are on /about (e2e). The cited study links have not been opened (release task) |
| Fix 14 / S2: examples are the judges' run | Replay, seats, ask-why, round 2 diff and report are built, but only on **3 placeholder runs** (the spec wants 5 real ones) |
| §8: a privacy page on both sites | Studio only. The pages site has none (the template allows no links; the consent line carries the essentials) |
| §1: the skill pack with one recorded run in the repo | The pack is built (7 skills, plugin validates). No recorded run yet: it needs a key |
| Production publishing | Practice runs publish only in dev. Production needs a key run, so a judge cannot publish without a key (by design) |
| e2e against the production static build | Not run this round. The flow needs dev for the practice publish. The server builder checked the production pages build cross-origin under the CSP |

## Can SQL see the client IP?

**Unknown. Assume no.** The Gen 3 docs do not say whether request headers reach SQL. Amplify sells the Data API as
PostgREST-compatible; PostgREST would expose `current_setting('request.headers', true)`. The first `x-forwarded-for` entry
can be set by the client, so only the hop added by the CDN could be trusted. The shim cannot answer this, because it sets
no headers. Settle it on the first preview deploy with a throwaway RPC that returns
`current_setting('request.headers', true)`, then drop it. Until then, the defence is the approval gate, the 5 s
server-clock rule, the view and sign-up caps, flagging and admin voiding (amendment fix 6), with no server code added.

## Top 10 next steps for round 2

1. **Real example runs on the user's key** (about $10, a dedicated key with a $20 limit). Record 3 to 5 runs in the studio,
   export `run.json`, set `example: true`, and replace the placeholders so `RELEASE=1 npm test` passes. Record cost and
   time and put the measured numbers in the copy (fix 10). Tune the prompts from what the real output shows.
2. **The Amplify Gen 3 preview deploy** once the user's AWS setup is done: `amplify.jsonc`, the two static apps (studio
   and pages on separate origins), the Data API URL and publishable key as build env, `trustedOrigins`, the admin token
   hash set by hand, rewrites and headers, `deploy --prebuilt` only. Then run this e2e suite against the preview URLs
   (it needs a `BASE_URL`/`PAGES_URL` switch in `playwright.config.ts`).
3. **The client-IP probe** on that preview (above). Add per-IP buckets only if a trustworthy hop exists.
4. **A studio CSP** as an Amplify custom header, and the pages-site headers (`frame-ancestors`, `X-Robots-Tag`).
5. **A snapshot script**: `admin_list_pages` into a committed JSON. It feeds the calibration log and the baked
   showcase and ended pages (fix 1), so judges need no backend.
6. **The ended page shows the report**: `pageStatsLines`-style lines from `final` (it needs the repeats, or a stored
   report) and the product name. This is a contract change through the architect.
7. **The meta page live by 30 Dec**: freeze `TEMPLATE.version` 1 first (the layout changed today), publish it as a
   showcase page with the admin token, and share the source links.
8. **Polish the pages site** to match the studio (type, colour, spacing), and label the real-visitor chance line on the stats page.
9. **Release tasks**: `REPO_URL` on /about, open every cited study link, the `<owner>/<repo>` install lines in the
   skill pack, the IdeaProof snapshot licence check, and the Lean Canvas licence.
10. **The skill pack end to end in Claude Code** with one recorded run in the repo. Add a keep-alive (`ping`) cron for
    the 7-day idle pause, and measure the minimum BCU at M3.

## After round 2

Checker, Tue 22 Dec 2026, ports 4702/4802. Mock provider, dev RPC shim (PGlite) and a fake `api.anthropic.com` answered
inside the browser. No real key, no real API call, no deploy.

### Check numbers

| Check | Result |
|---|---|
| `PORT=4702 npm run check` | passes: tsc, eslint, vitest, next build, vite build |
| Unit tests (vitest) | 94 passed, 3 skipped (97), in 10 files plus 1 skipped |
| `RELEASE=1 npm test` | 1 failure, as designed: "no placeholder example runs remain" (the 3 examples are still placeholders) |
| e2e against `npm run dev` | **13 passed, 0 failed**, 2.2 min (whole flow at 1440 and 390, JavaScript off, keys, smoke) |
| e2e against the production static builds (`PROD=1 PORT=4702 npm run e2e`) | **3 passed, 0 failed**, 1.7 min after the build: the host headers on both sites, then at 1440 and 390 a key run through publish, admin approval, two visitors, owner stats, the report and "Test ended", then the snapshot and the baked page with JavaScript off |
| CSP in production | Both sites served with the exact headers in `docs/DEPLOY.md` plus their meta CSP. 0 CSP violations, 0 console errors, 0 page errors |
| Requests off localhost | 0. The key went only to `https://api.anthropic.com/v1/*` (intercepted); no other request carried `x-api-key` or `authorization` |
| Snapshot | `scripts/snapshot.mjs` against the shim baked the ended page into the pages build. It has no `<script>` and reads in full with JavaScript off |
| Pages site build | `index.html` 10.6 KB (3.4 KB gzipped), one JS bundle 347.5 KB (106.3 KB gzipped), 2 fonts of about 35 KB each (not loaded by the live page) |

Screenshots: `test-results/round-2/`, 40 PNGs at 1440 and 390 wide (the dev flow `01`-`12`, and the production run
`prod-07` public page, `prod-08` test ended, `prod-09` owner stats, `prod-10` report, `prod-14` admin, `prod-15` baked
ended page with JavaScript off, `prod-16` pages-site privacy), plus 2 snapshot JSONs. I looked at every changed page.

### What changed this round

- **Deploy prep:** `docs/DEPLOY.md` (runbook, both sites' headers, `/p/*` rewrite, admin token, migrations, snapshot,
  keep-alive, IP probe, rollback), `docs/ship-gate.sh`, `docs/RELEASE.md`, a studio meta CSP in production builds, zod set
  to `jitless` (its JIT probe tripped the CSP), the disabled IP probe migration, `.github/workflows/keep-alive.yml`, and
  `scripts/snapshot.mjs` with `docs/snapshot/pages.json` (empty).
- **Pages and report polish:** one "Chance B beats A" per report, the real one. Ended pages show the product name and the
  report lines (`open_page` `final` now carries `title` and the whole frozen forecast). One date format everywhere. A
  privacy page on the pages site, linked from every footer. The pages site uses the studio's tokens and fonts.
- **Checker fixes:**
  - `e2e/serve-prod.mjs` now reads its headers from the two blocks in `docs/DEPLOY.md`, so the test server and the runbook
    cannot drift.
  - The pages-site header in `docs/DEPLOY.md` lacked `font-src 'self'`. With `default-src 'none'`, that header would have
    blocked the two fonts on stats, admin and privacy in production. It now has `font-src 'self'`.
  - `e2e/prod.spec.ts`: the meta CSP check decodes `&#x27;` (it failed before). `/privacy/` is checked for status 200
    and headers, and screenshotted.
  - Baked ended pages (`scripts/snapshot.mjs`) use the shared date format ("Tue 22 Dec 2026", not "Tue, 22 Dec 2026"),
    and the same layout as the live ended page: the product name as kicker, "Test ended {date}." as the heading, cards,
    and the footer with the Privacy link.
  - Ended pages no longer say "Real so far", "hit so far", "not measured yet" or "about N more visitors would settle it".
    The live page, the baked page and the owner stats page of an ended test now say "Real:", "The test ended before that
    was settled." and "too few visitors to measure". "Chance B beats A: no visitors" was wrong when only one version had
    visitors. It now says "not known until both versions have visitors", or after the end "not known, one version had no
    visitors". (`skills/shared/stats.mjs`, tests in `stats.test.mjs`)

### What is left

1. The studio calibration page still reads the example runs. It should read `docs/snapshot/pages.json` (UI builder).
2. During a round, the Numbers panel still says "waiting, 0 of 0 simulated people" while the objection counts already move
   (seen again in `04-rehearsal-mid-run-390`). The phone stepper, the seat grid edge and the unlit home hero from round 1
   were not changed this round, because the look waits on the user's feedback.
3. The studio CSP keeps `'unsafe-inline'` scripts. Removing it needs a post-build pass that hashes Next's inline scripts.
4. The pages client still validates with zod (106 KB gzipped). Kept on purpose, because it checks every RPC result.
5. Per-IP buckets: wait on the IP probe on the first preview deploy (`docs/DEPLOY.md`).
6. Release tasks in `docs/RELEASE.md`: `REPO_URL`, the cited study links, install lines, licence checks.

### Waiting on the user

- **AWS setup** for the Amplify Gen 3 preview deploy. Then run `docs/ship-gate.sh` and the clean-browser half of the gate
  against the preview, and run the IP probe once. Every production step needs the user's yes.
- **An Anthropic key for the real example runs** (about $10 on a dedicated key with a $20 limit). It replaces the 3
  placeholders so `RELEASE=1 npm test` passes, and gives the measured cost and time for the copy.
- **The name.** "Test Screening" is still the working name (`APP.name`).
- **Which ideas go live** as showcase pages, starting with the meta page by 30 Dec (freeze `TEMPLATE.version` 1 first).
- **Feedback on the look** before any visual change.

## After round 3

Checker, Wed 23 Dec 2026, ports 4714/4814 (both stopped by their own PIDs; 4500/4600 not touched). Mock provider, dev RPC
shim (PGlite), a fake `api.anthropic.com` inside the browser. No real key, no real API call, no deploy.

### Check numbers

| Check | Result |
|---|---|
| `PORT=4714 npm run check` | passes: tsc, eslint, vitest, next build plus `csp-hash.mjs`, vite build |
| Unit tests (vitest) | 98 passed, 3 skipped (101), in 11 files plus 1 skipped. 3 new: counts only under 50 visitors, the chance formatter, and the CSP-hash test now runs (it skips until the PORT has a build) |
| e2e against `npm run dev` | **13 passed, 0 failed**, 2.2 min, run 3 times this round (before and after my fixes). Each run fails on any page or console error |
| e2e against the production builds (`PROD=1`) | **4 passed, 0 failed**, 1.9 min, run twice: the host headers, all 13 exported studio pages under their hashed CSP, and the key run to "Test ended" at 1440 and 390 |
| CSP in production | 0 CSP violations, 0 console errors, 0 page errors. The studio meta `script-src` is `'self'` plus hashes only |
| Requests off localhost | 0 |
| Screenshot walk (Practice mode, 1440x900 and 390x844) | 82 PNGs in `test-results/round-3/after/`, the same names as `before/`. 0 page or console errors. Round 1 took 11.7 s at both widths. 16 pairs are pixel-identical (calibration, about, privacy, my runs, pending page, admin login, pages-site privacy, unknown page) |
| Copy lint on the story drafts | `BANNED_COPY` hits only the neighbour name "validate-idea-skills" and banned words quoted as examples |

### What changed this round

- **Design fixes** (design fixer): the hero says the claim and the loop, with "Try it without a key" (`/studio/?practice=1`). Practice
  comes first on the key step and fills in a sample idea. The busy status is a fixed bottom bar. The empty theatre shows at once,
  and "Round 1 done" replaces the "of 400" counter. The frozen forecast is a dark ticket. Example pages open with "the short version".
  Non-target seats are outlines and the hero has a 5-colour legend. In a production build, Practice ends on the lead example's level check, not a dead end.
- **Hardening:** no `'unsafe-inline'` in the studio's production `script-src`. `scripts/csp-hash.mjs` hashes every inline script
  after `next build` (STATUS round 2 "What is left" item 3 is closed).
- **Story:** `../5-story/article.md` (976 words without markers; parts (a)-(g) as headings), `video-script.md` (2:50, 12
  shots, the competition named at 0:08), `open-questions.md`, and a new `README.md`.
- **Checker fixes:**
  - Spec §7 (critique #3): the owner stats page, the live and baked ended pages, and `snapshot.mjs` showed "Chance B beats A with
    real visitors: 70%" from 3 visitors. `reportLines` in `skills/shared/stats.mjs` now has one guard for the counts-only stage. It writes
    "Too few visitors to compare the versions yet. We show rates and compare from 50 visitors per version." After the end it writes "The test ended with too few
    visitors to compare the versions". This replaces the dead "not known, one version had no visitors" branch, since a version
    with 0 visitors is always counts-only. New `fmtChance`: ">99%" and "<1%", never "100%". Tests: `stats.test.mjs` (2 new cases),
    `snapshot.test.mjs`.
  - `Stages.tsx`: the rehearsal's scroll to the seats now jumps instead of gliding when the user asks for reduced motion. The
    CSS rule cannot reach a JS scroll.
  - The story drafts: the video now opens Practice from the home page's "Try it without a key", rehearses against
    `round-3/after/`, and holds on the "Frozen" ticket. "A public calibration log lists every live page" (article) and shot 10's
    last sentence carry a note: today `/calibration/` reads the example runs, not the snapshot.

Regressions after the fixes: none found in the 41 before/after pairs. Small things seen and left: the fixed busy bar covers the
footer's last line while a step runs, though `.studio` keeps 8rem free so content is never hidden. The example page's table of contents now sits under the short-version card, as intended.

### What is left

1. **Practice content (critique #9, `src/providers/mock.ts`)**: quotes still do not fit their tags ("trust: 'Too vague for me
   to care.'", "already have a tool: 'Not for me.'"), and the headline is still the pasted idea sentence (3-4 lines in the preview).
2. **Pages site (critique #12)**: no forecast-against-real bar. The ended page still says "Version A: 0 of 0 visitors joined" and breaks
   "Test ended Wed / 23 Dec 2026.". The "Each version alone" table has 4-line headers at 390. The pending page has no hint.
3. The calibration page reads the example runs, not `docs/snapshot/pages.json` (deferred until a page is live).
4. `next dev` adds `dist-47xx/...` lines to `tsconfig.json` `include` for every port used (now 4702, 4712, 4713, 4714). They are harmless,
   but they should be cleaned once, by the architect.
5. `README.md`: `docs/screenshot.png` does not exist yet (a shot from `round-3/after/01b-home-fold-t3-1440.png` would do) and the
   `<owner>/<repo>` install line. Release tasks are listed in `docs/RELEASE.md`.
6. Per-IP buckets wait on the IP probe on the first preview deploy.

### Waiting on the user

- **An Anthropic key for the real example runs** (about $10 on a dedicated key with a $20 limit). They replace the 3 placeholders
  (`RELEASE=1 npm test`) and fill the story's `[REAL NUMBER]` slots: the measured cost and time, and the real page result.
- **AWS setup** for the Amplify Gen 3 preview deploy. Every production step needs the user's yes.
- **The story's `[YOU]` and `[CONFIRM]` lines**, the live, repo and video URLs, and the 6 items in `../5-story/open-questions.md`
  (category, own "why", voice, name, which real page, terminal on screen).
- **The name** ("Test Screening" is the working name) and **which ideas go live**, starting with the meta page by 30 Dec. Freeze
  `TEMPLATE.version` 1 first; the headline size step landed before the freeze.
- **Feedback on the round-3 look**: compare `test-results/round-3/before/` with `after/`.
