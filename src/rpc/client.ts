// Typed client for the SQL RPCs. Owner: server builder (architect wrote the first version).
// Used by the studio (publish) and the pages site (open, join, stats, report). Same code in dev (scripts/dev-rpc.mjs) and on
// Amplify (Gen 3 Data API). It sends only `apikey` (the PUBLIC publishable key): never x-api-key, never authorization,
// never cookies, never a Referer. It must never import src/llm.ts or anything under src/providers or src/engine.
import { RPC, RPC_ERRORS, type RpcArgs, type RpcErrorCode, type RpcName, type RpcResult } from '../contracts/api';

export const LOCAL_PUBLISHABLE_KEY = 'hpk_v1.local';

export class RpcError extends Error {
  constructor(
    readonly status: number,
    readonly code: RpcErrorCode,
    readonly details: string,
  ) {
    super(`${code}${details ? `: ${details}` : ''}`);
    this.name = 'RpcError';
  }
}

export type Rpc = <N extends RpcName>(name: N, args: RpcArgs<N>, signal?: AbortSignal) => Promise<RpcResult<N>>;

/** baseUrl: '' when the backend is the same origin (the dev shim serving the pages site), else the Data API endpoint. */
export function createRpc(opts: { baseUrl: string; publishableKey: string; fetch?: typeof fetch }): Rpc {
  const doFetch = opts.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  return async (name, args, signal) => {
    const spec = RPC[name];
    const body = JSON.stringify(spec.args.parse(args));
    let res: Response;
    try {
      res = await doFetch(`${opts.baseUrl}/rest/rpc/${name}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', apikey: opts.publishableKey },
        body,
        signal,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      throw new RpcError(0, 'unreachable', 'The backend did not answer.');
    }
    const json: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      // A paused Basic backend answers 503: the pages say FIXED_COPY.resting.
      if (res.status === 503) throw new RpcError(503, 'resting', '');
      const e = (json ?? {}) as { message?: string; details?: string };
      const code = (RPC_ERRORS as readonly string[]).includes(e.message ?? '') ? (e.message as RpcErrorCode) : 'unknown';
      throw new RpcError(res.status, code, typeof e.details === 'string' ? e.details : '');
    }
    return spec.result.parse(json) as RpcResult<typeof name>;
  };
}
