// The run event stream the studio renders live, and the ONE reducer that turns events into a Run. Owner: architect.
// The engine emits RunEvents (model results AND visitor actions such as edits), the UI keeps state with applyEvent,
// and the engine saves the Run to IndexedDB after every step so a reload resumes (fix 9).
import { z } from 'zod';
import {
  ArchetypeSchema,
  AskWhySchema,
  BriefSchema,
  ChangeSchema,
  ForecastDraftSchema,
  IdeaSchema,
  LaunchSchema,
  ObjectionsSummarySchema,
  PersonaSchema,
  PublishedSchema,
  ReactionSchema,
  ReplySchema,
  ReportSchema,
  ResearchTrackSchema,
  RoundSchema,
  RoundTallySchema,
  RunSchema,
  SourceSchema,
  TopicSchema,
  UsageSchema,
  VariantsSchema,
  type Run,
} from './run';

export const StepSchema = z.enum(['grill', 'research', 'brief', 'launch', 'crowd', 'objections', 'forecast', 'publish', 'report']);
export type Step = z.infer<typeof StepSchema>;
const roundN = z.union([z.literal(1), z.literal(2)]);

export const RunEventSchema = z.discriminatedUnion('type', [
  /** A fresh, resumed or imported run. Replaces the state. */
  z.object({ type: z.literal('run.loaded'), run: RunSchema }),
  /** Progress line, e.g. "Searching for past attempts". Does not change the Run. */
  z.object({ type: z.literal('step'), step: StepSchema, status: z.enum(['started', 'done', 'failed']), note: z.string().max(200).optional() }),
  /** Streaming research prose (S7). Appends to research[topic].text. */
  z.object({ type: z.literal('research.delta'), topic: TopicSchema, text: z.string() }),
  /** A finished track; its sources are merged into run.sources (ids unique per run). */
  z.object({ type: z.literal('research.done'), topic: TopicSchema, track: ResearchTrackSchema, sources: z.array(SourceSchema) }),
  /** Grill Me: a new question, an answer, the summary, or the confirmed idea. Replaces run.idea. */
  z.object({ type: z.literal('idea'), idea: IdeaSchema }),
  z.object({ type: z.literal('brief'), brief: BriefSchema }),
  /** Visitor ticks / unticks complaints before the crowd is built. */
  z.object({ type: z.literal('complaints.excluded'), ids: z.array(z.string()) }),
  z.object({ type: z.literal('launch'), launch: LaunchSchema, variants: VariantsSchema }),
  /** Visitor edits or an accepted suggested edit (S8, S10). Fingerprints recomputed by the engine. */
  z.object({ type: z.literal('variants.edited'), variants: VariantsSchema }),
  z.object({ type: z.literal('crowd'), archetypes: z.array(ArchetypeSchema), personas: z.array(PersonaSchema) }),
  /** A new round with no reactions yet. */
  z.object({ type: z.literal('round.started'), round: RoundSchema }),
  /** Reactions arrive per batch. The UI drips them into the feed from a queue. */
  z.object({ type: z.literal('reactions'), n: roundN, reactions: z.array(ReactionSchema) }),
  z.object({ type: z.literal('judged'), n: roundN, anchors: z.array(z.object({ reactionId: z.string(), anchor: ReactionSchema.shape.anchor })) }),
  z.object({ type: z.literal('replies'), n: roundN, replies: z.array(ReplySchema) }),
  z.object({
    type: z.literal('round.done'),
    n: roundN,
    finishedAt: z.string(),
    skipped: RoundSchema.shape.skipped,
    tally: RoundTallySchema,
    change: z.object({ A: ChangeSchema, B: ChangeSchema }).nullable(),
  }),
  z.object({ type: z.literal('objections'), n: roundN, objections: ObjectionsSummarySchema }),
  z.object({ type: z.literal('ask-why'), entry: AskWhySchema }),
  /** After the repeats: the draft the studio will send to publish_page. */
  z.object({ type: z.literal('forecast.draft'), draft: ForecastDraftSchema }),
  /** From the publish_page result (server id and clock). */
  z.object({ type: z.literal('forecast.frozen'), id: z.string(), frozenAt: z.string() }),
  z.object({ type: z.literal('published'), published: PublishedSchema }),
  z.object({ type: z.literal('report'), report: ReportSchema }),
  /** Usage of ONE model call; added to run.usage (the live cost meter). */
  z.object({ type: z.literal('usage'), usage: UsageSchema }),
  /** Retryable errors leave the Run as it is so the UI can offer "try again". */
  z.object({ type: z.literal('error'), step: StepSchema, message: z.string().max(500), retryable: z.boolean() }),
]);
export type RunEvent = z.infer<typeof RunEventSchema>;

/** Pure reducer: same events in, same Run out. Never mutates its input. `step` and `error` do not change the Run. */
export function applyEvent(run: Run, e: RunEvent, now = new Date().toISOString()): Run {
  const next = (patch: Partial<Run>): Run => ({ ...run, ...patch, updatedAt: now });
  const round = (n: 1 | 2, f: (r: Run['rounds'][number]) => Run['rounds'][number]) =>
    next({ rounds: run.rounds.map((r) => (r.n === n ? f(r) : r)) });
  // A frozen forecast never changes (S11): later drafts, edits, new rounds or a second freeze are ignored.
  if (run.forecast?.frozen && ['forecast.draft', 'forecast.frozen', 'variants.edited', 'round.started'].includes(e.type)) return run;
  switch (e.type) {
    case 'run.loaded':
      return e.run;
    case 'step':
    case 'error':
      return run;
    case 'research.delta': {
      const t = run.research[e.topic] ?? { text: '', sourceIds: [] };
      return next({ research: { ...run.research, [e.topic]: { ...t, text: t.text + e.text } } });
    }
    case 'research.done': {
      const known = new Set(run.sources.map((s) => s.id));
      return next({
        sources: [...run.sources, ...e.sources.filter((s) => !known.has(s.id))],
        research: { ...run.research, [e.topic]: e.track },
      });
    }
    case 'idea':
      return next({ idea: e.idea });
    case 'brief':
      return next({ brief: e.brief });
    case 'complaints.excluded': {
      if (!run.brief) return run;
      const ids = new Set(e.ids);
      return next({ brief: { ...run.brief, complaints: run.brief.complaints.map((c) => ({ ...c, excluded: ids.has(c.id) })) } });
    }
    case 'launch':
      return next({ launch: e.launch, variants: e.variants });
    case 'variants.edited':
      return next({ variants: e.variants });
    case 'crowd':
      return next({ archetypes: e.archetypes, personas: e.personas });
    case 'round.started':
      return next({ rounds: [...run.rounds.filter((r) => r.n !== e.round.n), e.round] });
    case 'reactions':
      return round(e.n, (r) => ({ ...r, reactions: [...r.reactions, ...e.reactions] }));
    case 'judged': {
      const byId = new Map(e.anchors.map((a) => [a.reactionId, a.anchor]));
      return round(e.n, (r) => ({ ...r, reactions: r.reactions.map((x) => (byId.has(x.id) ? { ...x, anchor: byId.get(x.id)! } : x)) }));
    }
    case 'replies':
      return round(e.n, (r) => ({ ...r, replies: [...r.replies, ...e.replies] }));
    case 'round.done':
      return round(e.n, (r) => ({ ...r, finishedAt: e.finishedAt, skipped: e.skipped, tally: e.tally, change: e.change }));
    case 'objections':
      return round(e.n, (r) => ({ ...r, objections: e.objections }));
    case 'ask-why':
      return next({ askWhy: [...run.askWhy, e.entry] });
    case 'forecast.draft':
      return next({ forecast: { ...e.draft, frozen: null } });
    case 'forecast.frozen':
      return run.forecast ? next({ forecast: { ...run.forecast, frozen: { id: e.id, frozenAt: e.frozenAt } } }) : run;
    case 'published':
      return next({ published: e.published });
    case 'report':
      return next({ report: e.report });
    case 'usage': {
      const u = run.usage;
      return next({
        usage: {
          inputTokens: u.inputTokens + e.usage.inputTokens,
          outputTokens: u.outputTokens + e.usage.outputTokens,
          webSearches: u.webSearches + e.usage.webSearches,
          costUsd: Math.round((u.costUsd + e.usage.costUsd) * 1e6) / 1e6,
        },
      });
    }
  }
}
