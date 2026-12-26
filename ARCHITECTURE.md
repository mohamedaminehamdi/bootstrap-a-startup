# Architecture

Owner: architect. Written Mon 21 Dec 2026 from `../3-spec/design.md` (its amendment wins over everything below it).
Change a contract only through the architect or the lead, and note it in `BUILD_LOG.md`.

## Stack (exact versions in package.json)

| Part | What | Versions |
|---|---|---|
| Studio (the judged URL) | Next.js App Router, `output: 'export'`: static files only. No SSR, no route handlers, no `src/app/api` | next 16.5.1, react 19.3.1 |
| Pages site (own origin) | Vite build of `pages-site/`: one JS bundle, CSS inlined into `index.html` | vite 8.4.1 (no React plugin; Vite 8 compiles JSX itself) |
| Server logic | SQL functions in `db/migrations/*.sql`, called at `POST /rest/rpc/<fn>` (Gen 3 Data API), RLS on every table | Postgres 17 |
| Local backend | `scripts/dev-rpc.mjs`: PGlite + the same `/rest/rpc/<fn>` route, dev only | @electric-sql/pglite 0.4.6 (dev dependency) |
| AI | raw `fetch` in `src/llm.ts` to `api.anthropic.com`. No SDK (removed) | |
| Schemas | zod 4 everywhere; `z.toJSONSchema` for structured output | zod 4.6.7 |
| Checks | TypeScript, ESLint (eslint-config-next), Vitest, Playwright (headless) | typescript 6.0.3, eslint 9.39.5, vitest 5.1.2, @playwright/test 1.63.0 |

Node 22.18 or later (Node runs `.ts` config imports by type stripping). No new dependencies without a BUILD_LOG note.

## Folders and owners

| Path | Owner | Notes |
|---|---|---|
| `src/contracts/`, `src/config/app.ts`, `ARCHITECTURE.md`, configs, `tests/contracts.test.ts`, `tests/guards.test.ts` | architect | contracts below |
| `src/engine/`, `src/llm.ts`, `src/providers/` (mock), `skills/shared/` (`stats.mjs`, `fingerprint.mjs`, run state) | engine builder | `fingerprint.mjs` canonical form is a contract |
| `skills/<name>/`, `.claude-plugin/plugin.json` | skills author | placeholder SKILL.md files exist now; replace them |
| `db/`, `scripts/dev-rpc.mjs`, `src/rpc/`, `pages-site/`, `tests/dev-rpc.test.ts` | server builder | |
| `src/app/`, `src/components/`, `templates/`, `src/config/studio-env.ts` | UI builder | `templates/` = the ONE page template |
| `e2e/`, `test-results/` | integrator | |
| `src/examples/*.json` | engine builder records, UI builder renders | each must parse with `RunSchema` (tested) |

Generated, never edited: `src/generated/skills.json` (by `npm run skills`). Build output: `dist/studio`, `dist/pages`
(`dist-<PORT>/...` when `PORT` is set).

## Ports and scripts

Base ports: 4300 architect, 4301 engine, 4302 server and pages site, 4303 studio UI, 4304 integrator.
`PORT=<base> npm run dev` runs the studio on `<base>` and the RPC shim plus the pages site on `<base>+100` (one process,
HMR on the same port). Two ports per builder, both yours: 4300/4400, 4301/4401, 4302/4402, 4303/4403, 4304/4404.
The server builder can run just the backend: `node scripts/dev-rpc.mjs --port 4302`. Always set `PORT` when you build or
run dev, so your `.../studio` build folder is yours alone. Stop only the PIDs you started.

| Script | Does |
|---|---|
| `npm run dev` | skills compile, studio (Next dev) + shim + pages site (`scripts/dev.mjs`) |
| `npm run build` | skills, `next build` (static export) and `vite build` of the pages site |
| `npm test` | skills, Vitest over `{src,tests,skills,scripts,db,templates,pages-site}/**/*.test.*` |
| `npm run e2e` | Playwright, headless; starts `npm run dev` on `PORT` (default 4304) |
| `npm run lint` | skills, `tsc --noEmit` over every folder, ESLint |
| `npm run check` | lint + test + build |

Dev environment: `npm run dev` sets `NEXT_PUBLIC_DATA_API_URL`, `NEXT_PUBLIC_PUBLISHABLE_KEY` (`hpk_v1.local`) and
`NEXT_PUBLIC_PAGES_URL` for the studio (`src/config/studio-env.ts`). The pages site reads `VITE_DATA_API_URL` and
`VITE_PUBLISHABLE_KEY` (`pages-site/src/env.ts`); empty base URL = same origin (the shim).
Dev admin token: `dev-admin-token-not-secret-0000000000` (or `DEV_ADMIN_TOKEN`). `PGLITE_DIR=.data/<port>` keeps dev data.

## Contracts

### Run format: `src/contracts/run.ts`
One JSON document per run (`run.json`, exports, IndexedDB, example runs). `RunSchema` cross-checks ids. Shared sample:
`tests/fixtures/sample-run.json` (small, complete, valid): use it until the mock produces real runs.
- `idea {text, audience, price}`, `provider`, `models {writer, crowd}`, `example`
- `sources[]` (`S1..`, https only, from API citation fields) and `research {market, past, customers}` (cited prose)
- `brief`: summary, canvas (9 claims), competitors, past attempts, `complaints[]` (`C1..`, quote at most 25 words, force tag,
  source, `excluded` when the visitor unticks), price anchors, risks, questions for real people
- `variants {A, B}`: current `{copy, fingerprint}`; `launch`: angles, post, 3 ads
- `archetypes[]` (`A1..`, weighted, tied to complaints) and `personas[]` (`P1..`, label not name, `complaintId` = seed, traits)
- `rounds[]` (at most 2): the copy shown, Phase A `reactions[]` (one person, one variant, `at` ms for replay, impression,
  intent, fixed objection tag, Van Westendorp price for target people, judge `anchor` 1-5), `replies[]` (feed colour only),
  `skipped`, `tally` (code), `change` vs round 1 (code), `objections` (model groups + code counts, suggested edits)
- `askWhy[]` (recorded answers for examples)
- `forecast`: draft (fingerprints, 3 repeats, pooled rates with min-max range, `chanceBBeatsA`, winner, target) plus
  `frozen {id, frozenAt}` from the server; `published {slug, status, showcase, publishedAt, expiresAt}`; `report`
  (level check first, then "chance B beats A ... (we call it at 95%)" with visitors still needed; only `nextTests` is model text)
- `usage` (live cost meter). The owner token is never in a Run.
Judge anchors (`JUDGE_ANCHORS`): 5 joins, 4 interested, 3 asked, 1-2 scrolled past; non-target seats are grey.

### Event stream: `src/contracts/events.ts`
The engine emits `RunEvent`s (model results and visitor actions); the UI folds them with the pure `applyEvent(run, e)`.
Events: `run.loaded`, `step`, `research.delta`, `research.done`, `brief`, `complaints.excluded`, `launch`, `variants.edited`,
`crowd`, `round.started`, `reactions` (per batch; the UI drips them into the feed), `judged`, `replies`, `round.done`,
`objections`, `ask-why`, `forecast.draft`, `forecast.frozen`, `published`, `report`, `usage`, `error`.
The engine saves the Run to IndexedDB after every step and resumes from it.

### Provider: `src/contracts/provider.ts`
`Provider.complete(LlmRequest) -> LlmResult`. `src/llm.ts` holds the Anthropic provider (raw fetch, headers `x-api-key`,
`anthropic-version`, `anthropic-dangerous-direct-browser-access: true`; no temperature/top_p/top_k; structured output and web
search never in one call; strip min/max length keywords from JSON Schema) and is the only file allowed to say
`api.anthropic.com` or `x-api-key` (tested). `src/providers/mock.ts`: deterministic per seed, answers by `prompt` id.
`ProviderError.kind` covers auth, rate-limit, spend-cap, search-off, refusal, overloaded, network, bad-output, aborted ($3 stop).

### Skills and prompts: `src/contracts/skills.ts`
Skills (folder = frontmatter `name`): `test-idea` (orchestrator, Claude Code only), `research`, `brief-and-seeds`,
`launch-kit`, `first-impression-and-judge`, `objections`, `compare-and-next-tests`.
A prompt is a section of a SKILL.md from `## Prompt: <id>` to the next `## ` line. Prompts: `research` (`{{topic}}`),
`brief`, `seeds` (brief-and-seeds); `launch-kit`; `first-impression`, `judge`, `replies`, `ask-why`
(first-impression-and-judge); `objections`; `next-tests` (compare-and-next-tests).
`PROMPT_IO` gives each prompt's zod input and output. Code assigns every id (S, C, A, P) and fills every count.
`npm run skills` compiles SKILL.md files into `src/generated/skills.json`; code calls `renderPrompt(id, vars)`. Tests fail if
a prompt is missing, sits in the wrong skill, or prompt text appears in code. Crowd prompts get `pageAsText()` (the whole
page, with the not-built note and consent line) and `PersonaCard`s, never the founder's hopes.

### SQL RPCs: `src/contracts/api.ts`
Body keys are SQL argument names (`p_snake`); each function returns one jsonb value with camelCase keys. Public wrapper
(`security invoker`) calls a `private` `security definer` twin; both `set search_path = ''`; `anon` gets execute and no
table grants; Postgres's default execute-to-PUBLIC is revoked (0001). Errors: `raise ... errcode 'P0001', message =
'<RpcErrorCode>', detail = '<plain words>'`. Client: `createRpc({baseUrl, publishableKey})` in `src/rpc/client.ts`
(header `apikey` only; maps network failure to `unreachable` and 503 to `resting`).

| RPC | Args | Result |
|---|---|---|
| `publish_page` | title, copy A/B, template version, forecast draft; admin token, slug, ends_at (admin only) | slug, `pending`/`live`, ownerToken (once), forecast id + frozenAt, publishedAt, expiresAt |
| `approve_page` | admin token, slug | live, expiresAt (= now + 14 days) |
| `open_page` | slug, visitor id, source, owner flag | `live` (variant, copy, fingerprint, version, expiresAt) / `ended` (endedAt) / `unavailable` |
| `join_waitlist` | slug, visitor id, email, consent true, honeypot | `{ok: true}` always for well-formed input |
| `page_stats` | slug, owner or admin token | aggregates per variant, source, day; flagged, voided, reports; frozen forecast |
| `take_down_page` | slug, owner or admin token | taken-down, endedAt (hashes deleted) |
| `report_page` | slug, visitor id, reason, details | ok |
| `admin_void_window` | admin token, slug, from, to | voided counts |
| `admin_hide_page` | admin token, slug, hidden | status |
| `admin_list_pages` | admin token | every page with copy and stats (approval queue, report review, calibration snapshot) |
| `ping` | none | ok, now; sweeps ended pages' email hashes and stale pending pages |

Rules (`RULES`): stranger pages start pending and run 14 days from approval; pending pages expire after 7 days; stranger
publishing stops 2027-01-14T08:00Z; showcase pages (admin token) skip the live cap, are never auto-hidden by reports, may run
to 2027-02-13T07:59:59Z; 60 publishes per hour; 20 pending+live stranger pages; 120 counted views per page per minute (rest
flagged); 20 sign-ups per page per minute and 500 per page; a sign-up counts only 5 s after the same visitor's view by the
server clock; 3 distinct reports hide a stranger page. Emails: only `sha256(page salt || lower(trim(email)))`, deleted when
the page ends; counts stay. Owner token: sha256 stored only; it lives after `#` in the stats link. The admin token's hash is
set by hand per environment: `insert into private.settings values ('admin_token_hash', to_jsonb(encode(sha256(convert_to('<token>','UTF8')),'hex')));`
If SQL cannot see the client IP (open question), these rules plus the approval gate are the whole defence; no server code.

### Template and fingerprint: `src/contracts/template.ts`, `skills/shared/fingerprint.mjs`
`TEMPLATE = {id: 'waitlist', version: 1}`. Copy fields and caps: productName 2-40, headline 10-90, subhead 10-200, exactly 3
benefits 5-120, audience 5-120, price 0-40 (`""` = none); 8 KB total; one line of plain text; `TEXT_RULES` deny-list (links,
"dot com", emails, markup, digit runs, phishing words, claim words). `DENY_SAMPLES` is the vector the SQL side must agree with.
`FIXED_COPY` holds every fixed line (not-built note, the amendment's consent line, button, footer, thanks, ended, resting).
Changing it or the layout bumps `TEMPLATE.version`; freeze it before the first real page (30 Dec).
Fingerprint = lowercase hex sha256 of these joined by `\n`: template id, version, productName, headline, subhead, benefit 1-3,
audience, price. People see the first 8 characters. SQL: `encode(sha256(convert_to(concat_ws(E'\n', ...), 'UTF8')), 'hex')`.
Test vector: `EXAMPLE_COPY` -> `4c706081ac6fe6f3a20356f5e89b1a47d64ca1a68475e3a236ecb5efb7f0a159` (checked in JS and PGlite).
`templates/WaitlistPage.tsx` props: `copy, fingerprint, endsOn, mode ('preview' | 'live'), onJoin?, onReport?`.

## Hard rules and where they are enforced

| Rule | Check |
|---|---|
| No innerHTML, outerHTML, insertAdjacentHTML, document.write, dangerouslySetInnerHTML, srcDoc | ESLint `no-restricted-syntax`, `react/no-danger`; self-test in `tests/guards.test.ts` |
| Banned honesty words in UI strings (`src/contracts/copy.ts`) | copy lint over string literals and JSX text in `src/app`, `src/components`, `src/config`, `templates`, `pages-site/src`, FIXED_COPY. Escape a legitimate line with `copy-lint-ok`. The engine reuses `findBannedCopy` on model prose |
| Prompts only in `skills/` | `tests/guards.test.ts` (inline `system:` strings, prompt-like text) |
| Key only to api.anthropic.com from `src/llm.ts` | static check (only llm.ts names the host/headers); ESLint blocks key-code imports in `pages-site/`, `templates/`, `src/rpc/`; runtime `assertNoKeyLeak` (`tests/helpers/key-leak.ts`); the dev shim refuses any request with `x-api-key` or `authorization` |
| Example and imported runs are schema-checked | `tests/contracts.test.ts`; the UI parses every import with `RunSchema` |
| Placeholder prompts gone before release | `RELEASE=1 npm test` |

## Decisions builders must know

- Fingerprints are 64-hex without a prefix; display 8. The canonical form is in `fingerprint.mjs` and mirrored in SQL.
- Benefits are exactly 3; the button label is fixed ("Join the waitlist"); price is a string, `""` for none.
- The consent line follows amendment fix 4 ("Nobody will email you ..."); there is no remove link and no owner email download.
- Objection tags are a fixed list (`OBJECTIONS`) so code can count them.
- `open_page` assigns the variant on the server; the pages site keeps a random visitor id in localStorage (`ts.visitor`) and an
  owner flag (`ts.owner.<slug>`) set when the stats link is opened.
- The pages bundle is about 99 KB gzipped (React + zod via the contracts). Trim later if page weight matters.
- Rename = the `name` line in `src/config/app.ts`, plus the docs text in LICENSE and README.
