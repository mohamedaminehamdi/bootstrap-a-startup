// Contract checks. Owner: architect. If one of these breaks, a contract changed: update ARCHITECTURE.md and tell the lead.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { RPC } from '../src/contracts/api';
import { applyEvent, type RunEvent } from '../src/contracts/events';
import { emptyRun, RunSchema, type Run } from '../src/contracts/run';
import { PROMPT_IO, PROMPT_IDS, PROMPTS, renderPrompt } from '../src/contracts/skills';
import { CopySchema, DENY_SAMPLES, EXAMPLE_COPY, fingerprint, fingerprintInput, pageAsText, plainTextProblem } from '../src/contracts/template';

const root = path.resolve(__dirname, '..');
const sample = JSON.parse(readFileSync(path.join(root, 'tests/fixtures/sample-run.json'), 'utf8'));

describe('template', () => {
  it('fingerprint test vector (the SQL side must produce the same hash)', async () => {
    expect(fingerprintInput(EXAMPLE_COPY).split('\n').slice(0, 3)).toEqual(['waitlist', '1', 'Chairside']);
    expect(await fingerprint(EXAMPLE_COPY)).toBe('4c706081ac6fe6f3a20356f5e89b1a47d64ca1a68475e3a236ecb5efb7f0a159');
  });

  it('copy rules: caps and the shared deny-list vectors', () => {
    expect(CopySchema.safeParse(EXAMPLE_COPY).success).toBe(true);
    expect(CopySchema.safeParse({ ...EXAMPLE_COPY, benefits: ['only two', 'benefits here'] }).success).toBe(false);
    expect(CopySchema.safeParse({ ...EXAMPLE_COPY, headline: 'x'.repeat(91) }).success).toBe(false);
    for (const s of DENY_SAMPLES.reject) expect(plainTextProblem(s), s).not.toBeNull();
    for (const s of DENY_SAMPLES.allow) expect(plainTextProblem(s), s).toBeNull();
  });

  it('simulated people read the whole page, including the fixed note and consent line', () => {
    const text = pageAsText(EXAMPLE_COPY, { endsOn: 'Wed 13 Jan 2027', fingerprint: 'abcdef0123456789' });
    expect(text).toContain('Not built yet.');
    expect(text).toContain('Nobody will email you.');
    expect(text).toContain('Fingerprint abcdef01.');
  });
});

describe('run format', () => {
  it('the shared sample run validates', () => {
    const r = RunSchema.safeParse(sample);
    expect(r.success, JSON.stringify(r.error?.issues.slice(0, 3))).toBe(true);
  });

  it('cross-references are checked', () => {
    const bad = structuredClone(sample);
    bad.personas[0].complaintId = 'C99';
    expect(RunSchema.safeParse(bad).success).toBe(false);
    const late = structuredClone(sample);
    late.forecast.frozen.frozenAt = '2026-12-21T11:00:00Z';
    expect(RunSchema.safeParse(late).success).toBe(false);
  });

  it('every example run (src/examples/*.json) validates', () => {
    const dir = path.join(root, 'src/examples');
    const files = existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((f) => f.isFile() && f.name.endsWith('.json')) : [];
    for (const f of files) {
      const r = RunSchema.safeParse(JSON.parse(readFileSync(path.join(dir, f.name), 'utf8')));
      expect(r.success, `${f.name}: ${JSON.stringify(r.error?.issues.slice(0, 3))}`).toBe(true);
    }
  });

  it('replaying events through applyEvent rebuilds a run', () => {
    const s = sample as Run;
    const events: RunEvent[] = [
      { type: 'research.done', topic: 'market', track: s.research.market!, sources: s.sources },
      { type: 'brief', brief: s.brief! },
      { type: 'complaints.excluded', ids: ['C2'] },
      { type: 'launch', launch: s.launch!, variants: s.variants! },
      { type: 'crowd', archetypes: s.archetypes, personas: s.personas },
      { type: 'round.started', round: { ...s.rounds[0], reactions: [], replies: [], tally: null, objections: null, finishedAt: null } },
      { type: 'reactions', n: 1, reactions: s.rounds[0].reactions.map((x) => ({ ...x, anchor: null })) },
      { type: 'judged', n: 1, anchors: s.rounds[0].reactions.map((x) => ({ reactionId: x.id, anchor: x.anchor })) },
      { type: 'usage', usage: { inputTokens: 10, outputTokens: 5, webSearches: 1, costUsd: 0.01 } },
    ];
    let run = emptyRun({ id: 'r1', idea: s.idea, provider: 'mock', models: s.models, now: s.createdAt });
    for (const e of events) run = applyEvent(run, e, s.updatedAt);
    expect(RunSchema.safeParse(run).success).toBe(true);
    expect(run.brief!.complaints.find((c) => c.id === 'C2')!.excluded).toBe(true);
    expect(run.rounds[0].reactions.map((x) => x.anchor)).toEqual(s.rounds[0].reactions.map((x) => x.anchor));
    expect(run.usage.costUsd).toBe(0.01);
  });
});

describe('prompts and RPC schemas', () => {
  it('every prompt resolves from its skill file, and outputs convert to JSON Schema for structured output', () => {
    for (const id of PROMPT_IDS) {
      const vars = Object.fromEntries(PROMPTS[id].vars.map((v) => [v, 'market']));
      expect(renderPrompt(id, vars).length, id).toBeGreaterThan(0);
      const out = PROMPT_IO[id].output;
      if (out) expect(() => z.toJSONSchema(out, { io: 'input' }), id).not.toThrow();
    }
  });

  it('every RPC has argument and result schemas', () => {
    expect(Object.keys(RPC).sort()).toEqual(
      ['admin_hide_page', 'admin_list_pages', 'admin_void_window', 'approve_page', 'join_waitlist', 'open_page', 'page_stats', 'ping', 'publish_page', 'report_page', 'take_down_page'].sort(),
    );
    expect(RPC.open_page.args.parse({ p_slug: 'abc-123', p_visitor_id: 'v'.repeat(20) })).toEqual({
      p_slug: 'abc-123',
      p_visitor_id: 'v'.repeat(20),
      p_source: 'direct',
      p_owner: false,
    });
  });
});
