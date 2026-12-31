// Skill and prompt contract. Owner: architect (ids + I/O shapes); the skills author owns the prompt text.
// One set of files serves the studio and the Claude Code pack. Each skills/<skill>/SKILL.md has frontmatter (name, description),
// Claude Code instructions, and one section per prompt: a line `## Prompt: <id>` up to the next line starting with `## `
// (use ### inside a prompt). `{{name}}` placeholders are filled by renderPrompt. `npm run skills` compiles them into
// src/generated/skills.json at build time; nothing reads the file system at run time. A test fails if a prompt lives outside skills/.
import { z } from 'zod';
import generated from '../generated/skills.json';
import {
  AGES,
  ArchetypeFields,
  BriefSchema,
  ComplaintSchema,
  IdeaSchema,
  LaunchSchema,
  ObjectionSchema,
  ReactionSchema,
  ReportSchema,
  SourceSchema,
  SuggestedEditSchema,
  TopicSchema,
} from './run';
import { CopySchema, VariantIdSchema } from './template';
import type { ModelRole } from './provider';

/** The 7 skills plus the orchestrator (Claude Code only). Folder name = frontmatter name. */
export const SKILLS = [
  'test-idea',
  'grill-me',
  'research',
  'brief-and-seeds',
  'launch-kit',
  'first-impression-and-judge',
  'objections',
  'compare-and-next-tests',
] as const;
export type SkillName = (typeof SKILLS)[number];

/** Every prompt the studio sends, the skill file that holds it, and its placeholders. */
export const PROMPTS = {
  grill: { skill: 'grill-me', role: 'writer', webSearch: false, vars: [] },
  research: { skill: 'research', role: 'writer', webSearch: true, vars: ['topic'] },
  brief: { skill: 'brief-and-seeds', role: 'writer', webSearch: false, vars: [] },
  seeds: { skill: 'brief-and-seeds', role: 'writer', webSearch: false, vars: [] },
  'launch-kit': { skill: 'launch-kit', role: 'writer', webSearch: false, vars: [] },
  'first-impression': { skill: 'first-impression-and-judge', role: 'crowd', webSearch: false, vars: [] },
  judge: { skill: 'first-impression-and-judge', role: 'crowd', webSearch: false, vars: [] },
  replies: { skill: 'first-impression-and-judge', role: 'crowd', webSearch: false, vars: [] },
  'ask-why': { skill: 'first-impression-and-judge', role: 'crowd', webSearch: false, vars: [] },
  objections: { skill: 'objections', role: 'writer', webSearch: false, vars: [] },
  'next-tests': { skill: 'compare-and-next-tests', role: 'writer', webSearch: false, vars: [] },
} as const satisfies Record<string, { skill: SkillName; role: ModelRole; webSearch: boolean; vars: readonly string[] }>;
export type PromptId = keyof typeof PROMPTS;
export const PROMPT_IDS = Object.keys(PROMPTS) as PromptId[];

// ---------- I/O shapes. The provider sends `input` as JSON in the user message. ----------
/** What a simulated person knows about themself. Never the founder's goal, hopes or name. */
export const PersonaCardSchema = z
  .object({
    id: z.string(),
    label: z.string(),
    target: z.boolean(),
    /** The real complaint they speak from (quote only, no username). null for non-target people. */
    complaint: z.string().nullable(),
    workaround: z.string(),
    worry: z.string(),
    budget: z.enum(['tight', 'some', 'comfortable']),
    scepticism: z.enum(['low', 'mid', 'high']),
    channel: z.string(),
    age: z.enum(AGES).optional(),
    personality: z.string().optional(),
  })
  .strict();
export type PersonaCard = z.infer<typeof PersonaCardSchema>;

const Track = z.object({ text: z.string().max(30000), sources: z.array(SourceSchema) });
/** pageAsText(copy, ...) from template.ts: the whole page incl. the not-built note and consent line (fix 2). */
const PageText = z.string().max(4000);

export const PROMPT_IO = {
  grill: {
    input: z.object({
      idea: IdeaSchema.pick({ text: true, audience: true, price: true }),
      answers: z.array(z.object({ q: z.string(), a: z.string() })).max(8),
      questionsLeft: z.number().int().min(0).max(8),
    }),
    /** Code checks the pairing: done -> summary and no question; not done -> a question and no summary. */
    output: z
      .object({
        done: z.boolean(),
        question: z.string().max(200),
        suggested: z.string().max(200),
        summary: z
          .object({ text: z.string().min(1).max(600), audience: z.string().max(200), price: z.string().max(60), understanding: z.string().min(1).max(1500) })
          .strict()
          .nullable(),
      })
      .strict(),
  },
  research: { input: z.object({ idea: IdeaSchema, topic: TopicSchema }), output: null },
  brief: {
    input: z.object({ idea: IdeaSchema, market: Track, past: Track, customers: Track, snapshotRows: z.array(z.record(z.string(), z.string())).max(30) }),
    /** Code assigns complaint ids (C1..) and sets excluded: false. */
    output: BriefSchema.extend({ complaints: z.array(ComplaintSchema.omit({ id: true, excluded: true })).max(60) }),
  },
  seeds: {
    input: z.object({ idea: IdeaSchema, brief: BriefSchema, archetypes: z.number().int().min(5).max(30), nonTargetShare: z.number().min(0).max(1) }),
    /** Code assigns archetype ids (A1..) and expands them into people with traits. */
    output: z.object({ archetypes: z.array(ArchetypeFields.omit({ id: true })).min(5).max(30) }).strict(),
  },
  'launch-kit': {
    input: z.object({ idea: IdeaSchema, brief: BriefSchema }),
    output: LaunchSchema.extend({ variants: z.object({ A: CopySchema, B: CopySchema }).strict() }),
  },
  'first-impression': {
    input: z.object({ page: PageText, people: z.array(PersonaCardSchema).min(1).max(25) }),
    output: z
      .object({ reactions: z.array(ReactionSchema.pick({ personaId: true, impression: true, intent: true, objection: true, price: true })) })
      .strict(),
  },
  judge: {
    /** Blind: no persona, no variant. */
    input: z.object({ texts: z.array(z.object({ id: z.string(), text: z.string() })).min(1).max(50) }),
    output: z.object({ anchors: z.array(z.object({ id: z.string(), anchor: z.number().int().min(1).max(5) }).strict()) }).strict(),
  },
  replies: {
    input: z.object({ posts: z.array(z.object({ id: z.string(), label: z.string(), text: z.string() })).max(10), people: z.array(PersonaCardSchema).max(25) }),
    output: z.object({ replies: z.array(z.object({ personaId: z.string(), parentId: z.string(), text: z.string().max(400) }).strict()) }).strict(),
  },
  'ask-why': {
    input: z.object({ person: PersonaCardSchema, page: PageText, reaction: ReactionSchema.pick({ impression: true, intent: true }), question: z.string().max(300) }),
    output: z.object({ answer: z.string().max(800) }).strict(),
  },
  objections: {
    input: z.object({
      variants: z.object({ A: CopySchema, B: CopySchema }),
      /** Counted by code. The model groups and suggests; it never counts. */
      counts: z.array(z.object({ tag: ObjectionSchema, count: z.number().int() })),
      quotes: z.array(z.object({ id: z.string(), variant: VariantIdSchema, objection: ObjectionSchema, text: z.string() })).max(120),
    }),
    /** Code fills each group's count and each edit's `from`. */
    output: z
      .object({
        groups: z.array(z.object({ tag: ObjectionSchema, summary: z.string().max(300), reactionIds: z.array(z.string()).max(5) }).strict()).max(5),
        edits: z.array(SuggestedEditSchema.omit({ from: true })).max(8),
      })
      .strict(),
  },
  'next-tests': {
    input: z.object({ idea: IdeaSchema, report: ReportSchema }),
    output: z.object({ text: z.string().max(1500) }).strict(),
  },
} as const satisfies Record<PromptId, { input: z.ZodType; output: z.ZodType | null }>;

export type PromptInput<K extends PromptId> = z.infer<(typeof PROMPT_IO)[K]['input']>;
export type PromptOutput<K extends PromptId> = (typeof PROMPT_IO)[K]['output'] extends z.ZodType
  ? z.infer<NonNullable<(typeof PROMPT_IO)[K]['output']>>
  : string;

// ---------- Loader ----------
export type GeneratedSkills = {
  skills: Record<string, { description: string }>;
  prompts: Record<string, { skill: string; text: string }>;
};
const GEN = generated as unknown as GeneratedSkills;

/** Raw prompt text from skills/<skill>/SKILL.md. Throws if the skills author has not written it yet. */
export function getPrompt(id: PromptId): string {
  const p = GEN.prompts[id];
  if (!p) throw new Error(`Missing prompt "${id}" in skills/${PROMPTS[id].skill}/SKILL.md`);
  if (p.skill !== PROMPTS[id].skill) throw new Error(`Prompt "${id}" must live in skills/${PROMPTS[id].skill}/SKILL.md, not ${p.skill}`);
  return p.text;
}

/** Fills {{name}} placeholders with code-provided values. Throws on a missing or unknown placeholder. */
export function renderPrompt(id: PromptId, vars: Record<string, string> = {}): string {
  const out = getPrompt(id).replace(/\{\{(\w+)\}\}/g, (_, k: string) => {
    if (!(k in vars)) throw new Error(`Prompt "${id}": no value for {{${k}}}`);
    return vars[k];
  });
  for (const k of Object.keys(vars)) if (!(PROMPTS[id].vars as readonly string[]).includes(k)) throw new Error(`Prompt "${id}": unknown var ${k}`);
  return out;
}
