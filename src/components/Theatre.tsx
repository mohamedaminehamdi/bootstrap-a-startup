'use client';
// The rehearsal workspace (S9) and the example replay (S2): the crowd as blobs, one speech bubble at a time, A and B as
// number stickers, everything else in sheets. Owner: studio builder. Replay mode plays recorded reactions at real speed
// from their `at` timestamps; live mode drips arriving reactions in one at a time (150-400 ms apart). Every number comes
// from code (numbers.ts / the round tally).
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { JUDGE_ANCHORS, type Persona, type Reaction, type Round, type Run } from '@/contracts/run';
import type { VariantId } from '@/contracts/template';
import { BlobCrowd, crowdPerson, who } from './BlobCrowd';
import { OBJECTION_LABEL, SEAT_LABEL, host, liveCounts, pText, pct, rangeText, seatState, usd } from './numbers';
import { Sheet, SheetButton } from './ui/Sheet';
import { Tag, sticker } from './ui/Sticker';
import './studio/studio.css';

export type TheatreProps = {
  run: Run;
  round: Round;
  mode: 'replay' | 'live';
  /** Live only: one in-character call. Resolves when the answer is in run.askWhy. */
  onAskWhy?: (personaId: string, variant: VariantId, question: string) => Promise<void>;
  /** Live only: the $3 stop. */
  capUsd?: number;
  /** Shown at the end of the bar once every reaction is in (the studio's "Fix the pitch"). */
  action?: ReactNode;
};

type ByPerson = Map<string, Partial<Record<VariantId, Reaction>>>;

/** The small word under a speech bubble: what the judge made of it. */
const verdictTag = (p: Persona, r: Reaction) => (r.anchor === 5 ? SEAT_LABEL.joined : r.objection ? OBJECTION_LABEL[r.objection] : SEAT_LABEL[seatState(p, r)]);

export function Theatre({ run, round, mode, onAskWhy, capUsd, action }: TheatreProps) {
  const visible = useVisible(round, mode);
  const [lights, setLights] = useState<VariantId>('A');
  const [open, setOpen] = useState<string | null>(null);

  const people = useMemo(() => new Map(run.personas.map((p) => [p.id, p])), [run.personas]);
  const shown = visible.reactions;
  const byPerson: ByPerson = useMemo(() => {
    const m: ByPerson = new Map();
    for (const r of shown) m.set(r.personaId, { ...m.get(r.personaId), [r.variant]: r });
    return m;
  }, [shown]);
  // Live: final numbers only once the drip has shown every reaction, so the numbers and the crowd agree.
  const finished = mode === 'replay' ? visible.done : round.finishedAt !== null && visible.done;
  const counts = useMemo(() => liveCounts(shown), [shown]);
  const crowd = useMemo(() => run.personas.map((p) => crowdPerson(p, byPerson.get(p.id)?.[lights])), [run.personas, byPerson, lights]);

  // One speech bubble at a time, every few seconds, from a target person who has just reacted to the version on show.
  const voices = useMemo(() => shown.filter((r) => r.variant === lights && people.get(r.personaId)?.target), [shown, lights, people]);
  const latest = useRef(voices);
  useEffect(() => {
    latest.current = voices;
  });
  const [sayId, setSayId] = useState<string | null>(null);
  useEffect(() => {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let n = 0;
    let t: ReturnType<typeof setTimeout>;
    const next = () => {
      const v = latest.current;
      // Mostly the newest reactions; once the round is in, the last 40 in turn.
      if (v.length) setSayId(v[v.length - 1 - ((n++ * 5) % Math.min(v.length, 40))].id);
      t = setTimeout(next, calm ? 5000 : 2600);
    };
    t = setTimeout(next, 900);
    return () => clearTimeout(t);
  }, []);
  const said = sayId ? voices.find((r) => r.id === sayId) : undefined;
  const sayer = said && people.get(said.personaId);
  const say = said && sayer ? { id: sayer.id, text: said.impression, tag: said.anchor === null ? undefined : verdictTag(sayer, said) } : null;

  const total = run.personas.length * 2;
  return (
    <section className="theatre" aria-label={`Round ${round.n}: first impressions from simulated people`}>
      <div className="ws-top">
        <Tag tone="lemon">Round {round.n}</Tag>
        <ul className="ws-legend" aria-label="Colours">
          {(['joined', 'interested', 'asked', 'passed'] as const).map((s) => (
            <li key={s}>
              <i className="blob" data-state={s} aria-hidden="true" />
              {LEGEND[s]}
            </li>
          ))}
        </ul>
        {mode === 'replay' && <ReplayControls {...visible} />}
        <div className="ws-more">
          <SheetButton label="Feed" title="The feed" size="sm">
            <Feed round={round} shown={shown} people={people} elapsed={visible.elapsed} mode={mode} />
          </SheetButton>
          <SheetButton label="Why not" title="What held them back" size="sm">
            <Worries round={round} counts={counts} finished={finished} />
          </SheetButton>
          <SheetButton label="A vs B" title="The same people, both versions" size="sm">
            <Paired round={round} counts={counts} finished={finished} />
          </SheetButton>
          <SheetButton label="Cost" title={mode === 'live' ? 'Cost so far' : 'What this run cost'} size="sm">
            <Cost run={run} capUsd={capUsd} />
          </SheetButton>
        </div>
        {mode === 'live' && (
          // Screen readers hear quarter steps, not 400 updates.
          <p className="sr" role="status">
            {finished ? 'Round finished. Final numbers are in.' : `${Math.floor((shown.length / Math.max(1, total)) * 4) * 25}% of first impressions in.`}
          </p>
        )}
      </div>

      <div className="ws-stage">
        <BlobCrowd people={crowd} say={say} onOpen={setOpen} label={`${run.personas.length} simulated people, reactions to version ${lights}. Arrow keys move, Enter opens a person.`} />
      </div>

      <div className="ws-bar">
        <Numbers round={round} counts={counts} finished={finished} lights={lights} setLights={setLights} />
        {finished && action}
      </div>

      {open && people.get(open) && (
        <PersonSheet run={run} person={people.get(open)!} reactions={byPerson.get(open) ?? {}} onClose={() => setOpen(null)} onAskWhy={mode === 'live' ? onAskWhy : undefined} />
      )}
    </section>
  );
}

const LEGEND = { joined: 'joins', interested: 'maybe', asked: 'asks', passed: 'pass' } as const;

// ---------- timing ----------
function useVisible(round: Round, mode: 'replay' | 'live') {
  const sorted = useMemo(() => (mode === 'replay' ? [...round.reactions].sort((a, b) => a.at - b.at) : round.reactions), [round.reactions, mode]);
  const end = sorted.length ? sorted[sorted.length - 1].at : 0;
  // Replays open on the finished round (so the page reads without JavaScript) and play at real speed on request.
  const [elapsed, setElapsed] = useState(mode === 'replay' ? end + 4000 : 0);
  const [playing, setPlaying] = useState(false);
  const [dripped, setDripped] = useState(mode === 'live' ? 0 : sorted.length);

  useEffect(() => {
    if (mode !== 'replay' || !playing) return;
    const started = performance.now() - elapsed;
    const t = setInterval(() => {
      const now = performance.now() - started;
      setElapsed(Math.min(now, end + 4000));
      if (now >= end + 4000) setPlaying(false);
    }, 150);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restart the clock only on play/pause
  }, [playing, mode, end]);

  // Live: drip one queued reaction every 150-400 ms; jump ahead if the queue grows long, and catch up fast once the round is over.
  const behind = sorted.length - dripped;
  const over = round.finishedAt !== null;
  useEffect(() => {
    if (mode !== 'live' || behind <= 0) return;
    const step = over ? Math.ceil(behind / 4) : behind > 40 ? Math.ceil(behind / 10) : 1;
    const t = setTimeout(() => setDripped((d) => Math.min(sorted.length, d + step)), over ? 120 : 150 + Math.random() * 250);
    return () => clearTimeout(t);
  }, [mode, behind, sorted.length, over]);

  const count = mode === 'replay' ? upperBound(sorted, elapsed) : dripped;
  return {
    reactions: sorted.slice(0, count),
    elapsed: mode === 'replay' ? elapsed : Infinity,
    end,
    done: mode === 'replay' ? count === sorted.length && elapsed >= end : count === sorted.length,
    playing,
    setPlaying,
    setElapsed,
  };
}

function upperBound(sorted: Reaction[], t: number) {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid].at <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function ReplayControls({ elapsed, end, playing, setPlaying, setElapsed }: ReturnType<typeof useVisible>) {
  const atEnd = elapsed >= end;
  return (
    <div className="replay">
      <button
        type="button"
        className={sticker('lemon', 'sm')}
        onClick={() => {
          if (atEnd) setElapsed(0);
          setPlaying(!playing || atEnd);
        }}
      >
        {playing ? 'Pause' : atEnd ? 'Replay at real speed' : 'Play'}
      </button>
      <span className="replay-clock" aria-label={`Recorded time ${clock(elapsed)} of ${clock(end)}`}>
        {clock(Math.min(elapsed, end))} / {clock(end)}
      </span>
      {!atEnd && (
        <button
          type="button"
          className={sticker('white', 'sm')}
          onClick={() => {
            setPlaying(false);
            setElapsed(end + 4000);
          }}
        >
          Show the whole round
        </button>
      )}
    </div>
  );
}

// ---------- A and B as number stickers ----------
type Counts = ReturnType<typeof liveCounts>;
function Numbers({
  round,
  counts,
  finished,
  lights,
  setLights,
}: {
  round: Round;
  counts: Counts;
  finished: boolean;
  lights: VariantId;
  setLights: (v: VariantId) => void;
}) {
  const t = finished ? round.tally : null;
  return (
    <>
      {(['A', 'B'] as const).map((v) => {
        const rate = t ? t[v].joinRate : counts[v].rate;
        const judged = t ? t[v].judged : counts[v].judged;
        const said = judged ? `${pct(rate.mid)} would join (${rangeText(rate)})` : 'being scored';
        return (
          <button
            key={v}
            type="button"
            className="num has-tip"
            aria-pressed={lights === v}
            aria-label={`Version ${v}, simulated: ${said}. Show reactions to version ${v}.`}
            onClick={() => setLights(v)}
          >
            <b aria-hidden="true">{v}</b>
            <strong>{judged ? pct(rate.mid) : '...'}</strong>
            <small>{judged ? rangeText(rate) : 'scoring'}</small>
            <Tag tilt={7}>Simulated</Tag>
            <span className="tip" aria-hidden="true">
              {round.variants[v].copy.headline}
            </span>
          </button>
        );
      })}
    </>
  );
}

// ---------- the sheets ----------
const FEED_MAX = 40;
function Feed({ round, shown, people, elapsed, mode }: { round: Round; shown: Reaction[]; people: Map<string, Persona>; elapsed: number; mode: 'replay' | 'live' }) {
  const target = shown.filter((r) => people.get(r.personaId)?.target);
  const recent = target.slice(-FEED_MAX).reverse();
  const quiet = shown.length - target.length;
  const replies = useMemo(() => {
    const m = new Map<string, Round['replies']>();
    for (const y of round.replies) if (mode === 'live' || y.at <= elapsed) m.set(y.parentId, [...(m.get(y.parentId) ?? []), y]);
    return m;
  }, [round.replies, elapsed, mode]);
  if (!recent.length) return <p>First impressions appear here as they come in.</p>;
  return (
    <>
      <ol className="feed-list">
        {recent.map((r) => {
          const p = people.get(r.personaId)!;
          const kids = replies.get(r.id) ?? [];
          return (
            <li key={r.id}>
              <span className="feed-who">
                <i className="blob" data-state={seatState(p, r)} aria-hidden="true" /> {who(crowdPerson(p))} <Tag>saw {r.variant}</Tag>
              </span>
              <p>{r.impression}</p>
              <p className="feed-act">{r.anchor === null ? 'Being scored' : JUDGE_ANCHORS[r.anchor]}</p>
              {kids.map((y) => (
                <p key={y.id} className="feed-reply">
                  <b>{people.get(y.personaId)?.label ?? 'Someone'}</b> {y.text}
                </p>
              ))}
            </li>
          );
        })}
      </ol>
      <p className="small">
        Newest first. {quiet} reactions from people outside the audience are counted, not quoted. Replies add colour only and are never counted.
      </p>
    </>
  );
}

const WORRY_TONES = ['var(--pink)', 'var(--sky)', 'var(--orange)', '#fff', 'var(--lav)'];
function Worries({ round, counts, finished }: { round: Round; counts: Counts; finished: boolean }) {
  const t = finished ? round.tally : null;
  const list = (t ? t.objections : counts.objections).filter((o) => o.tag !== 'not-for-me').slice(0, 5);
  const max = Math.max(1, ...list.map((o) => o.count));
  return (
    <>
      {list.length ? (
        <ul className="worries">
          {list.map((o, i) => (
            <li key={o.tag} style={{ '--f': `${1.1 + (o.count / max) * 1.4}rem`, '--c': WORRY_TONES[i], '--r': `${i % 2 ? 2 : -3}deg` } as CSSProperties}>
              {OBJECTION_LABEL[o.tag]} <b>{o.count}</b>
            </li>
          ))}
        </ul>
      ) : (
        <p>No objections yet.</p>
      )}
      {t?.price && (
        <p>
          Would pay {t.price.low} to {t.price.high}, from {t.price.answers} answers. The weakest signal: simulated people are poor at judging price.
        </p>
      )}
      <p>
        <Tag>Simulated</Tag> Counted by code, both versions.
      </p>
    </>
  );
}

function Paired({ round, counts, finished }: { round: Round; counts: Counts; finished: boolean }) {
  const t = finished ? round.tally : null;
  const onlyA = t ? t.paired.onlyA : counts.onlyA;
  const onlyB = t ? t.paired.onlyB : counts.onlyB;
  const skipped = round.skipped.A + round.skipped.B;
  return (
    <>
      <p>
        {onlyB} {onlyB === 1 ? 'person' : 'people'} would join B but not A. {onlyA} the other way.
      </p>
      {t && (
        <p className="sheet-lead">
          {t.paired.verdict === 'no-clear-winner' ? 'No clear winner with simulated people.' : `${t.paired.verdict} did better with simulated people (${pText(t.paired.p)}).`}
        </p>
      )}
      <p>Each person saw each version alone, in a separate call with no memory of the other.</p>
      {skipped > 0 && (
        <p>
          {skipped} {skipped === 1 ? 'answer was' : 'answers were'} unusable and left out.
        </p>
      )}
      <p className="small">{round.model}</p>
    </>
  );
}

function Cost({ run, capUsd }: { run: Run; capUsd?: number }) {
  return (
    <>
      <p className="sheet-big">{usd(run.usage.costUsd)}</p>
      {capUsd !== undefined && (
        <>
          <meter className="cost-meter" min={0} max={capUsd} value={run.usage.costUsd} aria-label="Cost against the stop" />
          <p>The run stops by itself at {usd(capUsd)}.</p>
        </>
      )}
    </>
  );
}

// ---------- one person ----------
function PersonSheet({
  run,
  person,
  reactions,
  onClose,
  onAskWhy,
}: {
  run: Run;
  person: Persona;
  reactions: Partial<Record<VariantId, Reaction>>;
  onClose: () => void;
  onAskWhy?: TheatreProps['onAskWhy'];
}) {
  const complaint = run.brief?.complaints.find((c) => c.id === person.complaintId);
  const source = complaint ? run.sources.find((s) => s.id === complaint.sourceId) : undefined;
  const answers = run.askWhy.filter((a) => a.personaId === person.id);
  const { age, personality } = person.traits;
  return (
    <Sheet open onClose={onClose} title={person.label}>
      <p className="person-tags">
        <Tag tone="violet">Simulated</Tag>
        {age && <Tag tone="sky">{age}</Tag>}
        {personality && <Tag tone="pink">{personality}</Tag>}
        {!person.target && <Tag>not the target</Tag>}
      </p>

      {complaint && source ? (
        <figure className="seed-card">
          <blockquote>{complaint.quote}</blockquote>
          <figcaption>
            <a href={source.url} target="_blank" rel="noopener noreferrer">
              {host(source.url)}
            </a>
            <span className="small"> Inspired by this public post. Its author did not say anything below.</span>
          </figcaption>
        </figure>
      ) : (
        <p className="small">Not the target: added because most real visitors do not have the problem.</p>
      )}

      <div className="said">
        {(['A', 'B'] as const).map((v) => {
          const r = reactions[v];
          return (
            <section key={v} className="said-v" aria-label={`On version ${v}`}>
              <b className="said-letter" aria-hidden="true">
                {v}
              </b>
              {r ? (
                <>
                  <p>{r.impression}</p>
                  <Tag tone={r.anchor === 5 ? 'lemon' : 'white'}>{r.anchor === null ? 'being scored' : JUDGE_ANCHORS[r.anchor]}</Tag>
                </>
              ) : (
                <p className="small">No reaction yet.</p>
              )}
            </section>
          );
        })}
      </div>

      <details className="fold">
        <summary>More about them</summary>
        <p>
          Today: {person.workaround}. Would stop them: {person.worry}. Budget {person.traits.budget}, scepticism {person.traits.scepticism}, came from{' '}
          {person.traits.channel}.
        </p>
        {(['A', 'B'] as const).map((v) => {
          const r = reactions[v];
          return r ? (
            <p key={v}>
              On {v}: {r.intent}
              {r.objection ? ` (${OBJECTION_LABEL[r.objection]})` : ''}
              {r.price ? ` A bargain at ${r.price.bargain}, getting expensive at ${r.price.expensive}.` : ''}
            </p>
          ) : null;
        })}
      </details>

      <section className="askwhy" aria-label="Ask why">
        {answers.map((a, i) => (
          <div key={i} className="askwhy-item">
            <p className="askwhy-q">
              {a.variant}: {a.question}
            </p>
            <p>{a.answer}</p>
          </div>
        ))}
        {onAskWhy ? (
          <AskForm onAsk={(q, v) => onAskWhy(person.id, v, q)} />
        ) : (
          <p className="small">{answers.length ? 'Recorded answers from this run. ' : ''}Asking your own questions needs the studio.</p>
        )}
      </section>
    </Sheet>
  );
}

function AskForm({ onAsk }: { onAsk: (question: string, v: VariantId) => Promise<void> }) {
  const [q, setQ] = useState('Why did you react that way?');
  const [v, setV] = useState<VariantId>('A');
  const [state, setState] = useState<'idle' | 'asking' | 'error'>('idle');
  return (
    <form
      className="askwhy-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setState('asking');
        try {
          await onAsk(q.trim(), v);
          setState('idle');
        } catch {
          setState('error');
        }
      }}
    >
      <label className="field">
        <span>Your question</span>
        <input value={q} maxLength={300} onChange={(e) => setQ(e.target.value)} required />
      </label>
      <div className="btn-row">
        {(['A', 'B'] as const).map((x) => (
          <button key={x} type="button" className={sticker(v === x ? 'violet' : 'white', 'sm')} aria-pressed={v === x} onClick={() => setV(x)}>
            About {x}
          </button>
        ))}
        <button type="submit" className={sticker('pink', 'sm')} disabled={state === 'asking' || !q.trim()}>
          {state === 'asking' ? 'Asking...' : 'Ask why'}
        </button>
      </div>
      {state === 'error' && <p role="alert">That call did not go through. Try again.</p>}
    </form>
  );
}
