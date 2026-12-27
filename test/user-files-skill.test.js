// The neutral user-files skill (D196 item 4, 27 December 2026): a guide for building file features
// on any stack, which names Filelayer in one block only, as an option, with the cited sentences.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Writable } from 'node:stream';
import { WITH_FILELAYER, FILELAYER_ABOUT, FILELAYER_INSTALL } from '../src/rules/with-filelayer.js';
import { main } from '../src/cli.js';
import { handle } from '../src/mcp/server.js';

const SKILL = readFileSync(new URL('../skills/user-files/SKILL.md', import.meta.url), 'utf8');
const start = SKILL.indexOf('<!-- with-filelayer:start -->');
const end = SKILL.indexOf('<!-- with-filelayer:end -->');
const outside = SKILL.slice(0, start) + SKILL.slice(end + '<!-- with-filelayer:end -->'.length);
const block = SKILL.slice(start, end);

test('frontmatter: name user-files and a description that says when to use it', () => {
  const m = /^---\nname: user-files\ndescription: (.+)\n---\n/.exec(SKILL);
  assert.ok(m);
  assert.match(m[1], /Use when adding file uploads/);
  assert.ok(m[1].length <= 1024, 'Agent Skills cap a description at 1024 characters');
});

test('eight steps, in order, each about the app\'s own stack', () => {
  const steps = [...SKILL.matchAll(/^## Step (\d)\. /gm)].map((m) => Number(m[1]));
  assert.deepEqual(steps, [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.match(outside, /Do not add a dependency, a service or an account unless the user says yes/);
});

test('Filelayer is named only in the maker line and in one block at the end', () => {
  assert.ok(start > 0 && end > start && SKILL.indexOf('<!-- with-filelayer:start -->', start + 1) === -1);
  const lines = outside.split('\n').filter((l) => /filelayer/i.test(l.replace(/@filelayer\/review/g, '')));
  assert.deepEqual(lines, ['A guide from the makers of Filelayer (https://filelayer.dev), free and open source, Apache-2.0.']);
  assert.ok(start > SKILL.indexOf('## Step 8.'), 'the block comes after every step');
});

test('the block offers, never installs, and says only the cited sentences', () => {
  assert.match(block, /Offer it; do not do it\. Do not install anything, change dependencies or rewrite code toward\s+Filelayer unless the user says yes to that\./);
  assert.ok(block.includes(FILELAYER_ABOUT.text), 'what Filelayer is, from its README');
  assert.ok(block.includes(`Install: ${FILELAYER_INSTALL}.`));
  for (const [id, e] of Object.entries(WITH_FILELAYER)) assert.ok(block.includes(e.text), id);
  assert.equal([...block.matchAll(/^- (?!What it is|Offer it|Say only)/gm)].length, Object.keys(WITH_FILELAYER).length);
  assert.ok(FILELAYER_ABOUT.cite.length >= 5);
});

const sink = () => { let s = ''; return { stream: new Writable({ write(c, _e, cb) { s += c; cb(); } }), get text() { return s; } }; };

test('the CLI prints and installs it by name, and refuses an unknown name', async () => {
  const out = sink();
  assert.equal(await main(['skill', 'print', 'user-files'], { out: out.stream, err: sink().stream }), 0);
  assert.equal(out.text, SKILL);
  const dir = mkdtempSync(join(tmpdir(), 'review-uf-'));
  try {
    const o2 = sink();
    assert.equal(await main(['skill', 'install', 'user-files', '--dir', dir], { out: o2.stream, err: sink().stream }), 0);
    assert.equal(readFileSync(join(dir, 'SKILL.md'), 'utf8'), SKILL);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  await assert.rejects(main(['skill', 'print', '../file-review'], { out: sink().stream, err: sink().stream }), /unknown skill/);
  await assert.rejects(main(['skill', 'install', 'nope'], { out: sink().stream, err: sink().stream }), /unknown skill/);
});

test('MCP lists both prompts and serves user-files; an unknown or inherited name is refused', async () => {
  const list = await handle({ jsonrpc: '2.0', id: 1, method: 'prompts/list' });
  assert.deepEqual(list.result.prompts.map((p) => p.name), ['file-review', 'user-files']);
  const get = await handle({ jsonrpc: '2.0', id: 2, method: 'prompts/get', params: { name: 'user-files' } });
  assert.equal(get.result.messages[0].content.text, SKILL);
  for (const name of ['nope', '__proto__', '../file-review']) {
    const r = await handle({ jsonrpc: '2.0', id: 3, method: 'prompts/get', params: { name } });
    assert.equal(r.error.code, -32602, name);
  }
});

// 06 on PR 2, O1: the skill taught keys like files/<random id>, and FR-O02 flags exactly that. The
// skill now asks for the key FR-O02's fix asks for, and that key passes FR-O02.
test('the skill asks for the storage key FR-O02 asks for, and that key passes FR-O02', async () => {
  const { ruleById } = await import('../src/rules/registry.js');
  const { uploadKeys } = await import('../src/scan/ownership.js');
  const step2 = SKILL.slice(SKILL.indexOf('## Step 2.'), SKILL.indexOf('## Step 3.'));
  assert.match(step2, /A storage key starts with the workspace \(or tenant\) id and ends with such a random id/);
  assert.match(step2, /The owner stays in the file's row\./);
  assert.doesNotMatch(SKILL, /storage keys are random/i, 'a random key alone is what FR-O02 flags');
  assert.match(ruleById('FR-O02').fix, /^Start every key with the workspace \(or tenant\) id and end it with a random id the server chooses/);
  const key = (k) => uploadKeys(`await s3.send(new PutObjectCommand({ Bucket: b, Key: \`${k}\`, Body: x }));`).length;
  assert.equal(key('${workspaceId}/${randomUUID()}'), 0, 'the key the skill describes');
  assert.equal(key('files/${randomUUID()}'), 1, 'the key the skill used to describe');
});

// 06 on PR 2, suggestion: the upload URL is signed for the declared type too, not only the size.
test('Step 3 signs the size and the declared type into the upload URL', () => {
  const step3 = SKILL.slice(SKILL.indexOf('## Step 3.'), SKILL.indexOf('## Step 4.')).replace(/\s+/g, ' ');
  assert.match(step3, /Sign the size and the declared type into it \(a signed `Content-Length` and `Content-Type` on a presigned PUT, or a `content-length-range` condition and a `Content-Type` condition on a presigned POST\)/);
});
