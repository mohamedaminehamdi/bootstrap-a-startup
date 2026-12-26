// Hard-rule guards (spec §8, TECH §6). Owner: architect; every builder keeps them green.
//   1. Copy lint: no banned honesty words in any UI string.
//   2. Prompts live only in skills/.
//   3. Key paths: only src/llm.ts talks to api.anthropic.com or touches x-api-key; key code never reaches the pages site.
//   4. Key leak at run time: no request except to api.anthropic.com carries x-api-key or authorization.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { ESLint } from 'eslint';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { findBannedCopy } from '../src/contracts/copy';
import { createRpc } from '../src/rpc/client';
import { assertNoKeyLeak, recordFetch } from './helpers/key-leak';

const root = path.resolve(__dirname, '..');
const CODE = /\.(ts|tsx|mjs|js)$/;

function files(dir: string): string[] {
  const abs = path.join(root, dir);
  let entries: string[];
  try {
    entries = readdirSync(abs);
  } catch {
    return [];
  }
  return entries.flatMap((name) => {
    const rel = path.join(dir, name);
    if (statSync(path.join(root, rel)).isDirectory()) return files(rel);
    return CODE.test(name) && !/\.test\.|\.spec\./.test(name) ? [rel] : [];
  });
}

/** Every string literal, template piece and JSX text in a file, with its line. Import paths are skipped. */
function uiStrings(rel: string): { text: string; line: number }[] {
  const src = readFileSync(path.join(root, rel), 'utf8');
  const sf = ts.createSourceFile(rel, src, ts.ScriptTarget.Latest, true, rel.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const lines = src.split('\n');
  const out: { text: string; line: number }[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) return;
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateLiteralToken(n) || ts.isJsxText(n)) {
      const line = sf.getLineAndCharacterOfPosition(n.getStart()).line;
      if (!lines[line].includes('copy-lint-ok')) out.push({ text: n.text, line: line + 1 });
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

const UI_DIRS = ['src/app', 'src/components', 'src/config', 'templates', 'pages-site/src'];

describe('copy lint (spec §8, KB §3)', () => {
  it('no banned words in UI strings', () => {
    const hits = [...UI_DIRS.flatMap(files), 'src/contracts/template.ts'].flatMap((f) =>
      uiStrings(f).flatMap(({ text, line }) => findBannedCopy(text).map((h) => `${f}:${line} "${h.match}" - ${h.why}`)),
    );
    expect(hits).toEqual([]);
  });

  it('the lint catches what it should and spares plain words', () => {
    expect(findBannedCopy('Your idea is validated')).not.toEqual([]);
    expect(findBannedCopy('The only tool that does this')).not.toEqual([]);
    expect(findBannedCopy('80% will buy')).not.toEqual([]);
    expect(findBannedCopy('First impressions from 200 simulated people. It goes only to api.anthropic.com.')).toEqual([]);
  });
});

describe('lint rules fire (spec §8: no innerHTML; key code stays out of the pages site)', () => {
  it('bans HTML from strings and key imports in the pages site', async () => {
    const eslint = new ESLint({ cwd: root });
    const [html] = await eslint.lintText('export const A = (s: string) => <div dangerouslySetInnerHTML={{ __html: s }} />;\ndocument.body.innerHTML = "x";\n', { filePath: path.join(root, 'src/components/LintProbe.tsx') });
    expect(html.messages.filter((m) => m.ruleId === 'no-restricted-syntax' || m.ruleId === 'react/no-danger').length).toBeGreaterThanOrEqual(2);
    const [imp] = await eslint.lintText("import { x } from '../../src/llm';\nexport const y = x;\n", { filePath: path.join(root, 'pages-site/src/LintProbe.ts') });
    expect(imp.messages.some((m) => m.ruleId === 'no-restricted-imports')).toBe(true);
  }, 60_000);
});

describe('prompts live only in skills/', () => {
  it('no system prompt or prompt-like text in code', () => {
    const offenders = [...files('src'), ...files('templates'), ...files('pages-site')]
      .filter((f) => !f.startsWith('src/generated'))
      .flatMap((f) => {
        const src = readFileSync(path.join(root, f), 'utf8');
        const hits: string[] = [];
        if (/\bsystem\s*:\s*[`'"]/.test(src)) hits.push(`${f}: system prompt written inline; use renderPrompt()`);
        for (const { text, line } of uiStrings(f))
          if (/\byou are (a|an|the)\b|## Prompt|respond (only )?(with|in) json/i.test(text)) hits.push(`${f}:${line}: prompt text outside skills/`);
        return hits;
      });
    expect(offenders).toEqual([]);
  });
});

describe('key paths (TECH §6)', () => {
  const all = [...files('src'), ...files('templates'), ...files('pages-site'), ...files('scripts')].filter((f) => !f.startsWith('src/generated'));

  it('only src/llm.ts mentions api.anthropic.com, x-api-key or the direct-browser header', () => {
    const allowed = new Set(['src/llm.ts', 'scripts/dev-rpc.mjs']); // the shim only refuses requests carrying x-api-key
    const offenders = all.filter((f) => {
      if (allowed.has(f)) return false;
      const src = readFileSync(path.join(root, f), 'utf8');
      return /api\.anthropic\.com|x-api-key|anthropic-dangerous-direct-browser-access/i.test(src.replace(/\/\/.*$/gm, ''));
    });
    expect(offenders).toEqual([]);
  });

  it('the pages site, the template and the RPC client never import key code', () => {
    const offenders = [...files('pages-site'), ...files('templates'), ...files('src/rpc')].filter((f) =>
      /from\s+['"][^'"]*(\/llm(\.ts)?|\/providers\/|\/engine\/)[^'"]*['"]/.test(readFileSync(path.join(root, f), 'utf8')),
    );
    expect(offenders).toEqual([]);
  });
});

describe('key leak at run time', () => {
  it('backend requests carry only the publishable key', async () => {
    const { seen, fetchFn } = recordFetch();
    const rpc = createRpc({ baseUrl: 'http://localhost:4400', publishableKey: 'hpk_v1.local', fetch: fetchFn });
    await rpc('ping', {});
    expect(seen).toHaveLength(1);
    expect(seen[0].headers).toEqual({ 'content-type': 'application/json', apikey: 'hpk_v1.local' });
    assertNoKeyLeak(seen);
  });

  it('the check itself fails on a leak', () => {
    expect(() => assertNoKeyLeak([{ url: 'http://localhost:4400/rest/rpc/ping', headers: { 'x-api-key': 'sk-ant-x' } }])).toThrow();
  });

  // The full run on the anthropic path with a fake key, under assertNoKeyLeak, is in tests/llm.test.ts (engine builder).
  // The integrator repeats it in e2e with Playwright request logs.
});

describe('release', () => {
  it.runIf(process.env.RELEASE === '1')('no placeholder prompts remain in skills/', () => {
    const left = readdirSync(path.join(root, 'skills')).filter((d) => {
      try {
        return readFileSync(path.join(root, 'skills', d, 'SKILL.md'), 'utf8').includes('PLACEHOLDER');
      } catch {
        return false;
      }
    });
    expect(left).toEqual([]);
  });
});
