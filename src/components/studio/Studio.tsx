'use client';
// The studio run (S5-S11) as full-screen story cards, one thing per screen. Owner: studio builder. Drives src/engine
// (createEngine) and folds its RunEvents into state; the engine saves the Run to IndexedDB after every step, so
// /studio/?run=<id> resumes. The key goes only into the provider from src/llm.ts (straight to Anthropic); Practice uses
// the mock provider and needs no key.
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { MODELS, RUN_LIMITS } from '@/config/app';
import type { RunEvent, Step } from '@/contracts/events';
import { ProviderError, type Provider } from '@/contracts/provider';
import type { Grill, Idea, Run } from '@/contracts/run';
import { createEngine, type Engine } from '@/engine/engine';
import { forgetKey, loadKey, looksLikeKey, rememberKey } from '@/engine/key';
import { browserStore } from '@/engine/store';
import { checkKey, createAnthropicProvider } from '@/llm';
import { createMockProvider } from '@/providers/mock';
import { host, usd } from '../numbers';
import { BriefView, ResearchView, SourceList } from '../RunViews';
import { Sheet, SheetButton } from '../ui/Sheet';
import { StoryBars } from '../ui/StoryBars';
import { Tag, sticker } from '../ui/Sticker';
import { ComplaintPicker, FixStep, LaunchStep, PublishStep, RehearsalStep, toneOf, type Lead } from './Stages';
import './studio.css';

export type Mode = 'anthropic' | 'mock';
export type Act = (label: string, fn: () => Promise<unknown>, after?: () => void) => void;
export type StageProps = { run: Run; engine: Engine; act: Act; busy: string | null; go: (i: number) => void; mode: Mode };

const STEPS = ['Key', 'Idea', 'Brief', 'Pages', 'Rehearsal', 'Fix', 'Publish'];
const STEPS_DONE = [...STEPS.slice(0, 6), 'Report'];

/** The furthest step a run has reached. */
function reached(run: Run | null, mode: Mode | null): number {
  if (!mode) return 0;
  if (!run) return 1;
  if (run.idea.grill && !run.idea.grill.confirmed) return 1;
  if (!run.variants) return 2;
  if (!run.rounds.length) return 3;
  const last = run.rounds[run.rounds.length - 1];
  if (!last.finishedAt || !last.objections) return 4;
  if (!run.forecast) return 5;
  return 6;
}

type Progress = { step: Step; status: 'started' | 'done' | 'failed'; note?: string };

export function Studio({ lead = null, children }: { lead?: Lead; children?: ReactNode }) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [view, setView] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ message: string; retry?: () => void } | null>(null);
  const [progress, setProgress] = useState<Progress[]>([]);
  const [engine, setEngine] = useState<Engine | null>(null);
  const [store] = useState(() => (typeof window === 'undefined' ? null : browserStore()));

  const makeEngine = useCallback((m: Mode, key?: string) => {
    // A saved key-run opened without a key stays readable; any model call stops before the network and says what to do.
    const noKey: Provider = {
      id: 'anthropic',
      models: MODELS,
      complete: () => Promise.reject(new ProviderError('no-key', 'Paste your Anthropic key on the Key step to continue this run. Nothing was sent.')),
    };
    const provider = m === 'mock' ? createMockProvider({ seed: Date.now(), delayMs: 400 }) : key ? createAnthropicProvider({ key }) : noKey;
    const e = createEngine({
      provider,
      store: store ?? undefined,
      onEvent: (e: RunEvent, r: Run) => {
        if (e.type === 'step') setProgress((p) => [...p.slice(-30), { step: e.step, status: e.status, note: e.note }]);
        setRun(r);
      },
    });
    setEngine(e);
    setMode(m);
    return e;
  }, [store]);

  const act: Act = useCallback((label, fn, after) => {
    const attempt = () => {
      setBusy(label);
      setError(null);
      fn()
        .then(() => after?.())
        .catch((err: unknown) => {
          const stopped = err instanceof ProviderError && err.kind === 'aborted';
          setError({
            message: String((err as Error)?.message ?? err),
            retry: () => {
              engine?.retry();
              attempt();
            },
          });
          if (stopped) setProgress((p) => [...p, { step: 'research', status: 'failed', note: 'Stopped.' }]);
        })
        .finally(() => setBusy(null));
    };
    attempt();
  }, [engine]);

  // Go starts the run with Grill Me: questions come on the Idea step; research starts once the founder confirms the summary.
  const startIdea = useCallback(
    (e: Engine, idea: Idea) =>
      act('Thinking', async () => {
        const r = await e.start({ ...idea, grill: { turns: [], draft: null, confirmed: false } });
        history.replaceState(null, '', `/studio/?run=${encodeURIComponent(r.id)}`);
        await e.grill();
      }),
    [act],
  );
  const confirmIdea = useCallback(
    (e: Engine, draft: NonNullable<Grill['draft']>) =>
      act('Researching', async () => {
        await e.confirmGrill(draft);
        setView(2);
        await e.research();
        await e.brief();
      }),
    [act],
  );

  // Resume /studio/?run=<id> from this browser; /studio/?practice=1 (the home page's no-key button) starts Practice.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const id = q.get('run');
    if (!id && q.get('practice') === '1') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the query string is read after hydration
      const e = makeEngine('mock');
      const idea = q.get('idea');
      history.replaceState(null, '', '/studio/');
      setView(1);
      // The home page's Go: research starts at once on the typed idea, or on the sample when the box was empty.
      if (idea !== null) startIdea(e, idea.trim() ? { text: idea.trim(), audience: '', price: '' } : SAMPLE);
      return;
    }
    if (!id || !store) return;
    store.get(id).then((saved) => {
      if (!saved) return setError({ message: 'That run is not saved in this browser. Start a new one, or import its run.json in My runs.' });
      const key = loadKey()?.key;
      const e = makeEngine(saved.provider, key);
      const r = e.load(saved);
      setView(reached(r, saved.provider));
      if (saved.provider === 'anthropic' && !key) setError({ message: 'This run used an Anthropic key. You can read it now; paste the key on the Key step to continue it.' });
    });
  }, [makeEngine, store, startIdea]);

  const top = reached(run, mode);
  const go = (i: number) => {
    setView(i);
    window.scrollTo({ top: 0 });
  };
  const props = run && engine && mode ? { run, engine, act, busy, go, mode } : null;
  const last = run?.rounds[run.rounds.length - 1];

  return (
    <main className="studio" data-tone={toneOf(view, run)}>
      {children}
      <div className="studio-top">
        <StoryBars
          steps={view === 6 && run?.report ? STEPS_DONE : STEPS}
          current={view}
          reached={top}
          onPick={go}
          progress={view === 4 && last && run ? Math.min(1, last.reactions.length / Math.max(1, run.personas.length * 2)) : undefined}
        />
        <div className="studio-tools">
          {busy && (
            <div className="busy">
              <span className="busy-dot" aria-hidden="true" />
              <span role="status">{busy}...</span>
              {run && mode === 'anthropic' && (
                <Tag>
                  {usd(run.usage.costUsd)} of {usd(RUN_LIMITS.hardStopUsd)}
                </Tag>
              )}
              <button type="button" className={sticker('white', 'sm')} onClick={() => engine?.abort()}>
                Stop
              </button>
            </div>
          )}
          {mode === 'mock' && (
            <SheetButton label="Practice" size="sm" title="Practice mode">
              <p>Canned answers from a stand-in model, not about your idea.</p>
              <p>No key, no cost, and nothing is sent to Anthropic.</p>
            </SheetButton>
          )}
        </div>
      </div>
      {error && (
        <div className="error-box" role="alert">
          <p>{error.message}</p>
          {error.retry && run && (
            <button type="button" className={sticker('white', 'sm')} onClick={error.retry}>
              Try again
            </button>
          )}
        </div>
      )}

      {view === 0 && (
        <KeyStep
          onReady={(m, key) => {
            const e = makeEngine(m, key);
            // A key pasted for an opened key-run continues that run; practice and new keys start fresh.
            if (run && m === 'anthropic' && run.provider === 'anthropic') {
              setError(null);
              go(reached(e.load(run), m));
              return;
            }
            setRun(null);
            setProgress([]);
            history.replaceState(null, '', '/studio/');
            go(1);
          }}
        />
      )}
      {view === 1 && mode && (run?.idea.grill && !run.idea.grill.confirmed && engine ? (
        <GrillStep
          grill={run.idea.grill}
          busy={busy}
          onAnswer={(answer) => act('Thinking', () => engine.grill({ answer }))}
          onFinish={() => act('Summing up', () => engine.grill({ finish: true }))}
          onConfirm={(draft) => confirmIdea(engine, draft)}
        />
      ) : (
        <IdeaStep busy={busy} mode={mode} onStart={(idea) => startIdea(engine!, idea)} />
      ))}
      {view === 2 && props && <ResearchStep {...props} progress={progress} />}
      {view === 3 && props && <LaunchStep {...props} />}
      {view === 4 && props && <RehearsalStep {...props} />}
      {view === 5 && props && <FixStep {...props} />}
      {view === 6 && props && <PublishStep {...props} lead={lead} progress={progress} />}
      <p className="honest">Simulated people are not real people.</p>
    </main>
  );
}

// ---------- S5 key: Practice first, your own key second ----------
function KeyStep({ onReady }: { onReady: (m: Mode, key?: string) => void }) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState('');
  const [remember, setRemember] = useState(false);
  const [state, setState] = useState<{ kind: 'idle' | 'checking' | 'ok' | 'error'; text?: string }>({ kind: 'idle' });

  useEffect(() => {
    const saved = loadKey();
    if (saved) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- browser storage is read after hydration
      setKey(saved.key);
      setRemember(saved.remembered);
      setState({ kind: 'ok', text: 'A key is saved in this browser.' });
    }
  }, []);

  const bad = () => setState({ kind: 'error', text: 'That does not look like an Anthropic API key. Keys start with sk-ant-.' });
  async function check() {
    if (!looksLikeKey(key)) return bad();
    rememberKey(key, remember);
    setState({ kind: 'checking' });
    try {
      const u = await checkKey(key.trim());
      setState({ kind: 'ok', text: `This key works, and web search is on. The check cost ${usd(u.costUsd)}.` });
    } catch (e) {
      setState({ kind: 'error', text: e instanceof ProviderError ? e.message : 'The check did not go through. Try again.' });
    }
  }

  return (
    <section className="scr" aria-labelledby="key-h">
      <h1 id="key-h" className="mega">
        Practice first.
      </h1>
      <div className="row key-row">
        <span className="key-practice">
          <button type="button" className={sticker('pink', 'lg')} onClick={() => onReady('mock')}>
            Practice with canned answers
          </button>
          <Tag tone="violet" size="lg">
            No key, no cost
          </Tag>
        </span>
        <button type="button" className={sticker('white')} aria-haspopup="dialog" onClick={() => setOpen(true)}>
          Bring your Anthropic key
        </button>
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title="Your Anthropic key">
        <form
          className="form-grid"
          onSubmit={(e) => {
            e.preventDefault();
            if (!looksLikeKey(key)) return bad();
            rememberKey(key, remember);
            onReady('anthropic', key.trim());
          }}
        >
          <label className="field">
            <span>Anthropic API key</span>
            <input type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-..." />
          </label>
          <label className="check">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            <span>Remember on this device for {RUN_LIMITS.keyMemoryDays} days</span>
          </label>
          <div className="btn-row">
            <button type="submit" className={sticker('pink', 'sm')} disabled={!key}>
              Use this key
            </button>
            <button type="button" className={sticker('white', 'sm')} onClick={check} disabled={!key || state.kind === 'checking'}>
              {state.kind === 'checking' ? 'Checking...' : 'Check key'}
            </button>
            <button
              type="button"
              className={sticker('white', 'sm')}
              onClick={() => {
                forgetKey();
                setKey('');
                setRemember(false);
                setState({ kind: 'idle', text: 'Key forgotten.' });
              }}
            >
              Forget key
            </button>
          </div>
          {state.text && (
            <p role={state.kind === 'error' ? 'alert' : 'status'} className={state.kind === 'error' ? 'field-error' : undefined}>
              {state.text}
            </p>
          )}
        </form>
        <details className="fold">
          <summary>Before you paste</summary>
          <ul>
            <li>Make a new key with a $5 spend limit for this, and delete it after.</li>
            <li>It stays in this browser and goes only to Anthropic&apos;s API, straight from this page.</li>
            <li>Browser extensions can read any page, including this one.</li>
            <li>&quot;Check key&quot; makes one tiny call and one web search, so a key with search off fails here, not halfway.</li>
            <li>
              Research and writing use {MODELS.writer}; the crowd uses {MODELS.crowd}. A run stops by itself at {usd(RUN_LIMITS.hardStopUsd)}.
            </li>
          </ul>
        </details>
      </Sheet>
    </section>
  );
}

// ---------- S6 idea: one box ----------
const SAMPLE = { text: 'Reminders and a small hold fee for independent hair stylists who lose bookings to no-shows.', audience: 'Independent hair stylists', price: '$12 a month' };

function IdeaStep({ busy, mode, onStart }: { busy: string | null; mode: Mode; onStart: (idea: Idea) => void }) {
  // Practice answers are canned whatever the idea, so the box starts filled: one tap to go on.
  const start = mode === 'mock' ? SAMPLE : { text: '', audience: '', price: '' };
  const [text, setText] = useState(start.text);
  const [audience, setAudience] = useState(start.audience);
  const [price, setPrice] = useState(start.price);
  const ok = !busy && text.trim().length >= 10;
  return (
    <section className="scr" aria-labelledby="idea-h">
      <h1 id="idea-h" className="mega">
        What&apos;s the idea?
      </h1>
      <form
        className="idea-box"
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) onStart({ text: text.trim(), audience: audience.trim(), price: price.trim() });
        }}
      >
        <label className="sr" htmlFor="idea-text">
          Your idea in 1-3 sentences
        </label>
        <textarea
          id="idea-text"
          rows={3}
          value={text}
          maxLength={600}
          required
          placeholder="Who has the problem, and what would you build?"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <button type="submit" className={`${sticker('lemon')} go`} aria-label="Go: Grill Me on this idea" disabled={!ok}>
          Go
        </button>
        <Tag tone="violet" size="lg">
          The crowd sees only the pages
        </Tag>
      </form>
      <div className="row">
        <SheetButton label="Who and price" size="sm" title="Who and price">
          <div className="form-grid">
            <label className="field">
              <span>Who has the problem? (optional)</span>
              <input value={audience} maxLength={200} onChange={(e) => setAudience(e.target.value)} />
            </label>
            <label className="field">
              <span>Planned price (optional)</span>
              <input value={price} maxLength={60} onChange={(e) => setPrice(e.target.value)} placeholder="$9 a month" />
            </label>
          </div>
        </SheetButton>
      </div>
    </section>
  );
}

// ---------- Grill Me: one question per screen, then the summary to confirm ----------
function GrillStep({
  grill,
  busy,
  onAnswer,
  onFinish,
  onConfirm,
}: {
  grill: Grill;
  busy: string | null;
  onAnswer: (answer?: string) => void;
  onFinish: () => void;
  onConfirm: (draft: NonNullable<Grill['draft']>) => void;
}) {
  if (grill.draft) return <GrillSummary draft={grill.draft} busy={busy} onConfirm={onConfirm} />;
  const last = grill.turns.at(-1);
  const open = last && !last.a ? last : null;
  const answered = grill.turns.filter((t) => t.a).length;
  return (
    <section className="scr" aria-labelledby="grill-h">
      <Tag tone="violet" size="lg">
        Grill Me {open ? answered + 1 : answered + (busy ? 1 : 0)} of up to {RUN_LIMITS.grillQuestions}
      </Tag>
      <h1 id="grill-h" className="grill-q" aria-live="polite">
        {open ? open.q : busy ? 'Thinking...' : 'No question yet.'}
      </h1>
      {open && <GrillAnswer key={grill.turns.length} suggested={open.suggested} busy={busy} onAnswer={onAnswer} />}
      <div className="row">
        {!open && !busy && (
          <button type="button" className={sticker('lemon')} onClick={() => onAnswer()}>
            Ask the next question
          </button>
        )}
        {answered > 0 && (
          <button type="button" className={sticker('white', 'sm')} disabled={!!busy} onClick={onFinish}>
            That&apos;s enough, run it
          </button>
        )}
      </div>
    </section>
  );
}

function GrillAnswer({ suggested, busy, onAnswer }: { suggested: string; busy: string | null; onAnswer: (answer: string) => void }) {
  const [text, setText] = useState('');
  const ok = !busy && text.trim().length > 0;
  return (
    <>
      {suggested && (
        <button type="button" className={`${sticker('lemon', 'lg')} grill-suggest`} disabled={!!busy} onClick={() => onAnswer(suggested)}>
          <span className="grill-yes">Yes:</span> {suggested}
        </button>
      )}
      <form
        className="idea-box grill-box"
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) onAnswer(text.trim());
        }}
      >
        <label className="sr" htmlFor="grill-a">
          Your answer
        </label>
        <textarea
          id="grill-a"
          rows={2}
          value={text}
          maxLength={400}
          placeholder={suggested ? 'Or say it your way' : 'Your answer'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <button type="submit" className={`${sticker('pink')} go`} aria-label="Send my answer" disabled={!ok}>
          Go
        </button>
      </form>
    </>
  );
}

function GrillSummary({ draft, busy, onConfirm }: { draft: NonNullable<Grill['draft']>; busy: string | null; onConfirm: (d: NonNullable<Grill['draft']>) => void }) {
  const [d, setD] = useState(draft);
  const set = (k: keyof typeof d) => (e: { target: { value: string } }) => setD({ ...d, [k]: e.target.value });
  const ok = !busy && d.text.trim().length >= 10 && d.understanding.trim().length > 0;
  return (
    <section className="scr" aria-labelledby="sum-h">
      <h1 id="sum-h" className="mega-s">
        Here&apos;s what I understood.
      </h1>
      <form
        className="form-grid grill-sum"
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) onConfirm({ text: d.text.trim(), audience: d.audience.trim(), price: d.price.trim(), understanding: d.understanding.trim() });
        }}
      >
        <label className="field">
          <span>The idea</span>
          <textarea rows={3} maxLength={600} value={d.text} onChange={set('text')} />
        </label>
        <label className="field">
          <span>Who has the problem</span>
          <input maxLength={200} value={d.audience} onChange={set('audience')} />
        </label>
        <label className="field">
          <span>Price</span>
          <input maxLength={60} value={d.price} onChange={set('price')} />
        </label>
        <label className="field">
          <span>The details</span>
          <textarea rows={7} maxLength={1500} value={d.understanding} onChange={set('understanding')} />
        </label>
        <div className="btn-row">
          <button type="submit" className={sticker('pink', 'lg')} disabled={!ok}>
            Run the agents
          </button>
          <Tag>You can still edit this</Tag>
        </div>
      </form>
    </section>
  );
}

// ---------- S7 research, then the brief as cards ----------
const STEP_LABEL: Record<Step, string> = {
  grill: 'Grill Me',
  research: 'Research',
  brief: 'Brief',
  launch: 'Launch kit',
  crowd: 'Crowd',
  objections: 'Objections',
  forecast: 'Forecast',
  publish: 'Publish',
  report: 'Report',
};
const TRACKS = [
  ['market', 'Market'],
  ['past', 'Past tries'],
  ['customers', 'Customers'],
] as const;

function ResearchStep(props: StageProps & { progress: Progress[] }) {
  const { run, engine, act, busy, progress } = props;
  if (run.brief) return <BriefDeck {...props} />;
  const line = progress.filter((p) => p.note || p.status !== 'started').at(-1);
  return (
    <section className="scr loading" aria-labelledby="research-h">
      <div className="loader" aria-hidden="true">
        {(['joined', 'interested', 'asked', 'passed', 'joined'] as const).map((s, i) => (
          <i key={i} className="blob" data-state={s} style={{ '--i': i } as CSSProperties} />
        ))}
      </div>
      <h1 id="research-h" className="mega">
        Digging up real complaints.
      </h1>
      <ul className="tracks-live" aria-label="Research tracks">
        {TRACKS.map(([k, label]) => (
          <li key={k} data-done={run.research[k] ? '' : undefined}>
            {label}
            <span className="sr">{run.research[k] ? ': done' : ': searching'}</span>
          </li>
        ))}
      </ul>
      <p className="live-line" aria-live="polite">
        {line ? `${STEP_LABEL[line.step]}: ${line.note ?? (line.status === 'done' ? 'done' : line.status === 'failed' ? 'failed' : 'working')}` : 'Three searches at once, with sources.'}
      </p>
      {!busy && (
        <div className="row">
          <button type="button" className={sticker('lemon')} onClick={() => act('Researching', async () => (await engine.research(), await engine.brief()))}>
            Continue the research
          </button>
        </div>
      )}
    </section>
  );
}

/** Source hosts for a claim, as links: the S-numbers of the brief, said plainly. */
function Hosts({ run, ids }: { run: Run; ids: string[] }) {
  const list = ids.map((id) => run.sources.find((s) => s.id === id)).filter((s) => s !== undefined);
  if (!list.length) return <span className="guess">model&apos;s guess</span>;
  return (
    <>
      {list.map((s) => (
        <a key={s.id} className="src" href={s.url} target="_blank" rel="noopener noreferrer">
          {host(s.url)}
        </a>
      ))}
    </>
  );
}

const CARDS = 4;
function BriefDeck({ run, engine, act, busy, go }: StageProps) {
  const brief = run.brief!;
  const deck = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const to = (i: number) => {
    const d = deck.current;
    const card = d?.children[i] as HTMLElement | undefined;
    if (!d || !card) return;
    d.scrollTo({ left: card.offsetLeft - d.offsetLeft, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  return (
    <section className="scr" aria-labelledby="brief-h">
      <h1 id="brief-h" className="sr">
        The brief
      </h1>
      <div
        className="deck"
        ref={deck}
        onScroll={(e) => {
          const d = e.currentTarget;
          const stride = (d.children[1] as HTMLElement).offsetLeft - (d.children[0] as HTMLElement).offsetLeft;
          setAt(Math.max(0, Math.min(CARDS - 1, Math.round(d.scrollLeft / stride))));
        }}
      >
        <article className="deck-card" aria-labelledby="bc-sum">
          <h2 id="bc-sum">The brief</h2>
          <p className="brief-summary">{brief.summary}</p>
          <div className="row">
            <SheetButton title="The whole brief">
              <BriefView brief={brief} />
              <h3>Research</h3>
              <ResearchView run={run} />
              <SourceList run={run} />
            </SheetButton>
          </div>
        </article>

        <article className="deck-card" aria-labelledby="bc-comp">
          <h2 id="bc-comp">Competitors</h2>
          {brief.competitors.length ? (
            <ul className="chips">
              {brief.competitors.map((c, i) => (
                <li key={i}>
                  {c.name} {c.price && <Tag tone="lemon">{c.price}</Tag>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="brief-summary">None found.</p>
          )}
          <div className="row">
            <SheetButton title="Competitors and past tries">
              <ul className="detail-list">
                {brief.competitors.map((c, i) => (
                  <li key={i}>
                    <b>{c.name}</b> {c.price} {c.gap} <Hosts run={run} ids={c.sourceIds} />
                  </li>
                ))}
                {brief.pastAttempts.map((p, i) => (
                  <li key={`p${i}`}>
                    <b>{p.name}</b> {p.whatHappened} {p.whyItFailed} <Hosts run={run} ids={p.sourceIds} />
                  </li>
                ))}
              </ul>
            </SheetButton>
          </div>
        </article>

        <article className="deck-card" aria-labelledby="bc-pick">
          <h2 id="bc-pick">Real complaints</h2>
          <ComplaintPicker run={run} engine={engine} act={act} busy={busy} />
        </article>

        <article className="deck-card" aria-labelledby="bc-risk">
          <h2 id="bc-risk">Risks</h2>
          <ul className="chips">
            {brief.risks.map((r, i) => (
              <li key={i}>{r.title}</li>
            ))}
          </ul>
          <div className="row">
            <SheetButton title="Risks, and what to ask real people">
              <ul className="detail-list">
                {brief.risks.map((r, i) => (
                  <li key={i}>
                    <b>{r.title}</b> {r.detail} <Hosts run={run} ids={r.sourceIds} />
                  </li>
                ))}
              </ul>
              <h3>Ask these of real people</h3>
              <ul className="detail-list">
                {brief.questions.map((q, i) => (
                  <li key={i}>{q}</li>
                ))}
              </ul>
            </SheetButton>
          </div>
        </article>
      </div>

      <div className="deck-nav">
        <button type="button" className={`${sticker('white', 'sm')} arrow`} aria-label="Back" disabled={at === 0} onClick={() => to(at - 1)}>
          ←
        </button>
        <span className="deck-count">
          {at + 1} / {CARDS}
        </span>
        <button type="button" className={`${sticker('white', 'sm')} arrow`} aria-label="Next" disabled={at === CARDS - 1} onClick={() => to(at + 1)}>
          →
        </button>
        {run.launch ? (
          <button type="button" className={sticker('pink')} onClick={() => go(3)}>
            See the pages
          </button>
        ) : (
          <button type="button" className={sticker('pink')} disabled={!!busy} onClick={() => act('Writing the launch kit', () => engine.launchKit(), () => go(3))}>
            Write the launch kit
          </button>
        )}
      </div>
    </section>
  );
}
