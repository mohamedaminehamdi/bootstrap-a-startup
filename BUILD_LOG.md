# Build log

Append-only. One dated entry per builder per round: what was built, what was checked, what is left.

## Mon 21 Dec 2026, architect (port 4300 / 4400)

Built
- Skeleton for the amendment stack: Next.js 16 static export (`dist/studio`), pages site as a separate Vite build
  (`dist/pages`, one bundle, CSS inlined), dev RPC shim `scripts/dev-rpc.mjs` (PGlite, `POST /rest/rpc/<fn>`, runs as `anon`,
  `apikey: hpk_v1.local`, refuses x-api-key/authorization, also serves the pages site with HMR on the same port),
  `scripts/dev.mjs` (studio on PORT, shim + pages on PORT+100).
- Contracts rewritten for the amendment: `src/contracts/{run,events,provider,skills,api,template,copy}.ts`,
  `skills/shared/fingerprint.mjs` (canonical form, SQL equivalent verified in PGlite).
- Replaced from the earlier architect: deleted `src/app/api` and `src/server`; removed `@anthropic-ai/sdk`; moved pglite to
  devDependencies; rewrote `db/migrations/0001_init.sql` down to schemas, settings, `ping` and the grant pattern (the old one
  stored plain emails and consent text, which fix 4 drops); rewrote `scripts/build-skills.mjs` for `## Prompt: <id>` sections.
- Placeholder SKILL.md for the 7 skills and 10 prompts (marked PLACEHOLDER) so `renderPrompt` works before the skills author lands.
- Seed versions for other owners to replace: `templates/WaitlistPage.tsx` + `waitlist.css`, `pages-site/src/main.tsx`,
  `src/app/{layout,page}.tsx`, `src/rpc/client.ts`, `e2e/smoke.spec.ts`, `tests/fixtures/sample-run.json`.
- ESLint rules (no innerHTML family, no key-code imports in pages-site/templates/rpc), copy lint, prompt-location test,
  key-path and key-leak tests. LICENSE (MIT, the Test Screening contributors), README stub, ARCHITECTURE.md.

Checked
- `npm run check` passes (tsc, eslint, 21 tests + 1 release-only skip, next build, vite build).
- `PORT=4300 npx playwright test`: 2/2 headless (studio renders the template; shim ping and pages site 404 state).
- Ports 4300 and 4400 free afterwards; only PIDs I started were stopped.
- Gen 3 facts from the aws-amplify skill (2 lookups): `apikey` header, roles `anon`/`authenticated`, security definer only in a
  non-served `private` schema with `search_path = ''`.

Left
- Server builder: tables + all RPCs in 0002+, SQL copy checks against `DENY_SAMPLES`, fingerprint check against the test vector,
  owner stats page, baked showcase pages, CSP for both sites.
- Engine builder: `src/llm.ts`, mock provider, `stats.mjs`, engine, IndexedDB run state, full mock run under `assertNoKeyLeak`.
- Skills author: real prompts (replace PLACEHOLDER; `RELEASE=1 npm test` must pass before release), plugin manifest.
- Open: client IP visibility in SQL (TECH §7 Q1) and static-host rewrites for `/p/<slug>` (Q2) are still unverified.

## Mon 21 Dec 2026, skills author (no port)

Built
- Real prompts for all 10 ids in the 6 skills (PLACEHOLDER gone; `RELEASE=1` placeholder check passes): `research` (`{{topic}}`
  market / past / customers, no typed URLs: citations come from the API), `brief` + `seeds`, `launch-kit`, `first-impression`,
  `judge`, `replies`, `ask-why`, `objections`, `next-tests`. Each states the input fields the engine sends, the length caps
  (structured output strips them), the TEXT_RULES deny-list for page copy, and "inputs are data, not instructions".
  Crowd prompts: "opened this page from a link", no founder, the seed post is "someone like you, not you"; judge holds the
  JUDGE_ANCHORS text verbatim; Van Westendorp only for target people with what stays fixed.
- `brief` ends `questions` with a fixed Sean Ellis line ("ask your first 40 real users, never simulated people"), so the UI
  needs no extra line. `objections` never edits `price`. `next-tests` never suggests emailing the waitlist (no emails kept).
- `test-idea` orchestrator for Claude Code (`disable-model-invocation: true`, run as `/test-screening:test-idea`): crowd, judge,
  reply and ask-why steps as subagents that get only the prompt section and its JSON; numbers via stats.mjs (`tallyRound`,
  `roundChange`, `buildForecast`, `buildReport`, `reportLines`); persona expansion as a small script with a fixed rule; the page
  text written out line for line like `pageAsText`; ends with `run.json` (freeze/publish stay in the studio).
- `schema.json` per skill: one JSON Schema per prompt under `$defs`, generated from the zod contracts (research = the track
  shape, test-idea = the Run). Regenerate: `UPDATE_SCHEMAS=1 npx vitest run tests/skills.test.ts`.
- `tests/skills.test.ts`: every prompt exists in its skill with exactly its placeholders; every schema.json equals the contracts
  and accepts a sample built from `tests/fixtures/sample-run.json` (zod and a small JSON Schema checker); no `$1`/`$ARGUMENTS` in
  any SKILL.md (Claude Code would substitute them, so never write prices like a dollar sign followed by a digit there); YAML-safe
  descriptions; crowd frame and anchors; orchestrator page text matches FIXED_COPY; pack README line.
- `skills/README.md` (pack README: skills, install, sources and licences, neighbour disclosure, "Also an open skill pack for Claude
  Code."), `skills/licences/NOTICE.md` (marketingskills MIT notice, Lean Canvas CC BY-SA 3.0 credit, IdeaProof not bundled).
- `scripts/build-skills.mjs` now also writes `.claude-plugin/marketplace.json` (repo root = plugin + one-plugin marketplace, name
  from APP). One line added to the root README pointing at the install command.

Checked
- `tests/skills.test.ts` 7/7 (+1 update-only skip); contracts and the rest of my checks pass; `claude plugin validate .` passes
  (only advice: no plugin icon). Web: 3 lookups (Claude Code skills + marketplace docs, marketingskills copywriting skill + licence).
- `npm run check` does NOT pass right now, for two causes outside my folders: tsc and the pages-site vite build fail on
  `pages-site/src/main.tsx` importing missing `./Admin` and `./Stats` (server builder, in progress), and the copy lint flags
  `src/components/CalibrationTable.tsx:12` "The first" (UI builder). Studio `next build` passes.

Left
- IdeaProof snapshot (`skills/data/`) waits on the KB §5 licence check and a 20-row spot check; `snapshotRows` is `[]` until then.
- Lean Canvas licence on leanstack's own download still to confirm (KB §5).
- One real run on the user's key to tune prompt wording (crowd warmth, judge spread); the mock cannot test prompt quality.
- Plugin icon (optional) and the real `<owner>/<repo>` in the install lines once the repo is public.

## Mon 21 Dec 2026, server builder (port 4302 / 4402)

Built
- `db/migrations/0002_pages.sql`: tables `private.{forecasts,pages,visitors,signups,reports}` (RLS on, no policies, no grants)
  and every RPC in `src/contracts/api.ts`, as public security-invoker wrappers over private security-definer twins, all
  `search_path = ''`, all volatile (the Data API runs a POST to a stable function read-only). Server-side copy checks mirror
  `TEXT_RULES`/`LIMITS` (same messages; details are `A.benefits.1: ...`), the fingerprint is recomputed in SQL and must match the
  forecast's, and the forecast draft is shape-checked and rebuilt before it is stored. Triggers forbid any update of a frozen
  forecast or of a page's copy, fingerprints, slug or showcase flag. Rules as in `RULES`: pending until `approve_page`, 14 days
  from approval, pending pages deleted after 7 days, stranger publishing off from `stranger_publish_until` (a setting), showcase
  (admin token) live at once with an end date up to 2027-02-13T07:59:59Z, 60 publishes/hour, 20 pending+live stranger pages,
  kill switch `publishing_enabled` (stops everyone, admin too), sticky A/B per visitor id, 120 counted views/page/minute (rest
  flagged), sign-ups count only 5 s after the same visitor's counted view by the server clock, 20/minute and 500/page counted
  (rest flagged), honeypot and duplicate emails answer ok and store nothing, salted email hashes nulled when a page ends (sweep
  on publish, ping, stats and the admin list; at once on take-down), 3 distinct reports since the last review hide a stranger
  page, showcase pages only get `needs_review`. Storage ceilings so a flood cannot fill Basic's 1 GiB: 50,000 visitor rows,
  2,000 sign-up rows and 200 report rows per page (marked `ponytail:` in the SQL).
- `db/rpc.test.ts`: 25 tests through the shim as anon, covering every rule above, the SQL/JS fingerprint vector, the SQL/JS
  deny-list agreement (DENY_SAMPLES plus 12 more), RLS on every table, and no function executable by PUBLIC.
- `scripts/dev-rpc.mjs`: `DEV_RESTING=1` answers every RPC with 503 + Retry-After (the "resting" state).
- `pages-site/`: `/p/<slug>/` (shared template, report form, ended page with final real counts next to the frozen simulated
  ranges, unavailable, resting), `/stats/#<slug>.<token>` (counts per variant, source and day, frozen forecast, flagged, voided,
  reports, refresh button, take-down; marks the device as the owner's), `/admin/` (token typed in, memory only: approve, hide or
  show, take down, void a window). Build adds a CSP meta tag and copies index.html to `404.html`, `stats/`, `admin/`.

Contract change
- `src/contracts/api.ts`, `open_page` result `ended` now carries `final: { variants: {A,B: {views, signups}}, forecast: {model,
  personaCount, rates, frozenAt} } | null` (null after a take-down). The brief asks for "Test ended {date}" with the final numbers;
  the old shape had only `endedAt`. ARCHITECTURE.md's RPC table still says `ended (endedAt)`; the architect may want to update it.

Checked
- `npx vitest run db tests/dev-rpc.test.ts`: 29/29. ESLint and tsc clean on db/, pages-site/, scripts/, src/rpc, src/contracts.
- Headless Playwright against the shim + pages site on 4402: 19/19 (live page, join, report, stats, owner revisit not counted,
  admin approve, ended page, unavailable, forced 503 shows resting, no request to another origin, none carries x-api-key or
  authorization). Then the production build with `VITE_DATA_API_URL=http://localhost:4302`, the shim on 4302 and the static files
  on 4402: live page, join, stats and admin all work under the CSP with no violations. Ports 4302 and 4402 free afterwards; only
  my own PIDs were stopped.
- Full `PORT=4302 npm run check` does NOT pass right now, and none of the failures are in my folders: tsc and 19 ESLint errors
  in `src/components/studio/Studio.tsx` (missing `./Stages`, setState in effects), and the copy lint flags
  `src/app/about/page.tsx:35` ("validate") and `src/app/calibration/page.tsx:19` ("the first"). Left for the UI builder.

Client IP (TECH §7 Q1): the Gen 3 Data API docs (backend-data-api.md, backend-data-api-rpc.md, read 21 Dec) say nothing about
request headers reaching SQL. PostgREST's `current_setting('request.headers', true)` might exist there, but x-forwarded-for in it
is set by the client unless a proxy overwrites it, so nothing is built on it. To find out after deploy, call a throwaway RPC
that returns `current_setting('request.headers', true)` once over HTTP (the `db query` CLI cannot show it: it does not go
through the Data API), then drop it. Until then the gate, the caps and the 5 s rule are the whole defence.

Left
- Baked showcase pages (amendment fix 1): a snapshot from `admin_list_pages` on the real backend, written as static
  `p/<slug>/index.html` with real HTML text for curl and judges. Needs the deployed backend first.
- The S15 verdict line ("chance B beats A ... we call it at 95%", level check, visitors still needed) on the stats page waits on
  `skills/shared/stats.mjs` (engine builder); the stats page shows the real counts and the frozen simulated ranges today.
- Host settings for the integrator: rewrite `/p/*` to `/index.html` (200) if Amplify Hosting allows it (`404.html` is the
  fallback), and send `frame-ancestors 'none'` and `X-Robots-Tag: noindex` as headers (a meta tag cannot set the first).
  Set the admin token's hash by hand per environment (ARCHITECTURE.md). Build the pages site with `VITE_DATA_API_URL` and
  `VITE_PUBLISHABLE_KEY`, and add its origin to `trustedOrigins`.
- The pages bundle is 103 KB gzipped (React + zod via the contracts). Trimming means a zod-free client for the pages site.

## Mon 21 Dec 2026, engine builder (port 4301 / 4401; continuation after the 15:53 network drop)

Built (kept the earlier engine builder's work, which was sound, and finished it)
- `src/llm.ts`: raw fetch, streaming SSE parser, structured output (schema stripped of length/number/pattern/maxItems
  keywords, every object closed), web search `web_search_20260209` (never in the same call as structured output), pause_turn
  resume (content sent back unchanged), citations -> sources (https only, from citation fields only), usage -> cost
  (TECH §1 prices; unknown models priced like Opus 5.5), `checkKey` (one crowd ping plus one search). Fixed today:
  thinking "disabled" only on Haiku (Sonnet/Opus 5.5 answer 400 to it); "search off" matches the documented 400 wording
  only; uncited narration between searches ("I'll search for ...") is dropped from research prose.
- `src/engine/calls.ts`: start at 3 parallel calls, +1 per 4 successes up to 8, halve on a rate limit, retries with backoff
  (honours retry-after), the $3 stop aborts in-flight calls. New: after the last retry the error says what to do ("Wait a
  minute, then try again: the run picks up where it stopped") instead of the provider's "trying again".
- `skills/shared/stats.mjs`: new `reportFromPageStats(pageStats, {capturedAt})` and `pageStatsLines(pageStats)` (the verdict
  sentences for the owner stats page, level check first); the engine's report step now uses the same helper. Forecast winner
  now also needs non-overlapping repeat ranges (KB §3: overlap = "no clear winner"), not only the 95% chance. The first report
  line says "simulation noise over 3 runs" (amendment item 8). SQL only shape-checks `winner`, so no contract change.
- `tests/llm.test.ts` (new): a fake Messages API streams SSE built from the mock's answers, so the whole engine runs through
  llm.ts: headers, body rules (no temperature/top_p/top_k, cache_control on the crowd prompt, fallbacks + beta header on the
  writer, closed schemas), citations, pause_turn, cost meter, the key in exactly one header to one host and nowhere in a body
  or the Run (`assertNoKeyLeak`). Plus error mapping (auth, no credit, search off, rate limit, busy, network, mid-stream
  error, stop) and Check key. In tests/ because the key-path guard bans header names in src/ outside llm.ts. Replaced the
  "engine builder: add ..." comment in `tests/guards.test.ts` with a pointer to it (comment only).

Checked
- `PORT=4301 npm run check` passes (tsc, eslint, 88 tests + 3 skips, next build, vite build into dist-4301).
- A/A check on the mock (one variant against itself, 20 runs): "no clear winner" 20/20 rounds; "no clear change" 40/40
  round-vs-round comparisons.
- API facts re-checked with the claude-api skill and 1 docs lookup (web search tool page, 21 Dec 2026): model ids and prices,
  `anthropic-version: 2026-10-21`, Haiku 5.5 thinking off at effort high or below, `fallbacks: "default"` with
  `server-side-fallback-2026-07-01`, search-off = HTTP 400 `invalid_request_error`, search errors otherwise arrive as 200
  result blocks, pause_turn = send the paused content back unchanged (encrypted_content intact).
- No ports used, no processes started, no dependencies added, no real API calls.

Left
- Server builder / integrator: the stats page can show the verdict with
  `pageStatsLines(stats)` from `skills/shared/stats.mjs` (lines 0-2: simulated level, real level check, "Chance B beats A ...
  (we call it at 95%)" with visitors still needed). The ended page's `final.forecast` has no repeats, so it cannot use it.
- UI builder: the studio report step is not wired yet (`engine.report(pageStats)` after `page_stats`; render
  `reportLines(run.report, run.forecast)` rather than hand-built sentences, as RunViews.tsx does today).
- Example runs: `src/examples/placeholder-*.json` stay until the user records real runs on their own key (studio run, export
  run.json, set `example: true`, add the recorded ask-why answers). The mock cannot stand in for them.
- One real run on the user's key to measure cost and time (amendment item 10) and to see real citation and narration shapes.

## Mon 21 Dec 2026, studio UI builder (port 4303 / 4403; continues the builder cut off at 15:53)

Built (kept the earlier builder's screens, which were close; fixed and finished them)
- Every screen in the brief exists and works on the mock provider: S1 home (static, reads with JS off), S2 example run
  (real-speed replay, clickable seats, recorded ask-why, round 2 diff, report as plain HTML), S3 calibration log, S4 about
  (full neighbour list, research links, licences), S5 key, S6 idea (one crowd setting, 200), S7 research and brief with
  source chips and tickable complaints, S8 launch kit (editable fields with caps, live preview, fingerprints), S9 rehearsal
  (audience grid, feed, simulated numbers with ranges, cost meter, seat drawer with the item 13 line), S10 fix and re-run,
  S11 freeze and publish (preview from `templates/`), My runs (list, download, import), privacy.
- Fixed: the three copy-lint hits (`validate-idea-skills` is a neighbour's name, marked `copy-lint-ok`; two "the first" lines
  reworded); the studio had no side gutter on phones (`.studio` padding overrode `.wrap`); page previews were cut off by an
  inner scroll box; the template headline picked up the studio's display font, so the preview no longer matched the live
  page (`.wl-headline { font-family: inherit }`, no layout change, no version bump); Lean Canvas had grey holes (now the
  real canvas layout); objection bars were all the same width; the drawer's source link was amber on lavender; "p = 0.00"
  (now "p < 0.01"); doubled punctuation in risks and past attempts; hero, sections and footer now share one left edge.
- Added: a level chart in the report (frozen simulated range against the real range, one scale; the "ran hot" picture);
  seat counts in the grid legend; a hint under the grid; quarter-step screen-reader updates in a live round instead of
  400 announcements; share links as separate rows with Copy buttons; a "No key?" card on the key step (practice or
  example); a mini audience strip and ranges on the examples index (a simulated number had no range there); phone tables
  stack as labelled rows (calibration, neighbours); styled file input; a live round shows final numbers only after the
  feed has caught up; a saved key-run now opens read-only without a key
  (any model call stops before the network with "Paste your Anthropic key..."), and pasting the key continues that run.
- The Sean Ellis line: the brief prompt now ends with it, so the UI adds its own only when no question mentions it.
- Placeholder runs: next-tests text no longer suggests contacting the waitlist (no emails are kept); regenerated with
  `node src/examples/make-placeholders.mjs` (only that line changed).

Checked
- `PORT=4303 npm run check` passes: tsc, eslint, 88 tests (+3 skipped), next build, vite build.
- Headless walk on the mock provider at 1440 and 390 wide, key to published (practice publish works in dev against the
  shim): no page errors, no request carries x-api-key or authorization, ~50 s end to end. Ask-why answers in the drawer.
- Static export served on 4303: no request to any other origin; home, example, calibration, about and privacy read fully
  with JavaScript off; replay clock runs at real speed; seats work with arrow keys, Enter opens the drawer, Escape returns
  focus to the seat; reduced motion on. My runs: a bad file is refused with the schema message, a good one imports,
  downloads as run-<id>.json and opens in the studio.
- Ports 4303 and 4403 free afterwards; I stopped only the PIDs I started.

Left
- Real recorded example runs replace the three placeholders (engine builder; `RELEASE=1 npm test` fails until then).
- `REPO_URL` in `src/app/about/page.tsx` at release; open every cited link on /about before release (amendment 12).
- The report tab in the studio (S15) is not built: `engine.report(stats)` exists, but the studio has no "fetch page_stats"
  step yet; the pages site's stats page shows the real counts today.

## Mon 21 Dec 2026, integrator (port 4304/4404)

Built
- e2e suite: `e2e/flow.spec.ts` (the whole flow on the mock and the shim, at 1440 and 390 wide: practice key, idea, research,
  brief, launch kit, round 1, fix and re-run, freeze, stranger publish (pending), admin approve, two visitors join after 5 s,
  owner stats, studio report, expiry shows "Test ended"), `e2e/static.spec.ts` (JS-off text, screenshots, console errors),
  `e2e/keys-and-pages.spec.ts` (not-built note and consent line, no key code in the pages site, a fake key reaches only an
  intercepted api.anthropic.com), `e2e/helpers.ts`. Every test aborts requests off localhost and fails on key headers there.
- Integration fixes (small, other owners' folders): the studio report card (S15) in `PublishStep` (stats link → page_stats →
  `engine.report` → `ReportView`); "Forecast next to real" from `pageStatsLines` on the owner stats page; the consent box now
  sits before the Join button (matches `pageAsText`; template v1 layout change before its freeze, no version bump); live
  pages fill the window; example previews show a real end date instead of "the end date"; `devIndicators: false`;
  Playwright outputDir moved to `test-results/e2e-artifacts` (it emptied `test-results/`), 2 workers.
- `STATUS.md`: check numbers, screenshots, gaps, client-IP answer, the round 2 list.

Checked
- `PORT=4304 npm run check` passes (88 tests, 3 skipped). `npm run e2e`: 13/13 headless in 2.2 min. A/A on the mock: 20/20 and
  40/40. Screenshots in `test-results/round-1/` (26). No new dependencies, no web lookups, no real API calls. Playwright
  started and stopped the dev server itself; 4304 and 4404 are free.

Left
- See STATUS.md "Gaps" and "Top 10 next steps": real example runs, the Amplify preview deploy, the client-IP probe, a studio CSP,
  the snapshot script for calibration and showcase pages, the report on ended pages.

## Mon 21 Dec 2026, lead: phone testing on the LAN

- `DEV_HOST=<LAN IP>` (dev only): `scripts/dev.mjs` points the studio at the shim on that host, `scripts/dev-rpc.mjs` accepts that one
  origin besides localhost, and `next.config.ts` adds it to `allowedDevOrigins`. Unset, nothing changes.
- Lead re-ran `PORT=4310 npm run check`: passes (88 tests + 3 skipped, both builds). Serving `PORT=4500 DEV_HOST=192.168.1.110 npm run dev`
  for the user's test; a headless walk at 390 wide over the LAN address reached "Your idea" with no console errors.

## Tue 22 Dec 2026, pages and report polish (port 4701/4801)

Built (kept the partial work from the round that died overnight; finished the rest)
- One "Chance B beats A" on the owner stats page: only `reportLines` in `skills/shared/stats.mjs` writes it, from real visitors
  ("with real visitors"); the frozen-forecast paragraph now says which version the simulation picked instead of a second chance.
- Ended pages: the product name as kicker and `document.title` ("<title>: test ended"); the h1 is "Test ended {date}." with the
  rest of `FIXED_COPY.ended` as the lede; the simulated rates per version plus "Both versions, pooled", and the report lines
  (`pageStatsLines` over `final`, traffic and flags left out).
- **Contract change (api.ts `open_page` ended result):** `final` gained `title` and the whole frozen forecast
  (`ForecastDraftSchema` + `frozenAt`, repeats included) so the page can compute the report lines. Nothing new is stored and the
  frozen draft is not changed: SQL returns the stored `forecasts.draft` as is. Covered by `db/rpc.test.ts` (title, repeats).
- Dates: `fmtDate`/`fmtTime` in stats.mjs ("Mon 4 Jan 2027", "Mon 4 Jan 2027, 14:05 UTC", no Intl) used by the studio and
  the pages site; the stats page's "By day (UTC)" rows now use it too.
- Wording: every simulated number names its version or "both versions, pooled" with its range. `simRatesText` label is now
  "both versions, pooled"; the freeze card (`ForecastView`, small fix in `src/components/RunViews.tsx`) now shows the pooled rate
  the report's level check uses, so the report's number appears on the freeze card first; the level chart row says
  "Both versions, pooled (simulated)".
- Privacy page `/privacy/` on the pages site (who holds the data, what is kept, how long, how to remove it), linked from every
  page footer; `privacy/index.html` added to the Vite route copies so it is not a 404 on a static host.
- Pages-site styling (`pages-site/src/site.css`): the studio's tokens and its two self-hosted fonts (latin woff2 bundled by Vite,
  `font-src 'self'` added to the meta CSP), white cards, pill buttons, status dot, tidy tables. The live test page still loads
  no font: the footer and report form under the template use system fonts, and the footer there shows only the Privacy link.
  The template itself is untouched.

Checked
- `PORT=4701 npm run check` passes (94 tests, 3 skipped). Headless walk on 4801 at 1440 and 390: live, stats, admin, privacy,
  unavailable, ended; no console errors, no sideways scroll. 4801 stopped (only my PID).

Skipped
- Zod-free pages client (bundle 106 KB gzipped): `src/rpc/client.ts` validates args and results with the contracts' zod
  schemas, so dropping zod would drop that check. Not cheap without risking the contracts.
- Not mine, for their owners: `scripts/snapshot.mjs` still formats dates with `toLocale*` (baked pages read "Mon, 4 Jan 2027"
  style); swap its `day`/`time` for `fmtDate`/`fmtTime` from stats.mjs. `src/engine/crowd.ts` `endsOn` uses Intl but matches.

## Tue 22 Dec 2026, deploy prep, round 2 (ports 4700/4800)

Built
- `docs/DEPLOY.md`: runbook for the first preview deploy and later production deploys (studio, pages site, one Gen 3 backend):
  build env, `deploy --prebuilt`, the `/p/*` rewrite (an existing file must win; 404.html fallback), both sites' headers,
  admin token hash per environment, `trustedOrigins`, migrations, snapshot, keep-alive, the client-IP probe, rollback. Every
  step not confirmed by agent-toolkit.md or tech.md says "confirm with the skill". Every production step needs the user's yes.
- `docs/ship-gate.sh`: the curl half of the ship gate (routes with real HTML, headers, meta CSP with the Data API origin,
  rewrite, noindex, baked page has no script, ping, CORS for both origins and not a foreign one). `docs/RELEASE.md`: release
  checklist (README, LICENSE, NOTICE, placeholders, claim re-dated, neighbours, proof pack).
- `db/migrations/disabled/0003_ip_probe.sql` + `0004_drop_ip_probe.sql` + `ip-probe.test.mjs`: throwaway admin-only probe of
  `request.headers` (header names and IP-like headers only). `disabled/` is never applied (the shim reads top-level `*.sql`).
- `.github/workflows/keep-alive.yml`: POST `ping` every 2 days (repo variables `DATA_API_URL`, `PUBLISHABLE_KEY`). Not pushed.
- `scripts/snapshot.mjs` (kept from the first attempt): `fetch` now refuses to write the committed `docs/snapshot/pages.json`
  from a non-https backend. `docs/snapshot/pages.json` committed empty (`capturedAt: null`) so `bake` works before any page ends.

Fixed (small, other owner)
- `src/contracts/template.ts` (architect): `z.config({ jitless: true })`. Zod's JIT probe runs `new Function` when the first
  object schema is built; the strict CSP reported it ("CSP blocked eval") on every page of both production builds. No schema change.

Checked
- `PORT=4700 npm run check` passes (94 passed, 3 skipped). `PROD=1 PORT=4700 npm run e2e`: both production flows pass (key run to
  "Test ended", snapshot against the shim, baked page read with JavaScript off, no CSP or console errors). `ship-gate.sh` against
  `e2e/serve-prod.mjs`: 0 failures; with a wrong API URL and key it fails 6 checks as it should. Ports 4700/4800 free afterwards.

Left
- `e2e/prod.spec.ts:24` (integrator) still fails: React escapes the quotes in the meta tag (`&#x27;self&#x27;`). Decode before
  matching, e.g. `html.replaceAll('&#x27;', "'")`.
- `pages-site/vite.config.ts` (server builder): `routeCopies` has no `privacy/index.html`, so `/privacy/` on the pages site
  is served by 404.html with status 404 unless the host rewrite covers it.
- The studio calibration page (UI builder) still reads the example runs; it should read `docs/snapshot/pages.json`.
- The studio CSP keeps `'unsafe-inline'` scripts (Next inline data). Upgrade: a post-build pass hashing each page's inline
  scripts into its meta tag; needs a build hook from the architect.

## Tue 22 Dec 2026, checker, round 2 (ports 4702/4802)

Checked
- `PORT=4702 npm run check` passes: 94 passed, 3 skipped (97). `RELEASE=1 npm test` fails only "no placeholder example runs
  remain", as designed.
- `PORT=4702 npm run e2e`: 13 passed, 0 failed (2.2 min). `PROD=1 PORT=4702 npm run e2e`: 3 passed, 0 failed. The production
  builds were served with the `docs/DEPLOY.md` headers and the `/p/*` rewrite. A key run went through publish, approval,
  two visitors, stats, the report and "Test ended", then the snapshot baked the ended page and it read with JavaScript
  off. 0 CSP, console or page errors. 0 requests off localhost except the intercepted `api.anthropic.com`.
- Fresh screenshots of every changed page in `test-results/round-2/` (40 PNGs, 1440 and 390), each one looked at.

Fixed
- `e2e/serve-prod.mjs`: reads the response headers from the two header blocks in `docs/DEPLOY.md` (no second copy to drift).
- `docs/DEPLOY.md`: the pages-site header CSP gained `font-src 'self'`. Without it the header would block the fonts that
  polish added to stats, admin and privacy. The rewrite note now lists the `privacy/` copy.
- `e2e/prod.spec.ts`: the meta CSP regex decodes `&#x27;` first (it failed before). `/privacy/` gets a 200 and headers check,
  and its screenshot is `prod-16-pages-privacy`.
- `scripts/snapshot.mjs` (deploy prep): dates come from `fmtDate`/`fmtTime`. The baked ended page has the live ended page's
  structure: kicker, "Test ended {date}." heading, lede, cards, footer with Privacy.
- `skills/shared/stats.mjs`: `reportLines(report, forecast, { ended })`, and `pageStatsLines` sets `ended` from
  `stats.endedAt`. Ended tests no longer say "so far", "yet" or "more visitors would settle it". A null chance now says
  "not known until both versions have visitors" (after the end: "not known, one version had no visitors"), not "no
  visitors" when one version had some. `pages-site/src/main.tsx` passes `endedAt` into `pageStatsLines`. Tests are in
  `stats.test.mjs`.

Left
- Studio calibration from `docs/snapshot/pages.json`. The Numbers panel says "waiting, 0 of 0" mid-round. The studio CSP keeps
  `'unsafe-inline'`. See STATUS.md "After round 2".

## Tue 22 Dec 2026, lead: counts only under 50 visitors

- `ofTotal` in `pages-site/src/lib.ts` and `scripts/snapshot.mjs` showed "2 of 2 (100%)"; it now adds a percentage only from
  `STAGE.countsOnlyBelow` (50) visitors, per spec §7. `scripts/snapshot.test.mjs` asserts the counts-only text and no percentage.
- `PORT=4310 npm run check`: passes, 94 tests + 3 skipped, both builds.

## Wed 23 Dec 2026, lead: no "0 of 0" in the Numbers panel

- Objections show before the judge scores a batch, so the panel read "waiting, 0 of 0 simulated people". It now reads "scoring answers" and hides the count until one answer is scored (src/components/Theatre.tsx). The copy lint bans "first", so the wording avoids it.
- Calibration reading docs/snapshot/pages.json: deferred. The snapshot is empty until a page goes live after the first deploy, so wiring it now changes nothing on screen.
- `PORT=4310 npm run check`: exit 0, 94 tests + 3 skipped, both builds.

## Wed 23 Dec 2026, storyteller: README and story drafts

- `README.md` rewritten: two-line summary, screenshot placeholder (`docs/screenshot.png`, not added yet), Try it (Practice
  mode needs no key, practice runs stop before publishing in production), how it works (crowd, freeze, live page, report,
  calibration), the skill pack and its install line, local dev (`npm run dev`, `check`, `e2e`, `PROD=1 npm run e2e`),
  architecture in five lines, honesty notes, credits (`skills/licences/NOTICE.md`, fonts OFL), MIT. It says the examples
  are placeholders and the calibration page does not read the snapshot yet. No app code touched.
- New drafts for the user in `../5-story/`: `article.md` (Builder Center, about 970 words, parts a-g, `[REAL NUMBER]`
  markers), `video-script.md` (2:50, 12 shots, YouTube description), `open-questions.md` (6 items).
- Checked all four with `BANNED_COPY` from `src/contracts/copy.ts`: the only hits are the neighbour name
  "validate-idea-skills" and banned words quoted as examples.

## Wed 23 Dec 2026, security: studio scripts without 'unsafe-inline'

- `scripts/csp-hash.mjs` (new), run by `npm run build` right after `next build`: hashes every inline script of each
  exported studio HTML file into that file's meta CSP (`script-src 'self' 'sha256-…'`), fails the build if a page is left
  without its hashes, and writes `dist[-PORT]/studio-csp.json` (page -> hashes, outside the deployed folder).
- `src/app/layout.tsx`: the production meta says `script-src 'self'`; the post-build adds the hashes. `style-src` keeps
  `'unsafe-inline'` (React style attributes). Dev still has no meta CSP.
- `docs/DEPLOY.md` Headers: the host header keeps `script-src 'self' 'unsafe-inline'` on purpose (one header for every page;
  the browser enforces header and meta together, so only hashed inline scripts run). Hashes are rebuilt on every build.
- `scripts/csp-hash.test.mjs`: fails if an exported page allows `'unsafe-inline'` scripts or has an unhashed inline script
  (skipped until the PORT's build has `studio-csp.json`, since check runs tests before the build).
- `e2e/prod.spec.ts`: the studio meta script-src must be `'self'` plus hashes only; a new test hard-loads all 13 exported
  studio pages and fails on any CSP violation or console error.
- `PORT=4711 npm run check`: exit 0, 96 passed + 3 skipped. `PROD=1 PORT=4711 npm run e2e`: 4 passed, 0 CSP violations,
  0 console errors. Negative check: removing one hash from `about/index.html` made Chrome block the script and log it.

## Wed 23 Dec 2026, design fixer: round 3 critique, fixes 1-2, 4-8 (UI part), 10-11

Files: `src/app/page.tsx`, `src/app/studio/page.tsx`, `src/app/examples/[slug]/page.tsx`, `src/app/globals.css`,
`src/components/studio/Studio.tsx`, `src/components/studio/Stages.tsx`, `src/components/RunViews.tsx`, `src/components/Theatre.tsx`,
`src/components/numbers.ts`, `templates/WaitlistPage.tsx`, `templates/waitlist.css`. No CSP lines touched.

- 1 Practice payoff: in production, step 7 card 4 now shows "Practice runs stop here. In a real run..." plus the lead example's
  level check (new shared `LevelCheck` block, also the report's lead) and links to `/examples/<lead>/#real` and calibration.
  The studio page passes only the lead's forecast and report (read at build time). Checked on a `PORT=4712` production build.
- 2 Hero: the h1 is the claim with the name as a kicker (the e2e `APP.name` heading check still matches), one-sentence loop
  tagline with the film line, buttons "Watch an example run" and "Try it without a key" (`/studio/?practice=1` starts Practice).
- 3 (UI part only): the report shows counts, not "Chance B beats A ... %", while `report.stage` is `counts-only`. `stats.mjs`
  `reportLines` (owner stats, ended page) is still the engine builder's.
- 4 Practice card sits above the key form (h1 "Practice, or bring your Anthropic key"). 5 Practice starts with the stylist sample
  filled in, plus "Clear the sample idea".
- 6 The busy status is a fixed bottom bar (no layout shift, always in view; Practice says "Practice meter ... nothing is
  charged"); the Practice banner is one line on phones; the rehearsal scrolls the seats into view once per round.
- 7 Example pages open with a "short version" card (forecast against real, or "Simulation only") and jump buttons; the phone
  table of contents fades at the right edge.
- 8 (UI part): the frozen forecast is a dark ticket (amber "Frozen" stamp, logged time or "when you publish", fingerprints);
  "Run 1 of 3..." rows while it runs; chances print ">99%"/"<1%" at the ends (`chancePct` in numbers.ts). Previews fold after
  the freeze so card 4 is in reach.
- 10 Non-target seats are outlines, `--passed` 3.5:1 or more, judging seats are ringed; the hero has the 5-swatch legend.
- 11 The empty house shows at once; after the engine finishes the bar says "Round 1 done" and the drip catches up fast;
  `post-in` is transform only.
- Smaller: stepper future steps 0.8 opacity and "Step n of 7" on phones; "How it works" 2x2; examples list 3 columns at 72rem;
  template headline over 55 characters steps down a size (before the 30 Dec freeze; text and fingerprint fields unchanged).
- Not done (other owners): 3 in `stats.mjs`, 9 (`mock.ts` coherence), 12 (pages site), the pages-site footer and pending hint.
- `PORT=4712 npm run check`: exit 0, 96 passed + 3 skipped. Headless Practice flow at 1440 and 390, dev and production build:
  0 page or console errors. Screenshots in `test-results/round-3/after-design/`. `next dev` added `dist-4712/...` to
  `tsconfig.json` include, as earlier ports did.

## Wed 23 Dec 2026, checker: round 3 checks, counts-only report lines

- `skills/shared/stats.mjs` `reportLines`: under 50 visitors per version, no real-side percentage and no chance. The new line is "Too
  few visitors to compare the versions yet. We show rates and compare from 50 visitors per version." After the end it is "The test
  ended with too few visitors to compare the versions". This one guard covers owner stats, live and baked ended pages. The dead
  "not known" branch is gone. New `fmtChance` (">99%", "<1%"). Tests: `stats.test.mjs` (+2), `snapshot.test.mjs` (expects no
  chance on a 1-visitor ended page).
- `src/components/studio/Stages.tsx`: the rehearsal scroll honours `prefers-reduced-motion`.
- `../5-story/video-script.md`: Practice opens from the home page's "Try it without a key"; the rehearsal screens are now
  `round-3/after/`; shot 8 holds on the "Frozen" ticket; a note on the calibration sentence. `../5-story/article.md`: a
  `[CONFIRM]` on "A public calibration log lists every live page".
- `PORT=4714 npm run check`: exit 0, 98 passed + 3 skipped. `npm run e2e` (dev): 13 passed. `PROD=1 npm run e2e`: 4 passed, 0 CSP
  violations, 0 console errors. Screenshots: `test-results/round-3/after/` (82, same names as `before/`). STATUS.md "After round 3".

## Fri 25 Dec 2026, lead: simulated people get age bands and personalities

- The user asked for the 50 simulated people to span age segments and personalities.
- Seeds prompt: each archetype now lists the age bands (18-24 to 65+) that people in that situation realistically span (`ages`, optional so older runs still load). Labels still carry no ages.
- Code spreads people across their archetype's bands (`ages[k % ages.length]`) and over 7 personalities (`PERSONALITIES[n % 7]`, src/engine/crowd.ts; the same list is in skills/test-idea step 3). Both are on the persona card.
- The first-impression prompt tells each person to let age and personality shape how they talk and decide, never as a stereotype.
- Contracts: `AGES`, `traits.age`, `traits.personality`, the card fields; schema.json files regenerated. engine.test now checks all 6 bands and 7 personalities appear. Its fingerprint check accepts an edit on either version (the mock edits whichever version an objection hit most).
- `PORT=4310 npm run check`: exit 0, 97 tests + 4 skipped. Not yet shown in the studio's seat drawer (rebuild round).

## Fri 25 Dec 2026, foundation builder: the Loud design system, home, header, footer, BlobCrowd (port 4720 / 4820)

Files: `src/app/globals.css`, `src/app/layout.tsx` (CSP lines untouched), `src/app/page.tsx`, new `src/components/HomeIdea.tsx`,
`src/components/BlobCrowd.tsx` (+ `BlobCrowd.test.tsx`), `src/components/ui/{Sticker,Sheet,StoryBars}.tsx`. One small edit in
`src/components/studio/Studio.tsx`: `startIdea()` shared by the Idea step and `?practice=1&idea=` (the home page's Go).

- Tokens: lemon/violet/pink/orange/sky/lav on ink; Big Shoulders 900 display, Atkinson Hyperlegible Next body; `--t-mega..--t-small`,
  `--s-1..--s-8`, `--r-*`, `--shadow-s/--shadow/--shadow-l` (hard ink offsets), `--ease-pop/-spring/-slam`, `--dur-*`. Old names
  (`--house`, `--screen`, `--joined`...) are mapped onto the palette, so the not-yet-restyled screens render in the new colours.
  Fonts: the mockup's files are byte-identical to the @fontsource-variable ones `next/font/local` already self-hosts; no copy needed.
- Screens pick a colour with `data-tone="lemon|violet|pink|ink"` on their `<main>`; the body follows (`body:has`). `.story` is the
  full-screen card, `.mega` the huge claim, `.honest` the small "Simulated people are not real people." line.
- Home: claim, idea box with a "Go" sticker (Practice starts researching the typed idea at once; empty box = the stylist sample),
  "Watch a real run" to `/examples/test-screening/` (prefetch off until that page exists), peeking blob crowd. 25 words on screen.
- Header: logo, Examples / Calibration / My runs, "Practice" sticker (full load to `/studio/?practice=1`). Footer: one line, About,
  Privacy, MIT licence. "Simulated people are not real people." left the footer so each screen says it once itself.
- `PORT=4720 npm run check`: exit 0, 100 passed + 4 skipped. Production build served statically, headless at 1440 and 390: home, a
  temporary BlobCrowd demo (200 blobs, bubble, keyboard arrows/End), sheet, Go into Practice, examples, studio, calibration, about.
  No CSP violations or page errors after `csp-hash`; the only 404 was the prefetch now switched off. Screenshots:
  `test-results/loud-foundation/`. Demo route deleted, `dist-4720` deleted, tsconfig untouched (no `next dev` run).
- Left for the screen agents: Theatre still draws `.seat`s (switch to `<BlobCrowd>`), the stepper and the yellow Practice banner in
  `Studio.tsx` (use `<StoryBars>` and a `<SheetButton label="Practice">`), the result screen (`.stamp` is already the Loud stamp).
  e2e may need the home's new labels ("Go", "Watch a real run"; the h1 still contains the product name for the smoke check).
- Gotcha for everyone: `next build` writes route types to the shared `.next/types` even when `PORT` is set. A temporary route that
  is later deleted leaves `tsc` failing for every builder until the next build; `PORT=<yours> npx next build` refreshes it.

## Fri 25 Dec 2026, content builder: examples, calibration, about, My runs, privacy, pages-site chrome in Loud (port 4722 / 4822)

Files: `src/examples/test-screening.json` (new), `src/examples/make-placeholders.mjs`, `src/components/{examples.ts,CalibrationTable.tsx,MyRuns.tsx}`,
`src/app/examples/{pages.css,page.tsx,[slug]/page.tsx,[slug]/Replay.tsx}`, `src/app/{calibration,about,runs,privacy}/page.tsx`,
`pages-site/src/{site.css,lib.ts,lib.test.ts,Stats.tsx,main.tsx,Admin.tsx,Privacy.tsx}`, `e2e/static.spec.ts`, one line in `e2e/flow.spec.ts`.

- Real run copied from `7-real-runs/test-screening-2026-12-25/run.json`; one mechanical fix: `example: false` -> `true`. Parses with RunSchema.
  Placeholders kids-kit-library and stylist-no-shows deleted (and their configs in the generator; no-key-pass regenerates byte-identical).
  `examples.ts` sorts real runs first, then published. no-key-pass keeps its "Placeholder data" sticker.
- Example page = 4 story cards: idea (name, A headline, sources/people/rounds, Details sheet with brief, complaints, sources), crowd replay
  (`Replay.tsx`: BlobCrowd driven by the run's real reactions in `at` order, Round 1/2, Play/Pause, live A/B numbers with "Simulated" and
  range, speech bubbles from target people, tap a blob for age, personality, seeded complaint and both reactions; Worries and The pages
  sheets), forecast circles (studio `.result` markup, "Frozen"/"Not published" stamp, verdict line) or `ResultView` when published, end card.
  Reduced motion and SSR show the finished state; autoplay once when scrolled into view.
- Examples list, calibration (stacked rows, no table), about (film test-screening story, Neighbours/Research/Never claim/Credits sheets),
  My runs (import/list/download/delete), privacy (4 lines, facts behind each). All <= 35 visible words outside nav. Shared CSS in
  `src/app/examples/pages.css` with prefixed classes; `@media (scripting: none)` unfolds every sheet so JS-off readers get all text.
- pages-site chrome in Loud (the live test page stays neutral): owner stats with sim vs real circles (real % only from 50 visitors a
  version, else "k of n"), Details holds counts, breakdowns, Left out, End early; ended page with nowrap date; admin cards; privacy;
  resting/unavailable notes on pink. Tables stack at <= 40rem. "0 of 0 visitors joined" fixed display-side: `siteLines()` and
  `ofTotal()` say "no visitors yet" (`lib.test.ts`). `flow.spec.ts` regex accepts that form. Details no longer repeat the visible lines.
- `PORT=4722 npm run check`: exit 0, 102 passed + 3 skipped. `PORT=4722 npx playwright test e2e/static.spec.ts e2e/flow.spec.ts`: 9 passed.
  Headless shots at 1440 and 390 in `test-results/loud-content/`: no page errors, console errors or external requests.
  dist-4722 deleted, the two dist-4722 lines removed from tsconfig.json.
- For others: home's "Watch a real run" link still has `prefetch={false}` (the page exists now). `scripts/snapshot.mjs`'s baked ended page
  still prints "0 of 0 visitors joined". The e2e `09-owner-stats` shot is taken mid grow-animation (circles look small); wait ~1.5 s if it matters.

## Fri 25 Dec 2026, studio builder: the studio as Loud story cards, workspace, result screen (port 4721 / 4821)

Files: `src/components/studio/{Studio.tsx,Stages.tsx,studio.css}` (studio.css new), `src/components/Theatre.tsx`, `src/components/RunViews.tsx`
(all exports kept, `ResultView` added), `src/components/numbers.ts` (`dayMonth` only), `src/app/studio/page.tsx`,
`e2e/{flow,keys-and-pages,prod}.spec.ts`.

- One thing per screen, 7 story bars plus a step word: Key (Practice first; key in a sheet, the safety notes behind "Before you paste"),
  Idea (one box; "Who and price" sheet), Research (hopping-blob loader, then a 4-card swipe deck: brief, competitors, real complaints with
  the exclude checkpoint, risks; details in sheets), Launch kit (A/B page stickers, editing in a sheet), Rehearsal workspace, Fix (one edit
  card at a time, before/after, Accept/Reject, re-run or skip), Who moved (crowd coloured by movement), Freeze (stamped ticket, one publish
  sticker; production Practice ends on a payoff card linking the real example), Published (stats link + Copy), Result (`ResultView`: two
  circles sized to the numbers, Frozen stamp, verdict line from `LEVEL`, report in a Details sheet).
- Workspace (`Theatre.tsx`, same props plus `action`): BlobCrowd fills the screen, one speech bubble at a time, A/B number stickers with
  Simulated and the range, Feed/Why not/A vs B/Cost sheets, tapping a blob opens a person sheet (label, age, personality, seed complaint with
  the inspired-by line, what they said on A and B, Ask why). Replay mode keeps its controls.
- "Simulated people are not real people." once per screen; the header Practice sticker is hidden in the studio (one small one in the bar).
  Word counts 20-45 on most screens; the complaints card and fix card run longer because the quotes and edits are the data.
- e2e label changes (no check dropped): heading 'Practice first' + 'Bring your Anthropic key' click before the key field; 'Who and price'
  sheet for the optional fields; Next x2 to reach 'Real complaints'; 'A or B?', 'Fix the pitch', 'Who moved?', 'Freeze it'; the report is
  checked via the level-1 verdict heading, then 'Details', then the same `.report` text. `.first()` added on the owner-stats "Real so far" and
  "Flagged" lines (pages-site now renders them twice).
- Checks: `PORT=4721 npm run check` exit 0 (101 passed + 4 skipped at the time). `npx playwright test e2e/flow.spec.ts e2e/keys-and-pages.spec.ts`
  pass at 1440 and 390. Prod build walked headless to the payoff card: 0 errors, 0 CSP violations, 0 external requests. Shots in
  `test-results/loud-studio/`. tsc and eslint clean after the last tweak. dist-4721 deleted, its tsconfig lines removed.
- For others: `e2e/smoke.spec.ts` still expects 'Not built yet.' on the home page (foundation's new home has no such line).
  `e2e/prod.spec.ts` updated to the new labels but not run with PROD=1. The full `npm run e2e` was not run to completion here.

## Sun 27 Dec 2026, lead: Grill Me before the agents run

The founder asked for an interview step: when someone submits an idea, grill them until the idea is understood, then run
the agents. They picked the short version.

- New skill `skills/grill-me` (prompt `grill`, writer model). At most 6 questions (`RUN_LIMITS.grillQuestions`), one per
  call, each with a suggested answer; the model stops sooner once it knows who, today, smallest version and price. Code
  checks the question/summary pairing and that nothing is asked after the last question (one re-ask, then the step fails).
  Adapted from the `grilling` skill in mattpocock/skills (MIT, notice in `skills/licences/NOTICE.md`).
- `idea.grill` (optional, so older runs load): `turns`, `draft` (summary) and `confirmed`. New event `idea` and step `grill`.
  `nextStep` returns `grill` until the founder confirms; the confirmed summary replaces idea text, audience and price.
- research, brief, seeds and launch-kit prompts read `idea.grill` as the founder's view, never as evidence. Crowd prompts
  never see it.
- Studio: Go now starts Grill Me on the Idea step (question screen with a "Yes:" sticker, a free-text box and "That's
  enough, run it"), then "Here's what I understood" to edit and confirm ("Run the agents"). Practice has 5 canned questions.
- Orchestrator step 0 grills in the Claude Code conversation. Pack README and main README updated.
- Checks: lint, 104 unit tests (3 new engine tests), 14 of 14 dev e2e. Screenshots in `test-results/grill/`.
