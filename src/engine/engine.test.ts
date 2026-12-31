// Engine checks on the mock provider (no key, no network). Owner: engine builder.
import { describe, expect, it } from 'vitest';
import { fingerprint as fp, fingerprintInput, shortFingerprint } from '../../skills/shared/fingerprint.mjs';
import type { PageStats } from '../contracts/api';
import { applyEvent } from '../contracts/events';
import { ProviderError, type LlmResult, type Provider } from '../contracts/provider';
import { ReportSchema, RunSchema, type Run } from '../contracts/run';
import { EXAMPLE_COPY, TEMPLATE } from '../contracts/template';
import { createMockProvider } from '../providers/mock';
import { createCalls } from './calls';
import { batches, seatCounts } from './crowd';
import { createEngine, nextStep } from './engine';
import { forgetKey, loadKey, rememberKey } from './key';
import { memoryStore, parseImportedRun } from './store';

const IDEA = { text: 'No-show protection for independent hair stylists: reminders plus a small hold fee.', audience: 'Independent hair stylists', price: '$9 a month' };
const quick = { backoffMs: 1 };
const valid = (run: Run | null) => {
  const r = RunSchema.safeParse(run);
  expect(r.success, JSON.stringify(r.error?.issues.slice(0, 3))).toBe(true);
};

describe('full mock run', () => {
  it('research -> brief -> kit -> 200 people -> 2 rounds -> forecast, valid at every step and saved', async () => {
    const types = new Set<string>();
    const store = memoryStore();
    const engine = createEngine({ provider: createMockProvider({ seed: 7 }), store, calls: quick, onEvent: (e, run) => (types.add(e.type), e.type.endsWith('done') && valid(run)) });
    const run = await engine.runAll(IDEA, { id: 'mock-1' });
    valid(run);
    expect(run.sources.length).toBe(12);
    expect(run.research.market!.text).toMatch(/\[S\d+\]/);
    expect(run.personas).toHaveLength(200);
    expect(run.personas.filter((p) => !p.target)).toHaveLength(80);
    expect(new Set(run.personas.map((p) => p.traits.age)).size).toBe(6); // every age band
    expect(new Set(run.personas.map((p) => p.traits.personality)).size).toBe(7); // every personality
    const complaints = new Set(run.brief!.complaints.map((c) => c.id));
    expect(run.personas.every((p) => (p.target ? complaints.has(p.complaintId!) : p.complaintId === null))).toBe(true);
    expect(run.rounds).toHaveLength(2);
    for (const r of run.rounds) {
      expect(r.reactions.filter((x) => x.variant === 'A').length + r.skipped.A).toBe(200);
      expect(r.reactions.every((x) => x.anchor !== null)).toBe(true);
      expect(r.replies.length).toBeGreaterThan(0);
      expect(r.tally!.A.joinRate.low).toBeLessThanOrEqual(r.tally!.A.joinRate.mid);
      expect(r.objections!.groups.length).toBeGreaterThan(0);
    }
    expect(run.rounds[1].change).not.toBeNull();
    // Edits were accepted. The mock edits whichever version an objection hit most, so either may change.
    const changed = (['A', 'B'] as const).filter((v) => run.rounds[0].variants[v].fingerprint !== run.rounds[1].variants[v].fingerprint);
    expect(changed.length).toBeGreaterThan(0);
    expect(run.forecast!.repeats).toHaveLength(3);
    expect(run.forecast!.fingerprints.A).toBe(run.variants!.A.fingerprint);
    expect(run.usage.costUsd).toBeGreaterThan(0.5);
    expect(run.usage.costUsd).toBeLessThan(3);
    for (const t of ['research.delta', 'research.done', 'brief', 'launch', 'crowd', 'reactions', 'judged', 'replies', 'round.done', 'objections', 'forecast.draft', 'usage'])
      expect(types, t).toContain(t);
    expect(await store.get('mock-1')).toEqual(run);
  });

  it('the same seed gives the same run', async () => {
    const make = () => createEngine({ provider: createMockProvider({ seed: 3 }), calls: quick, now: () => new Date('2026-12-21T10:00:00Z') });
    const [a, b] = await Promise.all([make().runAll(IDEA, { id: 'same' }), make().runAll(IDEA, { id: 'same' })]);
    const strip = (r: Run) => r.rounds.map((x) => x.tally);
    expect(strip(a)).toEqual(strip(b));
    expect(a.forecast).toEqual(b.forecast);
  });
});

describe('Grill Me', () => {
  const fresh = { ...IDEA, grill: { turns: [], draft: null, confirmed: false } };

  it('asks one question at a time, stops on its own, and the confirmed summary becomes the idea', async () => {
    const engine = createEngine({ provider: createMockProvider({ seed: 3 }), store: memoryStore(), calls: quick });
    await engine.start(fresh, { id: 'grill-1' });
    expect(nextStep(engine.run!)).toBe('grill');
    let run = await engine.grill();
    for (let i = 0; i < 8 && !run.idea.grill!.draft; i++) run = await engine.grill({ answer: run.idea.grill!.turns.at(-1)!.suggested });
    const g = run.idea.grill!;
    expect(g.turns.length).toBeGreaterThan(0);
    expect(g.turns.length).toBeLessThanOrEqual(6);
    expect(g.turns.every((t) => t.a)).toBe(true);
    expect(g.draft!.understanding).toMatch(/Who:/);
    valid(run);
    await engine.confirmGrill({ ...g.draft!, price: '$15 a month' });
    run = engine.run!;
    expect(run.idea.price).toBe('$15 a month');
    expect(run.idea.grill!.confirmed).toBe(true);
    expect(nextStep(run)).toBe('research');
    valid(run);
    await expect(engine.grill()).rejects.toThrow(/already done/);
  });

  it('"That\'s enough" drops the open question and asks for the summary', async () => {
    const asked: number[] = [];
    const mock = createMockProvider({ seed: 4 });
    const provider: Provider = { ...mock, complete: (req) => (req.prompt === 'grill' && asked.push((req.input as { questionsLeft: number }).questionsLeft), mock.complete(req)) };
    const engine = createEngine({ provider, calls: quick });
    await engine.start(fresh);
    await engine.grill();
    await engine.grill({ answer: 'Stylists who rent a chair' });
    const run = await engine.grill({ finish: true });
    expect(asked).toEqual([6, 5, 0]);
    expect(run.idea.grill!.turns).toHaveLength(1);
    expect(run.idea.grill!.draft!.audience).toBe('Stylists who rent a chair');
  });

  it('a question after the last one is re-asked once, then the step fails', async () => {
    let calls = 0;
    const provider: Provider = {
      id: 'mock',
      models: { writer: 'w', crowd: 'c' },
      complete: async () => {
        calls++;
        return { text: JSON.stringify({ done: false, question: 'One more?', suggested: '', summary: null }), citations: [], model: 'w', usage: { inputTokens: 1, outputTokens: 1, webSearches: 0, costUsd: 0 }, stopReason: 'end' } satisfies LlmResult;
      },
    };
    const engine = createEngine({ provider, calls: quick });
    await engine.start(fresh);
    await expect(engine.grill({ finish: true })).rejects.toThrow(/after the last one/);
    expect(calls).toBe(2);
  });
});

describe('A/A check (amendment fix 8)', () => {
  it('one variant against itself, 20 times on the mock', async () => {
    let noWinner = 0, noChange = 0;
    for (let i = 0; i < 20; i++) {
      const engine = createEngine({ provider: createMockProvider({ seed: `aa-${i}` }), calls: quick });
      await engine.start(IDEA, { id: `aa-${i}` });
      await engine.research();
      await engine.brief();
      await engine.launchKit();
      const A = engine.run!.variants!.A.copy;
      await engine.editVariants({ A, B: A });
      await engine.buildCrowd();
      await engine.runRound();
      if (engine.run!.rounds[0].tally!.paired.verdict === 'no-clear-winner') noWinner++;
      await engine.runRound(); // nothing changed between rounds
      const ch = engine.run!.rounds[1].change!;
      noChange += Number(ch.A.verdict === 'no-clear-change') + Number(ch.B.verdict === 'no-clear-change');
    }
    console.info(`A/A check on the mock: "no clear winner" ${noWinner}/20 rounds; "no clear change" ${noChange}/40 variant comparisons.`);
    expect(noWinner).toBeGreaterThanOrEqual(18);
    expect(noChange).toBeGreaterThanOrEqual(36);
  }, 60_000);
});

describe('fingerprint (contract in ARCHITECTURE.md)', () => {
  it('is stable, covers template id + version + copy, and the engine uses it', async () => {
    expect(await fp(TEMPLATE, EXAMPLE_COPY)).toBe('4c706081ac6fe6f3a20356f5e89b1a47d64ca1a68475e3a236ecb5efb7f0a159');
    expect(fingerprintInput(TEMPLATE, EXAMPLE_COPY).split('\n')).toEqual([
      'waitlist', '1', EXAMPLE_COPY.productName, EXAMPLE_COPY.headline, EXAMPLE_COPY.subhead, ...EXAMPLE_COPY.benefits, EXAMPLE_COPY.audience, EXAMPLE_COPY.price,
    ]);
    const swapped = { ...EXAMPLE_COPY, benefits: [EXAMPLE_COPY.benefits[1], EXAMPLE_COPY.benefits[0], EXAMPLE_COPY.benefits[2]] };
    expect(await fp(TEMPLATE, swapped)).not.toBe(await fp(TEMPLATE, EXAMPLE_COPY));
    expect(await fp({ ...TEMPLATE, version: 2 }, EXAMPLE_COPY)).not.toBe(await fp(TEMPLATE, EXAMPLE_COPY));
    expect(() => fingerprintInput(TEMPLATE, { ...EXAMPLE_COPY, benefits: ['a', 'b'] })).toThrow();
    expect(shortFingerprint('4c706081ac6f')).toBe('4c706081');
    const engine = createEngine({ provider: createMockProvider(), calls: quick });
    await engine.start(IDEA);
    await engine.research();
    await engine.brief();
    await engine.launchKit();
    for (const v of ['A', 'B'] as const) expect(engine.run!.variants![v].fingerprint).toBe(await fp(TEMPLATE, engine.run!.variants![v].copy));
    await expect(engine.editVariants({ A: { ...EXAMPLE_COPY, headline: 'Visit example.com today' }, B: EXAMPLE_COPY })).rejects.toThrow(/Variant A: headline: Links/);
  });
});

describe('crowd batching and parallel calls', () => {
  it('first batch of 5, then 25; everyone once; membership reshuffled each round', () => {
    const people = Array.from({ length: 200 }, (_, i) => `P${i + 1}`);
    const r1 = batches(people, 'run:r1:A'), r2 = batches(people, 'run:r2:A');
    expect(r1.map((b) => b.length)).toEqual([5, 25, 25, 25, 25, 25, 25, 25, 20]);
    expect([...r1.flat()].sort()).toEqual([...people].sort());
    expect(r1[1]).not.toEqual(r2[1]);
    expect(seatCounts([{ target: true, weight: 0.9 }, { target: true, weight: 0.1 }, { target: false, weight: 0.01 }], 200)).toEqual([108, 12, 80]);
  });

  const okResult: LlmResult = { text: '{}', citations: [], model: 'm', usage: { inputTokens: 1, outputTokens: 1, webSearches: 0, costUsd: 0.001 }, stopReason: 'end' };
  const req = { prompt: 'judge' as const, role: 'crowd' as const, system: 's', input: {}, maxTokens: 10 };
  const fake = (complete: Provider['complete']): Provider => ({ id: 'mock', models: { writer: 'w', crowd: 'c' }, complete });

  it('never runs more calls at once than the limit; starts at 3 and grows to the max', async () => {
    let inFlight = 0, worst = 0;
    const calls = createCalls(
      fake(async () => {
        inFlight++;
        worst = Math.max(worst, inFlight - calls.limit);
        await new Promise((r) => setTimeout(r, 2));
        inFlight--;
        return okResult;
      }),
      { spent: () => 0, onUsage: () => {}, start: 3, max: 6, growEvery: 3 },
    );
    expect(calls.limit).toBe(3);
    await Promise.all(Array.from({ length: 40 }, () => calls.run(req)));
    expect(worst).toBeLessThanOrEqual(0);
    expect(calls.limit).toBe(6);
    expect(calls.peak).toBe(6);
  });

  it('a rate limit halves the limit and waits as told', async () => {
    let n = 0;
    const calls = createCalls(fake(async () => (++n === 1 ? Promise.reject(new ProviderError('rate-limit', 'slow down', 5)) : okResult)), { spent: () => 0, onUsage: () => {}, start: 4 });
    await calls.run(req);
    expect(calls.limit).toBe(2);
    expect(n).toBe(2);
  });

  it('retries a busy service, then gives up with a clear error; key errors are never retried', async () => {
    let n = 0;
    const flaky = createCalls(fake(async () => (++n <= 2 ? Promise.reject(new ProviderError('overloaded', 'busy')) : okResult)), { spent: () => 0, onUsage: () => {}, ...quick });
    await expect(flaky.run(req)).resolves.toBe(okResult);
    expect(n).toBe(3);

    let m = 0;
    const down = createCalls(fake(async () => (m++, Promise.reject(new ProviderError('overloaded', 'The model service is busy.')))), { spent: () => 0, onUsage: () => {}, ...quick });
    await expect(down.run(req)).rejects.toMatchObject({ kind: 'overloaded', message: expect.stringMatching(/still busy after several tries\. Wait a minute/) });
    expect(m).toBe(4);

    let k = 0;
    const bad = createCalls(fake(async () => (k++, Promise.reject(new ProviderError('auth', 'This key was not accepted.')))), { spent: () => 0, onUsage: () => {}, ...quick });
    await expect(bad.run(req)).rejects.toMatchObject({ kind: 'auth' });
    expect(k).toBe(1);

    let j = 0;
    const garbled = createCalls(fake(async () => (j++, okResult)), { spent: () => 0, onUsage: () => {}, ...quick });
    await expect(garbled.run(req, () => { throw new ProviderError('bad-output', 'did not fit'); })).rejects.toMatchObject({ kind: 'bad-output' });
    expect(j).toBe(2); // asked again once
  });

  it('a failed crowd batch is counted as skipped, not hidden', async () => {
    const provider = createMockProvider({ seed: 5, fail: (r) => (r.prompt === 'first-impression' && (r.input as { people: unknown[] }).people.length === 5 ? new ProviderError('refusal', 'no') : null) });
    const engine = createEngine({ provider, calls: quick });
    await engine.start(IDEA);
    await engine.research();
    await engine.brief();
    await engine.launchKit();
    await engine.buildCrowd();
    await engine.runRound();
    const r = engine.run!.rounds[0];
    expect(r.skipped.A).toBeGreaterThanOrEqual(5);
    expect(r.skipped.B).toBeGreaterThanOrEqual(5);
    valid(engine.run);
  });
});

describe('the $3 hard stop (amendment fix 9)', () => {
  it('aborts in-flight calls, starts nothing new, and says why', async () => {
    let started = 0;
    const mock = createMockProvider({ seed: 1, costScale: 40, delayMs: 8 });
    const provider: Provider = { ...mock, complete: (r) => (started++, mock.complete(r)) };
    const errors: string[] = [];
    const engine = createEngine({ provider, calls: quick, onEvent: (e) => e.type === 'error' && errors.push(e.message) });
    await expect(engine.runAll(IDEA)).rejects.toMatchObject({ kind: 'aborted', message: expect.stringMatching(/\$3\.00 limit/) });
    expect(started).toBe(3); // the 3 research calls; the 2 still running were aborted
    expect(engine.run!.usage.costUsd).toBeGreaterThan(3);
    expect(errors[0]).toMatch(/\$3\.00 limit/);
    await expect(engine.brief()).rejects.toMatchObject({ kind: 'aborted' });
    expect(started).toBe(3);
  });
});

describe('freezing', () => {
  it('the forecast cannot change after freezing', async () => {
    const engine = createEngine({ provider: createMockProvider({ seed: 9 }), calls: quick });
    await engine.runAll(IDEA);
    expect(nextStep(engine.run!)).toBe('publish');
    const result = {
      slug: 'chairside-test',
      status: 'pending' as const,
      ownerToken: 'o'.repeat(40),
      forecast: { id: '0b8f3c1e-7d2a-4c55-9a7e-2f1d3b4c5a6e', frozenAt: '2026-12-21T12:00:00Z' },
      publishedAt: '2026-12-21T12:00:00Z',
      expiresAt: null,
    };
    await engine.markPublished(result);
    valid(engine.run);
    expect(JSON.stringify(engine.run)).not.toContain(result.ownerToken);
    const frozen = structuredClone(engine.run!.forecast);
    const variants = engine.run!.variants!;
    await expect(engine.freeze()).rejects.toThrow(/frozen/);
    await expect(engine.runRound()).rejects.toThrow(/frozen/);
    await expect(engine.editVariants({ A: variants.B.copy, B: variants.A.copy })).rejects.toThrow(/frozen/);
    await expect(engine.markPublished(result)).rejects.toThrow(/already frozen/);
    // The reducer ignores late events as well (the UI folds events too).
    const late = applyEvent(engine.run!, { type: 'forecast.draft', draft: { ...frozen!, winner: 'A', chanceBBeatsA: 0.01 } });
    expect(late.forecast).toEqual(frozen);
    expect(applyEvent(engine.run!, { type: 'forecast.frozen', id: '11111111-1111-4111-8111-111111111111', frozenAt: '2026-12-22T00:00:00Z' }).forecast).toEqual(frozen);
    expect(engine.run!.forecast).toEqual(frozen);

    const stats: PageStats = {
      slug: result.slug, status: 'live', showcase: false, title: 'Chairside', publishedAt: result.publishedAt, approvedAt: result.publishedAt, expiresAt: null, endedAt: null,
      forecast: { ...frozen!, id: frozen!.frozen!.id, frozenAt: frozen!.frozen!.frozenAt, frozen: undefined } as unknown as PageStats['forecast'],
      variants: { A: { views: 104, signups: 2 }, B: { views: 98, signups: 5 } },
      bySource: [
        { source: 'friends', variant: 'A', views: 60, signups: 1 },
        { source: 'friends', variant: 'B', views: 60, signups: 3 },
        { source: 'cold', variant: 'B', views: 38, signups: 2 },
        { source: 'cold', variant: 'A', views: 44, signups: 1 },
      ],
      byDay: [],
      flagged: { views: 3, signups: 0 },
      voided: { views: 0, signups: 0 },
      reports: 0,
    };
    const report = await engine.report(stats);
    expect(ReportSchema.safeParse(report).success).toBe(true);
    expect(report).toMatchObject({ stage: 'comparable', flagged: 3, bySource: [{ source: 'friends', visitors: 120, signups: 4 }, { source: 'cold', visitors: 82, signups: 3 }] });
    expect(report.nextTests.length).toBeGreaterThan(20);
    expect(nextStep(engine.run!)).toBe('report');
    valid(engine.run);
  });
});

describe('ask why', () => {
  it('answers in character and records the answer', async () => {
    const engine = createEngine({ provider: createMockProvider({ seed: 4 }), calls: quick });
    await engine.start(IDEA);
    await engine.research();
    await engine.brief();
    await engine.launchKit();
    await engine.buildCrowd();
    await engine.runRound();
    const rx = engine.run!.rounds[0].reactions[0];
    const answer = await engine.askWhy(rx.personaId, rx.variant, 'What would make you join?');
    expect(answer.length).toBeGreaterThan(10);
    expect(engine.run!.askWhy).toHaveLength(1);
    valid(engine.run);
  });
});

describe('run state in this browser (amendment fixes 9 and 11)', () => {
  it('saves after every step and resumes where it stopped', async () => {
    const store = memoryStore();
    const first = createEngine({ provider: createMockProvider({ seed: 2 }), store, calls: quick });
    await first.start(IDEA, { id: 'resume-1' });
    await first.research();
    await first.brief();
    const second = createEngine({ provider: createMockProvider({ seed: 2 }), store, calls: quick });
    const loaded = await second.resume('resume-1');
    expect(loaded && nextStep(loaded)).toBe('launch');
    await second.launchKit();
    await second.buildCrowd();
    expect(nextStep(second.run!)).toBe('round');
    expect((await store.list()).map((s) => s.id)).toEqual(['resume-1']);
    expect(await second.resume('nope')).toBeNull();
  });

  it('unticked complaints seed nobody', async () => {
    const engine = createEngine({ provider: createMockProvider({ seed: 6 }), calls: quick });
    await engine.start(IDEA);
    await engine.research();
    await engine.brief();
    await engine.excludeComplaints(['C1', 'C2']);
    await engine.launchKit();
    await engine.buildCrowd();
    expect(engine.run!.personas.some((p) => p.complaintId === 'C1' || p.complaintId === 'C2')).toBe(false);
    await expect(engine.excludeComplaints(engine.run!.brief!.complaints.map((c) => c.id))).resolves.toBeTruthy();
    expect(engine.run!.personas).toHaveLength(0); // the crowd is rebuilt after a change
    await expect(engine.buildCrowd()).rejects.toThrow(/at least one complaint/);
  });

  it('imported run.json is schema-checked', async () => {
    expect(() => parseImportedRun('{')).toThrow(/not valid JSON/);
    expect(() => parseImportedRun({ schemaVersion: 1, id: 'x' })).toThrow(/not a run/);
    const engine = createEngine({ provider: createMockProvider(), calls: quick });
    const run = await engine.start(IDEA);
    expect(parseImportedRun(JSON.stringify(run))).toEqual(run);
  });

  it('a remembered key expires after 7 days; an unticked one is never written to localStorage', () => {
    const storage = () => {
      const m = new Map<string, string>();
      return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m } as unknown as Storage & { m: Map<string, string> };
    };
    const newTab = () => forgetKey({ session: null, local: null }); // clears only the in-memory copy
    const key = `sk-ant-${'a'.repeat(32)}`;
    const t0 = Date.parse('2026-12-21T10:00:00Z');
    const local = storage();
    rememberKey(key, true, { session: storage(), local }, t0);
    newTab();
    expect(loadKey({ session: storage(), local }, t0 + 6 * 864e5)).toEqual({ key, remembered: true });
    newTab();
    expect(loadKey({ session: storage(), local }, t0 + 8 * 864e5)).toBeNull();
    expect(local.m.size).toBe(0);
    const local2 = storage();
    rememberKey(key, false, { session: storage(), local: local2 }, t0);
    expect(local2.m.size).toBe(0);
    forgetKey({ session: null, local: null });
  });
});
