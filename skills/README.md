# Test Screening skill pack

Also an open skill pack for Claude Code.

These are the same prompt files the Test Screening studio sends to the model. In Claude Code they run the whole flow: a short
interview about the idea, cited research on it, a brief, two landing-page variants, first impressions from simulated people seeded from real public
complaints, one fix and re-run, and a forecast saved as `run.json`. Code computes every number; the models never do.

Simulated people are not real people. The forecast is a guess, logged before the page went live.

## The skills

| Skill | Prompts | What it does |
|---|---|---|
| `test-idea` | none (the orchestrator) | Runs every step below in order, with checkpoints. Crowd batches run as subagents that see only the persona cards and the page. Ends with `run.json` in the studio's Run format. Run it yourself with `/test-screening:test-idea`; Claude does not start it on its own. |
| `grill-me` | `grill` | Grills the founder before anything runs: at most 6 short questions, one at a time, each with a suggested answer to accept in one tap, then a summary the founder edits and confirms. Every later step reads it. |
| `research` | `research` | Cited web research on one topic, given as a parameter: `market` (market and competitors), `past` (past attempts and why they stopped) or `customers` (complaints in people's own words, workarounds, prices paid). |
| `brief-and-seeds` | `brief`, `seeds` | Turns the research into a one-page brief (canvas, competitors, past attempts, real complaints tagged push, pull, anxiety or habit, price anchors, risks, questions for real people), then plans crowd archetypes, each tied to real complaints. |
| `launch-kit` | `launch-kit` | Two variants of one "not built yet" waitlist page with different angles, a launch post and three ads. No dark patterns, no invented proof. |
| `first-impression-and-judge` | `first-impression`, `judge`, `replies`, `ask-why` | Simulated people see one variant alone ("you opened this page from a link") and say what they think and would do; a blind judge maps each answer to one of five fixed statements; short replies under top posts (never counted); in-character answers to "why?". |
| `objections` | `objections` | Groups the objections (counts from code) and suggests field edits for the re-run. |
| `compare-and-next-tests` | `next-tests` | After real visitors came: the frozen forecast next to what they did, in fixed wording, plus one paragraph on what to test next. |

`shared/` holds the zero-dependency code both sides use: `stats.mjs` (every number) and `fingerprint.mjs` (the page's content
fingerprint). Each skill's `schema.json` has one JSON Schema per prompt under `$defs`, generated from the studio's contracts so
the two never drift apart.

## Install in Claude Code

From a copy of this repository on GitHub, in a Claude Code session (2.1.275 or later):

```text
/plugin install test-screening --marketplace mohamedaminehamdi/bootstrap-a-startup
```

Or from a shell, in two steps:

```sh
claude plugin marketplace add mohamedaminehamdi/bootstrap-a-startup
claude plugin install test-screening@test-screening
```

Then start a session and type `/test-screening:test-idea`. To try it from a local checkout without installing, start Claude
Code with `claude --plugin-dir <path to the repository>`. Without plugins, copy the skill folders and `shared/` into
`~/.claude/skills/`; the skills find `shared/` next to themselves.

You need Node 22 or later for `shared/`. The run uses your Claude Code usage: roughly 130 subagent calls for 200 simulated
people, or about 35 for 50.

## How the studio uses the same files

`npm run skills` (part of every build) compiles each `## Prompt: <id>` section into `src/generated/skills.json`. The studio
sends a section as the system prompt and the input as JSON, with structured output for everything except research, which
returns cited prose. `{{topic}}` is the one placeholder. A test fails if a prompt the studio expects is missing, sits in the
wrong skill, or if a `schema.json` no longer matches the contracts.

## Rules every skill follows

- "Simulated" and a range next to every simulated number, with the model and the date. Never validated, proven, accurate,
  "will buy", "first" or "only". No market size, single right price or fit score from simulated people.
- Simulated people never see the founder's idea, hopes or name: only the page a real visitor would see, and their own card.
- Every target person is seeded from a real public complaint with its source host shown and no username: "Inspired by this
  public post. Its author did not say anything below."
- Every research claim has a source, or it is shown as "model's guess".

## Sources and licences

Adapted, with notices in `licences/NOTICE.md`:

| Source | Licence | Used in |
|---|---|---|
| coreyhaines31/marketingskills, `copywriting` skill | MIT, Copyright (c) 2025 Corey Haines | `launch-kit` writing rules, `objections` fixes |
| Lean Canvas, Ash Maurya (from the Business Model Canvas) | CC BY-SA 3.0 | the nine canvas boxes in `brief` (descriptions are our own words) |
| IdeaProof Startup Failure Database | CC BY 4.0 | planned `data/` snapshot for `brief`; not bundled yet |

Cited and summarised in our own words, no text copied:

| Source | Used in |
|---|---|
| Rob Fitzpatrick, *The Mom Test* (2013), https://www.momtestbook.com | questions for real people; past behaviour over opinions |
| Christensen et al., *Competing Against Luck* (2016), and Bob Moesta's four forces of switching (Jobs to Be Done) | complaint tags, workarounds, switching worries |
| Paul Graham, "How to Get Startup Ideas" (2012) and the YC Startup School library and "tarpit ideas" talk | tarpit and founder-fit risks |
| CB Insights, "The top reasons startups fail": 2021 edition (111 post-mortems) and the newer analysis of 431 VC-backed shutdowns since 2023 | risk categories, always with the edition named |
| Sean Ellis's product-market fit question (First Round Review on Superhuman, 2018) | only as a question for your first 40 real users |
| Van Westendorp price sensitivity meter (1976) | four price questions; a range labelled "weakest signal" |
| Maier et al. 2025, arXiv 2510.08338 | free text mapped to five fixed statements by a blind judge |
| Argyle et al. 2023; Park et al. 2024, arXiv 2411.10109; Wang, Morgenstern & Dickerson 2025 | personas from real words, never demographics alone |
| Sharma et al. 2023, arXiv 2310.13548; Aher, Arriaga & Kalai 2023 | no founder hopes in the crowd's view; people know only what they would know |
| Gui & Toubia 2023, arXiv 2312.15524; Brand, Israeli & Ngwe, HBS WP 23-062 (2023) | price questions say what stays fixed; willingness to pay is the weakest signal |
| Bisbee et al. 2024; Kaiser et al. 2026; Horton 2023, NBER w31122 | simulated people run warm and vary less; compare pitches rather than predict levels |
| FTC staff report "Bringing Dark Patterns to Light" (2022) | no urgency, scarcity, fake social proof or hidden terms |
| Kromatic, *The Real Startup Book* (CC BY-SA 4.0) | further reading for `next-tests`; methods described in our own words |
| OASIS (camel-ai, Apache-2.0) and MiroFish (AGPL-3.0) | ideas only; none of their code |

## Who else does parts of this

Searched on 21 Dec 2026: we found no tool that tests a launch page on a simulated audience, publishes that same page live as a
"not built yet" waitlist page, and reports the simulation's forecast next to what real visitors did. The parts exist on their
own. Our addition is the join.

- GoNoGo (https://gonogo.team) already seeds personas from real public posts with their sources, and already checks its
  forecasts against real people, through a survey.
- Signal (SignalApp) already runs a feed simulation with rewrite and re-run, then posts for real and tracks live engagement.
- Prelaunch (https://prelaunch.com) runs real deposit pages with a prediction score.
- validate-idea-skills (https://github.com/elcodabra/validate-idea-skills) is an open Claude Code skill pack for real smoke tests.
- MiroFish is the inspiration; we use none of its AGPL code. The feed design borrows ideas from camel-ai/OASIS (Apache-2.0).
- Also doing parts of this (not all checked by us): Expected Parrot, MiroShark and other MiroFish forks, CrowdCheck,
  GreenSignal (unverified), IdeaStress, IdeaForge AI, IdeaProof, Auxos and Lumina.
- Research: simulated crowds herd and run warmer than people; rankings hold up better than levels. We show the gap and never
  claim the simulation is right.

## Licence

MIT, copyright the Test Screening contributors. See `../LICENSE`.
