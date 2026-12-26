// Example runs for the static pages (read at build time; the static export has no server). Owner: UI builder.
// Files: src/examples/<slug>.json (real recorded runs) or placeholder-<slug>.json (PLACEHOLDER, see make-placeholders.mjs).
// Server components only: it reads the file system during `next build` / `next dev`.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { RunSchema, type Run } from '@/contracts/run';
import { isPlaceholder } from './numbers';

const dir = path.join(process.cwd(), 'src/examples');

export type Example = { slug: string; run: Run };

let cache: Example[] | null = null;
export function examples(): Example[] {
  cache ??= readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => ({
      slug: f.replace(/^placeholder-/, '').replace(/\.json$/, ''),
      run: RunSchema.parse(JSON.parse(readFileSync(path.join(dir, f), 'utf8'))),
    }))
    // Real recorded runs lead every list, placeholders after; within each, pages that went live first, then by name.
    .sort((a, b) => Number(isPlaceholder(a.run)) - Number(isPlaceholder(b.run)) || Number(!!b.run.published) - Number(!!a.run.published));
  return cache;
}

export const example = (slug: string) => examples().find((e) => e.slug === slug) ?? null;
