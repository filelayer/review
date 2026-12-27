// Writes skills/file-review/SKILL.md from tools/templates/SKILL.template.md and the rule registry.
// With --check it writes nothing and fails if the committed file differs by one byte, so the
// skill can never describe a rule differently from the CLI and the MCP server.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { RULES } from '../src/rules/registry.js';
import { withFilelayer } from '../src/rules/with-filelayer.js';
import { withFilelayerLine, withManagedLine, comingSoonLine } from '../src/report.js';
import { withManaged } from '../src/rules/with-managed.js';
import { comingSoon } from '../src/rules/coming-soon.js';

const root = new URL('..', import.meta.url).pathname;
const out = join(root, 'skills/file-review/SKILL.md');
export function renderSkill() {
  const tpl = readFileSync(join(root, 'tools/templates/SKILL.template.md'), 'utf8');
  const rows = RULES.filter((r) => r.detector.includes('skill'))
    .map((r) => `- **${r.id}** (${r.severity}): ${r.title}. Not a problem when: ${r.falsePositives} Fix: ${r.fix}`);
  const offers = RULES.filter((r) => withFilelayer(r.id))
    .map((r) => `- **${r.id}**: ${withFilelayerLine(withFilelayer(r.id))}`);
  const soon = RULES.filter((r) => comingSoon(r.id))
    .map((r) => `- **${r.id}**: ${comingSoonLine(comingSoon(r.id))}`);
  const managed = RULES.filter((r) => withManaged(r.id))
    .map((r) => `- **${r.id}**: ${withManagedLine(withManaged(r.id))}`);
  return tpl.replace('{{RULES_SKILL}}', rows.join('\n')).replace('{{WITH_FILELAYER}}', offers.join('\n'))
    .replace('{{COMING_SOON}}', soon.length ? soon.join('\n') : '- None yet.')
    .replace('{{WITH_MANAGED}}', managed.length ? managed.join('\n') : '- None yet.');
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const text = renderSkill();
  if (process.argv.includes('--check')) {
    const have = existsSync(out) ? readFileSync(out, 'utf8') : null;
    if (have !== text) { console.error(`check:skill FAILED: ${have === null ? 'skills/file-review/SKILL.md is missing' : 'skills/file-review/SKILL.md differs from the template and the registry'}\nRun: node tools/gen-skill.mjs`); process.exit(1); }
    console.log(`check:skill ok: SKILL.md matches the template and ${RULES.filter((r) => r.detector.includes('skill')).length} skill rules`);
  } else { mkdirSync(join(root, 'skills/file-review'), { recursive: true }); writeFileSync(out, text); console.log('wrote skills/file-review/SKILL.md'); }
}
