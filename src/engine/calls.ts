// Every model call of a run goes through here (amendment fix 9): adaptive parallelism, retries with backoff,
// usage for the live cost meter, and the hard stop at RUN_LIMITS.hardStopUsd that aborts in-flight calls.
import { RUN_LIMITS } from '../config/app';
import { ProviderError, type LlmRequest, type LlmResult, type Provider } from '../contracts/provider';
import type { Usage } from '../contracts/run';

export type CallsOptions = {
  /** What the run has spent so far (resumed runs included). */
  spent: () => number;
  /** Called with each response's usage, before parsing, so failed parses still count. */
  onUsage: (u: Usage) => void;
  hardStopUsd?: number;
  /** Start at 2-3 parallel calls and add one after every `growEvery` successes, up to `max` (TECH §1: 8). */
  start?: number;
  max?: number;
  growEvery?: number;
  /** Base backoff; doubles per attempt (plus jitter) unless the API said how long to wait. */
  backoffMs?: number;
};

const RETRIES: Partial<Record<ProviderError['kind'], number>> = { 'rate-limit': 4, overloaded: 3, network: 3, 'bad-output': 1 };

/** The provider's messages say "trying again"; once the retries are used up the visitor needs to hear what to do instead. */
const GAVE_UP: Partial<Record<ProviderError['kind'], string>> = {
  'rate-limit': 'Still too many requests after several tries. Wait a minute, then try again: the run picks up where it stopped.',
  overloaded: 'The model service is still busy after several tries. Wait a minute, then try again: the run picks up where it stopped.',
  network: 'Could not reach the model service after several tries. Check your connection, then try again.',
};
const gaveUp = (e: ProviderError) => (GAVE_UP[e.kind] ? new ProviderError(e.kind, GAVE_UP[e.kind]!, e.retryAfterMs) : e);

export const stopMessage = (usd: number) => `Stopped: this run reached its $${usd.toFixed(2)} limit, so no more calls were sent.`;

export function createCalls(provider: Provider, opts: CallsOptions) {
  const cap = opts.hardStopUsd ?? RUN_LIMITS.hardStopUsd;
  const max = opts.max ?? 8;
  const growEvery = opts.growEvery ?? 4;
  const backoff = opts.backoffMs ?? 1000;
  let limit = Math.min(opts.start ?? 3, max);
  let active = 0;
  let streak = 0;
  let peak = 0;
  let master = new AbortController();
  const waiting: (() => void)[] = [];

  const wake = () => {
    while (active < limit && waiting.length) {
      active++;
      waiting.shift()!();
    }
  };
  const slot = () =>
    new Promise<void>((resolve) => {
      waiting.push(resolve);
      wake();
    });
  const release = () => {
    active--;
    wake();
  };
  const stopped = () => new ProviderError('aborted', String(master.signal.reason ?? 'Stopped.'));
  const sleep = (ms: number) =>
    new Promise<void>((resolve, reject) => {
      if (master.signal.aborted) return reject(stopped());
      const t = setTimeout(resolve, ms);
      master.signal.addEventListener('abort', () => (clearTimeout(t), reject(stopped())), { once: true });
    });

  function abort(reason = 'Stopped.') {
    if (!master.signal.aborted) master.abort(reason);
  }

  /** One call. `parse` runs inside the retry loop: a ProviderError('bad-output') from it is retried once. */
  async function run<T = LlmResult>(req: Omit<LlmRequest, 'signal'>, parse?: (r: LlmResult) => T): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      await slot();
      let result: LlmResult;
      try {
        if (master.signal.aborted) throw stopped();
        if (opts.spent() >= cap) {
          abort(stopMessage(cap));
          throw stopped();
        }
        peak = Math.max(peak, active);
        result = await provider.complete({ ...req, signal: master.signal });
      } catch (err) {
        release();
        const e = master.signal.aborted ? stopped() : err instanceof ProviderError ? err : new ProviderError('network', String((err as Error)?.message ?? err));
        if (e.kind === 'rate-limit') {
          limit = Math.max(1, Math.floor(limit / 2));
          streak = 0;
        }
        if (!e.retryable) throw e;
        if (attempt >= (RETRIES[e.kind] ?? 0)) throw gaveUp(e);
        await sleep(e.retryAfterMs ?? backoff * 2 ** attempt * (0.75 + Math.random() / 2));
        continue;
      }
      release();
      opts.onUsage(result.usage);
      if (opts.spent() >= cap) abort(stopMessage(cap)); // in-flight calls stop now; this answer is already paid for
      if (++streak >= growEvery && limit < max) {
        limit++;
        streak = 0;
        wake();
      }
      if (!parse) return result as T;
      try {
        return parse(result);
      } catch (err) {
        if (!(err instanceof ProviderError) || !err.retryable || attempt >= (RETRIES[err.kind] ?? 0)) throw err;
      }
    }
  }

  return {
    run,
    abort,
    /** Clears a manual stop so the visitor can try again (the $3 stop comes back at once if still over the cap). */
    reset: () => {
      master = new AbortController();
    },
    get limit() {
      return limit;
    },
    get peak() {
      return peak;
    },
  };
}
export type Calls = ReturnType<typeof createCalls>;
