// The ONLY module that talks to a model (TECH §1, §6; amendment fix 11). Owner: engine builder.
// Raw fetch to the Messages API from the visitor's browser with the visitor's own key and the direct-browser header.
// No SDK. The key never goes anywhere else: not to our backend, a log, a prompt, a Run or the pages site.
// API facts from the claude-api skill (cached 3 Nov 2026) and the live web-search and structured-output pages (21 Dec 2026).
import { MODELS } from './config/app';
import { ProviderError, type LlmRequest, type LlmResult, type ModelRole, type Provider, type ProviderErrorKind } from './contracts/provider';
import type { PromptId } from './contracts/skills';
import type { Source, Usage } from './contracts/run';

const API = 'https://api.anthropic.com/v1/messages';
/** The one model origin the studio's CSP allows (src/app/layout.tsx). */
export const API_ORIGIN = new URL(API).origin;
const API_VERSION = '2026-10-21'; // this version rejects temperature/top_p/top_k: we never send them
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

/** USD per million tokens. Cache writes (5-minute TTL) cost 1.25x input. Haiku 5.5 rates hold for prompts up to 100K tokens. */
export const PRICES: Record<string, { input: number; output: number; cacheRead: number }> = {
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 },
  'claude-sonnet-5': { input: 2, output: 10, cacheRead: 0.2 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
};
/** Web search: $10 per 1,000 searches, plus tokens. */
export const SEARCH_USD = 0.01;
/** An unknown model (e.g. a server-side fallback) is priced like Opus 5.5 so the $3 stop errs on the safe side. */
const priceOf = (model: string) => PRICES[model] ?? PRICES['claude-opus-5-5'];

type ApiUsage = {
  input_tokens?: number;
  output_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
  server_tool_use?: { web_search_requests?: number };
};

export function usageOf(model: string, u: ApiUsage): Usage {
  const p = priceOf(model);
  const input = u.input_tokens ?? 0, write = u.cache_creation_input_tokens ?? 0, read = u.cache_read_input_tokens ?? 0;
  const output = u.output_tokens ?? 0, searches = u.server_tool_use?.web_search_requests ?? 0;
  const cost = (input * p.input + write * p.input * 1.25 + read * p.cacheRead + output * p.output) / 1e6 + searches * SEARCH_USD;
  return { inputTokens: input + write + read, outputTokens: output, webSearches: searches, costUsd: Math.round(cost * 1e6) / 1e6 };
}

/** Thinking depth per prompt (Sonnet thinking cannot be turned off; effort is the lever). */
const EFFORT: Partial<Record<PromptId, 'low' | 'medium'>> = { research: 'medium', brief: 'medium' };

// ---------- JSON Schema for structured outputs ----------
// The API rejects numeric and string-length constraints, array constraints beyond minItems 0/1, and additionalProperties
// other than false. zod re-checks everything after the call, so dropping them loses nothing.
const DROP = new Set(['$schema', 'minLength', 'maxLength', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'maxItems', 'pattern']);
const FORMATS = new Set(['date-time', 'time', 'date', 'duration', 'email', 'hostname', 'uri', 'ipv4', 'ipv6', 'uuid']);

export function apiSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(apiSchema);
  if (!node || typeof node !== 'object') return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node)) {
    if (DROP.has(k) || (k === 'minItems' && (v as number) > 1) || (k === 'format' && !FORMATS.has(v as string))) continue;
    // property NAMES are data, not keywords: recurse into each value only
    out[k] = k === 'properties' || k === '$defs' ? Object.fromEntries(Object.entries(v as object).map(([n, s]) => [n, apiSchema(s)])) : apiSchema(v);
  }
  if (out.type === 'object' && out.properties) out.additionalProperties = false;
  return out;
}

// ---------- Errors in plain words ----------
const SPEND = /credit balance|spend(ing)? limit|usage limit|billing|purchase credits/i;

export function errorFor(status: number, type: string, message: string, retryAfter: string | null): ProviderError {
  const e = (kind: ProviderErrorKind, text: string, ms?: number) => new ProviderError(kind, text, ms);
  const wait = retryAfter && Number.isFinite(Number(retryAfter)) ? Number(retryAfter) * 1000 : undefined;
  if (status === 401) return e('auth', 'This key was not accepted. Check it, or make a new key in the Claude Console.');
  if (status === 403) return e('auth', 'This key is not allowed to do this. Check its workspace permissions in the Claude Console.');
  if (status === 402 || SPEND.test(message))
    return e('spend-cap', 'This key has no credit left, or it hit its spend limit. Add credit or raise the limit in the Claude Console, then try again.');
  // Docs (21 Dec 2026): search turned off in Console = 400 invalid_request_error saying web search is not enabled.
  if (status === 400 && /web search[^.]*(not enabled|disabled)/i.test(message))
    return e('search-off', 'Web search is turned off for this key’s organization. Turn it on in the Claude Console (Settings, Capabilities), then try again.');
  if (status === 429)
    // A rate limit says "rate limit" and usually carries retry-after (if CORS lets us read it); a spend cap does neither.
    return wait !== undefined || type === 'rate_limit_error'
      ? e('rate-limit', 'Too many requests at once. Waiting a moment, then trying again.', wait)
      : e('spend-cap', 'This key hit its spend limit. Raise it in the Claude Console, then try again.');
  if (status === 404) return e('invalid-request', `This key’s account cannot use the model it asked for. (${message.slice(0, 160)})`);
  if (status === 529 || status >= 500 || type === 'overloaded_error' || type === 'api_error')
    return e('overloaded', 'The model service is busy. Trying again shortly.', wait);
  return e('invalid-request', `The model service refused the request: ${message.slice(0, 200) || `HTTP ${status}`}`);
}

// ---------- Streaming (every call streams: long outputs never time out, and research text arrives live) ----------
type Block = Record<string, unknown> & { type: string };
type Citation = { type?: string; url?: string; title?: string; cited_text?: string };
type Segment = { blocks: Block[]; model: string; usage: ApiUsage; stopReason: string | null };

async function readStream(res: Response, onText?: (d: string) => void): Promise<Segment> {
  const seg: Segment = { blocks: [], model: '', usage: {}, stopReason: null };
  const partialJson = new Map<number, string>();
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let cut: number;
    while ((cut = buf.indexOf('\n\n')) >= 0) {
      const raw = buf.slice(0, cut);
      buf = buf.slice(cut + 2);
      const data = raw.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
      if (!data) continue;
      const ev = JSON.parse(data);
      switch (ev.type) {
        case 'message_start':
          seg.model = ev.message.model;
          seg.usage = { ...ev.message.usage };
          break;
        case 'content_block_start':
          seg.blocks[ev.index] = structuredClone(ev.content_block);
          break;
        case 'content_block_delta': {
          const b = seg.blocks[ev.index], d = ev.delta;
          if (d.type === 'text_delta') {
            b.text = (b.text as string) + d.text;
            onText?.(d.text);
          } else if (d.type === 'citations_delta') b.citations = [...((b.citations as Citation[]) ?? []), d.citation];
          else if (d.type === 'input_json_delta') partialJson.set(ev.index, (partialJson.get(ev.index) ?? '') + d.partial_json);
          else if (d.type === 'thinking_delta') b.thinking = ((b.thinking as string) ?? '') + d.thinking;
          else if (d.type === 'signature_delta') b.signature = d.signature;
          break;
        }
        case 'content_block_stop':
          if (partialJson.has(ev.index)) seg.blocks[ev.index].input = JSON.parse(partialJson.get(ev.index) || '{}');
          break;
        case 'message_delta':
          seg.stopReason = ev.delta?.stop_reason ?? seg.stopReason;
          seg.usage = { ...seg.usage, ...ev.usage };
          break;
        case 'error':
          throw errorFor(ev.error?.type === 'overloaded_error' ? 529 : 500, ev.error?.type ?? '', ev.error?.message ?? '', null);
      }
    }
  }
  return seg;
}

/** Text blocks joined; cited fragments get local [S1] markers. Sources come ONLY from the API's citation fields, https only.
 *  Uncited text before the last tool block is narration between searches ("I'll search for ..."), not the answer: dropped. */
function textAndSources(blocks: Block[], sources: Source[]): string {
  let text = '';
  const lastTool = blocks.findLastIndex((b) => b.type !== 'text' && b.type !== 'thinking');
  for (const [i, b] of blocks.entries()) {
    if (b.type !== 'text' || (i < lastTool && !(b.citations as Citation[] | undefined)?.length)) continue;
    text += b.text as string;
    const ids = new Set<string>();
    for (const c of (b.citations as Citation[] | undefined) ?? []) {
      if (!c.url || !/^https:\/\//.test(c.url)) continue;
      try {
        new URL(c.url);
      } catch {
        continue;
      }
      let s = sources.find((x) => x.url === c.url);
      if (!s) {
        s = { id: `S${sources.length + 1}`, url: c.url, title: (c.title || new URL(c.url).host).slice(0, 300), quote: (c.cited_text ?? '').trim().slice(0, 500) };
        sources.push(s);
      }
      ids.add(s.id);
    }
    if (ids.size) text += ` ${[...ids].map((id) => `[${id}]`).join('')}`;
  }
  return text;
}

type Fetch = typeof fetch;

async function post(key: string, body: Record<string, unknown>, fetchFn: Fetch, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  try {
    res = await fetchFn(API, {
      method: 'POST',
      signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': API_VERSION,
        'anthropic-dangerous-direct-browser-access': 'true',
        ...(body.fallbacks ? { 'anthropic-beta': FALLBACK_BETA } : {}),
      },
      body: JSON.stringify(body),
    });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError' || signal?.aborted) throw new ProviderError('aborted', 'Stopped.');
    throw new ProviderError('network', 'Could not reach the model service. Check your connection, then try again.');
  }
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throw errorFor(res.status, j?.error?.type ?? '', j?.error?.message ?? '', res.headers.get('retry-after'));
  }
  return res;
}

const isSonnetLike = (model: string) => !model.includes('haiku');
/** Haiku 5.5 accepts thinking "disabled" at effort high or below; Sonnet 5.5 and Opus 5.5 answer 400, so they keep low effort. */
const thinkingOff = (model: string) => (model.includes('haiku') ? { thinking: { type: 'disabled' } } : {});

export function buildBody(req: LlmRequest, model: string, role: ModelRole): Record<string, unknown> {
  if (req.jsonSchema && req.webSearch) throw new Error('llm: structured output and web search cannot share a call');
  const crowd = role === 'crowd';
  return {
    model,
    max_tokens: req.maxTokens,
    stream: true,
    // The crowd prompt repeats across ~20 calls per round: cache it. Writer prompts run once each.
    system: [{ type: 'text', text: req.system, ...(crowd ? { cache_control: { type: 'ephemeral' } } : {}) }],
    messages: [{ role: 'user', content: JSON.stringify(req.input) }],
    ...(crowd ? thinkingOff(model) : {}),
    output_config: {
      effort: crowd ? 'low' : (EFFORT[req.prompt] ?? 'low'),
      ...(req.jsonSchema ? { format: { type: 'json_schema', schema: apiSchema(req.jsonSchema) } } : {}),
    },
    ...(req.webSearch ? { tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: req.webSearch.maxUses }] } : {}),
    // Sonnet/Opus 5.5: a refused idea (bio/cyber classifiers) is re-run on a fallback model instead of failing.
    ...(isSonnetLike(model) ? { fallbacks: 'default' } : {}),
  };
}

/** The Anthropic provider. `key` is the visitor's own key; it lives only in this closure and the request header. */
export function createAnthropicProvider(opts: { key: string; models?: Record<ModelRole, string>; fetch?: Fetch }): Provider {
  const models = opts.models ?? { writer: MODELS.writer, crowd: MODELS.crowd };
  const fetchFn = opts.fetch ?? ((...a: Parameters<Fetch>) => fetch(...a));
  return {
    id: 'anthropic',
    models,
    async complete(req) {
      if (!opts.key) throw new ProviderError('no-key', 'Paste an Anthropic API key first.');
      const body = buildBody(req, models[req.role], req.role);
      const blocks: Block[] = [];
      const total: Usage = { inputTokens: 0, outputTokens: 0, webSearches: 0, costUsd: 0 };
      let model = models[req.role];
      let stop: string | null = null;
      // A long search turn can pause; send the paused content back unchanged to continue (at most 4 times).
      for (let turn = 0; turn < 5; turn++) {
        const messages = turn === 0 ? body.messages : [...(body.messages as unknown[]), { role: 'assistant', content: blocks.filter(Boolean) }];
        const res = await post(opts.key, { ...body, messages }, fetchFn, req.signal);
        let seg: Segment;
        try {
          seg = await readStream(res, req.onText);
        } catch (e) {
          if (e instanceof ProviderError) throw e;
          throw req.signal?.aborted ? new ProviderError('aborted', 'Stopped.') : new ProviderError('network', 'The connection dropped mid-answer. Trying again.');
        }
        model = seg.model || model;
        const u = usageOf(model, seg.usage);
        total.inputTokens += u.inputTokens;
        total.outputTokens += u.outputTokens;
        total.webSearches += u.webSearches;
        total.costUsd = Math.round((total.costUsd + u.costUsd) * 1e6) / 1e6;
        blocks.push(...seg.blocks.filter(Boolean));
        stop = seg.stopReason;
        if (stop !== 'pause_turn') break;
      }
      const citations: Source[] = [];
      const text = textAndSources(blocks, citations);
      return {
        text,
        citations,
        model,
        usage: total,
        stopReason: stop === 'refusal' ? 'refusal' : stop === 'max_tokens' ? 'max_tokens' : 'end',
      } satisfies LlmResult;
    },
  };
}

/**
 * "Check key" (S5, amendment fix 9): one tiny crowd-model call, then one web search on the writer model, so a key with
 * search turned off fails here and not halfway through a run. Costs about one cent. Throws a ProviderError in plain words.
 */
export async function checkKey(key: string, opts: { fetch?: Fetch; models?: Record<ModelRole, string>; signal?: AbortSignal } = {}): Promise<Usage> {
  if (!key) throw new ProviderError('no-key', 'Paste an Anthropic API key first.');
  const models = opts.models ?? { writer: MODELS.writer, crowd: MODELS.crowd };
  const fetchFn = opts.fetch ?? ((...a: Parameters<Fetch>) => fetch(...a));
  const ping = { model: models.crowd, max_tokens: 16, stream: true, ...thinkingOff(models.crowd), messages: [{ role: 'user', content: 'ping' }] };
  const search = {
    model: models.writer,
    max_tokens: 300,
    stream: true,
    output_config: { effort: 'low' },
    tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: 1 }],
    messages: [{ role: 'user', content: 'Use one web search to find the Anthropic homepage, then answer with its host name only.' }],
  };
  const a = await readStream(await post(key, ping, fetchFn, opts.signal));
  const b = await readStream(await post(key, search, fetchFn, opts.signal));
  // Search turned off in Console = HTTP 400 (errorFor -> search-off). A transient search error inside a 200 is not a key problem.
  const ua = usageOf(a.model || models.crowd, a.usage), ub = usageOf(b.model || models.writer, b.usage);
  return {
    inputTokens: ua.inputTokens + ub.inputTokens,
    outputTokens: ua.outputTokens + ub.outputTokens,
    webSearches: ua.webSearches + ub.webSearches,
    costUsd: Math.round((ua.costUsd + ub.costUsd) * 1e6) / 1e6,
  };
}
