// tools/check-published-readme.mjs runs every command the README prints, from the package on npm.
// It needs the network, so it is run by hand; these tests keep its reading of the README honest
// offline: every command of this README has a step, and a new one would not slip through.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readmeCommands, readmeMcpNames, CHECKED } from '../tools/lib/readme-commands.mjs';

const README = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

test('every command the README prints is one the published-README check runs, and each step has its command', () => {
  const kinds = readmeCommands(README).map((c) => c.kind);
  assert.deepEqual(kinds.filter((k) => !CHECKED.includes(k)), []);
  assert.deepEqual(CHECKED.filter((k) => !kinds.includes(k)), []);
});

test('a command added to the README is read as a new kind, which the check then fails on', () => {
  const more = `${README}\n    npx @filelayer/review watch .\n`;
  assert.ok(readmeCommands(more).some((c) => c.kind === 'watch' && !CHECKED.includes(c.kind)));
});

test('the commands are read as written: variables, continuation lines and the MCP configuration', () => {
  const c = readmeCommands(README);
  const prove = c.find((x) => x.kind === 'prove');
  assert.deepEqual(Object.keys(prove.env).sort(), ['REVIEW_SESSION_A', 'REVIEW_SESSION_B']);
  assert.deepEqual(prove.args, ['prove', 'review.prove.json']);
  const mcp = c.find((x) => x.kind === 'mcp-config');
  assert.equal(mcp.command, 'npx');
  assert.deepEqual(mcp.args, ['-y', '@filelayer/review', 'mcp']);
  assert.deepEqual(readmeMcpNames(README), { tools: ['scan', 'prove', 'list_rules', 'explain_rule'], prompts: ['file-review', 'user-files'] });
});

test('the check is not a step of verify: its answer needs the network and changes with a publish', () => {
  const verify = readFileSync(new URL('../tools/verify.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(verify, /check-published-readme/);
});
