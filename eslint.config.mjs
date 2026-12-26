// Lint rules later checks rely on. Owner: architect.
// - No innerHTML / outerHTML / insertAdjacentHTML / document.write / dangerouslySetInnerHTML anywhere (model output is untrusted).
// - Key code (src/llm.ts, src/providers, src/engine) never reaches the pages site, the template or the RPC client.
// The copy lint and the key-path checks are tests (tests/guards.test.ts) because they read strings, not syntax.
import next from 'eslint-config-next/core-web-vitals';
import ts from 'eslint-config-next/typescript';

const noHtml = 'Never write HTML from strings: render text with React (no innerHTML, spec §8).';

const config = [
  { ignores: ['node_modules/', '.next/', '.next-*/', 'out/', 'dist/', 'dist-*/', 'src/generated/', 'test-results/', 'playwright-report/'] },
  ...next,
  ...ts,
  {
    rules: {
      'react/no-danger': 'error',
      'no-restricted-syntax': [
        'error',
        { selector: 'MemberExpression[property.name=/^(innerHTML|outerHTML)$/]', message: noHtml },
        { selector: "CallExpression[callee.property.name='insertAdjacentHTML']", message: noHtml },
        { selector: "CallExpression[callee.property.name='createContextualFragment']", message: noHtml },
        { selector: "CallExpression[callee.object.name='document'][callee.property.name=/^write(ln)?$/]", message: noHtml },
        { selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']", message: noHtml },
        { selector: "Property[key.name='dangerouslySetInnerHTML']", message: noHtml },
        { selector: "JSXAttribute[name.name='srcDoc']", message: noHtml },
      ],
    },
  },
  {
    files: ['pages-site/**', 'templates/**', 'src/rpc/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/llm', '**/llm.ts', '**/providers/**', '**/engine/**', '@/llm', '@/providers/**', '@/engine/**'],
              message: 'Key-handling code stays out of the pages site, the template and the RPC client (TECH §6).',
            },
          ],
        },
      ],
    },
  },
];

export default config;
