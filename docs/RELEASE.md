# Release checklist

Owner: deploy prep. Written Tue 22 Dec 2026. Work through it for M6 (build done, Fri 8 Jan) and again before submitting
(by Thu 14 Jan). Tick a line only after checking it today, not from memory. The production deploy needs the user's yes.

## Repo

- [ ] `README.md`: what it is in plain words, the live studio URL, how to run it locally, the skill-pack install line with the real
      `<owner>/<repo>`, the measured cost and time of one run (fix 10: no "$1.10" or "under 15 min" until measured), "Simulated people
      are not real people", the link to `docs/agent-toolkit-proof/`. No "Status: under construction".
- [ ] `LICENSE`: MIT, copyright line "the Test Screening contributors" (or the final name). No personal name or email.
- [ ] `NOTICE` at the repo root: third-party material and its licences, at least what `skills/licences/NOTICE.md` lists (Lean
      Canvas CC BY-SA, coreyhaines31/marketingskills MIT, the IdeaProof failure dataset CC BY 4.0 if bundled) plus the fonts (OFL-1.1).
      Check the IdeaProof snapshot's licence and the Lean Canvas licence against their sources.
- [ ] The name: one constant in `src/config/app.ts`, plus LICENSE, README, `package.json` and the plugin manifest.
- [ ] `REPO_URL` set in `src/app/about/page.tsx`; the `<owner>/<repo>` install lines in `skills/` replaced.
- [ ] No secrets anywhere: no admin token or its hash, no Anthropic key, no `.env`. `grep -rIn 'sk-ant-' . --exclude-dir=node_modules`
      finds only the e2e fake key. No user name or email in any file or commit.
- [ ] `docs/snapshot/pages.json` is the latest `fetch` (Mon 11 Jan or later) and is committed.
- [ ] `db/migrations/disabled/` is either still disabled or both probe files moved up after the preview probe (docs/DEPLOY.md).

## Content

- [ ] Placeholder examples gone: 3 to 5 real recorded runs replace the placeholders, and `RELEASE=1 npm test` passes.
- [ ] Every number on screen comes from code. The copy lint passes (`npm run check`).
- [ ] The claim re-dated on Mon 11 Jan: re-run the 2 join searches, then "Searched on <date>: we found no tool that tests a launch page
      on a simulated audience, publishes that same page live as a 'not built yet' waitlist page, and reports the simulation's forecast
      next to what real visitors did." Never "first", "only" or "the world's".
- [ ] Neighbours re-checked on Mon 11 Jan: GoNoGo and Signal again, and every name on /about still says what it does today
      (all 9 from amendment 12 are listed). Open every cited study and neighbour link on /about; fix or drop dead ones.
- [ ] `TEMPLATE.version` frozen before the first real page (30 Dec); the meta page published as a showcase page.
- [ ] The calibration log shows every live page with a verdict, even "too early". Ended showcase pages are baked (`scripts/snapshot.mjs`).
- [ ] The privacy page on both sites says what is stored (a scrambled email copy, deleted when the test ends) and nothing more.

## Deploy and checks

- [ ] `npm run check` passes; `PROD=1 PORT=<port> npm run e2e` passes (production builds with the host headers).
- [ ] Production deployed with `deploy --prebuilt` (the user's yes), backend first.
- [ ] `sh docs/ship-gate.sh` against the production URLs: 0 failures. The clean-browser half of the gate done, at desktop and phone width.
- [ ] Keep-alive: repo variables set, one manual run green, "Last used" moved.
- [ ] Usage page checked: vCPU-hours, BCU-hours and CDN well under the Basic allowances.

## Proof pack: the Amplify skill (`docs/agent-toolkit-proof/`, linked from README)

The rules ask for proof that the Amplify skill was installed in the AWS Agent Toolkit and used to build the app, without saying what
form it takes. Collect all of it; some cannot be made later (agent-toolkit.md §4).
- [ ] The install record: the `aws-core@claude-plugins-official` entry from `~/.claude/plugins/installed_plugins.json` (version,
      gitCommitSha, installedAt, scope). `installedAt` is earlier than the first deploy and the first commit. A screenshot of
      `/plugin` showing it installed.
- [ ] Redacted transcript excerpts: the `Skill` call loading `aws-core:aws-amplify`, the agent reading its references, and the
      `aws amplifygen3 ...` commands it ran. One full `/export` of the first preview deploy session. Strip account ids, keys, tokens
      and emails first.
- [ ] Gen 3 artifacts: `amplify.jsonc`, the migrations (grants, RLS), the saved `deploy` output with the "Visit:" URL and
      "Deployment succeeded".
- [ ] AWS-side audit: a CloudTrail event history export filtered to `eventSource = aws-mcp.amazonaws.com`, a screenshot of the
      CloudWatch `AWS-MCP` metrics by tool name. (A skill read from local disk leaves no MCP record; the transcripts are the direct proof.)
- [ ] `BUILD_LOG.md` maps each deploy step to the skill reference the agent followed.
- [ ] The video: 10 to 15 s of `/plugin` with `aws-core`, the skill loading on a deploy prompt, `deploy` printing the URL.

## Submit (the user)

- [ ] Video, article (with the cost section: AWS $0 on Basic; the visitor pays Anthropic on their own key, the measured number),
      the Builder Center form, the repo public. By Thu 14 Jan, a day before the deadline.
