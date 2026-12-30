// tools/check-published-readme.mjs runs every command the README prints, from the package on npm.
// It needs the network, so it is run by hand; these tests keep its reading of the README honest
// offline: every command of this README has a step, and a new one would not slip through.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readmeCommands, readmeMcpNames, readmeMentions, CHECKED } from '../tools/lib/readme-commands.mjs';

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

test('every command the README gives is read: as many commands as mentions of the package', () => {
  assert.equal(readmeCommands(README).length, readmeMentions(README));
});

test('a command in a fenced block or in inline code is read, and one in plain prose is a mention without a command (06 on PR 14)', () => {
  const fenced = `${README}\n\`\`\`sh\nnpx @filelayer/review watch .\n\`\`\`\n`;
  assert.ok(readmeCommands(fenced).some((c) => c.kind === 'watch'));
  assert.equal(readmeCommands(fenced).length, readmeMentions(fenced));
  const inline = `${README}\nOr run \`npx @filelayer/review fix .\` inline.\n`;
  assert.ok(readmeCommands(inline).some((c) => c.kind === 'fix'));
  assert.equal(readmeCommands(inline).length, readmeMentions(inline));
  // Other launchers are mentions this check does not read: the README would fail it (06 on PR 14).
  for (const l of ['npx --yes', 'bunx', 'pnpm dlx', 'pnpx', 'yarn dlx', 'npm exec', 'npm exec --', 'npx --package', 'npx --package=', 'npx -p']) {
    const other = `${README}\n    ${l}${l.endsWith('=') ? '' : ' '}@filelayer/review zap .\n`;
    assert.equal(readmeMentions(other), readmeCommands(other).length + 1, l);
    const inProse = `${README}\nOr type ${l}${l.endsWith('=') ? '' : ' '}@filelayer/review zap in a terminal.\n`;
    assert.equal(readmeMentions(inProse), readmeCommands(inProse).length + 1, `${l} in prose`);
  }
  const prose = `${README}\nOr type npx @filelayer/review lint . in a terminal.\n`;
  assert.equal(readmeMentions(prose), readmeCommands(prose).length + 1);
  // A fenced block's lines are not also read as inline code, and the fence itself is no command.
  const tilde = `${README}\n~~~\nREVIEW_SESSION_A=x \\\n  npx @filelayer/review prove other.json\n~~~\n`;
  const p = readmeCommands(tilde).filter((c) => c.kind === 'prove');
  assert.equal(p.length, 2);
  assert.deepEqual(p[1].args, ['prove', 'other.json']);
  assert.deepEqual(Object.keys(p[1].env), ['REVIEW_SESSION_A']);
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
