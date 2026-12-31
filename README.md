# Test Screening

Rehearse your launch on a simulated crowd, then test it on real people.
The simulation's forecast is frozen before the page goes live, then checked against what real visitors did.

![Test Screening: the rehearsal, 200 seats lighting up as simulated people react (screenshot placeholder)](docs/screenshot.png)
<!-- TODO before release: add docs/screenshot.png, e.g. test-results/round-2/04-rehearsal-mid-run-1440.png from a real run. -->

Simulated people are not real people. The forecast is a guess, logged before the page went live.

Built for the AWS "Amplify Your Ideas" competition. Status: under construction. The three example runs are placeholders
until real runs are recorded, and the site labels them "placeholder data".

## Try it

- **Live app:** `<live app URL>` (filled in after deploy).
- **Practice mode needs no key.** Open the studio, click "Practice with canned answers" on the Key step, and walk through
  every step: idea, research and brief, launch kit, the rehearsal, fix and re-run, and the frozen forecast. Answers come
  from a stand-in model, not about your idea. Nothing is sent to Anthropic and it costs nothing. Practice runs stop before
  publishing.
- **Example runs** open without a key: real-speed replay, clickable seats, recorded "ask why" answers, the round 2 diff
  and the report.
- **On your own Anthropic key** the same flow runs on your idea. The key stays in your browser and goes only to
  `api.anthropic.com`. A live cost meter runs the whole time and the run stops by itself at $3. A measured cost per run is
  published once a real run is recorded (the estimate is about $1.10 at 200 simulated people).

## How it works

Before anything runs, **Grill Me** asks the founder at most 6 short questions about the idea, one at a time, each with a
suggested answer to accept in one tap. It stops sooner once it is sure, then shows a summary the founder edits and confirms.
Every later step reads that summary, so the research and the crowd work from what the founder means.

1. **Research and launch kit.** Agents search the web for the market, past attempts and real complaints. Every claim links
   its source or says it is the model's guess. Then they write two versions of a "not built yet" waitlist page (A and B),
   a launch post and three ads. Each version carries a fingerprint of its exact words.
2. **The crowd.** 200 simulated people, each seeded from a real public complaint with its source host shown ("Inspired by
   this public post. Its author did not say anything below."). Each one sees one version alone, as a text copy of the same
   template real visitors get. A blind judge maps every answer to one of five fixed statements. Code, never the model,
   counts the results, always with a range and the word "simulated". You accept suggested edits and re-run once with the
   same crowd.
3. **The freeze.** First impressions run 3 more times on the final A and B (the spread is labelled "simulation noise").
   The forecast is stored on the server with its time and both fingerprints before any visitor arrives, and cannot be
   changed afterwards.
4. **The live page.** Both versions are published for 14 days on a separate site. A stranger's page waits until the admin
   approves it. Each visitor keeps one version. A sign-up counts only if the same visitor opened the page at least 5 s
   earlier by the server clock. Emails are kept only as a salted hash to count each person once, and are deleted when
   the test ends.
5. **The report.** It asks "did the simulation pick the winner?" first: "chance B beats A" from a beta-binomial, called
   at 95%, with the visitors still needed. Then "how far off was the rate?". Under 50 visitors it shows counts, not
   percentages. Ended pages keep showing their result.
6. **The calibration log** (`/calibration/`) puts each frozen forecast next to its real result. Today it lists the example
   runs. Live pages are exported by `scripts/snapshot.mjs` into `docs/snapshot/pages.json`; reading that file on the
   calibration page is next.

## The open skill pack

The same prompt files the studio sends to the model live in `skills/`, as a Claude Code plugin: an orchestrator
(`test-idea`) plus `research`, `brief-and-seeds`, `launch-kit`, `first-impression-and-judge`, `objections` and
`compare-and-next-tests`. In Claude Code they run the whole flow and end with `run.json` in the studio's format.

```text
/plugin install test-screening --marketplace mohamedaminehamdi/bootstrap-a-startup
```

Then type `/test-screening:test-idea`. To try it from a local checkout, start Claude Code with
`claude --plugin-dir <path to this repository>`. Details, the shell install and what each skill does: `skills/README.md`.

## Local development

Needs Node 22.18 or later. No key is needed: a mock provider makes every flow work.

```sh
npm install
npm run dev     # studio on http://localhost:4300; local backend (PGlite) + pages site on http://localhost:4400
npm run check   # TypeScript, ESLint, Vitest, both builds
npm run e2e     # Playwright, headless: the whole flow at 1440 and 390 wide, JavaScript off, key rules
PROD=1 npm run e2e   # the same against the production static builds, with the headers from docs/DEPLOY.md
```

In dev, practice runs can also publish to the local backend, so the whole flow works offline. Set `PORT` to move both
servers (the backend and pages site use `PORT + 100`). The dev admin token is
`dev-admin-token-not-secret-0000000000`. Deploy steps: `docs/DEPLOY.md`. Release checklist: `docs/RELEASE.md`.

## Architecture

- **Studio** (`src/`): Next.js as a static export. No server code. Model calls are a raw `fetch` in `src/llm.ts`.
- **Pages site** (`pages-site/`): a separate static build on its own origin. It never loads key code.
- **Backend** (`db/migrations/`): SQL functions behind the Amplify Gen 3 Data API (`/rest/rpc/<fn>`), row-level security on
  every table. In dev, `scripts/dev-rpc.mjs` serves the same route over PGlite.
- **Numbers** (`skills/shared/stats.mjs`, `fingerprint.mjs`): zero-dependency code shared by the studio and the skill pack.
- **Contracts** (`src/contracts/`): one `run.json` format for runs, exports, examples and the skill pack. More in
  `ARCHITECTURE.md`.

## Honesty notes

- Every simulated number says "simulated" and carries a range. Real results under 50 visitors are counts only.
- The simulated page and the live page are the same template and copy, with the same fingerprint.
- Published pages always say "not built yet", show their end date and what happens to emails. No payments, no emails sent.
- A test fails the build if UI copy claims demand is validated or proven, says "will buy", or claims to be first or only
  (`src/contracts/copy.ts`, `tests/guards.test.ts`).
- The parts exist elsewhere: GoNoGo, Signal, Prelaunch, validate-idea-skills and others do some of this. The About page
  lists and credits them. What this project adds is the join: the same page tested on a simulated crowd, published live,
  and reported next to what real visitors did.

## Credits and licences

- Inspired by MiroFish; none of its AGPL code is used. The feed borrows ideas from camel-ai/OASIS (Apache-2.0).
- Grill Me adapts interview rules from the `grilling` skill in mattpocock/skills (MIT).
- The skill pack adapts writing rules from coreyhaines31/marketingskills (MIT) and follows the Lean Canvas boxes
  (CC BY-SA 3.0, our own descriptions). Full notices: `skills/licences/NOTICE.md`. Cited books and papers:
  `skills/README.md`.
- Fonts: Atkinson Hyperlegible Next and Big Shoulders Display, via Fontsource (SIL Open Font License).

## Licence

MIT, see `LICENSE`. Copyright (c) 2026 the Test Screening contributors.
