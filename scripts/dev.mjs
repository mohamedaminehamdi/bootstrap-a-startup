// `npm run dev`: the studio (Next dev) on PORT, and the RPC shim + pages site on PORT+100. Owner: architect.
// Each builder uses their own PORT (ARCHITECTURE.md). Ctrl-C stops both children; nothing else is touched.
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT ?? 4300);
const shimPort = port + 100;
// DEV_HOST=<LAN IP> lets a phone on the same Wi-Fi reach the shim and pages site (dev only).
const shimUrl = `http://${process.env.DEV_HOST || 'localhost'}:${shimPort}`;

spawnSync(process.execPath, ['scripts/build-skills.mjs'], { cwd: root, stdio: 'inherit' });

const children = [
  spawn(process.execPath, ['scripts/dev-rpc.mjs', '--port', String(shimPort)], { cwd: root, stdio: 'inherit' }),
  spawn(process.execPath, [path.join(root, 'node_modules/next/dist/bin/next'), 'dev', '-p', String(port)], {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      PORT: String(port),
      NEXT_PUBLIC_DATA_API_URL: shimUrl,
      NEXT_PUBLIC_PUBLISHABLE_KEY: 'hpk_v1.local',
      NEXT_PUBLIC_PAGES_URL: shimUrl,
    },
  }),
];
console.log(`studio http://${process.env.DEV_HOST || 'localhost'}:${port}  |  rpc + pages site ${shimUrl}`);

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const c of children) if (c.exitCode === null) c.kill('SIGTERM');
  setTimeout(() => process.exit(code), 500).unref();
}
for (const c of children) c.on('exit', (code) => stop(code ?? 0));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
