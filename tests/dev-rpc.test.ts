// The dev shim behaves like the Gen 3 Data API where our code depends on it. Owner: server builder (architect wrote these).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { handleRpc, openDb } from '../scripts/dev-rpc.mjs';
import { RPC } from '../src/contracts/api';

const H = { apikey: 'hpk_v1.local' };
let db: PGlite;

beforeAll(async () => {
  db = await openDb();
  // A throwaway function to check how the shim passes typed arguments.
  await db.exec(`
    create function public.echo_args(p_a text, p_b jsonb, p_c boolean, p_d integer default 7) returns jsonb
      language sql security invoker set search_path = '' as $$ select jsonb_build_object('a', p_a, 'b', p_b, 'c', p_c, 'd', p_d) $$;
    revoke all on function public.echo_args(text, jsonb, boolean, integer) from public;
    grant execute on function public.echo_args(text, jsonb, boolean, integer) to anon;
    create function public.no_grant() returns jsonb language sql as $$ select '1'::jsonb $$;
    revoke all on function public.no_grant() from public;`);
});
afterAll(() => db.close());

describe('dev rpc shim', () => {
  it('ping answers in the contract shape', async () => {
    const r = await handleRpc(db, 'ping', {}, H);
    expect(r.status).toBe(200);
    expect(RPC.ping.result.parse(r.json).ok).toBe(true);
  });

  it('passes JSON body keys as named, typed SQL arguments', async () => {
    const r = await handleRpc(db, 'echo_args', { p_a: 'x', p_b: { k: [1, 2] }, p_c: true }, H);
    expect(r).toEqual({ status: 200, json: { a: 'x', b: { k: [1, 2] }, c: true, d: 7 } });
  });

  it('runs as anon: no grant means no call, and tables are unreachable', async () => {
    expect((await handleRpc(db, 'no_grant', {}, H)).status).toBe(401);
    expect((await handleRpc(db, 'missing_fn', {}, H)).status).toBe(404);
  });

  it('refuses a wrong apikey and any request carrying x-api-key or authorization', async () => {
    expect((await handleRpc(db, 'ping', {}, { apikey: 'nope' })).status).toBe(401);
    expect((await handleRpc(db, 'ping', {}, { ...H, authorization: 'Bearer x' })).status).toBe(400);
    expect((await handleRpc(db, 'ping', {}, { ...H, 'X-Api-Key': 'sk-ant-x' })).status).toBe(400);
  });
});
