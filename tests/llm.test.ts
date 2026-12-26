// The Anthropic path (src/llm.ts) without a real call: a fake Messages API streams SSE built from the mock provider's
// answers, so the whole engine runs through llm.ts (request shape, streaming, citations, pause_turn, cost, key paths).
// Owner: engine builder. Lives in tests/ because the key-path guard bans header names anywhere in src/ except llm.ts.
import { describe, expect, it } from 'vitest';
import { MODELS } from '../src/config/app';
import { ProviderError } from '../src/contracts/provider';
import { TopicSchema } from '../src/contracts/run';
import { PROMPT_IDS, PROMPTS, renderPrompt, type PromptId } from '../src/contracts/skills';
import { createEngine } from '../src/engine/engine';
import { checkKey, createAnthropicProvider, errorFor } from '../src/llm';
import { createMockProvider } from '../src/providers/mock';
import { assertNoKeyLeak, type Seen } from './helpers/key-leak';

const KEY = `sk-ant-test-${'k'.repeat(40)}`; // fake: nothing here reaches the network
const IDEA = { text: 'No-show protection for independent hair stylists: reminders plus a small hold fee.', audience: 'Independent hair stylists', price: '$9 a month' };
type Ev = Record<string, unknown>;
type Body = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** SSE text in small chunks, so events split across reads (as on a slow connection). */
function stream(events: Ev[], size = 41): ReadableStream<Uint8Array> {
  const text = events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(c) {
      for (let i = 0; i < bytes.length; i += size) c.enqueue(bytes.slice(i, i + size));
      c.close();
    },
  });
}

function message(model: string, blocks: Ev[], stop: string, searches = 0): Ev[] {
  const evs: Ev[] = [{ type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model, content: [], usage: { input_tokens: 1000, output_tokens: 1 } } }];
  blocks.forEach((b, index) => {
    if (b.type === 'text') {
      const t = b.text as string, half = Math.ceil(t.length / 2);
      evs.push({ type: 'content_block_start', index, content_block: { type: 'text', text: '' } });
      for (const part of [t.slice(0, half), t.slice(half)]) evs.push({ type: 'content_block_delta', index, delta: { type: 'text_delta', text: part } });
      for (const citation of (b.citations as Ev[]) ?? []) evs.push({ type: 'content_block_delta', index, delta: { type: 'citations_delta', citation } });
    } else if (b.type === 'server_tool_use') {
      evs.push({ type: 'content_block_start', index, content_block: { ...b, input: {} } });
      evs.push({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } });
    } else evs.push({ type: 'content_block_start', index, content_block: b });
    evs.push({ type: 'content_block_stop', index });
  });
  evs.push({ type: 'message_delta', delta: { stop_reason: stop }, usage: { output_tokens: 200, server_tool_use: { web_search_requests: searches } } });
  evs.push({ type: 'message_stop' });
  return evs;
}

/** A fake Messages API that answers like the mock. Research: narration, one search, cited answer; the market topic pauses once. */
function fakeApi() {
  const mock = createMockProvider({ seed: 11 });
  const seen: Seen[] = [];
  const bodies: Body[] = [];
  const promptOf = new Map<string, PromptId>(
    PROMPT_IDS.flatMap((id): [string, PromptId][] => (id === 'research' ? TopicSchema.options.map((topic) => [renderPrompt(id, { topic }), id]) : [[renderPrompt(id), id]])),
  );
  const paused = new Map<string, Ev[]>();
  const fetchFn = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    seen.push({ url: String(url), headers });
    const body = JSON.parse(String(init?.body)) as Body;
    bodies.push(body);
    const prompt = promptOf.get(body.system[0].text);
    if (!prompt) throw new Error('unknown system prompt');
    const input = JSON.parse(body.messages[0].content);
    if (prompt === 'research' && body.messages.length === 2) return new Response(stream(message(body.model, paused.get(input.topic)!, 'end_turn')));
    const out = await mock.complete({ prompt, role: PROMPTS[prompt].role, system: '', input, maxTokens: 1 });
    if (prompt !== 'research') return new Response(stream(message(body.model, [{ type: 'text', text: out.text }], 'end_turn')));
    // "... apps [S1]. Paid tools ... [S2]." -> one text block per cited fragment, citation fields as the API sends them.
    const parts = out.text.split(/ \[S(\d+)\]/);
    const answer: Ev[] = [];
    for (let i = 0; i < parts.length; i += 2) {
      const c = out.citations.find((x) => x.id === `S${parts[i + 1]}`);
      if (parts[i]) answer.push({ type: 'text', text: parts[i], ...(c ? { citations: [{ type: 'web_search_result_location', url: c.url, title: c.title, cited_text: c.quote, encrypted_index: 'eidx' }] } : {}) });
    }
    const search: Ev[] = [
      { type: 'text', text: "I'll search for this first." },
      { type: 'server_tool_use', id: `srvtoolu_${input.topic}`, name: 'web_search', input: { query: 'nearby tools' } },
      { type: 'web_search_tool_result', tool_use_id: `srvtoolu_${input.topic}`, content: out.citations.map((c) => ({ type: 'web_search_result', url: c.url, title: c.title, encrypted_content: 'enc-keep-me', page_age: null })) },
    ];
    if (input.topic === 'market') {
      paused.set(input.topic, answer);
      return new Response(stream(message(body.model, search, 'pause_turn', 1)));
    }
    return new Response(stream(message(body.model, [...search, ...answer], 'end_turn', 1)));
  }) as typeof fetch;
  return { seen, bodies, fetchFn };
}

const objectsClosed = (node: unknown): boolean =>
  Array.isArray(node)
    ? node.every(objectsClosed)
    : !node || typeof node !== 'object'
      ? true
      : ((node as Body).type !== 'object' || !(node as Body).properties || (node as Body).additionalProperties === false) && Object.values(node).every(objectsClosed);

describe('the Anthropic path (llm.ts) on a fake API', () => {
  it('a full run: right requests, cited sources, pause_turn resumed, cost metered, the key only in one header to one host', async () => {
    const api = fakeApi();
    const engine = createEngine({ provider: createAnthropicProvider({ key: KEY, fetch: api.fetchFn }), calls: { backoffMs: 1 } });
    const run = await engine.runAll(IDEA, { id: 'llm-path' });

    // Requests
    for (const s of api.seen) {
      expect(s.url).toBe('https://api.anthropic.com/v1/messages');
      expect(s.headers['x-api-key']).toBe(KEY);
      expect(s.headers['anthropic-version']).toBe('2026-10-21');
      expect(s.headers['anthropic-dangerous-direct-browser-access']).toBe('true');
      expect(Object.entries(s.headers).filter(([, v]) => v.includes(KEY))).toHaveLength(1);
    }
    assertNoKeyLeak(api.seen);
    for (const b of api.bodies) {
      expect(JSON.stringify(b)).not.toContain(KEY);
      expect(b).not.toHaveProperty('temperature');
      expect(b).not.toHaveProperty('top_p');
      expect(b).not.toHaveProperty('top_k');
      expect(b.stream).toBe(true);
      if (b.model === MODELS.crowd) {
        expect(b.thinking).toEqual({ type: 'disabled' });
        expect(b.system[0].cache_control).toEqual({ type: 'ephemeral' });
        expect(b.output_config.effort).toBe('low');
        expect(b).not.toHaveProperty('fallbacks');
      } else {
        expect(b.model).toBe(MODELS.writer);
        expect(b).not.toHaveProperty('thinking'); // Sonnet 5.5 answers 400 to "disabled"
        expect(b.fallbacks).toBe('default');
      }
      if (b.tools) {
        expect(b.tools).toEqual([{ type: 'web_search_20260209', name: 'web_search', max_uses: 5 }]);
        expect(b.output_config.format).toBeUndefined(); // structured output and citations clash (400)
      } else {
        expect(b.output_config.format.type).toBe('json_schema');
        expect(JSON.stringify(b.output_config.format.schema)).not.toMatch(/"(minLength|maxLength|minimum|maximum|pattern|maxItems|\$schema)"/);
        expect(objectsClosed(b.output_config.format.schema)).toBe(true);
      }
    }
    const writerCalls = api.seen.filter((_, i) => api.bodies[i].model === MODELS.writer);
    expect(writerCalls.every((s) => s.headers['anthropic-beta'] === 'server-side-fallback-2026-07-01')).toBe(true);

    // pause_turn: the paused content goes back unchanged (search results keep their encrypted_content)
    const resumed = api.bodies.filter((b) => b.messages.length === 2);
    expect(resumed).toHaveLength(1);
    expect(resumed[0].messages[1].role).toBe('assistant');
    expect(JSON.stringify(resumed[0].messages[1].content)).toContain('enc-keep-me');

    // Research: sources only from citation fields, narration between searches dropped
    expect(run.sources).toHaveLength(12);
    for (const t of TopicSchema.options) {
      expect(run.research[t]!.text).toMatch(/\[S\d+\]/);
      expect(run.research[t]!.text).not.toMatch(/I'll search/);
      expect(run.research[t]!.sourceIds.length).toBe(4);
    }
    expect(run.provider).toBe('anthropic');
    expect(run.models).toEqual({ writer: MODELS.writer, crowd: MODELS.crowd });
    expect(run.rounds).toHaveLength(2);
    expect(run.forecast!.repeats).toHaveLength(3);
    expect(run.usage.webSearches).toBe(3);
    expect(run.usage.inputTokens).toBe(api.seen.length * 1000);
    expect(run.usage.costUsd).toBeGreaterThan(0);
    expect(JSON.stringify(run)).not.toContain(KEY);
  }, 60_000);
});

describe('errors in plain words', () => {
  it('maps API answers to kinds the studio can act on', () => {
    expect(errorFor(401, 'authentication_error', 'invalid x-api-key', null).kind).toBe('auth');
    expect(errorFor(400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API.', null).kind).toBe('spend-cap');
    expect(errorFor(400, 'invalid_request_error', 'web search is not enabled for this organization', null).kind).toBe('search-off');
    expect(errorFor(400, 'invalid_request_error', 'tools.0: set allowed_callers to ["direct"] to use web search with this model', null).kind).toBe('invalid-request');
    expect(errorFor(429, 'rate_limit_error', 'Number of requests has exceeded your rate limit', '2')).toMatchObject({ kind: 'rate-limit', retryAfterMs: 2000 });
    expect(errorFor(429, '', '', null).kind).toBe('spend-cap');
    expect(errorFor(529, 'overloaded_error', 'Overloaded', null).kind).toBe('overloaded');
    expect(errorFor(404, 'not_found_error', 'model: claude-x', null).kind).toBe('invalid-request');
    expect(errorFor(400, 'invalid_request_error', 'web search is not enabled', null).message).toMatch(/Claude Console/);
  });

  it('network failure, a mid-stream error and a stop each give their own kind', async () => {
    const down = createAnthropicProvider({ key: KEY, fetch: (async () => Promise.reject(new TypeError('Failed to fetch'))) as typeof fetch });
    const req = { prompt: 'judge' as const, role: 'crowd' as const, system: 's', input: {}, maxTokens: 10 };
    await expect(down.complete(req)).rejects.toMatchObject({ kind: 'network' });
    const midStream = createAnthropicProvider({ key: KEY, fetch: (async () => new Response(stream([{ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }]))) as typeof fetch });
    await expect(midStream.complete(req)).rejects.toMatchObject({ kind: 'overloaded' });
    const stopped = new AbortController();
    stopped.abort();
    const aborting = createAnthropicProvider({ key: KEY, fetch: (async (_u: unknown, init?: RequestInit) => (init?.signal?.throwIfAborted(), new Response(''))) as typeof fetch });
    await expect(aborting.complete({ ...req, signal: stopped.signal })).rejects.toMatchObject({ kind: 'aborted' });
    await expect(createAnthropicProvider({ key: '' }).complete(req)).rejects.toBeInstanceOf(ProviderError);
  });
});

describe('Check key (amendment fix 9)', () => {
  it('one tiny crowd call, then one search; a key with search turned off fails here', async () => {
    const bodies: Body[] = [];
    const ok = (async (_u: unknown, init?: RequestInit) => {
      const b = JSON.parse(String(init?.body)) as Body;
      bodies.push(b);
      return new Response(stream(message(b.model, [{ type: 'text', text: 'ok' }], 'end_turn', b.tools ? 1 : 0)));
    }) as typeof fetch;
    const usage = await checkKey(KEY, { fetch: ok });
    expect(bodies.map((b) => b.model)).toEqual([MODELS.crowd, MODELS.writer]);
    expect(bodies[0].thinking).toEqual({ type: 'disabled' });
    expect(bodies[1].tools).toEqual([{ type: 'web_search_20260209', name: 'web_search', max_uses: 1 }]);
    expect(usage.webSearches).toBe(1);
    expect(usage.costUsd).toBeGreaterThan(0);

    let n = 0;
    const searchOff = (async () =>
      ++n === 1
        ? new Response(stream(message(MODELS.crowd, [{ type: 'text', text: 'ok' }], 'end_turn')))
        : new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'web search is not enabled for this organization' } }), { status: 400 })) as typeof fetch;
    await expect(checkKey(KEY, { fetch: searchOff })).rejects.toMatchObject({ kind: 'search-off' });
  });
});
