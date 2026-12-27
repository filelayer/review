// One source of truth for the skills (06 on PR 2, O4): skills/*, the templates gen-skill.mjs renders,
// the CLI's skill command, the MCP prompts and the table of descriptions all name the same skills.
// They were four hand-written lists; a third skill would have shipped and been served by none.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, existsSync } from 'node:fs';
import { Writable } from 'node:stream';
import { skillNames, readSkill, SKILL_INFO } from '../src/skills.js';
import { SKILLS, templateNames } from '../tools/gen-skill.mjs';
import { main } from '../src/cli.js';
import { handle } from '../src/mcp/server.js';

const onDisk = readdirSync(new URL('../skills/', import.meta.url)).filter((d) => existsSync(new URL(`../skills/${d}/SKILL.md`, import.meta.url))).sort();
const sink = () => { let s = ''; return { stream: new Writable({ write(c, _e, cb) { s += c; cb(); } }), get text() { return s; } }; };

test('skills/*, the templates, the generated list and the table of descriptions name the same skills', () => {
  assert.ok(onDisk.length >= 2);
  assert.deepEqual(skillNames(), onDisk);
  assert.deepEqual(templateNames(), onDisk, 'every skill has tools/templates/<name>.SKILL.template.md, and every template a skill');
  assert.deepEqual(SKILLS().map(([rel]) => rel), onDisk.map((n) => `skills/${n}/SKILL.md`));
  assert.deepEqual(Object.keys(SKILL_INFO).sort(), onDisk, 'every skill has its title, description and ask in SKILL_INFO');
  for (const [name, i] of Object.entries(SKILL_INFO)) for (const k of ['title', 'description', 'ask']) assert.ok(typeof i[k] === 'string' && i[k].length > 5, `${name}.${k}`);
});

test('the CLI prints every skill, and the MCP server lists and serves every skill', async () => {
  const list = await handle({ jsonrpc: '2.0', id: 1, method: 'prompts/list' });
  assert.deepEqual(list.result.prompts.map((p) => p.name), onDisk);
  for (const name of onDisk) {
    const out = sink();
    assert.equal(await main(['skill', 'print', name], { out: out.stream, err: sink().stream }), 0, name);
    assert.equal(out.text, readSkill(name));
    const get = await handle({ jsonrpc: '2.0', id: 2, method: 'prompts/get', params: { name } });
    assert.equal(get.result.messages[0].content.text, readSkill(name));
    assert.equal(get.result.description, SKILL_INFO[name].title);
  }
  const help = sink(); await main(['help'], { out: help.stream, err: sink().stream });
  for (const name of onDisk.filter((n) => n !== 'file-review')) assert.match(help.text, new RegExp(`skill print ${name}\\b`), `help names ${name}`);
});

test('a name that is not a folder of skills/ is refused, and nothing outside it is read', () => {
  for (const name of ['nope', '../package.json', '__proto__', '.', '']) assert.throws(() => readSkill(name), /unknown skill/, name);
});
