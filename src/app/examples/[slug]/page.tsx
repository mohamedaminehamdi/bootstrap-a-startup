// S2 Example run, told as a story: the idea, the crowd replay, then the forecast (or, for pages that went live, the
// forecast against real visitors). Owner: content builder. Little text on each card; the brief, sources, quotes and the
// full report sit behind "Details" sheets (they unfold inline without JavaScript, see pages.css).
import type { CSSProperties } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Forecast, Report, Run } from '@/contracts/run';
import { example, examples } from '@/components/examples';
import { OBJECTION_LABEL, dayMonth, fmtDate, isPlaceholder, pct, rangeText } from '@/components/numbers';
import {
  BriefView,
  ComplaintsView,
  ForecastView,
  PagePreview,
  PlaceholderBanner,
  ReportView,
  ResultView,
  RoundDiffView,
  SourceList,
  recordedLine,
} from '@/components/RunViews';
import { SheetButton } from '@/components/ui/Sheet';
import { Tag, sticker } from '@/components/ui/Sticker';
import { endsOn as simEndsOn } from '@/engine/crowd';
import { Replay, type ReplayRound } from './Replay';
import '../pages.css';

export const dynamicParams = false;
export function generateStaticParams() {
  return examples().map((e) => ({ slug: e.slug }));
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const e = example((await params).slug);
  return { title: e ? `Example: ${e.run.variants?.A.copy.productName ?? e.slug}` : 'Example' };
}

const WORRY_LOOK = ['var(--pink)', 'var(--sky)', 'var(--orange)', '#fff'];
// The crowd peeking up under the idea, as on the home page (decoration only).
const PEEK = ['var(--violet)', 'var(--pink)', 'var(--orange)', 'var(--sky)', '#fff', 'var(--violet)', 'var(--pink)', 'var(--orange)', 'var(--sky)', '#fff', 'var(--violet)', 'var(--pink)', 'var(--orange)'];

export default async function ExampleRun({ params }: Props) {
  const e = example((await params).slug);
  if (!e) notFound();
  const { run } = e;
  const placeholder = isPlaceholder(run);
  const name = run.variants?.A.copy.productName ?? e.slug;
  const [r1, r2] = run.rounds;
  const endsOn = run.published?.expiresAt ? fmtDate(run.published.expiresAt) : simEndsOn(run.createdAt); // the date the simulated people saw
  const complaints = Object.fromEntries((run.brief?.complaints ?? []).map((c) => [c.id, c.quote]));
  const rounds: ReplayRound[] = run.rounds.map((r) => ({
    n: r.n,
    tally: r.tally,
    headline: { A: r.variants.A.copy.headline, B: r.variants.B.copy.headline },
    reactions: r.reactions.map(({ personaId, variant, anchor, at, impression, intent, objection }) => ({ personaId, variant, anchor, at, impression, intent, objection })),
  }));
  const worries = r1?.tally?.objections.filter((o) => o.count > 0) ?? [];
  const top = worries[0]?.count ?? 1;

  return (
    <main className="ex c-sheet-wide" data-tone="lemon">
      <section className="story ex-sec ex-idea" data-bg="lemon" aria-labelledby="ex-h">
        <p className="c-kicker">
          <Tag tone={placeholder ? 'white' : 'violet'} size="lg">
            {placeholder ? 'Placeholder data' : 'Real run'}
          </Tag>
          <span>{fmtDate(run.createdAt)}</span>
        </p>
        <h1 id="ex-h" className="mega">
          {name}
        </h1>
        {run.variants && <p className="ex-pitch">&ldquo;{run.variants.A.copy.headline}&rdquo;</p>}
        <ul className="ex-facts">
          <li>
            <b>{run.sources.length}</b> sources
          </li>
          <li>
            <b>{run.personas.length}</b> simulated people
          </li>
          <li>
            <b>{run.rounds.length}</b> {run.rounds.length === 1 ? 'round' : 'rounds'}
          </li>
        </ul>
        <div className="c-row">
          {r1 && (
            <a className={sticker('pink', 'lg')} href="#crowd">
              Watch the crowd
            </a>
          )}
          <SheetButton title="The idea and the research">
            {placeholder && <PlaceholderBanner />}
            <p>{run.idea.text}</p>
            <p className="c-small">
              For {run.idea.audience}. {run.idea.price && `Price: ${run.idea.price}.`} {recordedLine(run)}
            </p>
            {run.brief && (
              <BriefView brief={run.brief}>
                <ComplaintsView run={run} />
              </BriefView>
            )}
            <SourceList run={run} />
          </SheetButton>
        </div>
        <p className="honest" style={{ marginTop: 'var(--s-6)' }}>
          Simulated people are not real people.
        </p>
        <div className="peek" aria-hidden="true">
          {PEEK.map((c, i) => (
            <i
              key={i}
              className="blob"
              style={{ left: `${i * 8 - 3 + ((i * 37 + 11) % 17) / 6}%`, '--s': `clamp(100px, ${9 + ((i * 5) % 4)}vw, ${130 + ((i * 29) % 50)}px)`, '--c': c, '--d0': `${(i * 0.06).toFixed(2)}s` } as CSSProperties}
            />
          ))}
        </div>
      </section>

      {r1 && (
        <section id="crowd" className="story ex-sec ex-crowd" data-bg="violet" aria-labelledby="crowd-h">
          <Replay
            personas={run.personas}
            complaints={complaints}
            rounds={rounds}
            tools={
              <>
                {worries.length > 0 && (
                  <SheetButton label="Worries" title="What held them back" size="sm">
                    <ul className="ex-worries">
                      {worries.slice(0, 6).map((o, i) => (
                        <li
                          key={o.tag}
                          style={{ '--f': `${(1 + (1.4 * o.count) / top).toFixed(2)}rem`, '--c': WORRY_LOOK[i % 4], '--r': `${i % 2 ? 2 : -3}deg` } as CSSProperties}
                        >
                          {OBJECTION_LABEL[o.tag]} <b>{o.count}</b>
                        </li>
                      ))}
                    </ul>
                    {r1.objections?.groups.map((g) => (
                      <p key={g.tag}>
                        <strong>{OBJECTION_LABEL[g.tag]}:</strong> {g.summary}
                      </p>
                    ))}
                    <p className="c-small">
                      <Tag>Simulated</Tag> Round 1, both versions. Counted by code.
                    </p>
                  </SheetButton>
                )}
                {run.variants && (
                  <SheetButton label="The pages" title="What each person saw" size="sm">
                    {r2 && <RoundDiffView r1={r1} r2={r2} />}
                    {(['A', 'B'] as const).map((v) => (
                      <PagePreview key={v} copy={r1.variants[v].copy} fingerprint={r1.variants[v].fingerprint} endsOn={endsOn} label={`Version ${v}, round 1`} />
                    ))}
                  </SheetButton>
                )}
              </>
            }
          />
          <p className="honest">Simulated people are not real people.</p>
        </section>
      )}

      {run.forecast && (run.report ? <Result run={run} f={run.forecast} r={run.report} /> : <Forecasted run={run} f={run.forecast} />)}

      <section className="story ex-sec ex-end" data-bg="ink" aria-labelledby="end-h">
        <h2 id="end-h" className="mega">
          Your idea next.
        </h2>
        <div className="c-row" style={{ marginTop: 'var(--s-6)' }}>
          <Link className={sticker('lemon', 'lg')} href="/">
            Try it
          </Link>
          <Link className={sticker('white')} href="/examples/">
            More runs
          </Link>
        </div>
      </section>
    </main>
  );
}

/** Never published: the frozen (or draft) forecast, A against B, as the studio's result screen draws circles (studio.css). */
function Forecasted({ run, f }: { run: Run; f: Forecast }) {
  // The bigger rate takes the big circle's place (top left), the other overlaps it bottom right, sized by area.
  const [big, small] = f.rates.B.mid > f.rates.A.mid ? (['B', 'A'] as const) : (['A', 'B'] as const);
  const k = Math.max(0.45, Math.sqrt(f.rates[small].mid / (f.rates[big].mid || 1))).toFixed(3);
  return (
    <section id="forecast" className="story ex-sec" data-bg="pink" aria-labelledby="fc-h">
      <div className="result">
        <div className="dots" style={{ '--sim': 1, '--real': k } as CSSProperties}>
          {[big, small].map((v) => (
            <div key={v} className={`circ ${v === big ? 'circ-sim' : 'circ-real'} circ-${v.toLowerCase()}`}>
              <strong>{pct(f.rates[v].mid)}</strong>
              <Tag>Simulated</Tag>
              <small>{rangeText(f.rates[v])}</small>
              <b className="circ-v">{v}</b>
            </div>
          ))}
          <span className="vs" aria-hidden="true">
            vs
          </span>
          <span className="stamp">{f.frozen ? `Frozen ${dayMonth(f.frozen.frozenAt)}` : 'Not published'}</span>
        </div>
        <div className="res-verdict">
          <Tag tone="lemon" size="lg">
            {f.repeats.length} runs, {f.personaCount} people
          </Tag>
          <h2 id="fc-h" className="verdict-line">
            {f.winner === 'none' ? 'Too close to call.' : `Version ${f.winner} came out ahead.`}
          </h2>
          <p className="ex-sub">{run.published ? 'Real visitors decide next.' : 'Never published, so no real visitors yet.'}</p>
          <SheetButton title="The frozen forecast" tone="lemon" size="lg">
            <ForecastView f={f} />
          </SheetButton>
        </div>
      </div>
      <p className="honest">Simulated people are not real people.</p>
    </section>
  );
}

/** Went live: the studio's result screen (RunViews), the full report behind Details. */
function Result({ run, f, r }: { run: Run; f: Forecast; r: Report }) {
  return (
    <section id="forecast" className="story ex-sec" data-bg="pink" aria-labelledby="res-h">
      <ResultView r={r} f={f} id="res-h">
        <SheetButton title="Forecast against real" tone="lemon" size="lg">
          <ReportView run={run} />
          <ForecastView f={f} />
        </SheetButton>
      </ResultView>
      <p className="honest">Simulated people are not real people.</p>
    </section>
  );
}
