---
name: test-idea
description: Rehearse the launch of a startup idea end to end - cited research, a brief, two landing-page variants, first impressions from 200 simulated people seeded from real public complaints, one fix and re-run, and a forecast saved as run.json for the studio to freeze and publish. Use when someone asks to test or rehearse a startup idea.
disable-model-invocation: true
---

# Test an idea

You run the whole Test Screening flow in Claude Code. Every step uses a prompt section from a sibling skill, so a run here matches
a run in the studio. Make a folder `test-screening/<idea-slug>-<YYYY-MM-DD>/` in the current directory and save each step's
output there as JSON, so a stopped run resumes from the last file.

Where things are:
- Sibling skills: `${CLAUDE_SKILL_DIR}/../<skill>/SKILL.md`. A prompt is the part of a SKILL.md from its `## Prompt: <id>` line
  to the next line starting with `## `.
- Output shapes: each skill's `schema.json` holds one JSON Schema per prompt under `$defs.<id>`. The whole run is `$defs.run` in
  `${CLAUDE_SKILL_DIR}/schema.json`.
- Numbers: `${CLAUDE_SKILL_DIR}/../shared/stats.mjs`. Fingerprints: `${CLAUDE_SKILL_DIR}/../shared/fingerprint.mjs`. Both have
  no dependencies; run them with `node` (22 or later).

## Hard rules

1. Code computes every number. Counts, rates, ranges, tests, the chance B beats A and the price range all come from stats.mjs.
   Read its exports before you start. Never compute, estimate or round a number yourself, and never let a model write one.
2. The crowd never sees the founder. Crowd, judge, reply and ask-why steps run as subagents (the Agent tool) that receive only
   the prompt section and its JSON input: the page text and persona cards, or the texts to judge. Never pass them the idea, the
   brief, the research, what the founder hopes for, or this file.
3. Each person sees each variant alone: one variant per batch, no memory of the other variant or of other people.
4. Honest words. Put "simulated" and a range next to every simulated number, and the model and date with every result. Never
   say validated, proven, accurate or "will buy", and never claim anything is the first or the only one. End every result
   with: "Simulated people are not real people. The forecast is a guess, logged before the page went live."
5. Sources: cite only URLs that came from a search result. No usernames or handles anywhere. Quotes are at most 25 words.
6. This pack never publishes or freezes anything. Freezing happens on the server, from the studio.

## Steps

### 0. The idea
Take the idea from the arguments or ask for it: 1-3 sentences, who has the problem (optional), the planned price (optional).
Then grill the founder with the `grill-me` skill, in this conversation: at most 6 questions, one at a time, each with your
suggested answer, stopping sooner once you are sure. Show the summary, let them correct it, and use the confirmed version.
Ask for the crowd size: 200 (the default, same as the studio) or 50 (faster; the ranges get wider). Say that the run uses
their Claude Code usage: roughly 130 subagent calls at 200 people, or 35 at 50. Save `idea.json` as `{text, audience, price, grill}`
in the shape `grill-me` describes ("" for anything not given).

### 1. Research (skill `research`)
For each topic `market`, `past` and `customers`, follow the `research` prompt with `{{topic}}` read as the topic, using
WebSearch at most 5 times per topic. The three topics can run as parallel subagents; give each only the prompt, the topic and
`idea.json`. Number the sources across all three as S1, S2, ... in first-cited order (one id per URL, https only, with the title
and the passage relied on as `quote`, at most 500 characters), and put `[S3]`-style markers after claims yourself. Save
`research.json` as `{market, past, customers}`, each `{text, sourceIds}`, and `sources.json`.

### 2. Brief (skill `brief-and-seeds`, prompt `brief`)
Input: `{idea, market, past, customers, snapshotRows: []}`, where each track is `{text, sources}` with the full source objects it
cites. Number the complaints C1, C2, ... and add `excluded: false`. Show the summary, competitors, risks and complaints (each with
its source host). Checkpoint: ask which complaints are not their customer and set those to `excluded: true`. Save `brief.json`.

### 3. Crowd (prompt `seeds`)
Input: `{idea, brief, archetypes: 20, nonTargetShare: 0.4}`. Number the archetypes A1, A2, .... Expand them into people with a
small node script saved in the run folder, so the expansion is code:
- People per archetype: weight times the crowd size, rounded by largest remainder so the total is exact.
- People P1, P2, ... in archetype order, each with the archetype's `label`, `target`, `workaround` and `worry`. A target
  person's `complaintId` cycles through the archetype's `complaintIds`; a non-target person's is null.
- Traits by the person's number n (P7 has n = 7): budget `["tight", "some", "comfortable"][n % 3]`, scepticism
  `["mid", "high", "low"][Math.floor(n / 3) % 3]`, channel `["a friend's message", "a community post", "a search result",
  "an ad", "a newsletter"][n % 5]`, age `ages[k % ages.length]` where `ages` is the archetype's `ages` (all six bands if
  missing) and k counts people within the archetype from 0, personality `PERSONALITIES[n % 7]` from this list, in order
  ("cautious planner who researches before trying anything new", "early adopter who enjoys new tools and
  signs up on a whim", "busy pragmatist with little time who wants things that just work", "analytical type who wants
  specifics and numbers before deciding", "social type who goes with what friends and peers recommend", "perfectionist who
  notices sloppy details and judges quality hard", "easygoing and open-minded, but quick to lose interest"), and `avatarSeed` n.
Save `crowd.json` with `archetypes` and `personas`. A persona card, the only thing the crowd learns about a person, is
`{id, label, target, complaint, workaround, worry, budget, scepticism, channel, age, personality}`, where `complaint` is the seed complaint's quote
(or null). Wherever you show a person's seed complaint, put this line above it: "Inspired by this public post. Its author did
not say anything below."

### 4. Launch kit (skill `launch-kit`)
Input: `{idea, brief}` with excluded complaints removed. Compute each variant's fingerprint with
`fingerprint({ id: 'waitlist', version: 1 }, copy)` (the studio's template id and version). Show both variants, the angles, the
post and the ads. Checkpoint: the user may edit any field within the prompt's length caps and rules; recompute fingerprints
after edits. Save `launch.json` with `variants` (`{A, B}`, each `{copy, fingerprint}`) and `launch` (`angles`, `post`, `ads`).

### 5. Round 1 (skill `first-impression-and-judge`)
Build each variant's page text exactly like this. It is the whole live page, the same words real visitors will see. Leave out
the "Planned price" line when `price` is "". `<end date>` is 14 days from today, written like "4 Jan 2027".

```text
Not built yet. This page tests an idea before anyone builds it. Joining the waitlist only counts your interest. No payment, no spam.
<productName>
<headline>
<subhead>
- <benefit 1>
- <benefit 2>
- <benefit 3>
Who it's for: <audience>
Planned price: <price>
[Your email] [ ] I agree to the above: Nobody will email you. We keep only a scrambled copy of your email to count you once, and delete it when this test ends. [Join the waitlist]
Test page made with Test Screening. Ends <end date>. Fingerprint <first 8 characters of the fingerprint>. Report this page
```

- First impressions: shuffle the people with a seeded shuffle (seed = the round number) and cut them into batches of 25. For
  each batch and each variant, start one subagent with only the `first-impression` prompt section and the user message
  `{"page": <page text>, "people": [<persona cards>]}`, asking for JSON matching `$defs.first-impression`. Run up to 4 at a time,
  on a small fast model if you can choose one (the studio uses Haiku for the crowd).
- Check every answer: one reaction per card with matching ids, an objection from the fixed tags or null, and `price` only for
  target people, in order (tooCheap, bargain, expensive, tooExpensive). Retry a bad batch once; after that, count its people as
  skipped for that variant. Never drop anyone silently.
- Give reactions ids R1, R2, ..., their `variant`, `anchor: null`, and `at` (milliseconds since the round started).
- Judge: shuffle all `intent` texts from both variants together, relabel them T1, T2, ... (keep the mapping to yourself), and send
  batches of 50 to subagents with only the `judge` prompt and `{"texts": [{"id", "text"}]}`. Map each anchor back to its reaction.
- Feed colour, optional and never counted: pick up to 8 reactions as posts and send the `replies` prompt with 25 random people.
  Give replies ids and `at`.
- Numbers: `tallyRound(reactions, ["price", "trust", "have-a-tool", "not-for-me", "unclear", "timing", "privacy", "other"])`
  from stats.mjs gives the round's tally: shown, judged, joined (anchor 5), interested (anchor 4), the join rate with its Wilson
  range, the paired test of A against B, objection counts and the Van Westendorp price range.
- Show per variant "Simulated join intent: X% (range L-H) of N simulated people", the paired verdict ("no clear winner" when the
  test says so), the top objections with counts, and 3 quotes, each with the person's label and the host of their seed complaint.
  Label the price range "weakest signal: simulated people are poor at willingness to pay".

### 6. Fix (skill `objections`)
Input: the current copy of both variants, `counts` from the tally (largest first) and up to 120 `quotes` from reactions with an
objection, as `{id, variant, objection, text}` with the impression as text. Fill each group's `count` from the tally and each
edit's `from` with the field's current text. Show the edits as before and after; the user accepts, rejects or rewrites each.
Apply them, check the caps, recompute the fingerprints.

### 7. Round 2
The same people with a new shuffle (seed 2) and the fixed copy; repeat step 5. Then `roundChange(round1, round2, variant)` from
stats.mjs, for A and for B, gives who moved toward joining or away, the paired test, and "better", "worse" or "no clear change".

### 8. Forecast
Ask for the sign-up target before sharing (default 5%). Run first impressions and judging 3 more times on the final A and B
(seeds 3, 4 and 5; no replies), keeping only shown and joined counts per repeat. `buildForecast({ model, personaCount,
fingerprints, repeats, target })` from stats.mjs gives the pooled rates with their min-max range ("simulation noise"), the chance
B beats A and the winner. Show "Forecast A X% (3 runs: L-H), B Y% (3 runs: L-H)"
with the model and date and the line from rule 4.

### 9. run.json
Assemble one file in the Run format (`$defs.run`): `schemaVersion: 1`, an `id`, `createdAt` and `updatedAt`, `idea`,
`provider: "anthropic"`, `models` (`writer` and `crowd`: the exact model ids you used), `example: false`, `sources`,
`research`, `brief`, `variants`, `launch`, `archetypes`, `personas`, `rounds` (each with its own copy of the variants, reactions,
replies, skipped, tally, change and objections), `askWhy` (any answers from "ask why" below), `forecast` (the draft with
`frozen: null`), `published: null`, `report: null`, and `usage` (token counts if you have them, otherwise zeros, with
`webSearches`). Check that every source, complaint and person id you reference exists.

Then tell the user: open the studio, go to My runs, import `run.json`. The studio checks it against the Run format and lists
anything wrong. Freezing the forecast and publishing both variants happen there; the server stamps the forecast with its own
time before the page goes live.

### Ask why (any time after round 1)
When the user asks a simulated person why, start a subagent with only the `ask-why` prompt and
`{person: <card>, page: <page text they saw>, reaction: {impression, intent}, question}`. Show the answer with the person's seed
complaint and its host.

### 10. After the page has run (skill `compare-and-next-tests`)
When real visitors have come, download the stats export from the page's private stats link and follow that skill to write
`report.md` next to `run.json`.
