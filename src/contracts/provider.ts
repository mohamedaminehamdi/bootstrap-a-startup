// Provider interface. Owner: architect. Implementations (engine builder):
//   - src/llm.ts: the ONLY module that talks to a model. Raw fetch to https://api.anthropic.com/v1/messages with the
//     visitor's key in x-api-key and `anthropic-dangerous-direct-browser-access: true`. No SDK. Never sends temperature/top_p/top_k.
//     The key never goes to our backend, a log, a prompt, a Run or the pages site.
//   - src/providers/mock.ts: no key, deterministic for a seed. Every flow, test and demo works on it.
import type { PromptId } from './skills';
import type { Source, Usage } from './run';

export type ModelRole = 'writer' | 'crowd';

export interface LlmRequest {
  /** Which prompt this is (PROMPTS in skills.ts). The mock answers by prompt id. */
  prompt: PromptId;
  role: ModelRole;
  /** renderPrompt(prompt, vars): sent verbatim as the system prompt. */
  system: string;
  /** JSON-serialisable input matching PROMPT_IO[prompt].input, sent as the user message. */
  input: unknown;
  /** Structured output (JSON Schema from PROMPT_IO[prompt].output). Never together with webSearch: they clash (HTTP 400).
   *  Strip minLength/maxLength/minimum/maximum before sending; zod re-checks the result. */
  jsonSchema?: Record<string, unknown>;
  /** Research only: server-side web search (web_search_20260209), capped per call. */
  webSearch?: { maxUses: number };
  maxTokens: number;
  signal?: AbortSignal;
  /** Streaming text as it arrives (research progress). */
  onText?: (delta: string) => void;
}

export interface LlmResult {
  /** Model text. With jsonSchema it is JSON; the engine parses it with zod. */
  text: string;
  /** Built ONLY from the API's citation fields, https only. Ids are local ("S1".."Sn"); the engine renumbers them into the run. */
  citations: Source[];
  model: string;
  /** costUsd computed from the response's usage and the price table in llm.ts. */
  usage: Usage;
  stopReason: 'end' | 'max_tokens' | 'refusal';
}

export interface Provider {
  readonly id: 'anthropic' | 'mock';
  readonly models: Record<ModelRole, string>;
  complete(req: LlmRequest): Promise<LlmResult>;
}

export type ProviderErrorKind =
  | 'no-key'
  | 'auth' // 401/403: wrong or revoked key
  | 'rate-limit' // 429 with retry-after: wait and retry
  | 'spend-cap' // 429 without retry-after, or no credit: stop and tell the visitor
  | 'search-off' // web search is off for this org in Console
  | 'refusal'
  | 'overloaded' // 5xx / 529
  | 'network'
  | 'bad-output' // did not parse or failed the zod schema
  | 'invalid-request' // 400/404 the API will refuse again (e.g. a model this key cannot use): do not retry
  | 'aborted'; // includes the $3 hard stop

export class ProviderError extends Error {
  constructor(
    readonly kind: ProviderErrorKind,
    message: string,
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
  get retryable() {
    return this.kind === 'rate-limit' || this.kind === 'overloaded' || this.kind === 'network' || this.kind === 'bad-output';
  }
}
