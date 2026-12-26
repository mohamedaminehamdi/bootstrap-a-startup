// S4 About: the film test-screening story in a few big lines; the neighbours, the research, what we never claim and the
// credits behind sheets (amendment item 12: all 9 names stay on this page). Owner: content builder.
// Open every link here before release (amendment item 12).
import type { Metadata } from 'next';
import Link from 'next/link';
import { APP } from '@/config/app';
import { SheetButton } from '@/components/ui/Sheet';
import '../examples/pages.css';

export const metadata: Metadata = { title: 'About' };

/** Set at release. Empty = the page says the link comes at release. */
const REPO_URL = 'https://github.com/mohamedaminehamdi/bootstrap-a-startup';

const RESEARCH: { cite: string; url: string; note: string }[] = [
  { cite: 'Argyle et al. 2023, "Out of One, Many", Political Analysis', url: 'https://doi.org/10.1017/pan.2023.2', note: 'Models given real people’s backstories reproduced subgroup answer patterns. Why each simulated person is seeded from a real complaint.' },
  { cite: 'Park et al. 2024, "Generative Agent Simulations of 1,000 People"', url: 'https://arxiv.org/abs/2411.10109', note: 'Agents grounded in people’s own words did better than agents built from demographics.' },
  { cite: 'Horton 2023, "LLMs as Simulated Economic Agents", NBER w31122', url: 'https://www.nber.org/papers/w31122', note: 'Simulated agents reproduce the direction of classic experiments. Why we compare versions rather than trust levels.' },
  { cite: 'Bisbee et al. 2024, "Synthetic Replacements for Human Survey Data?", Political Analysis', url: 'https://doi.org/10.1017/pan.2024.5', note: 'Averages can look right while the spread is too small and answers drift with wording and time. Why every run shows its model and date.' },
  { cite: 'Maier et al. 2025, "LLMs Reproduce Human Purchase Intent via Semantic Similarity Elicitation"', url: 'https://arxiv.org/abs/2510.08338', note: 'Free text mapped to five fixed statements works better than asking for a number. Our blind judge does this.' },
  { cite: 'Kaiser et al. 2026, NIM Marketing Intelligence Review 18(1)', url: 'https://www.nim.org/fileadmin/PUBLIC/12_NIM_MIR_Issues/MIR_KI_in_der_Mafo/MIR_AI_Market_Research/Kaiser_ea_AI_MR_Vol_18_No_1_ENG.pdf', note: 'Synthetic respondents run too positive and vary less than real people. Why we check against real visitors.' },
  { cite: 'Brand, Israeli and Ngwe, "Using LLMs for Market Research" (HBS working paper 23-062, 2023)', url: 'https://papers.ssrn.com/abstract=4395751', note: 'Willingness to pay from models is unreliable without fine-tuning. Why price is labelled the weakest signal.' },
  { cite: 'Sharma et al. 2023, "Towards Understanding Sycophancy in Language Models"', url: 'https://arxiv.org/abs/2310.13548', note: 'Models tell people what they want to hear. Simulated people never see the founder’s hopes.' },
  { cite: 'Aher, Arriaga and Kalai 2023, ICML', url: 'https://arxiv.org/abs/2208.10264', note: 'Simulated people know too much. Ours get only what a real counterpart would know.' },
  { cite: 'Gui and Toubia 2023, "The Challenge of Using LLMs to Simulate Human Behavior"', url: 'https://arxiv.org/abs/2312.15524', note: 'Changing one thing in a prompt shifts unstated beliefs. Price questions spell out what stays fixed.' },
  { cite: 'Wang, Morgenstern and Dickerson 2025, Nature Machine Intelligence', url: 'https://arxiv.org/abs/2402.01908', note: 'Models flatten identity groups. No simulated person is built from demographics alone.' },
  { cite: 'The Mom Test (Fitzpatrick, 2013)', url: 'https://www.momtestbook.com', note: 'The questions the brief tells you to ask real people.' },
  { cite: 'Jobs to Be Done and the four forces (Christensen et al.; Moesta)', url: 'https://www.christenseninstitute.org/theory/jobs-to-be-done/', note: 'Each complaint is tagged push, pull, anxiety or habit.' },
  { cite: 'Van Westendorp price sensitivity meter (1976)', url: 'https://en.wikipedia.org/wiki/Van_Westendorp%27s_Price_Sensitivity_Meter', note: 'Four price questions give a range, never one price.' },
  { cite: 'The Real Startup Book (Kromatic)', url: 'https://kromatic.com/real-startup-book/', note: 'Smoke-test benchmarks and the menu of next tests.' },
  { cite: 'FTC staff report, "Bringing Dark Patterns to Light" (2022)', url: 'https://www.ftc.gov/reports/bringing-dark-patterns-light', note: 'What test pages never do: fake urgency, fake scarcity, fake social proof.' },
];

const NEIGHBOURS: { name: string; url?: string; what: string }[] = [
  { name: 'GoNoGo', url: 'https://gonogo.team', what: 'Live research, a handful of synthetic buyers built from public posts with their sources, synthetic A/B tests, a landing page you publish yourself, and a check of its forecast against a real survey. The closest product we found.' },
  { name: 'Signal (SignalApp)', url: 'https://github.com/jeffreyzhou-harvard/SignalApp', what: 'Turns your real followers into agents on a simulated feed, rewrites and re-runs a post, then tracks the real post live.' },
  { name: 'Prelaunch', url: 'https://prelaunch.com', what: 'Real product pages where visitors pay a deposit, with a score that claims to predict performance. No simulated audience.' },
  { name: 'validate-idea-skills', url: 'https://github.com/elcodabra/validate-idea-skills', what: 'An open Claude Code skill pack that walks you through research, a live page and a smoke test by hand. No simulation.' }, // copy-lint-ok: a neighbour's own name
  { name: 'Expected Parrot', url: 'https://www.expectedparrot.com', what: 'Open-source framework and app that runs surveys on AI personas and compares their answers with real people’s.' },
  { name: 'CrowdCheck', url: 'https://www.producthunt.com/p/crowdcheck-simulate-the-crowd', what: 'Hundreds of AI agents react to an announcement before you post it.' },
  { name: 'MiroShark', url: 'https://github.com/aeonfun/MiroShark', what: 'An open MiroFish-style engine: hundreds of agents argue about a document on a simulated feed.' },
  { name: 'IdeaProof', url: 'https://ideaproof.io', what: 'A go or no-go score from competitor teardowns and startup post-mortems. Its open failure dataset (CC BY 4.0) feeds our past-attempts research.' },
  { name: 'Auxos', url: 'https://www.useauxos.com', what: 'AI customer clones built from interviews react to ads, pages and pricing changes.' },
  { name: 'Lumina', url: 'https://www.getlumina.in', what: 'AI personas react to ads, landing pages and messaging, with objections by segment.' },
  { name: 'IdeaStress', url: 'https://builder.aws.com/content/3Ib3fsy4TVNc3mJEGTJpELFZsKX/weekend-showcase-challenge-idea-stress', what: 'Five agents on Amplify stress-test an idea’s assumptions against startup-failure data and write a 30/60/90-day plan.' },
  { name: 'IdeaForge AI', url: 'https://builder.aws.com/content/3Ie1P0QKoCK4TDsn469mbj6IqvL/weekend-showcase-challenge-idea-forge-ai', what: 'An idea tool from the same Builder Center showcase. We have not opened it yet.' },
  { name: 'GreenSignal', what: 'Predicts ad and landing-page click rates with a synthetic audience and says it recalibrates on real campaign results. Unverified: its page was offline when we checked on 21 Dec 2026.' },
  { name: 'MiroFish', url: 'https://github.com/666ghj/MiroFish', what: 'The open swarm-simulation project that inspired the crowd. We use none of its AGPL code.' },
  { name: 'OASIS (CAMEL-AI)', url: 'https://github.com/camel-ai/oasis', what: 'Apache-2.0 social-media simulator. Our feed borrows ideas from it, and its finding that agents follow the herd is why every person sees each version alone.' },
];

export default function About() {
  return (
    <main className="story about c-sheet-wide" data-tone="lemon">
      <h1 className="mega">
        <span className="sr">About {APP.name}: </span>Films get a test screening.
      </h1>
      <p className="c-line">Ideas get one too: a simulated crowd first, then real visitors, side by side.</p>
      <div className="c-row" id="licences">
        <SheetButton label="Neighbours" title="Who else does parts of this">
          <p>
            Searched on 21 Dec 2026: we found no tool that tests a launch page on a simulated audience, publishes that same page live as a &quot;not built
            yet&quot; waitlist page, and reports the forecast next to what real visitors did. Every part exists on its own. Our addition is the join.
          </p>
          <ul className="about-nb">
            {NEIGHBOURS.map((n) => (
              <li key={n.name}>
                <b>{n.url ? <a href={n.url} target="_blank" rel="noopener noreferrer">{n.name}</a> : n.name}</b>
                {n.what}
              </li>
            ))}
          </ul>
          <p className="c-small">Descriptions are from each maker&apos;s own pages, read on 21 Dec 2026.</p>
        </SheetButton>
        <SheetButton label="Research" title="The research it stands on">
          <ul className="about-nb">
            {RESEARCH.map((r) => (
              <li key={r.url}>
                <b>
                  <a href={r.url} target="_blank" rel="noopener noreferrer">
                    {r.cite}
                  </a>
                </b>
                {r.note}
              </li>
            ))}
          </ul>
        </SheetButton>
        <SheetButton label="What we never claim" title="What we never claim">
          <ul>
            <li>That an idea is &quot;validated&quot; or demand is &quot;proven&quot;. A simulation cannot do that. {/* copy-lint-ok: naming the banned words */}</li>
            <li>That simulated people are real people, or that X% of customers would buy.</li>
            <li>A market size, one right price or a product-market-fit score from simulated people.</li>
            <li>That the simulation is right. The calibration log shows where it was not.</li>
            <li>That we were there before anyone else. The dated sentence under Neighbours says what we found.</li>
          </ul>
        </SheetButton>
        <SheetButton label="Credits" title="Licences and code">
          <ul>
            <li>
              Code: MIT, {APP.contributors}.{' '}
              {REPO_URL ? (
                <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
                  Source code
                </a>
              ) : (
                'The repository link is added at release.'
              )}
            </li>
            <li>The same prompts ship as an open skill pack for Claude Code.</li>
            <li>Lean Canvas by Ash Maurya, adapted from the Business Model Canvas, CC BY-SA.</li>
            <li>IdeaProof Startup Failure Database, CC BY 4.0, credited where used.</li>
            <li>The Real Startup Book by Kromatic, CC BY-SA 4.0, for the next-test menu.</li>
            <li>Fonts: Big Shoulders Display and Atkinson Hyperlegible Next, SIL Open Font License, served from our own files.</li>
            <li>
              How we handle data: the <Link href="/privacy/">privacy page</Link>.
            </li>
          </ul>
        </SheetButton>
      </div>
      <p className="honest" style={{ marginTop: 'var(--s-6)' }}>
        Simulated people are not real people.
      </p>
    </main>
  );
}
