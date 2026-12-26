// Key-leak helpers. Reuse them for full mock runs: wrap fetch with recordFetch, run, then assertNoKeyLeak(seen).
import { expect } from 'vitest';

export type Seen = { url: string; headers: Record<string, string> };

/** Records every fetch and answers with `reply`. */
export function recordFetch(reply: (url: string) => unknown = () => ({ ok: true, now: '2026-12-21T10:00:00Z' })) {
  const seen: Seen[] = [];
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    seen.push({ url: String(input), headers });
    return new Response(JSON.stringify(reply(String(input))), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { seen, fetchFn };
}

export function assertNoKeyLeak(seen: Seen[]) {
  for (const r of seen) {
    const carriesKey = 'x-api-key' in r.headers || 'authorization' in r.headers || Object.values(r.headers).some((v) => v.includes('sk-ant-'));
    if (carriesKey) expect(new URL(r.url).origin, `key sent to ${r.url}`).toBe('https://api.anthropic.com');
  }
}
