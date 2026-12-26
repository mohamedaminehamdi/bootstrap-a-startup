'use client';
// Studio steps S8-S11 and S15 as story cards, plus the complaint picker (S7). Owner: studio builder.
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { RUN_LIMITS } from '@/config/app';
import type { RpcResult } from '@/contracts/api';
import type { Forecast, Report, Round, Run } from '@/contracts/run';
import { COPY_FIELDS, CopySchema, LIMITS, TEMPLATE, plainTextProblem, type CopyField, type VariantId } from '@/contracts/template';
import { STUDIO_ENV } from '@/config/studio-env';
import { endsOn } from '@/engine/crowd';
import { forecastIsCurrent, getField, setField } from '@/engine/engine';
import { createRpc, RpcError } from '@/rpc/client';
import { BlobCrowd, type CrowdPerson } from '../BlobCrowd';
import { fmtTime, host, pct, rangeText } from '../numbers';
import { FIELD_LABEL, ForecastView, ObjectionsView, PagePreview, ReportView, ResultView, RoundDiffView, changeSentence } from '../RunViews';
import { Theatre } from '../Theatre';
import { Sheet, SheetButton } from '../ui/Sheet';
import { Tag, sticker } from '../ui/Sticker';
import type { StageProps } from './Studio';

/** The lead example's frozen forecast and report: what Practice shows where a real run would publish. Read at build time. */
export type Lead = { slug: string; name: string; placeholder: boolean; forecast: Forecast; report: Report } | null;

const rpc = createRpc({ baseUrl: STUDIO_ENV.dataApiUrl, publishableKey: STUDIO_ENV.publishableKey });

/** Round 2 is still possible. */
export const canRerun = (run: Run) => run.rounds.length < RUN_LIMITS.rounds && !run.forecast?.frozen;

/** The screen's colour (data-tone on <main>): it changes within a step when the card on show changes. */
export function toneOf(view: number, run: Run | null): 'lemon' | 'violet' | 'pink' {
  if (view === 2) return run?.brief ? 'lemon' : 'violet';
  if (view === 5) return run && !canRerun(run) && run.rounds.length > 1 ? 'violet' : 'lemon';
  if (view === 6) return run?.published && run.report ? 'pink' : 'violet';
  return (['lemon', 'pink', 'lemon', 'pink', 'violet', 'lemon', 'violet'] as const)[view] ?? 'lemon';
}

// ---------- S7: untick complaints that are not your customer ----------
export function ComplaintPicker({ run, engine, act, busy }: Pick<StageProps, 'run' | 'engine' | 'act' | 'busy'>) {
  const locked = run.rounds.length > 0;
  const list = run.brief?.complaints ?? [];
  const src = (id: string) => run.sources.find((x) => x.id === id);
  return (
    <>
      <p className="pick-note">
        <Tag tone="lemon">{locked ? 'Fixed for this run' : 'Untick any that are not your customer'}</Tag>
      </p>
      <ul className="picks">
        {list.map((c) => {
          const s = src(c.sourceId);
          return (
            <li key={c.id} data-excluded={c.excluded || undefined}>
              <label>
                <input
                  type="checkbox"
                  checked={!c.excluded}
                  disabled={locked || !!busy}
                  onChange={() => {
                    const ids = list.filter((x) => (x.id === c.id ? !x.excluded : x.excluded)).map((x) => x.id);
                    act('Updating the crowd seeds', () => engine.excludeComplaints(ids));
                  }}
                />
                <q>{c.quote}</q>
                <span className="pick-meta">
                  <span>{c.force}</span>
                  {s && <span>{host(s.url)}</span>}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <div className="row">
        <SheetButton title="Real complaints" size="sm">
          <p>Each simulated target person is seeded from one ticked complaint.</p>
          <ul className="detail-list">
            {list.map((c) => {
              const s = src(c.sourceId);
              return (
                <li key={c.id}>
                  <q>{c.quote}</q> <b>{c.force}</b>{' '}
                  {s && (
                    <a className="src" href={s.url} target="_blank" rel="noopener noreferrer">
                      {host(s.url)}
                    </a>
                  )}
                  {c.excluded && ' Left out: not the customer.'}
                </li>
              );
            })}
          </ul>
        </SheetButton>
      </div>
    </>
  );
}

// ---------- the page editor, behind a tap ----------
const limitOf = (f: CopyField) => (f.startsWith('benefits.') ? LIMITS.benefit : LIMITS[f as 'productName' | 'headline' | 'subhead' | 'audience' | 'price']);
function fieldProblem(f: CopyField, v: string) {
  const [min, max] = limitOf(f);
  const t = v.trim();
  if (t.length < min) return min ? `At least ${min} characters.` : null;
  if (t.length > max) return `At most ${max} characters.`;
  return plainTextProblem(t);
}

function VariantEditor({ run, engine, act, busy, only }: Pick<StageProps, 'run' | 'engine' | 'act' | 'busy'> & { only?: VariantId }) {
  const saved = run.variants!;
  const [draft, setDraft] = useState({ A: saved.A.copy, B: saved.B.copy });
  const [tab, setTab] = useState<VariantId>('A');
  const v = only ?? tab;
  const frozen = !!run.forecast?.frozen;
  const dirty = JSON.stringify(draft) !== JSON.stringify({ A: saved.A.copy, B: saved.B.copy });
  const valid = CopySchema.safeParse(draft.A).success && CopySchema.safeParse(draft.B).success;

  const fields = (
    <div className="editor-fields">
      {!only && (
        <div className="btn-row">
          {(['A', 'B'] as const).map((x) => (
            <button key={x} type="button" className={sticker(tab === x ? 'violet' : 'white', 'sm')} aria-pressed={tab === x} onClick={() => setTab(x)}>
              Version {x}
            </button>
          ))}
        </div>
      )}
      {COPY_FIELDS.map((f) => {
        const value = getField(draft[v], f);
        const problem = fieldProblem(f, value);
        const id = `f-${v}-${f}`;
        const change = (text: string) => setDraft((d) => ({ ...d, [v]: setField(d[v], f, text) }));
        return (
          <div key={f} className="field" data-invalid={problem ? '' : undefined}>
            <label htmlFor={id}>{FIELD_LABEL[f]}</label>
            {f === 'subhead' ? (
              <textarea id={id} rows={3} value={value} disabled={frozen} aria-invalid={!!problem} aria-describedby={problem ? `${id}-err` : undefined} onChange={(e) => change(e.target.value)} />
            ) : (
              <input id={id} value={value} disabled={frozen} aria-invalid={!!problem} aria-describedby={problem ? `${id}-err` : undefined} onChange={(e) => change(e.target.value)} />
            )}
            {problem && (
              <p className="field-error" id={`${id}-err`}>
                {problem}
              </p>
            )}
          </div>
        );
      })}
      <div className="btn-row">
        <button type="button" className={sticker('pink', 'sm')} disabled={frozen || !dirty || !valid || !!busy} onClick={() => act('Saving your edits', () => engine.editVariants(draft))}>
          Save edits
        </button>
        {dirty && (
          <button type="button" className={sticker('white', 'sm')} onClick={() => setDraft({ A: saved.A.copy, B: saved.B.copy })}>
            Undo changes
          </button>
        )}
      </div>
      <p className="small">The not-built-yet note, consent line, button, end date and footer are fixed by the template.</p>
    </div>
  );
  if (!only) return fields;
  return (
    <>
      <PagePreview copy={draft[v]} fingerprint={saved[v].fingerprint} endsOn={endsOn(run.createdAt)} label={`Version ${v}${dirty ? ' (unsaved)' : ''}`} />
      <details className="fold">
        <summary>Edit the words</summary>
        {fields}
      </details>
    </>
  );
}

// ---------- S8: the two pages as big stickers ----------
export function LaunchStep({ run, engine, act, busy, go }: StageProps) {
  const [open, setOpen] = useState<VariantId | null>(null);
  if (!run.launch || !run.variants) return null;
  const { launch, variants } = run;
  const key = variants.A.fingerprint + variants.B.fingerprint;
  return (
    <section className="scr" aria-labelledby="launch-h">
      <h1 id="launch-h" className="mega-s">
        A or B?
      </h1>
      <div className="ab">
        {(['A', 'B'] as const).map((v) => (
          <button key={v} type="button" className="page-sticker" aria-haspopup="dialog" onClick={() => setOpen(v)}>
            <b className="ab-letter" aria-hidden="true">
              {v}
            </b>
            <span className="ab-head">{variants[v].copy.headline}</span>
            <Tag tone={v === 'A' ? 'pink' : 'sky'}>Version {v}</Tag>
          </button>
        ))}
      </div>
      <div className="row">
        {run.rounds.length ? (
          <button type="button" className={sticker('lemon', 'lg')} onClick={() => go(4)}>
            Go to the rehearsal
          </button>
        ) : (
          <button
            type="button"
            className={sticker('lemon', 'lg')}
            disabled={!!busy}
            onClick={() => {
              go(4);
              act('Running round 1', async () => {
                if (!run.personas.length) await engine.buildCrowd();
                await engine.runRound();
              });
            }}
          >
            Seat {RUN_LIMITS.personas} simulated people
          </button>
        )}
        <SheetButton label="Post and ads" size="sm" title="Launch post and ads">
          <h3>{launch.post.title}</h3>
          <p className="prose">{launch.post.body}</p>
          <ul className="detail-list">
            {launch.ads.map((a, i) => (
              <li key={i}>
                <Tag>for {a.variant}</Tag> <b>{a.headline}</b> {a.body}
              </li>
            ))}
          </ul>
        </SheetButton>
      </div>
      {open && (
        <Sheet open onClose={() => setOpen(null)} title={`Version ${open}`}>
          <p>{launch.angles[open]}</p>
          <VariantEditor key={key} run={run} engine={engine} act={act} busy={busy} only={open} />
        </Sheet>
      )}
    </section>
  );
}

// ---------- S9: the rehearsal, the hero ----------
const SEATING: CrowdPerson[] = Array.from({ length: RUN_LIMITS.personas }, (_, i) => ({ id: `s${i}`, label: '', state: 'empty' }));

export function RehearsalStep({ run, engine, act, busy, go }: StageProps) {
  const round = run.rounds[run.rounds.length - 1];
  const done = round?.finishedAt && round.objections;
  return (
    <section className="scr scr-rehearsal" aria-labelledby="rehearsal-h">
      <h1 id="rehearsal-h" className="sr">
        Rehearsal{round ? `, round ${round.n}` : ''}
      </h1>
      {round ? (
        <Theatre
          key={round.n}
          run={run}
          round={round}
          mode="live"
          capUsd={RUN_LIMITS.hardStopUsd}
          onAskWhy={async (personaId, variant, question) => {
            await engine.askWhy(personaId, variant, question);
          }}
          action={
            done ? (
              <button type="button" className={`${sticker('lemon', 'lg')} ws-go`} onClick={() => go(5)}>
                {run.rounds.length < RUN_LIMITS.rounds ? 'Fix the pitch' : 'See what changed'}
              </button>
            ) : null
          }
        />
      ) : busy ? (
        <section className="theatre" aria-label="Seating the crowd">
          <div className="ws-top">
            <Tag tone="lemon">Seating {RUN_LIMITS.personas} simulated people</Tag>
          </div>
          <div className="ws-stage">
            <BlobCrowd people={SEATING} />
          </div>
        </section>
      ) : (
        <div className="row">
          <button
            type="button"
            className={sticker('lemon', 'lg')}
            onClick={() =>
              act('Running round 1', async () => {
                if (!run.personas.length) await engine.buildCrowd();
                await engine.runRound();
              })
            }
          >
            Seat {RUN_LIMITS.personas} simulated people
          </button>
        </div>
      )}
    </section>
  );
}

// ---------- S10: fix the pitch, then who moved ----------
export function FixStep(props: StageProps) {
  const { run } = props;
  const [r1, r2] = run.rounds;
  if (!r1 || !run.variants) return null;
  if (canRerun(run)) return <FixPitch {...props} />;
  if (r2) return <WhoMoved {...props} r1={r1} r2={r2} />;
  return (
    <section className="scr" aria-labelledby="fix-h">
      <h1 id="fix-h" className="mega-s">
        Round 1 is in.
      </h1>
      <div className="row">
        <button type="button" className={sticker('pink', 'lg')} onClick={() => props.go(6)}>
          Freeze the forecast
        </button>
        <SheetButton label="Why not" size="sm" title="What held them back">
          <ObjectionsView round={r1} />
        </SheetButton>
      </div>
    </section>
  );
}

function FixPitch({ run, engine, act, busy, go }: StageProps) {
  const last = run.rounds[run.rounds.length - 1];
  const edits = last.objections?.edits ?? [];
  const [rejected, setRejected] = useState<number[]>([]);
  const state = edits.map((e, i) => (getField(run.variants![e.variant].copy, e.field) === e.to ? 'accepted' : rejected.includes(i) ? 'rejected' : 'open'));
  const i = state.indexOf('open');
  const e = edits[i];
  return (
    <section className="scr" aria-labelledby="fix-h">
      <h1 id="fix-h" className="mega-s">
        Fix the pitch.
      </h1>
      {e ? (
        <article className="edit-card" aria-labelledby="edit-h">
          <p className="edit-meta">
            <Tag tone="violet">
              Edit {i + 1} of {edits.length}
            </Tag>
            <span id="edit-h">
              Version {e.variant}, {FIELD_LABEL[e.field].toLowerCase()}
            </span>
          </p>
          <div className="ba">
            <del>
              <span className="sr">Before: </span>
              {e.from || '(none)'}
            </del>
            <span className="ba-arrow" aria-hidden="true">
              →
            </span>
            <ins>
              <span className="sr">After: </span>
              {e.to || '(none)'}
            </ins>
          </div>
          <p className="edit-why">{e.why}</p>
          <div className="btn-row">
            <button type="button" className={sticker('lemon')} disabled={!!busy} onClick={() => act('Applying the edit', () => engine.acceptEdit(e))}>
              Accept this edit
            </button>
            <button type="button" className={sticker('white', 'sm')} onClick={() => setRejected((r) => [...r, i])}>
              Reject
            </button>
          </div>
        </article>
      ) : (
        <p className="lead-s">{edits.length ? `${state.filter((s) => s === 'accepted').length} of ${edits.length} edits accepted.` : 'No edits suggested.'}</p>
      )}
      <div className="row">
        <button
          type="button"
          className={sticker('pink', 'lg')}
          disabled={!!busy}
          onClick={() => {
            go(4);
            act('Running round 2', () => engine.runRound());
          }}
        >
          Re-run with the same crowd
        </button>
        <button type="button" className={sticker('white', 'sm')} onClick={() => go(6)}>
          Skip the re-run and freeze
        </button>
        <SheetButton label="Why not" size="sm" title="What held them back">
          <ObjectionsView round={last} />
        </SheetButton>
        <SheetButton label="Edit by hand" size="sm" title="Edit by hand">
          <VariantEditor key={run.variants!.A.fingerprint + run.variants!.B.fingerprint} run={run} engine={engine} act={act} busy={busy} />
        </SheetButton>
      </div>
    </section>
  );
}

const VERDICT_WORD = { better: 'better', worse: 'worse', 'no-clear-change': 'no clear change' } as const;

function WhoMoved({ run, go, r1, r2 }: StageProps & { r1: Round; r2: Round }) {
  const [v, setV] = useState<VariantId>('A');
  // Each person against themselves: moved toward joining (lemon, hopping), moved away (pink), everyone else small.
  const people = useMemo(() => {
    const joined = (r: Round) => new Map(r.reactions.filter((x) => x.variant === v && x.anchor !== null).map((x) => [x.personaId, x.anchor === 5]));
    const was = joined(r1);
    const now = joined(r2);
    return run.personas.map((p): CrowdPerson => {
      const a = was.get(p.id);
      const b = now.get(p.id);
      return { id: p.id, label: p.label, state: a === false && b ? 'joined' : a && b === false ? 'interested' : 'other' };
    });
  }, [run.personas, r1, r2, v]);
  return (
    <section className="scr moved" aria-labelledby="moved-h">
      <h1 id="moved-h" className="mega-s">
        Who moved?
      </h1>
      <div className="ws-top">
        <ul className="ws-legend" aria-label="Colours">
          <li>
            <i className="blob" data-state="joined" aria-hidden="true" />
            moved toward joining
          </li>
          <li>
            <i className="blob" data-state="interested" aria-hidden="true" />
            moved away
          </li>
        </ul>
        <div className="ws-more">
          <SheetButton label="Details" size="sm" title="Round 1 against round 2">
            <RoundDiffView r1={r1} r2={r2} />
          </SheetButton>
        </div>
      </div>
      <div className="ws-stage">
        <BlobCrowd people={people} />
      </div>
      <div className="ws-bar">
        {(['A', 'B'] as const).map((x) => {
          const c = r2.change?.[x];
          return c ? (
            <button key={x} type="button" className="num" aria-pressed={v === x} aria-label={`Version ${x}, simulated: ${changeSentence(c)} Show version ${x}.`} onClick={() => setV(x)}>
              <b aria-hidden="true">{x}</b>
              <strong>
                +{c.toward} −{c.away}
              </strong>
              <small>{VERDICT_WORD[c.verdict]}</small>
              <Tag tilt={7}>Simulated</Tag>
            </button>
          ) : null;
        })}
        <button type="button" className={`${sticker('lemon', 'lg')} ws-go`} onClick={() => go(6)}>
          Freeze the forecast
        </button>
      </div>
    </section>
  );
}

// ---------- S11: freeze and publish, then the report (S15) ----------
const PUBLISH_ERRORS: Partial<Record<string, string>> = {
  'publishing-closed': 'Publishing is closed right now.',
  'rate-limited': 'Too many pages were published this hour. Try again later.',
  'cap-reached': 'The limit on live pages is reached. Try again when one ends.',
  'fingerprint-mismatch': 'Our server computed a different fingerprint for these pages. Freeze the forecast again, then publish.',
  'template-version': 'The page template changed since this run. Freeze the forecast again, then publish.',
  unreachable: 'Our backend did not answer. Try again in a minute.',
  resting: 'Our backend is resting. Try again in a minute.',
};

const SHARE = [
  ['Public link', ''],
  ['Friends', '?s=friends'],
  ['Communities', '?s=community'],
  ['Strangers', '?s=cold'],
] as const;

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className={sticker('white', 'sm')} aria-label={label} onClick={() => navigator.clipboard?.writeText(text).then(() => setDone(true), () => undefined)}>
      {done ? 'Copied' : 'Copy'}
    </button>
  );
}

function ShareLinks({ url, pending }: { url: string; pending: boolean }) {
  return (
    <SheetButton label="Share links" size="sm" title="Share links">
      {pending && <p>Pages from new publishers are checked by hand first. The 14 days start once it is live.</p>}
      <p>Share a different link in each place, so the report keeps friends, communities and strangers apart.</p>
      <ul className="links">
        {SHARE.map(([label, q]) => (
          <li key={label}>
            <span className="links-label">{label}</span>
            <a href={url + q}>{url + q}</a>
            <CopyButton text={url + q} label={`Copy the ${label.toLowerCase()} link`} />
          </li>
        ))}
      </ul>
    </SheetButton>
  );
}

type Progress = { step: string; status: string; note?: string };
const STATS_LINK = /#([a-z0-9-]{3,40})\.([A-Za-z0-9_-]{32,128})$/;

export function PublishStep({ run, engine, act, busy, mode, lead, progress }: StageProps & { lead: Lead; progress: Progress[] }) {
  const [target, setTarget] = useState(String(Math.round((run.forecast?.target ?? 0.05) * 100)));
  const [owner, setOwner] = useState<RpcResult<'publish_page'> | null>(null);
  const [pasted, setPasted] = useState('');
  const f = run.forecast;
  const current = forecastIsCurrent(run);
  const goal = Number(target);
  const targetOk = Number.isFinite(goal) && goal > 0 && goal <= 100;
  // Practice runs can publish only in development, to test the whole flow against the local backend.
  const canPublish = mode === 'anthropic' || process.env.NODE_ENV !== 'production';
  const pages = STUDIO_ENV.pagesUrl;
  const v = run.variants!;
  const statsLink = owner ? `${pages}/stats/#${owner.slug}.${owner.ownerToken}` : pasted.trim();
  const m = statsLink.match(STATS_LINK);
  const getReport = () => m && act('Getting the report', async () => engine.report(await rpc('page_stats', { p_slug: m[1], p_token: m[2] })));
  const freeze = () => act('Freezing the forecast', () => engine.freeze(goal / 100));
  const previews = (
    <SheetButton label="Preview pages" size="sm" title="Both pages, as visitors see them">
      {(['A', 'B'] as const).map((k) => (
        <PagePreview key={k} copy={v[k].copy} fingerprint={v[k].fingerprint} endsOn={endsOn(new Date().toISOString())} label={`Version ${k}`} />
      ))}
    </SheetButton>
  );

  async function publish() {
    const { frozen, ...draft } = f!;
    void frozen; // the server sets the frozen id and time
    try {
      const result = await rpc('publish_page', {
        p_title: v.A.copy.productName,
        p_copy_a: v.A.copy,
        p_copy_b: v.B.copy,
        p_template_version: TEMPLATE.version,
        p_forecast: draft,
      });
      await engine.markPublished(result);
      setOwner(result);
    } catch (e) {
      if (e instanceof RpcError) throw new Error(PUBLISH_ERRORS[e.code] ?? (e.details || `Publishing failed (${e.code}).`));
      throw e;
    }
  }

  const publicUrl = run.published ? `${pages}/p/${run.published.slug}/` : '';
  const pending = run.published?.status === 'pending';

  // The report: two circles, the Frozen stamp and the verdict; everything else behind "Details".
  if (run.published && run.report && f)
    return (
      <section className="scr" aria-labelledby="res-h">
        <ResultView r={run.report} f={f} as="h1" id="res-h">
          <div className="row">
            <SheetButton label="Details" title="The report" tone="lemon">
              <ReportView run={run} />
            </SheetButton>
            <ShareLinks url={publicUrl} pending={pending} />
            {m && (
              <button type="button" className={sticker('white', 'sm')} disabled={!!busy} onClick={getReport}>
                Get a fresh report
              </button>
            )}
          </div>
        </ResultView>
      </section>
    );

  if (run.published)
    return (
      <section className="scr" aria-labelledby="pub-h">
        <h1 id="pub-h" className="mega-s">
          Published.
        </h1>
        <p className="lead-s">{pending ? 'Published and waiting for approval.' : 'Live now.'}</p>
        {owner && (
          <div className="token-box">
            <Tag tone="pink" size="lg">
              Your private stats link. Shown once.
            </Tag>
            <p className="token">{statsLink}</p>
            <CopyButton text={statsLink} label="Copy the stats link" />
          </div>
        )}
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            getReport();
          }}
        >
          {!owner && (
            <label className="field">
              <span>Your private stats link</span>
              <input type="password" autoComplete="off" spellCheck={false} value={pasted} onChange={(e) => setPasted(e.target.value)} />
            </label>
          )}
          <button type="submit" className={sticker('lemon', 'lg')} disabled={!!busy || !m}>
            Get the report
          </button>
        </form>
        {pasted && !m && <p className="field-error">That is not a complete stats link.</p>}
        <div className="row">
          <ShareLinks url={publicUrl} pending={pending} />
        </div>
      </section>
    );

  // Frozen (a draft until publishing logs it on our server): the ticket, then one Publish sticker.
  if (f && current)
    return (
      <section className="scr" aria-labelledby="pub-h">
        <h1 id="pub-h" className="sr">
          The frozen forecast
        </h1>
        <FrozenTicket f={f} />
        {canPublish ? (
          <div className="row">
            <button type="button" className={sticker('pink', 'lg')} disabled={!!busy} onClick={() => act('Publishing', publish)}>
              Publish both versions
            </button>
            <button type="button" className={sticker('white', 'sm')} disabled={!!busy || !targetOk} onClick={freeze}>
              Freeze again
            </button>
            {previews}
            <SheetButton label="Details" size="sm" title="The frozen forecast">
              <ForecastView f={f} />
            </SheetButton>
          </div>
        ) : (
          <PracticePayoff lead={lead} />
        )}
      </section>
    );

  return (
    <section className="scr" aria-labelledby="pub-h">
      <h1 id="pub-h" className="mega-s">
        Freeze it.
      </h1>
      <p className="lead-s">Logged before any visitor. Never changed after.</p>
      {f && !current && (
        <p className="field-error" role="alert">
          You edited the pages after freezing. Freeze again so the forecast matches what goes live.
        </p>
      )}
      {busy === 'Freezing the forecast' ? (
        <FreezeProgress progress={progress} />
      ) : (
        <div className="row">
          <label className="target">
            <span>Target</span>
            <input type="number" min={1} max={100} step={0.5} value={target} onChange={(e) => setTarget(e.target.value)} />
            <span>%</span>
          </label>
          <button type="button" className={sticker('lemon', 'lg')} disabled={!!busy || !targetOk} onClick={freeze}>
            {f ? 'Freeze again' : 'Freeze the forecast'}
          </button>
        </div>
      )}
      <div className="row">
        {previews}
        <SheetButton label="The target" size="sm" title="Your sign-up target">
          <p>Set it before sharing. 5% is a common bar for targeted traffic. Friends and warm traffic sign up more readily than strangers.</p>
          <p>Freezing runs first impressions {RUN_LIMITS.forecastRepeats} more times on the final A and B. The spread is simulation noise.</p>
        </SheetButton>
      </div>
    </section>
  );
}

/** The forecast as a stamped ticket: A and B, simulated, with their ranges. */
function FrozenTicket({ f }: { f: Forecast }) {
  return (
    <div className="fticket">
      <span className="stamp">Frozen</span>
      <Tag tone="lemon" size="lg">
        {f.winner === 'none' ? 'No clear winner' : `Picks ${f.winner}`}
      </Tag>
      {(['A', 'B'] as const).map((k) => (
        <div key={k} className="fticket-side">
          <b className="ab-letter" aria-hidden="true">
            {k}
          </b>
          <span className="sr">Version {k}, simulated: </span>
          <strong>{pct(f.rates[k].mid)}</strong>
          <small>{rangeText(f.rates[k])}</small>
          <Tag tone="violet">Simulated</Tag>
        </div>
      ))}
      <p className="fticket-note">
        The range is simulation noise across {f.repeats.length} runs. {f.frozen ? `Logged ${fmtTime(f.frozen.frozenAt)}.` : 'Logged when you publish, before any visitor.'}
      </p>
    </div>
  );
}

/** "Run 1 of 3" stamps while the freeze runs, from the engine's step notes. */
function FreezeProgress({ progress }: { progress: Progress[] }) {
  const n = RUN_LIMITS.forecastRepeats;
  const start = progress.findLastIndex((p) => p.step === 'forecast' && !/^Repeat /.test(p.note ?? ''));
  const done = progress.slice(start + 1).filter((p) => p.step === 'forecast' && /^Repeat \d+ of/.test(p.note ?? '')).length;
  return (
    <ul className="runs3" aria-live="polite">
      {Array.from({ length: n }, (_, i) => (
        <li key={i} data-done={i < done ? '' : undefined}>
          Run {i + 1} of {n}
          <span className="sr">{i < done ? ': done' : ': running'}</span>
        </li>
      ))}
    </ul>
  );
}

/** Where Practice stops in production: the payoff a real run leads to, from the lead example, instead of a dead end. */
function PracticePayoff({ lead }: { lead: Lead }) {
  return (
    <div className="payoff-card">
      <Tag tone="violet" size="lg">
        Practice ends here
      </Tag>
      {lead ? (
        <>
          <p className="payoff-line">{lead.name}: real visitors checked its frozen forecast.</p>
          {lead.placeholder && <Tag>Placeholder data</Tag>}
          <Link className={sticker('lemon', 'lg')} href={`/examples/${lead.slug}/#real`}>
            See how that test ended
          </Link>
        </>
      ) : (
        <p className="payoff-line">With your own key, both pages go live for 14 days and real visitors check this forecast.</p>
      )}
    </div>
  );
}
