// The production static builds, served like the host will serve them, for `PROD=1 npm run e2e`. Owner: integrator.
//   studio  dist-<PORT>/studio on http://localhost:<PORT>
//   pages   dist-<PORT>/pages  on http://localhost:<PORT+100>, with the /p/* rewrite (an existing file wins, so baked
//           ended pages are served as files) and 404.html for the rest
//   rpc     POST /rest/rpc/<fn> over PGlite on the same port, reached as http://127.0.0.1:<PORT+100>: another origin,
//           like the Data API in production, so both sites cross origins under their CSP
// --build runs `npm run build` first with the build env pointing at these URLs. Test only, never deployed.
// The response headers are read from the two blocks under "## Headers" in docs/DEPLOY.md, so this server and the runbook
// cannot drift.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleRpc, LOCAL_KEY, openDb } from '../scripts/dev-rpc.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT ?? 4304);
const pagesPort = port + 100;
const api = `http://127.0.0.1:${pagesPort}`;
const pagesUrl = `http://localhost:${pagesPort}`;
const dist = path.join(root, `dist-${port}`);

if (process.argv.includes('--build')) {
  const env = { ...process.env, PORT: String(port), NEXT_PUBLIC_DATA_API_URL: api, NEXT_PUBLIC_PUBLISHABLE_KEY: LOCAL_KEY, NEXT_PUBLIC_PAGES_URL: pagesUrl, VITE_DATA_API_URL: api, VITE_PUBLISHABLE_KEY: LOCAL_KEY };
  const r = spawnSync('npm', ['run', 'build'], { cwd: root, env, stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };
const deploy = readFileSync(path.join(root, 'docs/DEPLOY.md'), 'utf8');
/** `**<title>**` then a fenced block of `Name: value` lines, <DATA_API_ORIGIN> filled in. */
const headers = (title) =>
  Object.fromEntries(
    deploy.split(`**${title}**`)[1].split('```')[1].trim().split('\n').map((l) => [l.slice(0, l.indexOf(':')).toLowerCase(), l.slice(l.indexOf(':') + 1).trim().replaceAll('<DATA_API_ORIGIN>', api)]),
  );
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;

async function file(dir, urlPath) {
  const p = path.join(dir, path.normalize(decodeURIComponent(urlPath)));
  if (!p.startsWith(dir)) return null;
  for (const f of [p, path.join(p, 'index.html')]) if ((await stat(f).catch(() => null))?.isFile()) return f;
  return null;
}

async function send(res, f, status, headers) {
  res.writeHead(status, { ...headers, 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' });
  res.end(await readFile(f));
}

function site(dir, extra, rewrite) {
  return async (req, res) => {
    const u = new URL(req.url, 'http://x').pathname;
    const f = (await file(dir, u)) ?? (rewrite?.(u) ? path.join(dir, 'index.html') : null);
    if (f) return send(res, f, 200, extra);
    return send(res, path.join(dir, '404.html'), 404, extra);
  };
}

const db = await openDb();
const pages = site(path.join(dist, 'pages'), headers('Pages site, every path'), (u) => /^\/p\/[^/]+\/?$/.test(u));
const servers = [
  http.createServer(site(path.join(dist, 'studio'), headers('Studio, every path'))).listen(port),
  http.createServer(async (req, res) => {
    const m = req.url.match(/^\/rest\/rpc\/([^/?#]+)/);
    if (!m) return pages(req, res);
    if (LOCAL_ORIGIN.test(req.headers.origin ?? '')) res.setHeader('access-control-allow-origin', req.headers.origin);
    if (req.method === 'OPTIONS') return res.writeHead(204, { 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type, apikey' }).end();
    const chunks = [];
    for await (const c of req) chunks.push(c);
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    } catch {
      return res.writeHead(400).end();
    }
    const out = await handleRpc(db, m[1], body, req.headers);
    res.writeHead(out.status, { 'content-type': 'application/json' }).end(JSON.stringify(out.json));
  }).listen(pagesPort),
];
console.log(`[serve-prod] studio http://localhost:${port}  pages ${pagesUrl}  rpc ${api}`);
const stop = () => {
  for (const s of servers) s.close();
  db.close().finally(() => process.exit(0));
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
