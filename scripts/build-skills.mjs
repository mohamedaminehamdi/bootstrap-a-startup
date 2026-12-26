// Compiles skills/<name>/SKILL.md into src/generated/skills.json (what the studio imports at build time), and writes the
// app name into .claude-plugin/plugin.json so a rename stays one line in src/config/app.ts.
// Runs before dev, build, lint and test. Owner: skills author (architect wrote this version).
// Format (contract in src/contracts/skills.ts): frontmatter `name` (= folder) and `description`; each prompt is a section
// from a line `## Prompt: <id>` to the next line starting with `## ` (or the end of the file).
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP } from '../src/config/app.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** @returns {{ name: string, description: string, prompts: Record<string, string> }} */
export function parseSkill(source, dir) {
  const m = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) throw new Error(`skills/${dir}/SKILL.md: missing frontmatter`);
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([a-zA-Z_-]+):\s*(.*)$/);
    if (kv) meta[kv[1]] = kv[2].replace(/^(['"])(.*)\1$/, '$2').trim();
  }
  if (meta.name !== dir) throw new Error(`skills/${dir}/SKILL.md: frontmatter name "${meta.name}" must equal the folder name`);
  if (!meta.description) throw new Error(`skills/${dir}/SKILL.md: missing description`);
  const prompts = {};
  const sections = m[2].split(/^(?=## )/m);
  for (const s of sections) {
    const head = s.match(/^## Prompt:\s*([a-z0-9-]+)\s*\r?\n/);
    if (!head) continue;
    if (prompts[head[1]]) throw new Error(`skills/${dir}/SKILL.md: prompt "${head[1]}" appears twice`);
    prompts[head[1]] = s.slice(head[0].length).trim() + '\n';
  }
  return { name: meta.name, description: meta.description, prompts };
}

async function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, text);
  await rename(tmp, file); // several builders may run this at once
}

async function main() {
  const out = { skills: {}, prompts: {} };
  const entries = await readdir(path.join(root, 'skills'), { withFileTypes: true }).catch(() => []);
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!e.isDirectory()) continue;
    const source = await readFile(path.join(root, 'skills', e.name, 'SKILL.md'), 'utf8').catch(() => null);
    if (source === null) continue;
    const skill = parseSkill(source, e.name);
    out.skills[skill.name] = { description: skill.description };
    for (const [id, text] of Object.entries(skill.prompts)) {
      if (out.prompts[id]) throw new Error(`prompt "${id}" is defined in both skills/${out.prompts[id].skill} and skills/${e.name}`);
      out.prompts[id] = { skill: skill.name, text };
    }
  }
  await mkdir(path.join(root, 'src', 'generated'), { recursive: true });
  await writeAtomic(path.join(root, 'src', 'generated', 'skills.json'), JSON.stringify(out, null, 2) + '\n');

  // The repo root is both the plugin and a one-plugin marketplace: `claude plugin marketplace add <owner>/<repo>`.
  const manifests = {
    'plugin.json': (m) => ({ ...m, name: APP.slug, description: APP.tagline, author: { name: APP.contributors }, license: APP.licence }),
    'marketplace.json': (m) => ({
      ...m,
      name: APP.slug,
      description: APP.tagline,
      owner: { name: APP.contributors },
      plugins: [{ name: APP.slug, source: './', description: APP.tagline }],
    }),
  };
  for (const [file, update] of Object.entries(manifests)) {
    const abs = path.join(root, '.claude-plugin', file);
    const current = JSON.parse(await readFile(abs, 'utf8').catch(() => (file === 'plugin.json' ? '{"version":"0.1.0"}' : '{}')));
    const updated = update(current);
    if (JSON.stringify(updated) === JSON.stringify(current)) continue;
    await mkdir(path.dirname(abs), { recursive: true });
    await writeAtomic(abs, JSON.stringify(updated, null, 2) + '\n');
  }
  console.log(`skills: ${Object.keys(out.skills).length} skills, ${Object.keys(out.prompts).length} prompts`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main();
