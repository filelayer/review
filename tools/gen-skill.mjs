// Writes skills/file-review/SKILL.md from tools/templates/SKILL.template.md and the rule registry.
// With --check it writes nothing and fails if the committed file differs by one byte, so the
// skill can never describe a rule differently from the CLI and the MCP server.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { RULES } from '../src/rules/registry.js';
import { withFilelayer, FILELAYER_ABOUT, FILELAYER_INSTALL } from '../src/rules/with-filelayer.js';
import { withFilelayerLine } from '../src/report.js';

const root = new URL('..', import.meta.url).pathname;
export function renderSkill() {
  const tpl = readFileSync(join(root, 'tools/templates/SKILL.template.md'), 'utf8');
  const rows = RULES.filter((r) => r.detector.includes('skill'))
    .map((r) => `- **${r.id}** (${r.severity}): ${r.title}. Not a problem when: ${r.falsePositives} Fix: ${r.fix}`);
  const offers = RULES.filter((r) => withFilelayer(r.id))
    .map((r) => `- **${r.id}**: ${withFilelayerLine(withFilelayer(r.id))}`);
  return tpl.replace('{{RULES_SKILL}}', rows.join('\n')).replace('{{WITH_FILELAYER}}', offers.join('\n'));
}
// The neutral user-files skill (D196 item 4): its one Filelayer block is written from the cited
// FILELAYER_ABOUT and the cited withFilelayer sentences, so it says nothing the checks have not seen.
export function renderUserFilesSkill() {
  const tpl = readFileSync(join(root, 'tools/templates/user-files.SKILL.template.md'), 'utf8');
  const steps = RULES.filter((r) => withFilelayer(r.id))
    .map((r) => `- ${r.title}: ${withFilelayerLine(withFilelayer(r.id))}`);
  return tpl.replace('{{FILELAYER_ABOUT}}', `${FILELAYER_ABOUT.text} Install: ${FILELAYER_INSTALL}. Docs: ${FILELAYER_ABOUT.docsUrl}`)
    .replace('{{WITH_FILELAYER_STEPS}}', steps.join('\n'));
}

/** Every generated skill: its path and its text. */
export const SKILLS = () => [
  ['skills/file-review/SKILL.md', renderSkill()],
  ['skills/user-files/SKILL.md', renderUserFilesSkill()],
];

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes('--check')) {
    for (const [rel, text] of SKILLS()) {
      const at = join(root, rel);
      const have = existsSync(at) ? readFileSync(at, 'utf8') : null;
      if (have !== text) { console.error(`check:skill FAILED: ${have === null ? `${rel} is missing` : `${rel} differs from its template and the registry`}\nRun: node tools/gen-skill.mjs`); process.exit(1); }
    }
    console.log(`check:skill ok: ${SKILLS().length} skills match their templates; file-review has ${RULES.filter((r) => r.detector.includes('skill')).length} skill rules`);
  } else {
    for (const [rel, text] of SKILLS()) { mkdirSync(join(root, rel, '..'), { recursive: true }); writeFileSync(join(root, rel), text); console.log(`wrote ${rel}`); }
  }
}
