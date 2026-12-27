// Writes skills/<name>/SKILL.md from every tools/templates/<name>.SKILL.template.md and the rule
// registry. With --check it writes nothing and fails if a committed file differs by one byte, so the
// skill can never describe a rule differently from the CLI and the MCP server, or if a folder in
// skills/ has no template (06 on PR 2, O4: the list of skills here was hand-written, and check:skill
// said "2 skills match" with a third present).
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { RULES } from '../src/rules/registry.js';
import { withFilelayer, FILELAYER_ABOUT, FILELAYER_INSTALL } from '../src/rules/with-filelayer.js';
import { withFilelayerLine, withManagedLine, comingSoonLine } from '../src/report.js';
import { withManaged } from '../src/rules/with-managed.js';
import { comingSoon } from '../src/rules/coming-soon.js';
import { skillNames } from '../src/skills.js';

const root = new URL('..', import.meta.url).pathname;
const template = (name) => readFileSync(join(root, `tools/templates/${name}.SKILL.template.md`), 'utf8');
export function renderSkill(tpl = template('file-review')) {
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
// The neutral user-files skill (D196 item 4): its one Filelayer block is written from the cited
// FILELAYER_ABOUT and the cited withFilelayer sentences, so it says nothing the checks have not seen.
export function renderUserFilesSkill(tpl = template('user-files')) {
  const steps = RULES.filter((r) => withFilelayer(r.id))
    .map((r) => `- ${r.title}: ${withFilelayerLine(withFilelayer(r.id))}`);
  return tpl.replace('{{FILELAYER_ABOUT}}', `${FILELAYER_ABOUT.text} Install: ${FILELAYER_INSTALL}. Docs: ${FILELAYER_ABOUT.docsUrl}`)
    .replace('{{WITH_FILELAYER_STEPS}}', steps.join('\n'));
}

// A template with no renderer here is written as it is: it then has nothing generated in it.
const RENDER = { 'file-review': renderSkill, 'user-files': renderUserFilesSkill };
/** The name of every template, found in tools/templates/, sorted. */
export const templateNames = () => readdirSync(join(root, 'tools/templates')).map((f) => /^(.+)\.SKILL\.template\.md$/.exec(f)?.[1]).filter(Boolean).sort();
/** Every generated skill: its path and its text. */
export const SKILLS = () => templateNames().map((name) => [`skills/${name}/SKILL.md`, (RENDER[name] ?? ((t) => t))(template(name))]);

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes('--check')) {
    const orphans = skillNames().filter((n) => !templateNames().includes(n));
    if (orphans.length) { console.error(`check:skill FAILED: ${orphans.map((n) => `skills/${n}`).join(', ')} has no tools/templates/<name>.SKILL.template.md, so nothing checks it`); process.exit(1); }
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
