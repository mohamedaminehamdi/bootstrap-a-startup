// Shared e2e bits. Owner: integrator. Studio on PORT, RPC shim + pages site on PORT+100 (playwright.config.ts).
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';
import { TopicSchema } from '../src/contracts/run';
import type { PromptId } from '../src/contracts/skills'; // type only: skills.ts imports JSON without the attribute Node wants
import { EXAMPLE_COPY, fingerprint, type Copy } from '../src/contracts/template';
import { createMockProvider } from '../src/providers/mock';

export const port = Number(process.env.PORT ?? 4304);
export const shim = `http://localhost:${port + 100}`;
export const ADMIN = process.env.DEV_ADMIN_TOKEN ?? 'dev-admin-token-not-secret-0000000000';
export const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
] as const;

export const SHOTS = path.resolve(import.meta.dirname, '../test-results/round-4/e2e');
mkdirSync(SHOTS, { recursive: true });
/** test-results/round-4/e2e/<name>-<width>.png, full page. */
export const shot = (page: Page, name: string) =>
  page.screenshot({ path: path.join(SHOTS, `${name}-${page.viewportSize()!.width}.png`), fullPage: true, caret: 'initial' });

/**
 * The key-leak rule at run time: no request except to api.anthropic.com may carry x-api-key or authorization, and nothing
 * leaves localhost (no third-party scripts, fonts or analytics). External requests are aborted, so the real API is never called.
 */
export async function guard(ctx: BrowserContext) {
  const leaks: string[] = [];
  const external: string[] = [];
  ctx.on('request', (r) => {
    const h = r.headers();
    const host = new URL(r.url()).host;
    if ((h['x-api-key'] || h.authorization) && host !== 'api.anthropic.com') leaks.push(`${r.method()} ${r.url()}`);
  });
  await ctx.route(/^https?:\/\/(?!(localhost|127\.0\.0\.1)[:/])/, (route) => {
    external.push(route.request().url());
    return route.abort();
  });
  return { leaks, external };
}

/** A valid publish body (the same draft shape db/rpc.test.ts uses). Admin-published pages are live at once. */
export async function publishBody(extra: Record<string, unknown> = {}, a: Copy = EXAMPLE_COPY, b: Copy = { ...EXAMPLE_COPY, headline: 'Saturday no-shows cost you a day of rent' }) {
  return {
    p_title: a.productName,
    p_copy_a: a,
    p_copy_b: b,
    p_template_version: 1,
    p_forecast: {
      model: 'mock-crowd',
      personaCount: 200,
      fingerprints: { A: await fingerprint(a), B: await fingerprint(b) },
      repeats: [
        { A: { shown: 100, joined: 7 }, B: { shown: 100, joined: 9 } },
        { A: { shown: 100, joined: 6 }, B: { shown: 100, joined: 10 } },
        { A: { shown: 100, joined: 8 }, B: { shown: 100, joined: 9 } },
      ],
      rates: { A: { low: 0.06, mid: 0.07, high: 0.08 }, B: { low: 0.09, mid: 0.093, high: 0.1 } },
      chanceBBeatsA: 0.79,
      winner: 'none',
      target: 0.05,
    },
    ...extra,
  };
}

export async function rpc<T = Record<string, unknown>>(request: APIRequestContext, fn: string, body: Record<string, unknown>): Promise<T> {
  const r = await request.post(`${shim}/rest/rpc/${fn}`, { headers: { apikey: 'hpk_v1.local' }, data: body });
  if (!r.ok()) throw new Error(`${fn} -> ${r.status()} ${await r.text()}`);
  return r.json() as Promise<T>;
}

/** One real visitor: opens the page in its own browser (own visitor id), waits past the 5 s rule, joins with consent. */
export async function visitAndJoin(page: Page, url: string, email: string, wait = 5500) {
  await page.goto(url);
  await page.getByRole('button', { name: 'Join the waitlist' }).waitFor();
  await page.waitForTimeout(wait);
  await page.getByLabel('Your email').fill(email);
  await page.getByLabel('I agree to the above').check();
  await page.getByRole('button', { name: 'Join the waitlist' }).click();
  await page.getByText('Thanks. Nothing was charged').waitFor();
}

type Block = { type: 'text'; text: string; citations?: Record<string, unknown>[] };
/** A whole Messages API answer as one SSE body (llm.ts reads it as a stream). */
function sse(model: string, blocks: Block[]) {
  const evs: Record<string, unknown>[] = [{ type: 'message_start', message: { id: 'msg_e2e', type: 'message', role: 'assistant', model, content: [], usage: { input_tokens: 1000, output_tokens: 1 } } }];
  blocks.forEach((b, index) => {
    evs.push({ type: 'content_block_start', index, content_block: { type: 'text', text: '' } });
    evs.push({ type: 'content_block_delta', index, delta: { type: 'text_delta', text: b.text } });
    for (const citation of b.citations ?? []) evs.push({ type: 'content_block_delta', index, delta: { type: 'citations_delta', citation } });
    evs.push({ type: 'content_block_stop', index });
  });
  evs.push({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 200 } });
  evs.push({ type: 'message_stop' });
  return evs.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
}

/**
 * api.anthropic.com answered in the browser context with the mock provider's answers, so a key run works in the
 * production build without the network. Register after guard(). Returns every call with the key header it carried.
 */
export async function fakeAnthropic(ctx: BrowserContext) {
  const mock = createMockProvider({ seed: 11 });
  // System text -> prompt id, from the compiled prompts (as renderPrompt fills them; only research has a var).
  const { prompts } = JSON.parse(readFileSync(path.resolve(import.meta.dirname, '../src/generated/skills.json'), 'utf8')) as { prompts: Record<PromptId, { text: string }> };
  const promptOf = new Map<string, PromptId>(
    (Object.keys(prompts) as PromptId[]).flatMap((id): [string, PromptId][] => (id === 'research' ? TopicSchema.options.map((t) => [prompts[id].text.replaceAll('{{topic}}', t), id]) : [[prompts[id].text, id]])),
  );
  const CROWD: PromptId[] = ['first-impression', 'judge', 'replies', 'ask-why']; // PROMPTS[id].role
  const calls: { url: string; key: string | undefined }[] = [];
  await ctx.route('https://api.anthropic.com/**', async (route) => {
    const r = route.request();
    calls.push({ url: r.url(), key: r.headers()['x-api-key'] });
    const body = r.postDataJSON();
    const prompt = body.system ? promptOf.get(body.system[0].text) : undefined;
    if (body.system && !prompt) return route.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'e2e fake: unknown prompt' } }) });
    let blocks: Block[] = [{ type: 'text', text: 'ok' }]; // Check key
    if (prompt) {
      const out = await mock.complete({ prompt, role: CROWD.includes(prompt) ? 'crowd' : 'writer', system: '', input: JSON.parse(body.messages[0].content), maxTokens: 1 });
      blocks = [{ type: 'text', text: out.text }];
      if (prompt === 'research') {
        // "... [S1]. ..." -> one text block per cited fragment, with the citation fields the API sends.
        const parts = out.text.split(/ \[S(\d+)\]/);
        blocks = [];
        for (let i = 0; i < parts.length; i += 2) {
          const c = out.citations.find((x) => x.id === `S${parts[i + 1]}`);
          if (parts[i]) blocks.push({ type: 'text', text: parts[i], ...(c ? { citations: [{ type: 'web_search_result_location', url: c.url, title: c.title, cited_text: c.quote, encrypted_index: 'eidx' }] } : {}) });
        }
      }
    }
    return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'text/event-stream', body: sse(body.model, blocks) });
  });
  return calls;
}

/** Grill Me on the mock: accept each suggested answer until the summary appears, then confirm it ("Run the agents"). */
export async function grillThrough(page: Page, onQuestion?: (n: number) => Promise<void>, onSummary?: () => Promise<void>) {
  const done = page.getByRole('button', { name: 'Run the agents' });
  const yes = page.getByRole('button', { name: /^Yes:/ });
  const question = async () => (await page.locator('#grill-h').allTextContents()).join('');
  const yesReady = async () => (await yes.count()) > 0 && (await yes.isEnabled({ timeout: 500 }).catch(() => false));
  for (let n = 1; n <= 8; n++) {
    await expect.poll(async () => (await done.isVisible()) || (await yesReady()), { timeout: 120_000 }).toBe(true);
    if (await done.isVisible()) break;
    await onQuestion?.(n);
    const before = await question();
    await yes.click();
    await expect.poll(async () => (await done.isVisible()) || (await question()) !== before, { timeout: 120_000 }).toBe(true);
  }
  await onSummary?.();
  await done.click();
}
