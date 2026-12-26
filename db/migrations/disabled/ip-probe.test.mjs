// The disabled client-IP probe: not applied by default, admin only, reads request.headers safely, drops clean. Owner: deploy prep.
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { DEV_ADMIN_TOKEN, handleRpc, openDb } from '../../../scripts/dev-rpc.mjs';

const H = { apikey: 'hpk_v1.local' };
const sql = (f) => readFile(new URL(f, import.meta.url), 'utf8');
let db;

beforeAll(async () => {
  db = await openDb();
}, 60_000);
afterAll(() => db?.close());

/** The probe as anon, with request.headers set the way PostgREST sets it (null = not set at all). */
async function probe(headers, token = DEV_ADMIN_TOKEN) {
  return db.transaction(async (tx) => {
    await tx.exec('set local role anon');
    if (headers !== null) await tx.query(`select set_config('request.headers', $1, true)`, [headers]);
    return (await tx.query('select public.ip_probe($1) as r', [token])).rows[0].r;
  });
}

it('is off by default, admin only, returns IP headers but no other values, and drops clean', async () => {
  expect((await handleRpc(db, 'ip_probe', { p_admin_token: DEV_ADMIN_TOKEN }, H)).status).toBe(404);
  await db.exec(await sql('./0003_ip_probe.sql'));

  expect((await handleRpc(db, 'ip_probe', { p_admin_token: 'wrong-token-wrong-token-wrong-token' }, H)).status).toBe(400);
  const none = await handleRpc(db, 'ip_probe', { p_admin_token: DEV_ADMIN_TOKEN }, H);
  expect(none.json).toMatchObject({ headersSetting: 'missing', headerNames: [], ipHeaders: {} });

  const seen = await probe(JSON.stringify({ 'x-forwarded-for': '203.0.113.9, 198.51.100.7', apikey: 'hpk_secret_value', 'user-agent': 'curl' }));
  expect(seen).toMatchObject({ headersSetting: 'json', headerNames: ['apikey', 'user-agent', 'x-forwarded-for'], ipHeaders: { 'x-forwarded-for': '203.0.113.9, 198.51.100.7' } });
  expect(JSON.stringify(seen)).not.toContain('hpk_secret_value');
  expect((await probe('not json')).headersSetting).toBe('not-json');

  await db.exec(await sql('./0004_drop_ip_probe.sql'));
  expect((await handleRpc(db, 'ip_probe', { p_admin_token: DEV_ADMIN_TOKEN }, H)).status).toBe(404);
}, 60_000);
