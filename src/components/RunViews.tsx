// Read-only views of a Run: research, brief, launch kit, round diff, forecast and report. Owner: UI builder.
// No hooks, so they render as plain HTML in the static export (example pages read fully with JavaScript off) and inside
// the studio. Every report sentence is a filled template over code-computed numbers; only nextTests is model text.
import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { CANVAS_KEYS, type Brief, type Claim, type Forecast, type RateRange, type Report, type Round, type Run } from '@/contracts/run';
import { COPY_FIELDS, shortFingerprint, type Copy, type CopyField, type VariantId } from '@/contracts/template';
import { getField } from '@/engine/engine';
import { WaitlistPage } from '../../templates/WaitlistPage';
import { OBJECTION_LABEL, chancePct, dayMonth, fmtDate, fmtTime, host, pText, pct, rangeText } from './numbers';
import { Tag } from './ui/Sticker';
import './studio/studio.css';
import { STAGE, pooledRate, simRatesText } from '../../skills/shared/stats.mjs';

// ---------- sources ----------
export function SourceChips({ ids }: { ids: string[] }) {
  if (!ids.length) return <span className="guess">model&apos;s guess</span>;
  return (
    <>
      {ids.map((id) => (
        <a key={id} href={`#src-${id}`} className="src">
          {id}
        </a>
      ))}
    </>
  );
}

/** Prose with [S4] markers turned into source chips. Text only: never parsed as HTML. */
export function CitedText({ text }: { text: string }) {
  const parts = text.split(/\[(S\d{1,4})\]/g);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 ? (
          <a key={i} href={`#src-${p}`} className="src">
            {p}
          </a>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}

export function SourceList({ run }: { run: Run }) {
  if (!run.sources.length) return null;
  return (
    <section className="block" aria-labelledby="sources-h">
      <h3 id="sources-h">Sources</h3>
      <p className="muted">Every link came from the search results the model was given, never typed by the model.</p>
      <ol className="sources">
        {run.sources.map((s) => (
          <li key={s.id} id={`src-${s.id}`}>
            <span className="src src-static">{s.id}</span>
            <span>
              {s.title}{' '}
              <a href={s.url} target="_blank" rel="noopener noreferrer">
                {host(s.url)}
              </a>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

// ---------- research (S7) ----------
const TRACKS = { market: 'Market and competitors', past: 'Past attempts', customers: 'Customers and prices' } as const;
export function ResearchView({ run }: { run: Run }) {
  return (
    <div className="tracks">
      {(Object.keys(TRACKS) as (keyof typeof TRACKS)[]).map((k) => {
        const t = run.research[k];
        return (
          <section key={k} className="track" aria-labelledby={`track-${k}`}>
            <h3 id={`track-${k}`}>{TRACKS[k]}</h3>
            {t ? (
              <p className="prose">
                <CitedText text={t.text} />
              </p>
            ) : (
              <p className="muted">Searching...</p>
            )}
          </section>
        );
      })}
    </div>
  );
}

// ---------- brief (S7) ----------
const CANVAS_LABEL: Record<(typeof CANVAS_KEYS)[number], string> = {
  problem: 'Problem',
  customers: 'Customers',
  promise: 'Promise',
  solution: 'Solution',
  channels: 'Channels',
  revenue: 'Revenue',
  costs: 'Costs',
  metrics: 'Key numbers',
  advantage: 'Hard to copy',
};

function ClaimText({ c }: { c: Claim }) {
  return (
    <>
      {c.text} <SourceChips ids={c.sourceIds} />
    </>
  );
}

export function BriefView({ brief, children }: { brief: Brief; children?: ReactNode }) {
  return (
    <div className="brief">
      <p className="lede">{brief.summary}</p>
      <section className="block" aria-labelledby="canvas-h">
        <h3 id="canvas-h">Lean Canvas summary</h3>
        <dl className="canvas">
          {CANVAS_KEYS.map((k) => (
            <div key={k} className={`canvas-${k}`}>
              <dt>{CANVAS_LABEL[k]}</dt>
              <dd>
                <ClaimText c={brief.canvas[k]} />
              </dd>
            </div>
          ))}
        </dl>
        <p className="muted small">Lean Canvas by Ash Maurya (CC BY-SA), adapted from the Business Model Canvas.</p>
      </section>

      {children /* the complaints list: read-only here, tickable in the studio */}

      <div className="two-col">
        <section className="block" aria-labelledby="comp-h">
          <h3 id="comp-h">Competitors</h3>
          <ul className="plain-list">
            {brief.competitors.map((c, i) => (
              <li key={i}>
                <strong>{c.name}</strong>
                {c.price && <span className="muted"> {c.price}</span>}
                {c.url && (
                  <>
                    {' '}
                    <a href={c.url} target="_blank" rel="noopener noreferrer">
                      {host(c.url)}
                    </a>
                  </>
                )}
                <br />
                {c.gap} <SourceChips ids={c.sourceIds} />
              </li>
            ))}
          </ul>
        </section>
        <section className="block" aria-labelledby="past-h">
          <h3 id="past-h">Past attempts and why they failed</h3>
          <ul className="plain-list">
            {brief.pastAttempts.map((p, i) => (
              <li key={i}>
                <strong>{p.name}</strong> <span className="muted">({p.from === 'snapshot' ? 'failure database' : 'search'})</span>
                <br />
                {/[.?!]$/.test(p.whatHappened.trim()) ? p.whatHappened : `${p.whatHappened}.`} {p.whyItFailed} <SourceChips ids={p.sourceIds} />
              </li>
            ))}
          </ul>
        </section>
        <section className="block" aria-labelledby="price-h">
          <h3 id="price-h">What people pay today</h3>
          <ul className="plain-list">
            {brief.priceAnchors.map((p, i) => (
              <li key={i}>
                {p.what}: <strong>{p.price}</strong> <SourceChips ids={p.sourceIds} />
              </li>
            ))}
          </ul>
        </section>
        <section className="block" aria-labelledby="risk-h">
          <h3 id="risk-h">Risks</h3>
          <ul className="plain-list">
            {brief.risks.map((r, i) => (
              <li key={i}>
                <strong>{/[.?!]$/.test(r.title) ? r.title : `${r.title}.`}</strong> {r.detail} <SourceChips ids={r.sourceIds} />
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="block ask-real" aria-labelledby="real-h">
        <h3 id="real-h">Ask these of real people</h3>
        <ul className="plain-list">
          {brief.questions.map((q, i) => (
            <li key={i}>{q}</li>
          ))}
          {/* The brief prompt ends with this line; older runs and the mock do not, so add it only when it is missing. */}
          {!brief.questions.some((q) => /sean ellis/i.test(q)) && (
            <li>
              Once you have real users, ask your first 40 the Sean Ellis question: how would you feel if you could no longer use it? We never ask it of
              simulated people.
            </li>
          )}
        </ul>
      </section>
    </div>
  );
}

export function ComplaintsView({ run }: { run: Run }) {
  const list = run.brief?.complaints ?? [];
  return (
    <section className="block" aria-labelledby="complaints-h">
      <h3 id="complaints-h">Real complaints the crowd is seeded from</h3>
      <ul className="complaints">
        {list.map((c) => {
          const s = run.sources.find((x) => x.id === c.sourceId);
          return (
            <li key={c.id} data-excluded={c.excluded || undefined}>
              <q>{c.quote}</q>
              <span className="complaint-meta">
                <span className="chip chip-quiet">{c.force}</span>
                {s && <span className="muted">{host(s.url)}</span>}
                <SourceChips ids={[c.sourceId]} />
                {c.excluded && <span className="muted">left out: not the customer</span>}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ---------- launch kit (S8) ----------
export function PagePreview({ copy, fingerprint, endsOn, label }: { copy: Copy; fingerprint: string; endsOn: string; label: string }) {
  return (
    <figure className="frame">
      <figcaption className="frame-bar">
        <span className="frame-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span>{label}</span>
        <span className="fp" title="Content fingerprint: the same 8 characters appear on the live page">
          fingerprint {shortFingerprint(fingerprint)}
        </span>
      </figcaption>
      <div className="frame-page">
        <WaitlistPage copy={copy} fingerprint={fingerprint} endsOn={endsOn} mode="preview" />
      </div>
    </figure>
  );
}

export function LaunchView({ run, endsOn }: { run: Run; endsOn: string }) {
  if (!run.launch || !run.variants) return null;
  const { launch, variants } = run;
  return (
    <div className="launch">
      <div className="variants">
        {(['A', 'B'] as const).map((v) => (
          <section key={v} aria-labelledby={`variant-${v}`}>
            <h3 id={`variant-${v}`}>Version {v}</h3>
            <p className="muted">{launch.angles[v]}</p>
            <PagePreview copy={variants[v].copy} fingerprint={variants[v].fingerprint} endsOn={endsOn} label={`Version ${v} as visitors see it`} />
          </section>
        ))}
      </div>
      <div className="two-col">
        <section className="block" aria-labelledby="post-h">
          <h3 id="post-h">Launch post</h3>
          <article className="post-draft">
            <h4>{launch.post.title}</h4>
            <p className="prose">{launch.post.body}</p>
          </article>
        </section>
        <section className="block" aria-labelledby="ads-h">
          <h3 id="ads-h">Three ads</h3>
          <ul className="ads">
            {launch.ads.map((a, i) => (
              <li key={i}>
                <span className="chip">for {a.variant}</span>
                <strong>{a.headline}</strong>
                <span>{a.body}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

// ---------- round diff (S10) ----------
export const FIELD_LABEL: Record<CopyField, string> = {
  productName: 'Product name',
  headline: 'Headline',
  subhead: 'Subhead',
  'benefits.0': 'Benefit 1',
  'benefits.1': 'Benefit 2',
  'benefits.2': 'Benefit 3',
  audience: "Who it's for",
  price: 'Planned price',
};

export function CopyDiff({ from, to }: { from: Copy; to: Copy }) {
  const changed = COPY_FIELDS.filter((f) => getField(from, f) !== getField(to, f));
  if (!changed.length) return <p className="muted">No changes to this version.</p>;
  return (
    <dl className="diff">
      {changed.map((f) => (
        <div key={f}>
          <dt>{FIELD_LABEL[f]}</dt>
          <dd>
            <del>{getField(from, f) || '(none)'}</del>
            <ins>{getField(to, f) || '(none)'}</ins>
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function changeSentence(c: NonNullable<Round['change']>['A']) {
  const verdict = c.verdict === 'better' ? 'better' : c.verdict === 'worse' ? 'worse' : 'no clear change';
  return `${c.toward} ${c.toward === 1 ? 'person' : 'people'} moved toward joining, ${c.away} moved away: ${verdict}.`;
}

export function RoundDiffView({ r1, r2 }: { r1: Round; r2: Round }) {
  return (
    <div className="variants">
      {(['A', 'B'] as const).map((v: VariantId) => (
        <section key={v} className="block" aria-labelledby={`diff-${v}`}>
          <h3 id={`diff-${v}`}>Version {v}, round 1 to round 2</h3>
          <CopyDiff from={r1.variants[v].copy} to={r2.variants[v].copy} />
          {r2.change && (
            <p className="change" data-verdict={r2.change[v].verdict}>
              {changeSentence(r2.change[v])} <span className="muted">Same simulated people, paired test, {pText(r2.change[v].p)}.</span>
            </p>
          )}
          {r1.tally && r2.tally && (
            <p className="muted">
              Simulated join intent: {pct(r1.tally[v].joinRate.mid)} ({rangeText(r1.tally[v].joinRate)}) in round 1, {pct(r2.tally[v].joinRate.mid)} (
              {rangeText(r2.tally[v].joinRate)}) in round 2.
            </p>
          )}
        </section>
      ))}
    </div>
  );
}

// ---------- objections (S10) ----------
export function ObjectionsView({ round }: { round: Round }) {
  const o = round.objections;
  if (!o) return null;
  const quotes = new Map(round.reactions.map((r) => [r.id, r.impression]));
  return (
    <section className="block" aria-labelledby={`obj-${round.n}`}>
      <h3 id={`obj-${round.n}`}>What held people back in round {round.n}</h3>
      <p className="muted">Counts are from code. The model only grouped the reasons and picked example quotes.</p>
      <ol className="obj-groups">
        {o.groups.map((g) => (
          <li key={g.tag}>
            <strong>
              {OBJECTION_LABEL[g.tag]}: {g.count}
            </strong>{' '}
            {g.summary}
            {g.reactionIds.slice(0, 2).map((id) => quotes.get(id) && <q key={id}>{quotes.get(id)}</q>)}
          </li>
        ))}
      </ol>
    </section>
  );
}

// ---------- forecast (S11) ----------
export function ForecastView({ f }: { f: Forecast }) {
  const picks = f.winner === 'none' ? 'The simulation picks no clear winner.' : `The simulation picks ${f.winner}.`;
  const pooled = pooledRate(f); // the rate the report's level check uses, so the report's number appears here first
  return (
    // A sealed ticket: what was forecast, for which exact words (fingerprints), and when it was logged.
    <div className="forecast ticket">
      <p className="ticket-head">
        <span className="stamp">Frozen</span>
        <span>{f.frozen ? `Logged ${fmtTime(f.frozen.frozenAt)}, before any visitor` : 'Logged on our server when you publish, before any visitor'}</span>
      </p>
      <dl className="rates rates-row">
        {(['A', 'B'] as const).map((v) => (
          <div key={v} className="rate">
            <dt>Version {v}, simulated</dt>
            <dd>
              <span className="rate-mid">{pct(f.rates[v].mid)}</span>
              <span className="rate-range">
                {f.repeats.length} runs: {rangeText(f.rates[v])}
              </span>
              <span className="rate-n">fingerprint {shortFingerprint(f.fingerprints[v])}</span>
            </dd>
          </div>
        ))}
      </dl>
      <p>
        Both versions, pooled: {pct(pooled.mid)} simulated ({f.repeats.length} runs: {rangeText(pooled)}). {picks} Chance B beats A with simulated people:{' '}
        {chancePct(f.chanceBBeatsA)} (we call it at 95%). Target before sharing: {pct(f.target)} sign-ups.
      </p>
      <p className="ticket-note">
        The spread across runs is simulation noise, not a promise about real people. {f.personaCount} simulated people, {f.model}.
      </p>
    </div>
  );
}

// ---------- report (S15) ----------
const LEVEL: Record<Report['level']['verdict'], string> = {
  'ran-hot': 'The simulation ran hot this time.',
  'ran-cold': 'The simulation ran cold this time.',
  'within-range': 'Within range.',
  'within-range-wide': 'Within range, but the range is wide.',
  'not-yet': 'Too few visitors for a real rate yet.',
};

/** The level check: the report's lead block, also the payoff card at the end of Practice and the example's short version. */
export function LevelCheck({ r, f, id = 'level-h', heading = 'How far off was the level?' }: { r: Report; f: Forecast; id?: string; heading?: string }) {
  const visitors = r.real.A.visitors + r.real.B.visitors;
  const signups = r.real.A.signups + r.real.B.signups;
  return (
    <section className="block" aria-labelledby={id}>
      <h3 id={id}>{heading}</h3>
      <p className="report-lead">{LEVEL[r.level.verdict]}</p>
      <p>
        Simulated over {f.repeats.length} runs: {simRatesText(f)}.{' '}
        {r.level.real
          ? `Real: ${pct(r.level.real.mid)} of ${visitors} visitors (likely ${rangeText(r.level.real)}).`
          : `Real: ${visitors} visitors, ${signups} sign-ups. Too early for a rate.`}
      </p>
      <LevelChart sim={r.level.simulated} real={r.level.real} />
    </section>
  );
}

export function ReportView({ run }: { run: Run }) {
  const r = run.report;
  const f = run.forecast;
  if (!r || !f) return null;
  return (
    <div className="report">
      <LevelCheck r={r} f={f} />
      <section className="block" aria-labelledby="winner-h">
        <h3 id="winner-h">Did the simulation pick the winner?</h3>
        {r.stage === 'counts-only' ? (
          // Spec §7: counts only, no percentages, under 50 visitors per version.
          <>
            <p className="report-lead">Not called yet.</p>
            <p>
              Too few visitors to compare the versions yet: A {r.real.A.signups} of {r.real.A.visitors}, B {r.real.B.signups} of {r.real.B.visitors}. We
              compare from {STAGE.countsOnlyBelow} visitors per version. The simulation picked {r.winner.simPicked === 'none' ? 'no clear winner' : r.winner.simPicked}.
            </p>
          </>
        ) : (
          <>
            <p className="report-lead">
              {r.winner.verdict === 'yes' ? 'Yes.' : r.winner.verdict === 'no' ? 'No.' : 'Not called yet.'}{' '}
              {r.winner.chanceBBeatsA !== null && `Chance B beats A with real visitors: ${chancePct(r.winner.chanceBBeatsA)} (we call it at 95%).`}
            </p>
            <p>
              A: {r.real.A.signups} of {r.real.A.visitors}. B: {r.real.B.signups} of {r.real.B.visitors}. The simulation picked{' '}
              {r.winner.simPicked === 'none' ? 'no clear winner' : r.winner.simPicked}.
              {r.winner.visitorsStillNeeded !== null && r.winner.verdict === 'not-called-yet' && <> About {r.winner.visitorsStillNeeded} more visitors needed to call it.</>}
            </p>
          </>
        )}
      </section>
      <section className="block" aria-labelledby="target-h">
        <h3 id="target-h">Target and traffic</h3>
        <p>
          Target {pct(r.target.rate)}: {r.target.hit === null ? 'too early to say.' : r.target.hit ? 'hit so far.' : 'missed so far.'}{' '}
          Traffic: {r.bySource.map((s) => `${s.source} ${s.visitors}`).join(', ')}. Friend traffic runs warm.
          {r.flagged > 0 && <> {r.flagged} views or sign-ups were flagged by the rate rules and left out.</>}
        </p>
        <p className="muted">Emails are not verified. Snapshot taken {fmtTime(r.capturedAt)}.</p>
      </section>
      {r.nextTests && (
        <section className="block" aria-labelledby="next-h">
          <h3 id="next-h">Next tests to try</h3>
          <p className="prose">{r.nextTests}</p>
        </section>
      )}
      <p className="honesty">
        Simulated people are not real people. The forecast was logged on {f.frozen ? fmtTime(f.frozen.frozenAt) : 'publish'}, before the page went live.
      </p>
    </div>
  );
}

/**
 * The result screen: the frozen simulated rate and the real one as two circles sized to the numbers (by area), the Frozen
 * stamp, and the level verdict as one huge line. Under 50 visitors per version the real side shows counts only.
 */
export function ResultView({ r, f, as: H = 'h2', id, children }: { r: Report; f: Forecast; as?: 'h1' | 'h2'; id?: string; children?: ReactNode }) {
  const sim = pooledRate(f);
  const real = r.level.real;
  const visitors = r.real.A.visitors + r.real.B.visitors;
  const signups = r.real.A.signups + r.real.B.signups;
  const big = Math.max(sim.mid, real?.mid ?? 0) || 1;
  const size = (x: number) => Math.max(0.36, Math.sqrt(x / big)).toFixed(3);
  const days = f.frozen ? Math.max(0, Math.round((Date.parse(r.capturedAt) - Date.parse(f.frozen.frozenAt)) / 86_400_000)) : null;
  return (
    <div className="result">
      <div className="dots" style={{ '--sim': real && real.mid > sim.mid ? size(sim.mid) : 1, '--real': real ? size(real.mid) : 0.6 } as CSSProperties}>
        <div className="circ circ-sim">
          <span className="sr">Both versions pooled, simulated: </span>
          <strong>{pct(sim.mid)}</strong>
          <Tag>Simulated</Tag>
          <small>{rangeText(sim)}</small>
        </div>
        <div className="circ circ-real">
          <strong>{real ? pct(real.mid) : signups}</strong>
          {!real && <small>{signups === 1 ? 'sign-up' : 'sign-ups'}</small>}
          <Tag>Real: {visitors} visitors</Tag>
        </div>
        <span className="vs" aria-hidden="true">
          vs
        </span>
        {f.frozen && <span className="stamp">Frozen {dayMonth(f.frozen.frozenAt)}</span>}
      </div>
      <div className="res-verdict">
        <Tag tone="lemon" size="lg">
          {days === null ? 'Snapshot' : days === 0 ? 'Same day' : `${days} ${days === 1 ? 'day' : 'days'} later`}
        </Tag>
        <H id={id} className="verdict-line">
          {LEVEL[r.level.verdict]}
        </H>
        {children}
      </div>
    </div>
  );
}

/** The level check as a picture: the frozen simulated range against the real range, on one scale. Text above says the same. */
function LevelChart({ sim, real }: { sim: RateRange; real: RateRange | null }) {
  const top = Math.max(0.05, sim.high, real?.high ?? 0);
  const max = Math.ceil((top * 1.1) / 0.05) * 0.05;
  const at = (v: number) => `${(v / max) * 100}%`;
  const row = (label: string, r: RateRange, cls: string) => (
    <li className={cls}>
      <span>{label}</span>
      <span className="level-track">
        <span className="level-span" style={{ left: at(r.low), width: `calc(${at(r.high)} - ${at(r.low)})` }} />
        <span className="level-mid" style={{ left: at(r.mid) }} />
      </span>
    </li>
  );
  return (
    <ul className="level-chart" aria-hidden="true">
      {row('Both versions, pooled (simulated)', sim, 'level-sim')}
      {real ? row('Real visitors', real, 'level-real') : <li className="level-real"><span>Real visitors</span><span className="muted">not enough visitors yet</span></li>}
      <li>
        <span />
        <span className="level-scale">
          <span>0%</span>
          <span>{pct(max / 2)}</span>
          <span>{pct(max)}</span>
        </span>
      </li>
    </ul>
  );
}

export function PlaceholderBanner() {
  return (
    <p className="placeholder" role="note">
      <strong>Placeholder data.</strong> This run was generated to build the screens. No model ran and every quote and number is made up. Real recorded runs
      replace it before release.
    </p>
  );
}

export function recordedLine(run: Run) {
  return `Recorded run, ${run.models.crowd === run.models.writer ? run.models.crowd : `${run.models.writer} and ${run.models.crowd}`}, ${fmtDate(run.createdAt)}.`;
}
