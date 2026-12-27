// The Agent Skills this package ships, found rather than listed: every skills/<name>/SKILL.md. The CLI
// (skill print and install), the MCP server (prompts) and tools/gen-skill.mjs all take the names from
// here, so a skill added to skills/ is served everywhere or fails a test (06 on PR 2, O4: three
// hand-written lists, and a third skill would have shipped in the tarball and been served by none).
// What people read about each skill is in one table, keyed by name; test/skills.test.js fails when a
// skill has no entry, or an entry has no skill.
import { readdirSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../skills/', import.meta.url));

/** The name of every skill in skills/, sorted. */
export const skillNames = () => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : [])
  .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, 'SKILL.md'))).map((d) => d.name).sort();

/** A skill's text; the name must be one of skillNames(), so nothing outside skills/ is read. */
export function readSkill(name) {
  if (!skillNames().includes(name)) throw new TypeError(`unknown skill ${name}`);
  return readFileSync(join(dir, name, 'SKILL.md'), 'utf8');
}

/** For each skill: its MCP prompt title and description, and what to ask an agent once it is installed. */
export const SKILL_INFO = {
  'file-review': {
    title: 'File review',
    description: 'Review how this app handles its users\' files and report who can read, change or delete files that are not theirs.',
    ask: 'Ask your coding agent to "review file security" or "run the file-review skill".',
  },
  'user-files': {
    title: 'User files',
    description: 'Design or build how this app stores, serves, shares and deletes its users\' files.',
    ask: 'Ask your coding agent to "add file uploads" or "use the user-files skill" when it builds file features.',
  },
};
