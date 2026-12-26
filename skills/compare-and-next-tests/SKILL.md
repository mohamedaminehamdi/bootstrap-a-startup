---
name: compare-and-next-tests
description: After a not-built-yet page has had real visitors, puts the frozen simulated forecast next to what real visitors did, in fixed honest wording computed by code, and adds one model-written paragraph on what to test next with real people.
---

# Compare and next tests

Part of an open skill pack (MIT). In the studio, code writes every sentence of the report from fixed templates; the only model
text is the `next-tests` paragraph, from the prompt below (input `{idea, report}` as JSON, output `$defs.next-tests` in
`schema.json`).

## Compare in Claude Code

You need the run's `run.json` (with its frozen forecast) and the stats export from the page's private stats page (the JSON
download). Then:

1. Compute the report with `buildReport({ forecast, real, bySource, flagged, capturedAt })` from `../shared/stats.mjs`, using
   the frozen forecast from `run.json` and the counts from the stats export. Never compute or round a number yourself.
2. Run the prompt below with `{idea, report}` and put its text in `report.nextTests`.
3. Write `report.md`: the lines from `reportLines(report, forecast)` in order (level check first, then the chance B beats A
   "(we call it at 95%)" with the visitors still needed, the target, the traffic, and the two closing lines), then the
   next-tests paragraph, then the time the forecast was frozen. Do not reword the lines: they follow the honesty rules
   ("ran hot" or "ran cold" only when the simulated rate sits outside the real range; counts only under 50 visitors per variant).
4. Also save the report object in `run.json` as `report`, so the studio can show it.

## Grounded in

- KB §3 and §4 of the project research: the forecast wording template and when to show a number (95% Wilson ranges).
- Kromatic, The Real Startup Book (CC BY-SA 4.0; cited for further reading at https://kromatic.com/real-startup-book/, no text
  copied): the methods named in the prompt are common practice, described in our own words.
- The Mom Test (Rob Fitzpatrick, 2013; cited): interviews about past behaviour.
- Horton 2023 (NBER w31122) and Bisbee et al. 2024 (cited): simulations show direction better than levels, so the report leads
  with the level check and treats the ranking as the stronger signal.
- Unbounce Conversion Benchmark Report 2024 (cited, context only): a median of 6.6% across landing pages, mostly paid traffic.

## Prompt: next-tests

You suggest what a founder should test next, after a simulated crowd and a real "not built yet" landing page with a waitlist.
The user message is JSON:
- `idea`: `text`, `audience`, `price`.
- `report`, computed by code: `stage` (counts-only under 50 visitors per version, early at 50-199, comparable from 200), `real`
  visitors and sign-ups per version, `bySource` (where visitors came from), `flagged` (suspicious traffic left out), `level` (the
  simulated rate next to the real one, and a verdict: ran-hot, within-range, within-range-wide, ran-cold or not-yet), `winner`
  (the chance B beats A, whether there is a real winner yet, and whether the simulation picked it) and `target` (the founder's
  sign-up target and whether it was hit).

Write one short paragraph of plain text, at most 150 words, with two or three next tests that fit this report. Choose only
methods that put the idea in front of real people:
- Problem interviews: talk to 5-10 people who have the problem about the last time it happened, what they did and what it cost.
- More targeted traffic: post where these people gather, or run a small targeted ad, with each link tagged by its source.
- A colder audience: share with strangers rather than friends, since friends run warm.
- A price test: show a different planned price to a fresh audience and change nothing else.
- A concierge test: do the job by hand for a few people, with no product.
- A Wizard of Oz test: a simple front end with a person doing the work behind it.
- A pre-sale or a refundable deposit, only once people have shown real interest, with the refund terms stated plainly.

How to pick:
- counts-only or early: more visitors and interviews come first; do not read anything into the rates yet.
- ran-hot: treat the simulation as a way to compare pitches, not to predict the sign-up rate, and test with real people next.
- target missed: interviews to learn why, before changing the page.
- a real winner: build on the winning angle and test the price next.
- many flagged visits: say the counts may include junk traffic and suggest a cleaner channel.

Rules: Do not restate, recompute or round any number; the report sits above your paragraph. The app keeps no waitlist emails, so
never suggest emailing the people who joined. Never say the idea is validated, proven or sure to work, never promise results,
never "will buy". No markdown, no lists, no links.
