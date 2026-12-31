// The skill pack is the studio's prompt source. Owner: skills author.
// Checks: every prompt the engine expects exists with exactly its placeholders; each skills/<name>/schema.json equals the JSON
// Schema of the zod contract (regenerate with UPDATE_SCHEMAS=1) and accepts a sample built from the shared sample run; the
// texts keep the rules the engine cannot check (judge anchors, crowd frame, page text, Claude Code substitution).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import { APP } from '../src/config/app';
import { JUDGE_ANCHORS, OBJECTIONS, RunSchema, type Run } from '../src/contracts/run';
import { getPrompt, PROMPT_IDS, PROMPT_IO, PROMPTS, SKILLS, type PromptId } from '../src/contracts/skills';
import { FIXED_COPY } from '../src/contracts/template';
import sampleRun from './fixtures/sample-run.json';

const root = path.resolve(__dirname, '..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');
const run = RunSchema.parse(sampleRun) as Run;
const r1 = run.rounds[0];

/** What each skill's schema.json holds under $defs: its prompts' outputs, plus research's track and the orchestrator's Run. */
const DEFS: Record<string, Record<string, z.ZodType>> = Object.fromEntries(SKILLS.map((s) => [s, {}]));
for (const id of PROMPT_IDS) {
  const out = PROMPT_IO[id].output;
  if (out) DEFS[PROMPTS[id].skill][id] = out;
}
DEFS.research.research = PROMPT_IO.brief.input.shape.market;
DEFS['test-idea'].run = RunSchema;

const drop = <T extends object, K extends keyof T>(o: T, ...keys: K[]) =>
  Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k as K))) as Omit<T, K>;

/** One valid output per $defs entry, taken from tests/fixtures/sample-run.json. */
const SAMPLES: Record<string, unknown> = {
  grill: {
    done: true,
    question: '',
    suggested: '',
    summary: {
      text: 'Reminders and a small hold fee for independent hair stylists who lose bookings to no-shows.',
      audience: 'Hair stylists who rent a chair and book by text',
      price: '$12 a month',
      understanding: 'Who: stylists who rent a chair\nToday: text reminders by hand\nPrice: $12 a month\nWrong if: not said',
    },
  },
  research: { text: run.research.market!.text, sources: run.sources },
  brief: { ...run.brief!, complaints: run.brief!.complaints.map((c) => drop(c, 'id', 'excluded')) },
  seeds: { archetypes: [0, 1, 2, 3, 4].map((i) => drop(run.archetypes[i % run.archetypes.length], 'id')) },
  'launch-kit': { ...run.launch!, variants: { A: run.variants!.A.copy, B: run.variants!.B.copy } },
  'first-impression': { reactions: r1.reactions.map(({ personaId, impression, intent, objection, price }) => ({ personaId, impression, intent, objection, price })) },
  judge: { anchors: r1.reactions.map((x) => ({ id: x.id, anchor: x.anchor ?? 3 })) },
  replies: { replies: r1.replies.map(({ personaId, parentId, text }) => ({ personaId, parentId, text })) },
  'ask-why': { answer: run.askWhy[0].answer },
  objections: { groups: r1.objections!.groups.map((g) => drop(g, 'count')), edits: r1.objections!.edits.map((e) => drop(e, 'from')) },
  'next-tests': { text: 'Talk to five stylists about the last Saturday a client did not show up, then share the page in two stylist groups.' },
  run: sampleRun,
};

// A small JSON Schema checker for the keywords z.toJSONSchema emits here, so the test proves each schema.json works on its own.
type Schema = Record<string, unknown>;
function schemaErrors(s: Schema, v: unknown, at = '$'): string[] {
  const err = (m: string) => [`${at}: ${m}`];
  if (s.anyOf) return (s.anyOf as Schema[]).some((x) => !schemaErrors(x, v, at).length) ? [] : err('matches no anyOf branch');
  if ('const' in s && v !== s.const) return err(`expected ${JSON.stringify(s.const)}`);
  if (s.enum && !(s.enum as unknown[]).includes(v)) return err(`not one of ${JSON.stringify(s.enum)}`);
  const types = s.type === undefined ? [] : [s.type].flat();
  const actual = v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v;
  if (types.length && !types.includes(actual) && !(actual === 'integer' && types.includes('number')))
    return err(`expected ${types.join(' or ')}, got ${actual}`);
  if (typeof v === 'string') {
    if (typeof s.minLength === 'number' && v.length < s.minLength) return err('too short');
    if (typeof s.maxLength === 'number' && v.length > s.maxLength) return err('too long');
    if (typeof s.pattern === 'string' && !new RegExp(s.pattern, 'u').test(v)) return err(`does not match ${s.pattern}`);
  }
  if (typeof v === 'number') {
    if (typeof s.minimum === 'number' && v < s.minimum) return err('below minimum');
    if (typeof s.maximum === 'number' && v > s.maximum) return err('above maximum');
    if (typeof s.exclusiveMinimum === 'number' && v <= s.exclusiveMinimum) return err('not above exclusiveMinimum');
  }
  if (Array.isArray(v)) {
    if (typeof s.minItems === 'number' && v.length < s.minItems) return err('too few items');
    if (typeof s.maxItems === 'number' && v.length > s.maxItems) return err('too many items');
    return s.items ? v.flatMap((x, i) => schemaErrors(s.items as Schema, x, `${at}[${i}]`)) : [];
  }
  if (actual === 'object') {
    const o = v as Record<string, unknown>;
    const props = (s.properties ?? {}) as Record<string, Schema>;
    const missing = ((s.required ?? []) as string[]).filter((k) => !(k in o)).map((k) => `${at}.${k}: required`);
    const extra = s.additionalProperties === false ? Object.keys(o).filter((k) => !(k in props)).map((k) => `${at}.${k}: not allowed`) : [];
    return [...missing, ...extra, ...Object.entries(o).flatMap(([k, x]) => (props[k] ? schemaErrors(props[k], x, `${at}.${k}`) : []))];
  }
  return [];
}

const generated = (skill: string) => ({
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $comment: 'Generated from src/contracts by tests/skills.test.ts (UPDATE_SCHEMAS=1 npx vitest run tests/skills.test.ts). Do not edit.',
  $defs: Object.fromEntries(
    Object.entries(DEFS[skill]).map(([id, schema]) => [id, drop(z.toJSONSchema(schema, { io: 'input' }) as Schema, '$schema')]),
  ),
});

describe('skill pack', () => {
  it.runIf(process.env.UPDATE_SCHEMAS === '1')('writes schema.json files', () => {
    for (const s of SKILLS) writeFileSync(path.join(root, 'skills', s, 'schema.json'), JSON.stringify(generated(s), null, 2) + '\n');
  });

  it('every schema.json matches the contracts and accepts its sample', () => {
    for (const s of SKILLS) {
      const file = `skills/${s}/schema.json`;
      expect(existsSync(path.join(root, file)), `${file} is missing`).toBe(true);
      const onDisk = JSON.parse(read(file));
      expect(onDisk, `${file} is stale: run UPDATE_SCHEMAS=1 npx vitest run tests/skills.test.ts`).toEqual(generated(s));
      for (const [id, schema] of Object.entries(onDisk.$defs as Record<string, Schema>)) {
        expect(DEFS[s][id].safeParse(SAMPLES[id]).success, `zod rejects the ${id} sample`).toBe(true);
        expect(schemaErrors(schema, SAMPLES[id]), `${file} $defs.${id}`).toEqual([]);
      }
    }
  });

  it('the schema checker rejects what it should', () => {
    const schema = generated('first-impression-and-judge').$defs.judge as Schema;
    expect(schemaErrors(schema, { anchors: [{ id: 'R1', anchor: 6 }] })).not.toEqual([]);
    expect(schemaErrors(schema, { anchors: [], extra: 1 })).not.toEqual([]);
  });

  it('every prompt the engine expects exists, in its skill, with exactly its placeholders', () => {
    for (const id of PROMPT_IDS) {
      const text = getPrompt(id);
      expect(text, id).not.toMatch(/PLACEHOLDER/);
      expect([...new Set([...text.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]))].sort(), id).toEqual([...PROMPTS[id].vars].sort());
    }
  });

  it('SKILL.md files survive Claude Code: valid one-line frontmatter, no $1-style argument substitution', () => {
    for (const s of SKILLS) {
      const src = read(`skills/${s}/SKILL.md`);
      const description = src.match(/^description: (.*)$/m)?.[1] ?? '';
      expect(description.length, s).toBeGreaterThan(20);
      expect(description.length, s).toBeLessThan(1536);
      expect(description, `${s}: ": " breaks YAML`).not.toMatch(/: /);
      expect(src, `${s}: Claude Code would replace this`).not.toMatch(/\$\d|\$ARGUMENTS/);
    }
  });

  it('crowd prompts keep the frame: a link, no founder, the fixed tags and anchors', () => {
    const crowd: PromptId[] = ['first-impression', 'judge', 'replies', 'ask-why'];
    for (const id of crowd) expect(getPrompt(id), id).not.toMatch(/founder|startup idea/i);
    expect(getPrompt('first-impression')).toContain('opened this page from a link');
    for (const tag of OBJECTIONS) expect(getPrompt('first-impression')).toContain(`\`${tag}\``);
    for (const [n, text] of Object.entries(JUDGE_ANCHORS)) expect(getPrompt('judge')).toContain(`${n}: ${text}`);
  });

  it('the orchestrator builds the same page text as pageAsText', () => {
    const src = read('skills/test-idea/SKILL.md');
    expect(src).toContain(`${FIXED_COPY.notBuiltTitle} ${FIXED_COPY.notBuiltBody}`);
    expect(src).toContain(`${FIXED_COPY.audienceLabel} <audience>`);
    expect(src).toContain(`${FIXED_COPY.priceLabel} <price>`);
    expect(src).toContain(`[${FIXED_COPY.emailLabel}] [ ] ${FIXED_COPY.consentBox}: ${FIXED_COPY.consent} [${FIXED_COPY.button}]`);
    const footer = FIXED_COPY.footer.replace('{app}', APP.name).replace('{date}', '<end date>');
    expect(src).toContain(`${footer.replace('{fingerprint}', '<first 8 characters of the fingerprint>')} ${FIXED_COPY.report}`);
  });

  it('the pack README says what it is without claiming to be first', () => {
    const readme = read('skills/README.md');
    expect(readme).toContain('Also an open skill pack for Claude Code.');
    expect(readme).not.toMatch(/\b(the|our) (first|only)\b/i);
    for (const s of SKILLS) expect(readme, s).toContain(`\`${s}\``);
  });
});
