// DEV ONLY. Serves POST /rest/rpc/<fn> like the Gen 3 Data API, over PGlite (Postgres 17 in WASM), plus the pages site
// (Vite middleware) on the same port. Owner: server builder (architect wrote this version). Never deployed.
//   node scripts/dev-rpc.mjs --port 4402 [--no-pages]     PGLITE_DIR=.data/4402 keeps data between runs (default: memory)
//   DEV_RESTING=1 answers every RPC with 503 + Retry-After, like a paused or restarting Gen 3 backend ("This test is resting").
// Mirrors the Data API where our code depends on it: JSON body keys are the SQL argument names, the function runs as role
// `anon`, the result is the function's jsonb value, errors are {code, message, details, hint}, the `apikey` header must be
// the local publishable key. It also REFUSES any request carrying x-api-key or authorization (key-leak guard).
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const LOCAL_KEY = 'hpk_v1.local';
/** Dev admin token. Production sets only its sha256 in private.settings by hand (ARCHITECTURE.md). */
export const DEV_ADMIN_TOKEN = process.env.DEV_ADMIN_TOKEN ?? 'dev-admin-token-not-secret-0000000000';
const IDENT = /^[a-z_][a-z0-9_]{0,62}$/;

/** Opens PGlite, creates the Data API roles, applies db/migrations/*.sql in name order (each once), sets the dev admin token. */
export async function openDb(dataDir) {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite(dataDir);
  await db.exec(`
    do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
    do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
    create schema if not exists dev_meta;
    create table if not exists dev_meta.migrations (name text primary key, applied_at timestamptz not null default now());`);
  const dir = path.join(root, 'db', 'migrations');
  const done = new Set((await db.query('select name from dev_meta.migrations')).rows.map((r) => r.name));
  for (const name of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(name)) continue;
    const sql = await readFile(path.join(dir, name), 'utf8');
    try {
      await db.transaction(async (tx) => {
        await tx.exec(sql);
        await tx.query('insert into dev_meta.migrations (name) values ($1)', [name]);
      });
    } catch (e) {
      throw new Error(`migration ${name} failed: ${e.message}`);
    }
  }
  const hash = createHash('sha256').update(DEV_ADMIN_TOKEN).digest('hex');
  await db.query(
    `insert into private.settings (key, value) values ('admin_token_hash', to_jsonb($1::text))
     on conflict (key) do update set value = excluded.value`,
    [hash],
  );
  return db;
}

const STATUS = (code = '') =>
  code === 'P0001' || code.startsWith('22') || code.startsWith('23') ? (code === '23505' ? 409 : 400)
  : code === '42883' || code === '42P01' ? 404
  : code === '42501' ? 401
  : 500;

/** One RPC call, as the Data API would answer it. Returns { status, json }. */
export async function handleRpc(db, fn, body, headers = {}) {
  const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  if (h['x-api-key'] || h.authorization) {
    console.error(`[dev-rpc] KEY LEAK GUARD: request to ${fn} carried x-api-key or authorization. Refused.`);
    return { status: 400, json: { code: 'KEYLEAK', message: 'bad-request', details: 'Backend requests must not carry x-api-key or authorization.', hint: null } };
  }
  if (h.apikey !== LOCAL_KEY) return { status: 401, json: { code: 'PGRST301', message: 'bad-request', details: 'Missing or wrong apikey header.', hint: null } };
  if (!IDENT.test(fn)) return { status: 404, json: { code: 'PGRST202', message: 'not-found', details: `No function ${fn}.`, hint: null } };
  if (body === null || typeof body !== 'object' || Array.isArray(body))
    return { status: 400, json: { code: 'PGRST102', message: 'bad-request', details: 'Body must be a JSON object.', hint: null } };
  const keys = Object.keys(body);
  if (!keys.every((k) => IDENT.test(k))) return { status: 400, json: { code: 'PGRST102', message: 'bad-request', details: 'Bad argument name.', hint: null } };
  // Untyped parameters: Postgres takes each argument's type from the function signature, as PostgREST does,
  // and PGlite serialises each JS value for that type.
  const params = keys.map((k) => body[k] ?? null);
  const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`;
  try {
    const r = await db.transaction(async (tx) => {
      await tx.exec('set local role anon');
      return tx.query(sql, params);
    });
    return { status: 200, json: r.rows[0]?.r ?? null };
  } catch (e) {
    const status = STATUS(e.code);
    if (status === 500) console.error(`[dev-rpc] ${fn}: ${e.message}`);
    return { status, json: { code: e.code ?? 'XX000', message: e.message, details: e.detail ?? null, hint: e.hint ?? null } };
  }
}

const DEV_HOST = (process.env.DEV_HOST || '').replace(/[^0-9.]/g, '').replace(/\./g, '\\.'); // a LAN IP, dev only
const LOCAL_ORIGIN = new RegExp(`^http://(localhost|127\\.0\\.0\\.1${DEV_HOST ? '|' + DEV_HOST : ''}):\\d+$`);

async function readJson(req, limit = 1 << 20) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Object.assign(new Error('too large'), { status: 413 });
    chunks.push(c);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

async function main() {
  const args = process.argv.slice(2);
  const port = Number(args[args.indexOf('--port') + 1] || Number(process.env.PORT ?? 4300) + 100);
  const db = await openDb(process.env.PGLITE_DIR);
  let vite = null;

  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    if (origin && LOCAL_ORIGIN.test(origin)) {
      res.setHeader('access-control-allow-origin', origin);
      res.setHeader('vary', 'origin');
    }
    const m = req.url?.match(/^\/rest\/rpc\/([^/?#]+)/);
    if (m) {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type, apikey', 'access-control-max-age': '600' });
        return res.end();
      }
      if (req.method !== 'POST') return res.writeHead(405).end();
      if (process.env.DEV_RESTING === '1') {
        res.writeHead(503, { 'content-type': 'application/json', 'retry-after': '30' });
        return res.end(JSON.stringify({ code: 'PGRST000', message: 'resting', details: 'Backend paused (DEV_RESTING=1).', hint: null }));
      }
      let body;
      try {
        body = await readJson(req);
      } catch (e) {
        res.writeHead(e.status ?? 400, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ code: 'PGRST102', message: 'bad-request', details: 'Invalid JSON body.', hint: null }));
      }
      const out = await handleRpc(db, m[1], body, req.headers);
      res.writeHead(out.status, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(out.json));
    }
    if (vite) return vite.middlewares(req, res);
    res.writeHead(404).end();
  });

  if (!args.includes('--no-pages')) {
    const { createServer } = await import('vite');
    vite = await createServer({
      configFile: path.join(root, 'pages-site', 'vite.config.ts'),
      server: { middlewareMode: true, ws: { server } }, // HMR on this same port, never a second one
      appType: 'spa',
    });
  }

  server.listen(port, () => console.log(`[dev-rpc] rpc${vite ? ' + pages site' : ''} on http://localhost:${port}  (admin token: ${DEV_ADMIN_TOKEN})`));
  const stop = async () => {
    server.close();
    await vite?.close();
    await db.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main();
