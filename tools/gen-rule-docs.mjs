// Writes rules/<id>.md from src/rules/registry.js. With --check it writes nothing and fails if a
// page is missing, differs by one byte, or exists for a rule that is not in the registry: the
// pages are generated so that they cannot drift from what the tool actually does.
import { readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { RULES, CATEGORIES } from '../src/rules/registry.js';

const root = new URL('..', import.meta.url).pathname;
const dir = join(root, 'rules');
const check = process.argv.includes('--check');
const page = (r) => `# ${r.id}: ${r.title}

- Category: ${CATEGORIES[r.category]}
- Severity: ${r.severity}
- Can claim: ${r.claims === 'confirmed' ? 'confirmed (a literal setting or an observed answer from the app)' : 'suspected (read from code; the finding says what it depends on)'}
- Raised by: ${r.detector.join(', ')}

## Why it matters

${r.why}

## When it is not a problem

${r.falsePositives}

## How to fix it

${r.fix}
`;
const want = new Map(RULES.map((r) => [`${r.id}.md`, page(r)]));
const problems = [];
if (!existsSync(dir)) mkdirSync(dir);
for (const [name, text] of want) {
  const p = join(dir, name);
  const have = existsSync(p) ? readFileSync(p, 'utf8') : null;
  if (have === text) continue;
  if (check) problems.push(have === null ? `missing rules/${name}` : `rules/${name} differs from the registry`);
  else writeFileSync(p, text);
}
for (const n of readdirSync(dir)) if (!want.has(n)) problems.push(`rules/${n} has no rule in the registry`);
if (problems.length) { console.error(`check:rule-docs FAILED\n${problems.join('\n')}\nRun: node tools/gen-rule-docs.mjs`); process.exit(1); }
console.log(check ? `check:rule-docs ok: ${want.size} pages match the registry` : `wrote ${want.size} rule pages`);
