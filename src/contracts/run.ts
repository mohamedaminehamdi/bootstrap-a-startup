// The Run format: one JSON document holds a whole run (run.json). Owner: architect.
// Example runs are static JSON in this exact format. Every imported run.json is parsed with RunSchema first (fix 11).
// Every section after `idea` is null/empty while a run is in progress, so a half-done run still validates.
// Numbers (tallies, rates, ranges, p-values, chances) are written ONLY by code (skills/shared/stats.mjs), never by a model.
import { z } from 'zod';
import { CopyFieldSchema, CopySchema, FingerprintSchema, VariantIdSchema } from './template';

export const RUN_SCHEMA_VERSION = 1 as const;

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const isoDate = z.iso.datetime({ offset: true });
const text = (max: number) => z.string().trim().min(1).max(max);
const optText = (max: number) => z.string().trim().max(max); // "" = not given
const rate = z.number().min(0).max(1);
const count = z.number().int().nonnegative();
const sourceId = z.string().regex(/^S\d{1,4}$/);
const complaintId = z.string().regex(/^C\d{1,4}$/);
const personaId = z.string().regex(/^P\d{1,4}$/);
const sourceIds = z.array(sourceId).max(12);
const pair = <T extends z.ZodType>(t: T) => z.object({ A: t, B: t }).strict();
const words = (max: number) => (s: string) => s.split(/\s+/).filter(Boolean).length <= max;

// ---------- Sources and claims ----------
/** Ids ("S1".."Sn") are assigned by code. URLs come only from the API's citation fields, so a model cannot invent one. */
export const SourceSchema = z
  .object({
    id: sourceId,
    url: z.url({ protocol: /^https$/ }),
    title: text(300),
    /** The API's cited_text, trimmed. The UI shows it with the host, never a username. */
    quote: optText(500),
  })
  .strict();
export type Source = z.infer<typeof SourceSchema>;

/** A claim with its sources. No sourceIds = the UI shows "model's guess". */
export const ClaimSchema = z.object({ text: text(600), sourceIds }).strict();
export type Claim = z.infer<typeof ClaimSchema>;

// ---------- Idea (S6) ----------
/** Grill Me (skill grill-me): a short interview before research. The last turn with a === '' is the open question. */
export const GrillSchema = z
  .object({
    turns: z.array(z.object({ q: text(200), suggested: optText(200), a: optText(400) }).strict()).max(8),
    /** The model's summary, edited by the founder before research. null while questions are still coming. */
    draft: z.object({ text: text(600), audience: optText(200), price: optText(60), understanding: text(1500) }).strict().nullable(),
    confirmed: z.boolean(),
  })
  .strict();
export type Grill = z.infer<typeof GrillSchema>;
/** `grill` is optional so runs from before 27 Dec 2026, and runs started without the interview, still load. */
export const IdeaSchema = z.object({ text: text(600), audience: optText(200), price: optText(60), grill: GrillSchema.optional() }).strict();
export type Idea = z.infer<typeof IdeaSchema>;

// ---------- Research (S7, streamed cited prose, one track per topic) ----------
export const TopicSchema = z.enum(['market', 'past', 'customers']);
export type Topic = z.infer<typeof TopicSchema>;
export const ResearchTrackSchema = z.object({ text: z.string().max(30000), sourceIds: z.array(sourceId).max(100) }).strict();
export type ResearchTrack = z.infer<typeof ResearchTrackSchema>;

// ---------- Brief (S7) ----------
export const ForceSchema = z.enum(['push', 'pull', 'anxiety', 'habit']);
/** A real public complaint. Every simulated target person is seeded from one; the UI shows its source host. */
export const ComplaintSchema = z
  .object({
    id: complaintId,
    quote: text(220).refine(words(25), 'Quotes are 25 words at most.'),
    force: ForceSchema,
    sourceId,
    /** The visitor unticked it: "not my customer". Excluded complaints seed nobody. */
    excluded: z.boolean(),
  })
  .strict();
export type Complaint = z.infer<typeof ComplaintSchema>;

export const CANVAS_KEYS = ['problem', 'customers', 'promise', 'solution', 'channels', 'revenue', 'costs', 'metrics', 'advantage'] as const;

export const BriefSchema = z
  .object({
    summary: text(800),
    canvas: z.object(Object.fromEntries(CANVAS_KEYS.map((k) => [k, ClaimSchema])) as Record<(typeof CANVAS_KEYS)[number], typeof ClaimSchema>).strict(),
    competitors: z
      .array(z.object({ name: text(80), price: optText(80), url: z.url({ protocol: /^https$/ }).or(z.literal('')), gap: text(300), sourceIds }).strict())
      .max(12),
    pastAttempts: z
      .array(z.object({ name: text(80), whatHappened: text(400), whyItFailed: text(400), from: z.enum(['snapshot', 'search']), sourceIds }).strict())
      .max(12),
    complaints: z.array(ComplaintSchema).max(60),
    priceAnchors: z.array(z.object({ what: text(120), price: text(60), sourceIds }).strict()).max(12),
    risks: z
      .array(z.object({ kind: z.enum(['cb-insights', 'tarpit', 'founder-fit', 'other']), title: text(100), detail: text(500), sourceIds }).strict())
      .max(12),
    /** "Ask these of real people" (Mom Test style). Never run on simulated people. */
    questions: z.array(text(200)).max(10),
  })
  .strict();
export type Brief = z.infer<typeof BriefSchema>;

// ---------- Launch kit (S8) ----------
export const VariantSchema = z.object({ copy: CopySchema, fingerprint: FingerprintSchema }).strict();
export type Variant = z.infer<typeof VariantSchema>;
export const VariantsSchema = pair(VariantSchema);
export type Variants = z.infer<typeof VariantsSchema>;

export const LaunchSchema = z
  .object({
    /** One line each: what makes A and B different (e.g. pain-led vs outcome-led). */
    angles: pair(text(200)),
    post: z.object({ title: text(100), body: text(1500) }).strict(),
    ads: z.array(z.object({ variant: VariantIdSchema, headline: text(40), body: text(125) }).strict()).length(3),
  })
  .strict();
export type Launch = z.infer<typeof LaunchSchema>;

// ---------- Crowd ----------
/** Without the refinement, so prompt schemas can .omit() from it (zod 4 forbids omit on refined objects). */
/** Age bands for simulated people. The seeds step picks the bands that fit each archetype; code spreads people across them. */
export const AGES = ['18-24', '25-34', '35-44', '45-54', '55-64', '65+'] as const;

export const ArchetypeFields = z
  .object({
    id: z.string().regex(/^A\d{1,3}$/),
    label: text(80),
    target: z.boolean(),
    /** The real complaints this archetype speaks from. Empty only for non-target people. */
    complaintIds: z.array(complaintId).max(8),
    workaround: text(200),
    worry: text(200),
    /** Share of the crowd, 0..1. Code expands archetypes into RUN_LIMITS.personas people. */
    weight: rate,
    /** Age bands people in this situation realistically span (optional: older runs have none; code then uses all). */
    ages: z.array(z.enum(AGES)).min(1).max(AGES.length).optional(),
  })
  .strict();
export const ArchetypeSchema = ArchetypeFields.refine((a) => !a.target || a.complaintIds.length > 0, 'target archetypes need a complaint');
export type Archetype = z.infer<typeof ArchetypeSchema>;

/** A simulated person. No names or handles: the UI shows the label ("Clinic office manager · sceptical"). */
export const PersonaSchema = z
  .object({
    id: personaId,
    archetypeId: ArchetypeFields.shape.id,
    label: text(80),
    target: z.boolean(),
    /** The real complaint this person was seeded from (the seat drawer links its source). null only for non-target people. */
    complaintId: complaintId.nullable(),
    /** Avatars are drawn by our code from this seed. */
    avatarSeed: count,
    traits: z
      .object({
        budget: z.enum(['tight', 'some', 'comfortable']),
        scepticism: z.enum(['low', 'mid', 'high']),
        channel: text(40),
        // Optional so runs made before 25 Dec 2026 still load.
        age: z.enum(AGES).optional(),
        personality: text(80).optional(),
      })
      .strict(),
    workaround: text(200),
    worry: text(200),
  })
  .strict()
  .refine((p) => !p.target || p.complaintId !== null, 'target people need a seed complaint');
export type Persona = z.infer<typeof PersonaSchema>;

/** Fixed objection tags so code can count them. */
export const OBJECTIONS = ['price', 'trust', 'have-a-tool', 'not-for-me', 'unclear', 'timing', 'privacy', 'other'] as const;
export const ObjectionSchema = z.enum(OBJECTIONS);

/** The judge maps each "what I'd do now" text to one of 5 fixed anchors, blind (no persona, no variant).
 *  5 = joins. The grid colours: 5 joined, 4 interested, 3 asked, 1-2 scrolled past; non-target people are grey. */
export const JUDGE_ANCHORS = {
  1: 'Would not sign up and would not come back',
  2: 'Not now; might glance at it again later',
  3: 'Unsure; wants a question answered first',
  4: 'Interested; would read more or save it',
  5: 'Would join the waitlist now',
} as const;
export const AnchorSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]);
export type Anchor = z.infer<typeof AnchorSchema>;
export const JOIN_ANCHOR = 5 as const;

/** Van Westendorp answers in the idea's currency per its unit. Target people only. Weakest signal: label it so. */
export const PriceAnswerSchema = z
  .object({ tooCheap: z.number().nonnegative(), bargain: z.number().nonnegative(), expensive: z.number().nonnegative(), tooExpensive: z.number().nonnegative() })
  .strict();

/** Phase A: one person, one variant, seen alone with no memory. All numbers come from these. */
export const ReactionSchema = z
  .object({
    id,
    personaId,
    variant: VariantIdSchema,
    /** ms since the round started, so recorded runs replay at real speed. */
    at: count,
    /** Their first impression, about 40 words at most. Shown in the feed. */
    impression: text(400),
    /** "What I'd do now and why". The judge sees only this. */
    intent: text(400),
    objection: ObjectionSchema.nullable(),
    price: PriceAnswerSchema.nullable(),
    /** null until judged (or when the judge call failed). */
    anchor: AnchorSchema.nullable(),
  })
  .strict();
export type Reaction = z.infer<typeof ReactionSchema>;

/** A reply under a top post (one reply call per round). Colour and quotes only; never counted. */
export const ReplySchema = z.object({ id, parentId: id, personaId, at: count, text: text(400) }).strict();
export type Reply = z.infer<typeof ReplySchema>;

// ---------- Numbers (code only) ----------
/** A rate with its range. Which range is stated where it is used: Wilson 95% for a round, min-max of repeats for a forecast. */
export const RateRangeSchema = z
  .object({ low: rate, mid: rate, high: rate })
  .strict()
  .refine((r) => r.low <= r.mid && r.mid <= r.high, 'need low <= mid <= high');
export type RateRange = z.infer<typeof RateRangeSchema>;

export const VariantTallySchema = z
  .object({ shown: count, judged: count, joined: count, interested: count, joinRate: RateRangeSchema })
  .strict();

export const RoundTallySchema = z
  .object({
    A: VariantTallySchema,
    B: VariantTallySchema,
    /** Paired exact test (McNemar) over people who answered both: onlyA joined A not B, onlyB the reverse. */
    paired: z.object({ onlyA: count, onlyB: count, p: rate, verdict: z.enum(['A', 'B', 'no-clear-winner']) }).strict(),
    objections: z.array(z.object({ tag: ObjectionSchema, count }).strict()).max(OBJECTIONS.length),
    /** Van Westendorp range from target people, or null with too few answers. */
    price: z.object({ low: z.number().nonnegative(), high: z.number().nonnegative(), answers: count }).strict().nullable(),
  })
  .strict();
export type RoundTally = z.infer<typeof RoundTallySchema>;

/** Round 2 vs round 1, per variant, same people: "18 moved toward joining, 5 moved away". */
export const ChangeSchema = z
  .object({ toward: count, away: count, p: rate, verdict: z.enum(['better', 'worse', 'no-clear-change']) })
  .strict();

// ---------- Rounds (S9, S10) ----------
export const SuggestedEditSchema = z.object({ variant: VariantIdSchema, field: CopyFieldSchema, from: z.string().max(200), to: text(200), why: text(300) }).strict();
export type SuggestedEdit = z.infer<typeof SuggestedEditSchema>;

/** The objections skill's output, with counts filled by code. */
export const ObjectionsSummarySchema = z
  .object({
    groups: z.array(z.object({ tag: ObjectionSchema, count, summary: text(300), reactionIds: z.array(id).max(5) }).strict()).max(5),
    edits: z.array(SuggestedEditSchema).max(8),
  })
  .strict();
export type ObjectionsSummary = z.infer<typeof ObjectionsSummarySchema>;

export const RoundSchema = z
  .object({
    n: z.union([z.literal(1), z.literal(2)]),
    startedAt: isoDate,
    finishedAt: isoDate.nullable(),
    model: text(80),
    /** The exact copy this round showed (pitches change between rounds). */
    variants: VariantsSchema,
    reactions: z.array(ReactionSchema).max(1000),
    replies: z.array(ReplySchema).max(200),
    /** People with no usable answer (refused or malformed batch), per variant. Shown, never hidden. */
    skipped: pair(count),
    tally: RoundTallySchema.nullable(),
    /** Round 2 only. */
    change: pair(ChangeSchema).nullable(),
    objections: ObjectionsSummarySchema.nullable(),
  })
  .strict();
export type Round = z.infer<typeof RoundSchema>;

export const AskWhySchema = z.object({ personaId, variant: VariantIdSchema, question: text(300), answer: text(800), at: isoDate }).strict();
export type AskWhy = z.infer<typeof AskWhySchema>;

// ---------- Forecast (S11) ----------
/** What the studio sends to publish_page. Phase A run RUN_LIMITS.forecastRepeats more times on the final A and B. */
export const ForecastDraftSchema = z
  .object({
    model: text(80),
    personaCount: z.number().int().positive(),
    fingerprints: pair(FingerprintSchema),
    repeats: z.array(pair(z.object({ shown: count, joined: count }).strict())).min(1).max(5),
    /** Pooled simulated join rate; low/high = min-max over the repeats ("simulation noise"). Raw, never "corrected". */
    rates: pair(RateRangeSchema),
    /** "chance B beats A" from the beta-binomial in stats.mjs. */
    chanceBBeatsA: rate,
    winner: z.enum(['A', 'B', 'none']),
    /** The visitor's sign-up target before sharing (default 0.05). */
    target: rate,
  })
  .strict();
export type ForecastDraft = z.infer<typeof ForecastDraftSchema>;

/** frozen is set from the publish_page result: the server's id and clock. There is no function to change it. */
export const ForecastSchema = ForecastDraftSchema.extend({
  frozen: z.object({ id: z.uuid(), frozenAt: isoDate }).strict().nullable(),
}).strict();
export type Forecast = z.infer<typeof ForecastSchema>;

// ---------- Published page (S11) ----------
/** The owner token is a secret and is NEVER part of a Run (runs get exported and shared). The UI keeps it apart. */
export const PublishedSchema = z
  .object({
    slug: z.string().regex(/^[a-z0-9-]{3,40}$/),
    status: z.enum(['pending', 'live', 'ended', 'taken-down', 'hidden']),
    showcase: z.boolean(),
    publishedAt: isoDate,
    /** null while pending: a stranger's 14 days start when the admin approves. */
    expiresAt: isoDate.nullable(),
  })
  .strict();
export type Published = z.infer<typeof PublishedSchema>;

// ---------- Report (S15). Every sentence is a filled template; only nextTests is model text. ----------
export const RealCountsSchema = z
  .object({ visitors: count, signups: count })
  .strict()
  .refine((c) => c.signups <= c.visitors, 'signups <= visitors');
export type RealCounts = z.infer<typeof RealCountsSchema>;

export const ReportSchema = z
  .object({
    capturedAt: isoDate,
    real: pair(RealCountsSchema),
    bySource: z.array(z.object({ source: z.string().max(20) }).extend(RealCountsSchema.shape).strict()).max(20),
    /** Views or sign-ups flagged by the rate rules, and voided by the admin. Never in the counts above. */
    flagged: count,
    /** under 50 visitors per variant: counts only. 50-199: early. 200+ pooled: the level check is allowed. */
    stage: z.enum(['counts-only', 'early', 'comparable']),
    /** Leads the report. Pooled over both variants. */
    level: z
      .object({
        simulated: RateRangeSchema,
        real: RateRangeSchema.nullable(),
        verdict: z.enum(['ran-hot', 'within-range', 'within-range-wide', 'ran-cold', 'not-yet']),
      })
      .strict(),
    /** "chance B beats A: 87% (we call it at 95%)", with the visitors still needed. */
    winner: z
      .object({
        chanceBBeatsA: rate.nullable(),
        callAt: z.literal(0.95),
        visitorsStillNeeded: count.nullable(),
        realWinner: z.enum(['A', 'B']).nullable(),
        simPicked: z.enum(['A', 'B', 'none']),
        verdict: z.enum(['yes', 'no', 'not-called-yet']),
      })
      .strict(),
    target: z.object({ rate, hit: z.boolean().nullable() }).strict(),
    /** The one model-written paragraph (compare-and-next-tests skill). */
    nextTests: optText(1500),
  })
  .strict();
export type Report = z.infer<typeof ReportSchema>;

// ---------- Run ----------
export const UsageSchema = z
  .object({ inputTokens: count, outputTokens: count, webSearches: count, costUsd: z.number().nonnegative() })
  .strict();
export type Usage = z.infer<typeof UsageSchema>;

export const RunSchema = z
  .object({
    schemaVersion: z.literal(RUN_SCHEMA_VERSION),
    id,
    createdAt: isoDate,
    updatedAt: isoDate,
    idea: IdeaSchema,
    provider: z.enum(['anthropic', 'mock']),
    /** Shown on every run and example: results drift between models and over time. */
    models: z.object({ writer: text(80), crowd: text(80) }).strict(),
    /** true for recorded example runs (read-only, replayed at real speed). */
    example: z.boolean(),
    sources: z.array(SourceSchema).max(300),
    research: z.object({ market: ResearchTrackSchema.nullable(), past: ResearchTrackSchema.nullable(), customers: ResearchTrackSchema.nullable() }).strict(),
    brief: BriefSchema.nullable(),
    /** The current A and B (edited during the fix step). Each round keeps its own copy. */
    variants: VariantsSchema.nullable(),
    launch: LaunchSchema.nullable(),
    archetypes: z.array(ArchetypeSchema).max(40),
    personas: z.array(PersonaSchema).max(1000),
    rounds: z.array(RoundSchema).max(2),
    askWhy: z.array(AskWhySchema).max(50),
    forecast: ForecastSchema.nullable(),
    published: PublishedSchema.nullable(),
    report: ReportSchema.nullable(),
    usage: UsageSchema,
  })
  .strict()
  .superRefine((run, ctx) => {
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
    const sources = new Set(run.sources.map((s) => s.id));
    const checkSources = (ids: string[], path: (string | number)[]) =>
      ids.forEach((s) => sources.has(s) || issue(path, `unknown source ${s}`));
    for (const t of ['market', 'past', 'customers'] as const) {
      const track = run.research[t];
      if (track) checkSources(track.sourceIds, ['research', t]);
    }
    const complaints = new Set<string>();
    if (run.brief) {
      const b = run.brief;
      for (const k of CANVAS_KEYS) checkSources(b.canvas[k].sourceIds, ['brief', 'canvas', k]);
      const lists = { competitors: b.competitors, pastAttempts: b.pastAttempts, priceAnchors: b.priceAnchors, risks: b.risks };
      for (const [k, list] of Object.entries(lists)) list.forEach((item, i) => checkSources(item.sourceIds, ['brief', k, i]));
      b.complaints.forEach((c, i) => {
        checkSources([c.sourceId], ['brief', 'complaints', i]);
        complaints.add(c.id);
      });
    }
    run.archetypes.forEach((a, i) => a.complaintIds.forEach((c) => complaints.has(c) || issue(['archetypes', i], `unknown complaint ${c}`)));
    const people = new Set(run.personas.map((p) => p.id));
    run.personas.forEach((p, i) => p.complaintId && !complaints.has(p.complaintId) && issue(['personas', i], `unknown complaint ${p.complaintId}`));
    run.rounds.forEach((r, i) => {
      if (r.n !== i + 1) issue(['rounds', i, 'n'], 'rounds are numbered 1, 2 in order');
      r.reactions.forEach((x, j) => people.has(x.personaId) || issue(['rounds', i, 'reactions', j], `unknown person ${x.personaId}`));
    });
    const f = run.forecast?.frozen;
    if (f && run.published && Date.parse(f.frozenAt) > Date.parse(run.published.publishedAt))
      issue(['forecast'], 'the forecast must be frozen before the page went live');
  });
export type Run = z.infer<typeof RunSchema>;

/** A fresh run. The engine fills it in through events (events.ts applyEvent). */
export function emptyRun(init: { id: string; idea: Idea; provider: Run['provider']; models: Run['models']; now: string }): Run {
  return {
    schemaVersion: RUN_SCHEMA_VERSION,
    id: init.id,
    createdAt: init.now,
    updatedAt: init.now,
    idea: init.idea,
    provider: init.provider,
    models: init.models,
    example: false,
    sources: [],
    research: { market: null, past: null, customers: null },
    brief: null,
    variants: null,
    launch: null,
    archetypes: [],
    personas: [],
    rounds: [],
    askWhy: [],
    forecast: null,
    published: null,
    report: null,
    usage: { inputTokens: 0, outputTokens: 0, webSearches: 0, costUsd: 0 },
  };
}
