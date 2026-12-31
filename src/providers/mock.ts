// Mock provider: no key, no network. Deterministic for a seed, realistic enough that the studio, the tests and the e2e run
// look like a real run. Answers by prompt id and reads only the request input (like the real prompts do).
// Each draw is seeded by (seed, prompt, input, how often that exact input was seen), so repeats and A/A checks get fresh
// noise, as a real model would, while the whole run stays reproducible.
// Owner: engine builder. All text below is mock content, not prompts (prompts live in skills/).
import { MODELS } from '../config/app';
import { ProviderError, type LlmRequest, type LlmResult, type Provider } from '../contracts/provider';
import type { Source } from '../contracts/run';
import type { PersonaCard, PromptInput } from '../contracts/skills';
import { CopySchema, type Copy } from '../contracts/template';
import { hash, pick, rng, shuffle } from '../engine/random';
import { usageOf } from '../llm';

type Rand = () => number;
type Answer = { json?: unknown; text?: string; citations?: Source[] };

export type MockOptions = {
  seed?: string | number;
  /** 0 (default) answers at once. ~400 looks like a real run in the studio: research streams, batches take a second or two. */
  delayMs?: number;
  /** Multiplies the reported cost (tests use it to hit the $3 stop quickly). */
  costScale?: number;
  /** Test hook: throw this error for matching calls. */
  fail?: (req: LlmRequest, attempt: number) => ProviderError | null;
};

/** Phrases the mock's suggested edits add; pages that contain them read a little better to the mock crowd. */
const FIXES = ['no card needed', 'alongside the tools', 'less than one missed hour', 'does the busywork', 'one-person teams', 'ready in minutes', 'never sold'];

// ---------- helpers ----------
const clip = (s: string, max: number) => {
  if (s.length <= max) return s;
  const cut = s.slice(0, max + 1);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), 1)).replace(/[ ,;:-]+$/, '');
};
const plain = (s: string) => s.replace(/[^A-Za-z0-9 ,'’$-]/g, ' ').replace(/\s+/g, ' ').trim();
const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const fill = (t: string, card: PersonaCard) => t.replace('{workaround}', card.workaround).replace('{worry}', card.worry);
/** The idea's first clause, plain, at most `max` characters. */
const shortIdea = (text: string, max = 60) => clip(plain(text.split(/[:.!?;(]|\s-\s/)[0] || text), max);

// ---------- Grill Me ----------
/** Practice questions in a fixed order; the mock is "sure" after 5 answers, so Practice shows the early stop. */
const GRILL: { label: string; q: string; s: (i: PromptInput<'grill'>['idea']) => string }[] = [
  { label: 'Who', q: 'Who has this problem most? Picture one real person.', s: (i) => i.audience || 'People who run a small business on their own' },
  { label: 'Today', q: 'What do they do about it today?', s: () => 'Text reminders by hand, a spreadsheet and a lot of patience' },
  { label: 'How often', q: 'How often does it hurt, and what does it cost them?', s: () => 'Every week; one no-show costs a whole paid slot' },
  { label: 'Smallest version', q: 'What is the smallest version you would build?', s: () => 'Automatic reminders plus a small hold fee at booking' },
  { label: 'Price', q: 'What would you charge?', s: (i) => i.price || '$12 a month' },
];
function grill(input: PromptInput<'grill'>): Answer {
  const n = input.answers.length;
  if (input.questionsLeft > 0 && n < GRILL.length) {
    const t = GRILL[n];
    return { json: { done: false, question: t.q, suggested: t.s(input.idea), summary: null } };
  }
  const said = (k: number) => input.answers[k]?.a.trim() || 'not said';
  const lines = GRILL.map((t, k) => `${t.label}: ${said(k)}`);
  return {
    json: {
      done: true,
      question: '',
      suggested: '',
      summary: {
        text: input.idea.text,
        audience: clip(input.answers[0]?.a.trim() || input.idea.audience, 200),
        price: clip(input.answers[4]?.a.trim() || input.idea.price, 60),
        understanding: clip([...lines, 'Wrong if: not said'].join('\n'), 1500),
      },
    },
  };
}

// ---------- research ----------
const RESEARCH = {
  market: {
    titles: ['Small business software survey', 'Review roundup of tools in this space', 'Why people quit new apps: reviews analysed', 'Price list of nearby tools'],
    text: [
      'People already spend money on parts of this problem. Small teams mostly patch it together with spreadsheets and general apps [S1].',
      'Paid tools exist, but most are built for larger companies and cost more than a solo worker wants to pay [S2]. Reviews often name setup time as the main reason people give up [S3].',
      'Prices for nearby tools sit between free and about $30 a month [S4].',
    ],
  },
  past: {
    titles: ['An earlier app for the same job, and what happened', 'Shutdown note from a similar product', 'Founder interview: why we stopped', 'Startup post-mortems, sorted by cause'],
    text: [
      'Several earlier products tried to solve "{idea}". One grew through word of mouth, then stalled when it raised prices [S1].',
      'Another closed after it could not reach customers cheaply [S2]. A common thread: the problem is real, but people already have a habit that is good enough [S3].',
      'This looks like a crowded idea space, so a sharp angle matters [S4].',
    ],
  },
  customers: {
    titles: ['Forum thread: how do you handle this?', 'Community discussion: tools that did not stick', 'Q&A: would you pay for this?', 'Discussion thread on switching worries'],
    text: [
      'In forums, people describe this problem in plain words: lost time, awkward follow-ups and tools that do not fit [S1].',
      'Many say they keep a manual routine because switching feels risky [S2]. Some would pay a small monthly fee if setup took minutes [S3].',
      'Worries come up about data, lock-in and learning yet another app [S4].',
    ],
  },
} as const;

function research(input: PromptInput<'research'>): Answer {
  const r = RESEARCH[input.topic];
  const h = hash(input.idea.text).toString(36);
  const citations: Source[] = r.titles.map((title, i) => ({
    id: `S${i + 1}`,
    url: `https://example.org/${input.topic}/${h}-${i + 1}`,
    title,
    quote: r.text[Math.min(i, 2)].replace(/ \[S\d\]/g, '').slice(0, 140),
  }));
  return { text: r.text.join(' ').replace('{idea}', shortIdea(input.idea.text, 80)), citations };
}

// ---------- brief ----------
const COMPLAINTS: { quote: string; force: 'push' | 'pull' | 'anxiety' | 'habit' }[] = [
  { quote: 'Every week I lose hours to this and nobody else will touch it.', force: 'push' },
  { quote: 'I am scared of switching and losing what I already have set up.', force: 'anxiety' },
  { quote: 'Honestly a spreadsheet and reminders on my phone get me most of the way.', force: 'habit' },
  { quote: 'If something just handled it for me, I would happily pay a little each month.', force: 'pull' },
  { quote: 'It is the most annoying part of my job, and it always happens at the worst time.', force: 'push' },
  { quote: 'Every tool I tried wanted my whole history before it did anything useful.', force: 'anxiety' },
  { quote: 'We have always done it by hand; changing that means retraining everyone.', force: 'habit' },
  { quote: 'I want to see in one place what is done and what is waiting on me.', force: 'pull' },
];

function brief(input: PromptInput<'brief'>): Answer {
  const ids = (t: { sources: Source[] }) => t.sources.map((s) => s.id);
  const m = ids(input.market), p = ids(input.past), c = ids(input.customers);
  const any = [...m, ...p, ...c];
  const at = (xs: string[], i: number) => (xs.length ? [xs[i % xs.length]] : []);
  const aud = plain(input.idea.audience) || 'People with this problem';
  const claim = (text: string, sourceIds: string[] = []) => ({ text, sourceIds });
  return {
    json: {
      summary: clip(`${aud} lose time to this every week. Tools exist, but most do not fit how they work today, and setup is the usual reason people give up.`, 800),
      canvas: {
        problem: claim('Hours lost every week to a manual, awkward routine', at(c, 0)),
        customers: claim(clip(aud, 200)),
        promise: claim('The busywork handled, without learning a big new tool'),
        solution: claim(shortIdea(input.idea.text, 200)),
        channels: claim('Community forums, group chats and word of mouth', at(c, 1)),
        revenue: claim(input.idea.price ? `Planned price: ${plain(input.idea.price)}` : 'Small monthly fee (model’s guess)'),
        costs: claim('Hosting, support time and messaging fees'),
        metrics: claim('Weekly active users and hours saved per week'),
        advantage: claim('None yet: a sharper angle than general tools'),
      },
      competitors: [
        { name: 'A large all-in-one suite', price: '$25 a month', url: input.market.sources[1]?.url ?? '', gap: 'Built for bigger teams; slow to set up', sourceIds: at(m, 1) },
        { name: 'A popular free app', price: 'Free', url: '', gap: 'Covers part of the job; the rest stays manual', sourceIds: at(m, 0) },
        { name: 'A spreadsheet template', price: 'Free', url: '', gap: 'Works until it breaks; nobody keeps it updated', sourceIds: [] },
      ],
      pastAttempts: [
        { name: 'An earlier app for the same job', whatHappened: 'Grew by word of mouth, then stalled', whyItFailed: 'Raised prices before it was a habit', from: 'search', sourceIds: at(p, 0) },
        { name: 'A similar product', whatHappened: 'Closed after two years', whyItFailed: 'Could not reach customers cheaply', from: 'search', sourceIds: at(p, 1) },
      ],
      complaints: any.length ? COMPLAINTS.map((x, i) => ({ ...x, sourceId: (c.length ? c : any)[i % (c.length || any.length)] })) : [],
      priceAnchors: [
        { what: 'All-in-one suites', price: '$25 a month', sourceIds: at(m, 3) },
        { what: 'Free apps with paid add-ons', price: '$5 to $10 a month', sourceIds: at(m, 3) },
      ],
      risks: [
        { kind: 'cb-insights', title: 'No market need', detail: 'People may accept the problem as part of the job. Check how often they try to fix it today.', sourceIds: at(p, 3) },
        { kind: 'tarpit', title: 'Crowded idea space', detail: 'Several earlier products tried this; find out what is different now.', sourceIds: at(p, 2) },
        { kind: 'founder-fit', title: 'Does the founder have this problem?', detail: 'Unknown from here. Ask five people in the audience first.', sourceIds: [] },
      ],
      questions: [
        'When did this last cost you time, and what did you do about it?',
        'What do you use today, and what do you dislike about it?',
        'Have you paid for anything to fix this? What happened?',
        'Who else is involved when this goes wrong?',
      ],
    },
  };
}

// ---------- crowd seeds ----------
const TARGETS = [
  ['Solo owner doing everything alone', 'keep it in a notebook and text people by hand', 'losing a week setting up yet another tool'],
  ['Busy team lead short on time', 'use a shared spreadsheet that nobody updates', 'getting the team to change habits'],
  ['Price-watching side-hustler', 'use free apps and put up with the gaps', 'paying monthly for something used twice'],
  ['Veteran of three abandoned tools', 'went back to doing it by hand after the last app', 'another tool that promises a lot and fades'],
  ['Newcomer still finding a routine', 'ask friends what they use and copy it', 'picking the wrong thing and wasting money'],
  ['Careful planner who reads the fine print', 'keep a checklist and double-check everything', 'where their data goes and who can see it'],
  ['Early adopter who tries new apps', 'try a new app every few months', 'wasting time if it never gets built'],
] as const;
const OTHERS = [
  ['Student browsing for fun', 'do not deal with this at all', 'nothing in particular'],
  ['Developer who builds their own tools', 'write a quick script when I need one', 'paying for something I could build'],
  ['Retired and curious about new ideas', 'have no need for it day to day', 'too many apps already'],
  ['Works in a different field', 'have never had this problem', 'not seeing who needs it'],
  ['Investor scanning for trends', 'read about many ideas a week', 'whether enough people want it'],
] as const;

function seeds(input: PromptInput<'seeds'>): Answer {
  const ids = input.brief.complaints.filter((c) => !c.excluded).map((c) => c.id);
  return {
    json: {
      archetypes: [
        ...TARGETS.map(([label, workaround, worry], i) => ({
          label, target: true, workaround, worry, weight: 0.6 / TARGETS.length,
          complaintIds: [ids[i % ids.length], ids[(i + 3) % ids.length]].filter((x, j, a) => x && a.indexOf(x) === j),
        })),
        ...OTHERS.map(([label, workaround, worry]) => ({ label, target: false, workaround, worry, weight: 0.4 / OTHERS.length, complaintIds: [] })),
      ],
    },
  };
}

// ---------- launch kit ----------
const NAMES = ['Brightlane', 'Tallyhop', 'Northdesk', 'Quietloop', 'Fernwork', 'Pocketline', 'Steadyhand', 'Clearpath'];
const GENERIC: Copy = {
  productName: 'Steadyhand',
  headline: 'Hand off the weekly busywork',
  subhead: 'A small helper that takes care of the dull, repeating part of your week, set up in minutes.',
  benefits: ['Set up in minutes, not days', 'Less time chasing, more time doing the work', 'See at a glance what needs you today'],
  audience: 'People who deal with this every week',
  price: '',
};

function launchKit(input: PromptInput<'launch-kit'>, rand: Rand): Answer {
  const idea = shortIdea(input.idea.text, 60);
  const aud = clip(plain(input.idea.audience), 110) || GENERIC.audience;
  const price = clip(plain(input.idea.price), 40);
  const productName = pick(NAMES, rand);
  const make = (c: Copy) => (CopySchema.safeParse(c).success ? c : { ...GENERIC, productName, price: '' });
  const A = make({
    productName,
    headline: clip(`${upperFirst(idea)}, minus the busywork`, 90),
    subhead: clip(`Built for ${lowerFirst(aud)}. It runs quietly in the background, and setup takes minutes, not days.`, 200),
    benefits: ['Set up in minutes, not days', 'Less time chasing, more time doing the work', 'See at a glance what needs you today'],
    audience: aud,
    price,
  });
  const B = make({
    productName,
    headline: clip(`Get your week back: ${lowerFirst(idea)}`, 90),
    subhead: clip(`Picture a calmer week. ${upperFirst(idea)}, handled for you while you get on with the real work.`, 200),
    benefits: ['A calmer week from day one', 'Nothing to learn: it fits how you already work', 'Fewer surprises and fewer late nights'],
    audience: aud,
    price,
  });
  return {
    json: {
      angles: { A: 'Pain-led: the busywork it removes', B: 'Outcome-led: the calmer week it gives back' },
      post: {
        title: clip(`Testing an idea before building it: ${idea}`, 100),
        body: `I am testing an idea before I build anything: ${idea}. If this sounds like your week, the page has a waitlist. Nothing is built yet, nothing is charged, and nobody will email you.`,
      },
      ads: [
        { variant: 'A', headline: clip('Less busywork every week', 40), body: clip(`${upperFirst(idea)}. Join the waitlist to hear if it gets built.`, 125) },
        { variant: 'B', headline: clip('Get your week back', 40), body: clip(`A calmer week for ${lowerFirst(aud)}. Not built yet: join the waitlist.`, 125) },
        { variant: 'A', headline: clip(`Meet ${productName}`, 40), body: clip('Set up in minutes, then forget about it. Join the waitlist.', 125) },
      ],
      variants: { A, B },
    },
  };
}

// ---------- first impressions (Phase A) ----------
const SAY: Record<1 | 2 | 3 | 4 | 5, { impression: string[]; intent: string[] }> = {
  5: {
    impression: ['This is close to my week. I would put my email down.', 'Finally something aimed at this. Right now I {workaround}, and that gets old.', 'Simple pitch and a clear price. I would join and see.'],
    intent: ['I would join the waitlist now to hear when it is ready.', 'Signing up for the waitlist right away.', 'I would put my email in today.'],
  },
  4: {
    impression: ['Looks useful. I would want to see how it handles {worry}.', 'Interesting. Right now I {workaround}; this might beat it.', 'Nice idea, but I need to see it working.'],
    intent: ['Interested; I would save the page and read more later.', 'I would bookmark it and come back when I have time.'],
  },
  3: {
    impression: ['How is this different from what I do now? I {workaround}.', 'What happens with {worry}? The page does not say.', 'What would it cost after the waitlist?'],
    intent: ['Unsure; I want one question answered before I sign up.', 'I would look for more details first, then decide.'],
  },
  2: {
    impression: ['Not right now. Maybe later in the year.', 'Seems fine, but I {workaround} and that works well enough.'],
    intent: ['Not now; I might glance at it again later.', 'Maybe later, not today.'],
  },
  1: {
    impression: ['Not for me.', 'I scrolled past; this is not my problem.', 'Too vague for me to care.'],
    intent: ['I would scroll past and not come back.', 'Not interested, moving on.'],
  },
};

function joinChance(card: PersonaCard, quality: number) {
  if (!card.target) return 0.015 * quality;
  const base = { low: 0.16, mid: 0.1, high: 0.05 }[card.scepticism];
  return base * { tight: 0.7, some: 1, comfortable: 1.2 }[card.budget] * quality;
}

function objectionFor(card: PersonaCard, anchor: number, rand: Rand) {
  if (anchor === 5) return rand() < 0.2 ? 'price' : null;
  if (!card.target && anchor <= 2) return 'not-for-me';
  const bag = ['unclear', 'have-a-tool', 'timing', 'other'];
  if (card.budget === 'tight') bag.push('price', 'price', 'price');
  else bag.push('price');
  if (card.scepticism === 'high') bag.push('trust', 'trust', 'trust');
  else bag.push('trust');
  if (/data|see it/.test(card.worry)) bag.push('privacy', 'privacy');
  if (anchor <= 2) bag.push('have-a-tool', 'have-a-tool');
  return pick(bag, rand);
}

function firstImpression(input: PromptInput<'first-impression'>, rand: Rand): Answer {
  const page = input.page.toLowerCase();
  const quality = 0.8 + 0.4 * (hash(page) / 2 ** 32) + 0.25 * FIXES.filter((f) => page.includes(f)).length;
  const price = Number(/planned price:[^\d\n]*(\d+(?:\.\d+)?)/.exec(page)?.[1] ?? 10);
  const reactions = input.people.flatMap((card) => {
    if (rand() < 0.015) return []; // a person now and then gets no usable answer, as with a real model
    const p = joinChance(card, quality), u = rand();
    const rest = card.target ? [0.18, 0.15, 0.25] : [0.05, 0.06, 0.25];
    const anchor = (u < p ? 5 : u < p + rest[0] ? 4 : u < p + rest[0] + rest[1] ? 3 : u < p + rest[0] + rest[1] + rest[2] ? 2 : 1) as 1 | 2 | 3 | 4 | 5;
    const f = { tight: 0.6, some: 1, comfortable: 1.4 }[card.budget] * (0.7 + 0.6 * rand());
    const r = (x: number) => Math.max(0, Math.round(price * x * f));
    return [{
      personaId: card.id,
      impression: fill(pick(SAY[anchor].impression, rand), card),
      intent: pick(SAY[anchor].intent, rand),
      objection: objectionFor(card, anchor, rand),
      price: card.target ? { tooCheap: r(0.3), bargain: r(0.6), expensive: r(1.3), tooExpensive: r(2) } : null,
    }];
  });
  return { json: { reactions } };
}

/** Blind: reads only the "what I'd do now" text, like the real judge. */
function judge(input: PromptInput<'judge'>): Answer {
  const anchor = (t: string) =>
    /not interested|scroll past|moving on/i.test(t) ? 1
      : /join the waitlist now|signing up|put my email in/i.test(t) ? 5
        : /save the page|bookmark|read more/i.test(t) ? 4
          : /question|details|unsure/i.test(t) ? 3
            : /not now|later|maybe/i.test(t) ? 2
              : 1;
  return { json: { anchors: input.texts.map((x) => ({ id: x.id, anchor: anchor(x.text) })) } };
}

function replies(input: PromptInput<'replies'>, rand: Rand): Answer {
  const lines = ['Same here. I {workaround}, and it only goes so far.', 'What would it cost once it is built?', 'I would want to see it working before I trust it.', 'Fair point. The page could say more about {worry}.'];
  if (!input.people.length) return { json: { replies: [] } };
  return {
    json: {
      replies: input.posts.flatMap((post) =>
        shuffle(input.people, rand).slice(0, 1 + Math.floor(rand() * 2)).map((card) => ({ personaId: card.id, parentId: post.id, text: fill(pick(lines, rand), card) })),
      ),
    },
  };
}

function askWhy(input: PromptInput<'ask-why'>): Answer {
  const c = input.person;
  return {
    json: {
      answer: clip(
        `Right now I ${c.workaround}, so the page has to beat that. What I worry about is ${c.worry}. ` +
          `That is why I said: "${input.reaction.intent}" ${c.target ? 'If it showed me how it handles that, I would look again.' : 'It is just not my problem.'}`,
        800,
      ),
    },
  };
}

// ---------- objections ----------
const TAG: Record<string, { summary: string; why: string; field: string; to: (c: Copy) => string } | undefined> = {
  trust: { summary: 'People doubt it will work as promised and want proof or a safe way to try it.', why: 'Lowers the risk of joining.', field: 'subhead', to: (c) => clip(`${c.subhead} No card needed to join.`, 200) },
  'have-a-tool': { summary: 'Many already have a routine or tool that is good enough.', why: 'Answers "I already have something".', field: 'benefits.2', to: () => 'Works alongside the tools you already use' },
  price: { summary: 'Price worries, mostly from people on a tight budget.', why: 'Frames the price against what the problem costs.', field: 'benefits.1', to: () => 'Costs less than one missed hour a month' },
  unclear: { summary: 'Some could not tell what it does from the headline.', why: 'Says what it does in plain words.', field: 'headline', to: (c) => clip(`${c.productName} does the busywork for you`, 90) },
  'not-for-me': { summary: 'People outside the audience did not see themselves in it.', why: 'Makes the audience explicit.', field: 'audience', to: () => 'Built for one-person teams who do this every week' },
  timing: { summary: 'Interest, but not now; people want it when the need peaks.', why: 'Makes starting feel quick.', field: 'benefits.0', to: () => 'Ready in minutes when you need it' },
  privacy: { summary: 'Questions about where data goes and who can see it.', why: 'Answers the data question up front.', field: 'benefits.2', to: () => 'Your data stays yours and is never sold' },
  other: undefined,
};

function objections(input: PromptInput<'objections'>): Answer {
  const top = input.counts.filter((c) => c.count > 0).sort((a, b) => b.count - a.count);
  const groups = top.slice(0, 4).map((c) => ({
    tag: c.tag,
    summary: TAG[c.tag]?.summary ?? 'Other reasons, each mentioned by a few people.',
    reactionIds: input.quotes.filter((q) => q.objection === c.tag).slice(0, 5).map((q) => q.id),
  }));
  const edits = top.slice(0, 3).flatMap((c) => {
    const t = TAG[c.tag];
    if (!t) return [];
    const variant = input.quotes.filter((q) => q.objection === c.tag && q.variant === 'B').length > input.quotes.filter((q) => q.objection === c.tag && q.variant === 'A').length ? 'B' : 'A';
    return [{ variant, field: t.field, to: t.to(input.variants[variant]), why: t.why }];
  });
  return { json: { groups, edits } };
}

function nextTests(): Answer {
  return {
    json: {
      text:
        'Run a smoke test next: send each share link to a different group and compare sign-ups per source. ' +
        'Then try a concierge test: do the job by hand for five people who joined, and see who comes back a second week. ' +
        'Before writing code, ask the questions from the brief in ten short calls with people in the audience.',
    },
  };
}

const ANSWERS: { [K in LlmRequest['prompt']]: (input: PromptInput<K>, rand: Rand) => Answer } = {
  grill,
  research,
  brief,
  seeds,
  'launch-kit': launchKit,
  'first-impression': firstImpression,
  judge,
  replies,
  'ask-why': askWhy,
  objections,
  'next-tests': nextTests,
};

/** Token counts per call, from TECH §2, so the cost meter shows what a real run would roughly cost. */
const TOKENS: Record<LlmRequest['prompt'], [input: number, output: number, searches: number]> = {
  grill: [2_500, 300, 0],
  research: [60_000, 5_000, 5],
  brief: [20_000, 4_000, 0],
  seeds: [10_000, 3_000, 0],
  'launch-kit': [8_000, 4_000, 0],
  'first-impression': [4_000, 2_300, 0],
  judge: [3_000, 500, 0],
  replies: [4_000, 700, 0],
  'ask-why': [1_500, 300, 0],
  objections: [10_000, 2_000, 0],
  'next-tests': [25_000, 4_000, 0],
};

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new ProviderError('aborted', 'Stopped.'));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => (clearTimeout(t), reject(new ProviderError('aborted', 'Stopped.'))), { once: true });
  });

export function createMockProvider(opts: MockOptions = {}): Provider {
  const seed = String(opts.seed ?? 1);
  const delay = opts.delayMs ?? 0;
  const seen = new Map<number, number>();
  const models = { writer: 'mock-writer', crowd: 'mock-crowd' };
  return {
    id: 'mock',
    models,
    async complete(req): Promise<LlmResult> {
      const h = hash(`${req.prompt}:${JSON.stringify(req.input)}`);
      const n = (seen.get(h) ?? 0) + 1;
      seen.set(h, n);
      const err = opts.fail?.(req, n);
      if (err) throw err;
      const rand = rng(`${seed}:${h}:${n}`);
      const out = (ANSWERS[req.prompt] as (i: unknown, r: Rand) => Answer)(req.input, rand);
      const text = out.text ?? JSON.stringify(out.json);
      if (req.onText && out.text) {
        const plainText = out.text.replace(/ \[S\d+\]/g, '');
        const step = Math.ceil(plainText.length / 12);
        for (let i = 0; i < plainText.length; i += step) {
          await sleep(delay / 4, req.signal);
          req.onText(plainText.slice(i, i + step));
        }
      } else await sleep(req.role === 'crowd' ? delay * (2 + 2 * rand()) : delay * 4, req.signal);
      const [input, output, searches] = TOKENS[req.prompt];
      const scale = req.prompt === 'first-impression' ? (req.input as PromptInput<'first-impression'>).people.length / 25 : 1;
      const usage = usageOf(req.role === 'crowd' ? MODELS.crowd : MODELS.writer, {
        input_tokens: Math.round(input * scale),
        output_tokens: Math.round(output * scale),
        server_tool_use: { web_search_requests: searches },
      });
      return { text, citations: out.citations ?? [], model: models[req.role], usage: { ...usage, costUsd: usage.costUsd * (opts.costScale ?? 1) }, stopReason: 'end' };
    },
  };
}
