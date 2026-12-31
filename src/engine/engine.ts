// The orchestrator (spec §6 S7-S11, §7; amendment fixes 2, 3, 8, 9). Owner: engine builder.
// research (3 topics) -> brief -> launch kit (A and B) -> crowd (archetypes from complaints, 200 people, 40% non-target)
// -> round: Phase A first impressions in shuffled batches, blind judge, one reply call, tally (code), objections
// -> one re-run after edits -> freeze (3 more Phase A repeats, "simulation noise") -> publish (UI + RPC) -> report.
// The UI drives each step and folds the emitted RunEvents with applyEvent. The Run is saved after every step.
import { z } from 'zod';
import { RUN_LIMITS } from '../config/app';
import type { PageStats, RpcResult } from '../contracts/api';
import { findBannedCopy } from '../contracts/copy';
import { applyEvent, type RunEvent, type Step } from '../contracts/events';
import { ProviderError, type LlmResult, type Provider } from '../contracts/provider';
import {
  emptyRun,
  IdeaSchema,
  OBJECTIONS,
  RunSchema,
  TopicSchema,
  type Anchor,
  type Archetype,
  type Brief,
  type ForecastDraft,
  type Grill,
  type Idea,
  type Reaction,
  type Report,
  type RoundTally,
  type Run,
  type Source,
  type SuggestedEdit,
  type Topic,
  type Variants,
} from '../contracts/run';
import { PROMPT_IO, PROMPTS, renderPrompt, type PromptId, type PromptInput, type PromptOutput } from '../contracts/skills';
import { CopySchema, fingerprint, LIMITS, pageAsText, plainTextProblem, type Copy, type CopyField, type VariantId } from '../contracts/template';
import { buildForecast, reportFromPageStats, roundChange, tallyRound } from '../../skills/shared/stats.mjs';
import { createCalls, type CallsOptions } from './calls';
import { ARCHETYPES_ASKED, batches, endsOn, expandCrowd, NON_TARGET_SHARE, personaCard } from './crowd';
import { rng, shuffle } from './random';
import type { RunStore } from './store';

export type EngineOptions = {
  provider: Provider;
  store?: RunStore;
  /** Every event, after it was applied. `run` is the new state. */
  onEvent?: (e: RunEvent, run: Run) => void;
  now?: () => Date;
  calls?: Pick<CallsOptions, 'start' | 'max' | 'growEvery' | 'backoffMs' | 'hardStopUsd'>;
};

const TOPICS = TopicSchema.options;
const MAX_TOKENS: Record<PromptId, number> = {
  grill: 2_000,
  research: 16_000,
  brief: 16_000,
  seeds: 8_000,
  'launch-kit': 8_000,
  'first-impression': 8_000,
  judge: 3_000,
  replies: 4_000,
  'ask-why': 1_500,
  objections: 6_000,
  'next-tests': 3_000,
};
const SCHEMAS = Object.fromEntries(
  Object.entries(PROMPT_IO).map(([id, io]) => [id, io.output ? (z.toJSONSchema(io.output as z.ZodType) as Record<string, unknown>) : undefined]),
) as Record<PromptId, Record<string, unknown> | undefined>;
const ReactionItem = PROMPT_IO['first-impression'].output.shape.reactions.element;
const JudgeItem = PROMPT_IO.judge.output.shape.anchors.element;
const ReplyItem = PROMPT_IO.replies.output.shape.replies.element;

/** Only these errors skip a crowd batch (counted in `skipped`); anything else (key, spend, $3 stop) stops the step. */
const skippable = (e: unknown) => e instanceof ProviderError && (e.kind === 'refusal' || e.kind === 'bad-output');
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const hostOf = (u: string) => {
  try {
    return new URL(u).host;
  } catch {
    return '';
  }
};
/** All strings in a model answer, for the run-time honesty check (spec §8). */
const strings = (x: unknown): string[] =>
  typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.values(x).flatMap(strings) : [];

export function getField(copy: Copy, field: CopyField): string {
  return field.startsWith('benefits.') ? copy.benefits[Number(field.slice(9))] : (copy[field as Exclude<keyof Copy, 'benefits'>] as string);
}
export function setField(copy: Copy, field: CopyField, value: string): Copy {
  if (!field.startsWith('benefits.')) return { ...copy, [field]: value };
  const benefits = [...copy.benefits];
  benefits[Number(field.slice(9))] = value;
  return { ...copy, benefits };
}
const fieldLimits = (field: CopyField) => (field.startsWith('benefits.') ? LIMITS.benefit : LIMITS[field as 'productName' | 'headline' | 'subhead' | 'audience' | 'price']);

/** The brief as the crowd and the writer see it: unticked complaints removed ("not my customer"). */
export const briefInUse = (b: Brief): Brief => ({ ...b, complaints: b.complaints.filter((c) => !c.excluded) });

/** True when the forecast draft was made from the A and B on screen (else freeze again before publishing). */
export const forecastIsCurrent = (r: Run) =>
  !!r.forecast && !!r.variants && r.forecast.fingerprints.A === r.variants.A.fingerprint && r.forecast.fingerprints.B === r.variants.B.fingerprint;

export type NextStep = 'grill' | 'research' | 'brief' | 'launch' | 'crowd' | 'round' | 'fix-or-freeze' | 'freeze' | 'publish' | 'report';
/** Where a loaded run picks up. */
export function nextStep(r: Run): NextStep {
  if (r.idea.grill && !r.idea.grill.confirmed) return 'grill';
  if (TOPICS.some((t) => !r.research[t])) return 'research';
  if (!r.brief) return 'brief';
  if (!r.launch || !r.variants) return 'launch';
  if (!r.personas.length) return 'crowd';
  const last = r.rounds.at(-1);
  if (!last || !last.finishedAt || !last.objections) return 'round';
  if (!r.forecast) return r.rounds.length < RUN_LIMITS.rounds ? 'fix-or-freeze' : 'freeze';
  if (!r.forecast.frozen) return 'publish';
  return 'report';
}

async function withFingerprints(copies: { A: Copy; B: Copy }): Promise<Variants> {
  const parse = (v: VariantId) => {
    const r = CopySchema.safeParse(copies[v]);
    if (!r.success) throw new Error(`Variant ${v}: ${r.error.issues.slice(0, 3).map((i) => `${i.path.join('.') || 'page'}: ${i.message}`).join('; ')}`);
    return r.data;
  };
  const A = parse('A'), B = parse('B');
  return { A: { copy: A, fingerprint: await fingerprint(A) }, B: { copy: B, fingerprint: await fingerprint(B) } };
}

export function createEngine(o: EngineOptions) {
  const clock = () => (o.now?.() ?? new Date()).toISOString();
  let run: Run | null = null;
  /** Topics whose research.done arrived; partial streamed text is never saved. */
  const doneTopics = new Set<Topic>();
  const cur = () => {
    if (!run) throw new Error('No run is loaded.');
    return run;
  };
  const calls = createCalls(o.provider, { spent: () => run?.usage.costUsd ?? 0, onUsage: (usage) => emit({ type: 'usage', usage }), ...o.calls });

  function emit(e: RunEvent) {
    run = e.type === 'run.loaded' ? e.run : applyEvent(cur(), e, clock());
    o.onEvent?.(e, run);
  }
  const note = (step: Step, text: string) => emit({ type: 'step', step, status: 'started', note: text.slice(0, 200) });

  async function save() {
    if (!o.store || !run) return;
    const r = run;
    const research = Object.fromEntries(TOPICS.map((t) => [t, doneTopics.has(t) ? r.research[t] : null])) as Run['research'];
    try {
      await o.store.put({ ...r, research });
    } catch {
      // A full or blocked IndexedDB must not stop the run; the visitor can still download run.json.
    }
  }

  async function step<T>(name: Step, fn: () => Promise<T>, label?: string): Promise<T> {
    emit({ type: 'step', step: name, status: 'started', note: label });
    try {
      const out = await fn();
      emit({ type: 'step', step: name, status: 'done' });
      await save();
      return out;
    } catch (err) {
      const message = String((err as Error)?.message ?? err).slice(0, 500);
      emit({ type: 'step', step: name, status: 'failed', note: message.slice(0, 200) });
      emit({ type: 'error', step: name, message, retryable: err instanceof ProviderError ? err.retryable || err.kind === 'aborted' : false });
      await save();
      throw err;
    }
  }

  function assertOpen() {
    if (cur().forecast?.frozen) throw new Error('The forecast is frozen. The pages and the forecast can no longer change.');
  }

  /** Parses a structured answer with zod. Problems become ProviderError('bad-output'), which the runner retries once. */
  function parseJson<T>(prompt: PromptId, r: LlmResult, schema: z.ZodType<T>, clean?: (raw: unknown) => unknown): T {
    if (r.stopReason === 'refusal') throw new ProviderError('refusal', `The model declined the ${prompt} step. Rewording the idea may help.`);
    let raw: unknown;
    try {
      raw = JSON.parse(r.text);
    } catch {
      throw new ProviderError('bad-output', `The ${prompt} answer was not valid JSON${r.stopReason === 'max_tokens' ? ' (it ran out of room)' : ''}.`);
    }
    const res = schema.safeParse(clean ? clean(raw) : raw);
    if (!res.success)
      throw new ProviderError('bad-output', `The ${prompt} answer did not fit: ${res.error.issues.slice(0, 2).map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
    return res.data;
  }

  /** One structured writer/crowd call. `prose` = the model text to check for banned words: a hit is re-asked once, then flagged. */
  async function ask<K extends PromptId>(
    prompt: K,
    input: PromptInput<K>,
    opts: { clean?: (raw: unknown) => unknown; prose?: (out: PromptOutput<K>) => string[]; step?: Step } = {},
  ): Promise<PromptOutput<K>> {
    const req = { prompt, role: PROMPTS[prompt].role, system: renderPrompt(prompt), input, jsonSchema: SCHEMAS[prompt], maxTokens: MAX_TOKENS[prompt] };
    const parse = (r: LlmResult) => parseJson(prompt, r, PROMPT_IO[prompt].output as unknown as z.ZodType<PromptOutput<K>>, opts.clean);
    let out = await calls.run(req, parse);
    if (opts.prose) {
      let hits = opts.prose(out).flatMap(findBannedCopy);
      if (hits.length) {
        out = await calls.run(req, parse);
        hits = opts.prose(out).flatMap(findBannedCopy);
        if (hits.length && opts.step) note(opts.step, `Flagged wording in the ${prompt} answer: "${hits[0].match}". ${hits[0].why}`);
      }
    }
    return out;
  }

  // ---------- run lifecycle ----------
  async function start(idea: Idea, opts: { id?: string } = {}): Promise<Run> {
    const parsed = IdeaSchema.parse(idea);
    doneTopics.clear();
    calls.reset();
    emit({ type: 'run.loaded', run: emptyRun({ id: opts.id ?? globalThis.crypto.randomUUID(), idea: parsed, provider: o.provider.id, models: o.provider.models, now: clock() }) });
    await save();
    return cur();
  }

  /** Loads a saved or imported run (schema-checked). */
  function load(input: unknown): Run {
    const r = RunSchema.parse(input);
    doneTopics.clear();
    for (const t of TOPICS) if (r.research[t]) doneTopics.add(t);
    calls.reset();
    emit({ type: 'run.loaded', run: r });
    return cur();
  }

  async function resume(id: string): Promise<Run | null> {
    const r = await o.store?.get(id);
    return r ? load(r) : null;
  }

  // ---------- Grill Me: a short interview before research (skill grill-me) ----------
  /** Saves the founder's answer to the open question (if any), then asks the model for the next question or, when it is sure,
   *  out of questions or `finish` is set, the summary. Start the run with `idea.grill = { turns: [], draft: null, confirmed: false }`. */
  async function grill(opts: { answer?: string; finish?: boolean } = {}): Promise<Run> {
    await step('grill', async () => {
      const r = cur();
      const g = r.idea.grill;
      if (!g || g.confirmed) throw new Error('The interview is already done.');
      let turns = g.turns;
      const open = turns.at(-1);
      if (opts.answer?.trim() && open && !open.a) turns = [...turns.slice(0, -1), { ...open, a: opts.answer.trim().slice(0, 400) }];
      // "That's enough": an unanswered question is dropped, not sent.
      const answered = turns.filter((t) => t.a);
      if (opts.finish) turns = answered;
      if (turns !== g.turns) emit({ type: 'idea', idea: { ...r.idea, grill: { ...g, turns } } });
      const questionsLeft = opts.finish ? 0 : Math.max(0, RUN_LIMITS.grillQuestions - answered.length);
      // Untrusted model JSON: the question/summary pairing and the stop rule are checked here, and a miss is re-asked once.
      const clean = (raw: unknown) => {
        const x = (raw ?? {}) as { done?: unknown; question?: unknown; summary?: unknown };
        const done = x.done === true;
        if (!done && questionsLeft === 0) throw new ProviderError('bad-output', 'The interview asked another question after the last one.');
        if (done ? !x.summary : !(typeof x.question === 'string' && x.question.trim())) throw new ProviderError('bad-output', 'The interview answer was incomplete.');
        return done ? { ...x, question: '', suggested: '' } : { ...x, summary: null };
      };
      const out = await ask(
        'grill',
        { idea: { text: r.idea.text, audience: r.idea.audience, price: r.idea.price }, answers: answered.map(({ q, a }) => ({ q, a })), questionsLeft },
        { clean, prose: (x) => strings(x), step: 'grill' },
      );
      const s = out.summary;
      const next: Grill = s
        ? { turns, draft: { text: s.text.trim(), audience: s.audience.trim(), price: s.price.trim(), understanding: s.understanding.trim() }, confirmed: false }
        : { turns: [...turns, { q: out.question.trim(), suggested: out.suggested.trim(), a: '' }], draft: null, confirmed: false };
      emit({ type: 'idea', idea: { ...cur().idea, grill: next } });
    });
    return cur();
  }

  /** The founder's edited summary becomes the idea every later step reads. No model call. */
  async function confirmGrill(draft: NonNullable<Grill['draft']>): Promise<Run> {
    const r = cur();
    const g = r.idea.grill;
    if (!g || g.confirmed) throw new Error('The interview is already done.');
    const d = IdeaSchema.shape.grill.unwrap().shape.draft.unwrap().parse(draft);
    emit({ type: 'idea', idea: { text: d.text, audience: d.audience, price: d.price, grill: { turns: g.turns.filter((t) => t.a), draft: d, confirmed: true } } });
    await save();
    return cur();
  }

  // ---------- S7: research and brief ----------
  /** Maps a research answer's local [S1] ids onto run-wide ids (one id per URL across the run). */
  function mergeSources(res: LlmResult, r: Run) {
    const known = new Map(r.sources.map((s) => [s.url, s.id]));
    const fresh: Source[] = [];
    const local = new Map<string, string>();
    for (const c of res.citations) {
      let id = known.get(c.url);
      if (!id) {
        if (r.sources.length + fresh.length >= 300) continue;
        id = `S${r.sources.length + fresh.length + 1}`;
        fresh.push({ ...c, id });
        known.set(c.url, id);
      }
      local.set(c.id, id);
    }
    const sourceIds = [...new Set(local.values())].slice(0, 100);
    // A marker the API did not back with a citation is dropped: a model cannot invent a source chip.
    const text = res.text.replace(/\s?\[(S\d+)\]/g, (m, id: string) => (local.has(id) && sourceIds.includes(local.get(id)!) ? ` [${local.get(id)}]` : '')).slice(0, 30_000);
    return { track: { text, sourceIds }, sources: fresh };
  }

  async function research(): Promise<Run> {
    await step('research', async () => {
      const r = cur();
      await Promise.all(
        TOPICS.filter((t) => !doneTopics.has(t)).map(async (topic) => {
          const res = await calls.run(
            {
              prompt: 'research',
              role: 'writer',
              system: renderPrompt('research', { topic }),
              input: { idea: r.idea, topic } satisfies PromptInput<'research'>,
              webSearch: { maxUses: 5 },
              maxTokens: MAX_TOKENS.research,
              onText: (text) => emit({ type: 'research.delta', topic, text }),
            },
            (x) => {
              if (x.stopReason === 'refusal') throw new ProviderError('refusal', 'The model declined to research this idea. Rewording it may help.');
              return x;
            },
          );
          const { track, sources } = mergeSources(res, cur());
          const hit = findBannedCopy(track.text)[0];
          if (hit) note('research', `Flagged wording in the ${topic} research: "${hit.match}".`);
          doneTopics.add(topic);
          emit({ type: 'research.done', topic, track, sources });
          await save();
        }),
      );
    });
    return cur();
  }

  async function brief(): Promise<Run> {
    await step('brief', async () => {
      const r = cur();
      const known = new Set(r.sources.map((s) => s.id));
      const hosts = new Set(r.sources.map((s) => hostOf(s.url)));
      const track = (t: Topic) => ({ text: r.research[t]?.text ?? '', sources: r.sources.filter((s) => r.research[t]?.sourceIds.includes(s.id)) });
      const ids = (xs: unknown) => (Array.isArray(xs) ? [...new Set(xs.filter((x) => known.has(x)))].slice(0, 12) : []);
      const list = (xs: unknown, f: (x: Record<string, unknown>) => unknown = (x) => x) =>
        Array.isArray(xs) ? xs.slice(0, 12).map((x) => f({ ...x, sourceIds: ids(x?.sourceIds) })) : xs;
      // Untrusted model JSON: drop source ids we never saw, links to hosts no citation came from, and over-long quotes.
      const clean = (raw: unknown) => {
        const b = (raw ?? {}) as Record<string, unknown>;
        const canvas = (b.canvas ?? {}) as Record<string, Record<string, unknown>>;
        return {
          ...b,
          canvas: Object.fromEntries(Object.entries(canvas).map(([k, c]) => [k, { ...c, sourceIds: ids(c?.sourceIds) }])),
          competitors: list(b.competitors, (c) => ({ ...c, url: typeof c.url === 'string' && /^https:\/\//.test(c.url) && hosts.has(hostOf(c.url)) ? c.url : '' })),
          pastAttempts: list(b.pastAttempts),
          priceAnchors: list(b.priceAnchors),
          risks: list(b.risks),
          complaints: Array.isArray(b.complaints)
            ? b.complaints.filter((c) => typeof c?.quote === 'string' && words(c.quote) <= 25 && known.has(c.sourceId)).slice(0, 60)
            : b.complaints,
          questions: Array.isArray(b.questions) ? b.questions.slice(0, 10) : b.questions,
        };
      };
      const out = await ask(
        'brief',
        { idea: r.idea, market: track('market'), past: track('past'), customers: track('customers'), snapshotRows: [] },
        { clean, prose: (x) => strings({ ...x, complaints: [] }), step: 'brief' },
      );
      emit({ type: 'brief', brief: { ...out, complaints: out.complaints.map((c, i) => ({ ...c, id: `C${i + 1}`, excluded: false })) } });
    });
    return cur();
  }

  /** The visitor unticks complaints that are not their customer. Allowed until the first round; the crowd is rebuilt. */
  async function excludeComplaints(ids: string[]): Promise<Run> {
    const r = cur();
    if (r.rounds.length) throw new Error('The crowd has already reacted. Start a new run to change the complaints.');
    emit({ type: 'complaints.excluded', ids });
    if (r.personas.length) emit({ type: 'crowd', archetypes: [], personas: [] });
    await save();
    return cur();
  }

  // ---------- S8: launch kit ----------
  async function launchKit(): Promise<Run> {
    await step('launch', async () => {
      const r = cur();
      if (!r.brief) throw new Error('Make the brief first.');
      assertOpen();
      const out = await ask('launch-kit', { idea: r.idea, brief: briefInUse(r.brief) }, { prose: (x) => strings({ angles: x.angles, post: x.post, ads: x.ads }), step: 'launch' });
      emit({ type: 'launch', launch: { angles: out.angles, post: out.post, ads: out.ads }, variants: await withFingerprints(out.variants) });
    });
    return cur();
  }

  /** Visitor edits (S8, S10). Throws an Error naming the field and rule when a copy breaks the template rules. */
  async function editVariants(copies: { A: Copy; B: Copy }): Promise<Run> {
    assertOpen();
    emit({ type: 'variants.edited', variants: await withFingerprints(copies) });
    await save();
    return cur();
  }

  async function acceptEdit(edit: SuggestedEdit): Promise<Run> {
    const v = cur().variants;
    if (!v) throw new Error('There are no pages to edit yet.');
    const copies = { A: v.A.copy, B: v.B.copy };
    copies[edit.variant] = setField(copies[edit.variant], edit.field, edit.to);
    return editVariants(copies);
  }

  // ---------- the crowd ----------
  async function buildCrowd(): Promise<Run> {
    await step(
      'crowd',
      async () => {
        const r = cur();
        if (!r.brief) throw new Error('Make the brief first.');
        if (r.rounds.length) throw new Error('This run already has a crowd that reacted.');
        const b = briefInUse(r.brief);
        if (!b.complaints.length) throw new Error('Keep at least one complaint ticked: every target person is seeded from one.');
        const included = new Set(b.complaints.map((c) => c.id));
        const clean = (raw: unknown) => {
          const list = ((raw as { archetypes?: unknown })?.archetypes ?? []) as Record<string, unknown>[];
          const archetypes = (Array.isArray(list) ? list : [])
            .map((a) => ({ ...a, target: a?.target, complaintIds: a?.target && Array.isArray(a.complaintIds) ? a.complaintIds.filter((id) => included.has(id)).slice(0, 8) : [] }))
            .filter((a) => !a.target || a.complaintIds.length)
            .slice(0, 30);
          if (!archetypes.some((a) => a.target) || !archetypes.some((a) => !a.target))
            throw new ProviderError('bad-output', 'The crowd needs both target and non-target archetypes.');
          return { archetypes };
        };
        const out = await ask('seeds', { idea: r.idea, brief: b, archetypes: ARCHETYPES_ASKED, nonTargetShare: NON_TARGET_SHARE }, { clean });
        const drafted: Archetype[] = out.archetypes.map((a, i) => ({ ...a, id: `A${i + 1}` }));
        const personas = expandCrowd(drafted, RUN_LIMITS.personas, r.id);
        // Stored weight = the share of seats code actually gave each archetype (60/40 target split enforced).
        const archetypes = drafted.map((a) => ({ ...a, weight: Math.round((personas.filter((p) => p.archetypeId === a.id).length / personas.length) * 1e4) / 1e4 }));
        emit({ type: 'crowd', archetypes, personas });
      },
      'Building the crowd',
    );
    return cur();
  }

  /** Phase A: every person sees each variant alone, in separate calls with no memory. Batches reshuffled per `salt`. */
  async function phaseA(variants: Variants, salt: string, t0: number, onBatch?: (rx: Reaction[]) => void) {
    const r = cur();
    const cards = new Map(r.personas.map((p) => [p.id, personaCard(p, r.brief)]));
    const page = (v: VariantId) => pageAsText(variants[v].copy, { endsOn: endsOn(r.createdAt), fingerprint: variants[v].fingerprint });
    const perVariant = (['A', 'B'] as const).map((v) => batches(r.personas, `${r.id}:${salt}:${v}`).map((people) => ({ v, people })));
    const jobs = perVariant[0].flatMap((job, i) => [job, perVariant[1][i]]).filter(Boolean);
    const reactions: Reaction[] = [];
    const skipped = { A: 0, B: 0 };
    await Promise.all(
      jobs.map(async ({ v, people }) => {
        const ids = new Set(people.map((p) => p.id));
        const target = new Set(people.filter((p) => p.target).map((p) => p.id));
        const parse = (res: LlmResult): Reaction[] => {
          const raw = parseJson('first-impression', res, z.object({ reactions: z.array(z.unknown()) }));
          const seen = new Set<string>();
          const out: Reaction[] = [];
          for (const item of raw.reactions) {
            const x = ReactionItem.safeParse(item);
            if (!x.success || !ids.has(x.data.personaId) || seen.has(x.data.personaId)) continue;
            seen.add(x.data.personaId);
            const p = x.data.price;
            const ordered = p && p.tooCheap <= p.bargain && p.bargain <= p.expensive && p.expensive <= p.tooExpensive;
            out.push({ ...x.data, id: `${salt}-${v}-${x.data.personaId}`, variant: v, at: 0, price: target.has(x.data.personaId) && ordered ? p : null, anchor: null });
          }
          if (!out.length) throw new ProviderError('bad-output', 'A crowd batch came back empty.');
          return out;
        };
        try {
          const got = await calls.run(
            {
              prompt: 'first-impression',
              role: 'crowd',
              system: renderPrompt('first-impression'),
              input: { page: page(v), people: people.map((p) => cards.get(p.id)!) } satisfies PromptInput<'first-impression'>,
              jsonSchema: SCHEMAS['first-impression'],
              maxTokens: MAX_TOKENS['first-impression'],
            },
            parse,
          );
          const at = Date.now() - t0;
          got.forEach((x, i) => (x.at = at + i));
          reactions.push(...got);
          skipped[v] += people.length - got.length;
          onBatch?.(got);
        } catch (e) {
          if (!skippable(e)) throw e;
          skipped[v] += people.length;
        }
      }),
    );
    return { reactions, skipped };
  }

  /** The blind judge: only the "what I'd do now" texts, under opaque ids, mixed across variants. */
  async function judge(reactions: Reaction[], salt: string, onBatch?: (anchors: { reactionId: string; anchor: Anchor | null }[]) => void) {
    const anchors = new Map<string, Anchor>();
    await Promise.all(
      batches(reactions, `${salt}:judge`, { first: 50, rest: 50 }).map(async (group) => {
        const byText = new Map(group.map((x, i) => [`t${i + 1}`, x.id]));
        try {
          const got = await calls.run(
            {
              prompt: 'judge',
              role: 'crowd',
              system: renderPrompt('judge'),
              input: { texts: group.map((x, i) => ({ id: `t${i + 1}`, text: x.intent })) } satisfies PromptInput<'judge'>,
              jsonSchema: SCHEMAS.judge,
              maxTokens: MAX_TOKENS.judge,
            },
            (res) => {
              const raw = parseJson('judge', res, z.object({ anchors: z.array(z.unknown()) }));
              return raw.anchors.flatMap((a) => {
                const x = JudgeItem.safeParse(a);
                return x.success && byText.has(x.data.id) ? [{ reactionId: byText.get(x.data.id)!, anchor: x.data.anchor as Anchor }] : [];
              });
            },
          );
          got.forEach((a) => anchors.set(a.reactionId, a.anchor));
          onBatch?.(got);
        } catch (e) {
          if (!skippable(e)) throw e; // anchors stay null: "judge call failed", shown not hidden
        }
      }),
    );
    return anchors;
  }

  /** The feed: one reply call under the top posts. Colour and quotes only, never counted. */
  async function feedReplies(n: 1 | 2, t0: number) {
    const r = cur();
    const round = r.rounds.find((x) => x.n === n)!;
    const label = new Map(r.personas.map((p) => [p.id, p.label]));
    const top = (v: VariantId) =>
      round.reactions
        .filter((x) => x.variant === v && x.anchor !== null)
        .sort((a, b) => b.anchor! - a.anchor! || Number(!!b.objection) - Number(!!a.objection) || b.impression.length - a.impression.length)
        .slice(0, 5);
    const posts = [...top('A'), ...top('B')];
    if (!posts.length) return;
    const authors = new Set(posts.map((p) => p.personaId));
    const people = shuffle(r.personas.filter((p) => !authors.has(p.id)), rng(`${r.id}:r${n}:replies`)).slice(0, 25);
    const postIds = new Set(posts.map((p) => p.id));
    const peopleIds = new Set(people.map((p) => p.id));
    const out = await calls.run(
      {
        prompt: 'replies',
        role: 'crowd',
        system: renderPrompt('replies'),
        input: { posts: posts.map((p) => ({ id: p.id, label: label.get(p.personaId)!, text: p.impression })), people: people.map((p) => personaCard(p, r.brief)) } satisfies PromptInput<'replies'>,
        jsonSchema: SCHEMAS.replies,
        maxTokens: MAX_TOKENS.replies,
      },
      (res) =>
        parseJson('replies', res, z.object({ replies: z.array(z.unknown()) })).replies.flatMap((x) => {
          const y = ReplyItem.safeParse(x);
          return y.success && postIds.has(y.data.parentId) && peopleIds.has(y.data.personaId) && y.data.text.trim() ? [y.data] : [];
        }),
    );
    const at = Date.now() - t0;
    emit({ type: 'replies', n, replies: out.slice(0, 200).map((x, i) => ({ id: `r${n}-re${i + 1}`, parentId: x.parentId, personaId: x.personaId, at: at + i * 400, text: x.text.trim() })) });
  }

  async function objectionsFor(n: 1 | 2) {
    await step('objections', async () => {
      const r = cur();
      const round = r.rounds.find((x) => x.n === n)!;
      const tally = round.tally!;
      const target = new Set(r.personas.filter((p) => p.target).map((p) => p.id));
      const quotes = shuffle(round.reactions.filter((x) => x.objection && target.has(x.personaId)), rng(`${r.id}:r${n}:quotes`))
        .slice(0, 120)
        .map((x) => ({ id: x.id, variant: x.variant, objection: x.objection!, text: x.impression }));
      const out = await ask(
        'objections',
        { variants: { A: round.variants.A.copy, B: round.variants.B.copy }, counts: tally.objections, quotes },
        { prose: (x) => [...x.groups.map((g) => g.summary), ...x.edits.map((e) => `${e.to} ${e.why}`)], step: 'objections' },
      );
      const counts = new Map(tally.objections.map((c) => [c.tag, c.count]));
      const quoteIds = new Set(quotes.map((q) => q.id));
      const seenTags = new Set<string>();
      const groups = out.groups
        .filter((g) => counts.has(g.tag) && g.summary.trim() && !seenTags.has(g.tag) && seenTags.add(g.tag))
        .map((g) => ({ tag: g.tag, count: counts.get(g.tag)!, summary: g.summary.trim(), reactionIds: g.reactionIds.filter((id) => quoteIds.has(id)).slice(0, 5) }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5);
      const current = cur().variants ?? round.variants;
      // Code fills `from` and drops any edit that would break the page rules or the honesty rules.
      const edits = out.edits.flatMap((e) => {
        const to = e.to.trim();
        const [min, max] = fieldLimits(e.field);
        const from = getField(current[e.variant].copy, e.field);
        const ok = to.length >= Math.max(min, 1) && to.length <= max && to !== from && !plainTextProblem(to) && !findBannedCopy(to).length && e.why.trim();
        return ok ? [{ variant: e.variant, field: e.field, from, to, why: e.why.trim() }] : [];
      });
      emit({ type: 'objections', n, objections: { groups, edits: edits.slice(0, 8) } });
    });
  }

  // ---------- S9, S10: rounds ----------
  async function runRound(): Promise<Run> {
    const r = cur();
    assertOpen();
    if (!r.variants || !r.personas.length) throw new Error('Make the launch kit and the crowd first.');
    const last = r.rounds.at(-1);
    if (last?.finishedAt && !last.objections) {
      await objectionsFor(last.n); // resume: the round is counted, only the objections step is missing
      return cur();
    }
    const n = (last && !last.finishedAt ? last.n : r.rounds.length + 1) as 1 | 2;
    if (n > RUN_LIMITS.rounds) throw new Error('A run has at most 2 crowd rounds: the first, and one re-run after fixing.');
    await step(
      'crowd',
      async () => {
        const variants = r.variants!;
        const t0 = Date.now();
        const salt = `r${n}`;
        emit({
          type: 'round.started',
          round: { n, startedAt: clock(), finishedAt: null, model: o.provider.models.crowd, variants, reactions: [], replies: [], skipped: { A: 0, B: 0 }, tally: null, change: null, objections: null },
        });
        const { reactions, skipped } = await phaseA(variants, salt, t0, (rx) => emit({ type: 'reactions', n, reactions: rx }));
        await judge(reactions, `${r.id}:${salt}`, (anchors) => emit({ type: 'judged', n, anchors }));
        await feedReplies(n, t0).catch((e) => {
          if (!skippable(e)) throw e;
          note('crowd', 'The reply call failed; the feed shows first impressions only.');
        });
        const done = cur().rounds.find((x) => x.n === n)!;
        const target = new Set(cur().personas.filter((p) => p.target).map((p) => p.id));
        const tally = tallyRound(done.reactions, [...OBJECTIONS], (x: { personaId: string }) => target.has(x.personaId)) as RoundTally;
        const first = cur().rounds.find((x) => x.n === 1)!;
        const change = n === 2 ? { A: roundChange(first.reactions, done.reactions, 'A'), B: roundChange(first.reactions, done.reactions, 'B') } : null;
        emit({ type: 'round.done', n, finishedAt: clock(), skipped, tally, change: change as Run['rounds'][number]['change'] });
      },
      `Round ${n}`,
    );
    await objectionsFor(n);
    return cur();
  }

  // ---------- S11: freeze ----------
  /** Phase A RUN_LIMITS.forecastRepeats more times on the final A and B; the min-max is labelled simulation noise. */
  async function freeze(target = 0.05): Promise<ForecastDraft> {
    await step(
      'forecast',
      async () => {
        const r = cur();
        assertOpen();
        if (!r.variants || !r.rounds.some((x) => x.finishedAt)) throw new Error('Run the crowd at least once before freezing.');
        const variants = r.variants;
        let finished = 0;
        const repeats = await Promise.all(
          Array.from({ length: RUN_LIMITS.forecastRepeats }, async (_, i) => {
            const salt = `f${i + 1}`;
            const { reactions } = await phaseA(variants, salt, Date.now());
            const anchors = await judge(reactions, `${r.id}:${salt}`);
            note('forecast', `Repeat ${++finished} of ${RUN_LIMITS.forecastRepeats} done`);
            const side = (v: VariantId) => {
              const judged = reactions.filter((x) => x.variant === v && anchors.has(x.id));
              return { shown: judged.length, joined: judged.filter((x) => anchors.get(x.id) === 5).length };
            };
            return { A: side('A'), B: side('B') };
          }),
        );
        const draft = buildForecast({
          model: o.provider.models.crowd,
          personaCount: r.personas.length,
          fingerprints: { A: variants.A.fingerprint, B: variants.B.fingerprint },
          repeats,
          target,
        }) as ForecastDraft;
        emit({ type: 'forecast.draft', draft });
      },
      'Freezing the forecast',
    );
    return cur().forecast!;
  }

  /** After publish_page: the server's forecast id and clock. There is no way to change a frozen forecast. */
  async function markPublished(result: RpcResult<'publish_page'>, opts: { showcase?: boolean } = {}): Promise<Run> {
    const r = cur();
    if (!r.forecast) throw new Error('Freeze the forecast before publishing.');
    if (r.forecast.frozen) throw new Error('This forecast is already frozen.');
    emit({ type: 'forecast.frozen', id: result.forecast.id, frozenAt: result.forecast.frozenAt });
    emit({ type: 'published', published: { slug: result.slug, status: result.status, showcase: !!opts.showcase, publishedAt: result.publishedAt, expiresAt: result.expiresAt } });
    await save();
    return cur();
  }

  // ---------- S15: report ----------
  async function report(stats: PageStats): Promise<Report> {
    await step('report', async () => {
      const r = cur();
      if (!r.forecast?.frozen) throw new Error('Freeze and publish first.');
      // The run's own frozen forecast, not the server's copy: they are the same document (the server froze this one).
      let rep = reportFromPageStats({ ...stats, forecast: r.forecast }, { capturedAt: clock() }) as Report;
      try {
        const out = await ask('next-tests', { idea: r.idea, report: rep }, { prose: (x) => [x.text], step: 'report' });
        rep = { ...rep, nextTests: out.text.trim().slice(0, 1500) };
      } catch (e) {
        if (!skippable(e)) throw e;
        note('report', 'The next-tests paragraph could not be written; the numbers are complete.');
      }
      emit({ type: 'report', report: rep });
    });
    return cur().report!;
  }

  // ---------- S9 drawer: ask why ----------
  async function askWhy(personaId: string, variant: VariantId, question: string): Promise<string> {
    const r = cur();
    const person = r.personas.find((p) => p.id === personaId);
    const round = [...r.rounds].reverse().find((x) => x.reactions.some((y) => y.personaId === personaId && y.variant === variant));
    const reaction = round?.reactions.find((y) => y.personaId === personaId && y.variant === variant);
    if (!person || !round || !reaction) throw new Error('This person has no answer for that page yet.');
    if (r.askWhy.length >= 50) throw new Error('This run already has 50 answers; start a new run to ask more.');
    const q = question.trim().slice(0, 300);
    if (!q) throw new Error('Type a question first.');
    const out = await ask('ask-why', {
      person: personaCard(person, r.brief),
      page: pageAsText(round.variants[variant].copy, { endsOn: endsOn(r.createdAt), fingerprint: round.variants[variant].fingerprint }),
      reaction: { impression: reaction.impression, intent: reaction.intent },
      question: q,
    }, {
      clean: (raw) => {
        const a = (raw as { answer?: unknown })?.answer;
        if (typeof a !== 'string' || !a.trim()) throw new ProviderError('bad-output', 'The answer came back empty.');
        return { answer: a.trim().slice(0, 800) };
      },
    });
    emit({ type: 'ask-why', entry: { personaId, variant, question: q, answer: out.answer, at: clock() } });
    await save();
    return out.answer;
  }

  /** The whole flow with defaults: the first 2 suggested edits are accepted before the re-run. For tests and the pack. */
  async function runAll(idea: Idea, opts: { id?: string; target?: number; edits?: number } = {}): Promise<Run> {
    await start(idea, { id: opts.id });
    await research();
    await brief();
    await launchKit();
    await buildCrowd();
    await runRound();
    for (const e of cur().rounds[0].objections?.edits.slice(0, opts.edits ?? 2) ?? []) await acceptEdit(e).catch(() => undefined);
    await runRound();
    await freeze(opts.target);
    return cur();
  }

  return {
    get run() {
      return run;
    },
    start,
    grill,
    confirmGrill,
    load,
    resume,
    research,
    brief,
    excludeComplaints,
    launchKit,
    editVariants,
    acceptEdit,
    buildCrowd,
    runRound,
    freeze,
    markPublished,
    report,
    askWhy,
    runAll,
    /** Stops in-flight calls ("Stop" button). `retry()` clears it so the visitor can continue from the saved run. */
    abort: (reason = 'Stopped by you.') => calls.abort(reason),
    retry: () => calls.reset(),
    /** Current parallel limit and the highest number of calls that ran at once (tests, debug panel). */
    get parallel() {
      return { limit: calls.limit, peak: calls.peak };
    },
  };
}
export type Engine = ReturnType<typeof createEngine>;
