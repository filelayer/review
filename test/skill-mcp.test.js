import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { main } from '../src/cli.js';
import { handle, TOOLS } from '../src/mcp/server.js';
import { RULES } from '../src/rules/registry.js';
import { startApp, ENV, config } from './app.js';

const SKILL = readFileSync(new URL('../skills/file-review/SKILL.md', import.meta.url), 'utf8');
const io = () => { const o = { out: '', err: '' }; return [o, { out: { write: (s) => { o.out += s; } }, err: { write: (s) => { o.err += s; } } }]; };

test('the skill names every rule it can raise, says who makes it, and recommends no product', () => {
  for (const r of RULES.filter((x) => x.detector.includes('skill'))) assert.ok(SKILL.includes(`**${r.id}**`), r.id);
  assert.match(SKILL, /^---\nname: file-review\n/);
  assert.match(SKILL, /made by Filelayer \(https:\/\/filelayer\.dev\)/);
  assert.match(SKILL, /Never recommend a product or service/);
  assert.match(SKILL, /Never ask for, write or print\s+session cookies or tokens/);
});

test('skill install writes the same file, refuses to overwrite without --force', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'review-skill-'));
  try {
    let [o, s] = io();
    assert.equal(await main(['skill', 'install', '--dir', dir], s), 0);
    assert.equal(readFileSync(join(dir, 'SKILL.md'), 'utf8'), SKILL);
    writeFileSync(join(dir, 'SKILL.md'), 'mine');
    await assert.rejects(main(['skill', 'install', '--dir', dir], s), /already exists/);
    assert.equal(readFileSync(join(dir, 'SKILL.md'), 'utf8'), 'mine');
    [o, s] = io();
    assert.equal(await main(['skill', 'install', '--dir', dir, '--force'], s), 0);
    assert.equal(readFileSync(join(dir, 'SKILL.md'), 'utf8'), SKILL);
    [o, s] = io();
    assert.equal(await main(['skill', 'print'], s), 0);
    assert.equal(o.out, SKILL);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('MCP: tools, prompt and errors over the handler', async () => {
  const init = await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  assert.equal(init.result.serverInfo.name, '@filelayer/review');
  assert.match(init.result.instructions, /No telemetry\. Only prove uses the network/);
  assert.deepEqual((await handle({ id: 2, method: 'tools/list' })).result.tools.map((t) => t.name), ['scan', 'prove', 'list_rules', 'explain_rule']);
  const prompt = await handle({ id: 3, method: 'prompts/get', params: { name: 'file-review' } });
  assert.equal(prompt.result.messages[0].content.text, SKILL);
  const scanRes = await handle({ id: 4, method: 'tools/call', params: { name: 'scan', arguments: { dir: new URL('./fixtures/FR-B03', import.meta.url).pathname } } });
  assert.ok(JSON.parse(scanRes.result.content[0].text).findings.some((f) => f.rule === 'FR-B03'));
  const bad = await handle({ id: 5, method: 'tools/call', params: { name: 'explain_rule', arguments: { id: 'FR-X99' } } });
  assert.equal(bad.result.isError, true);
  assert.equal((await handle({ id: 6, method: 'nope' })).error.code, -32601);
  assert.equal(await handle({ method: 'notifications/initialized' }), null);
  for (const t of TOOLS) assert.ok(t.inputSchema && t.description.length > 40, t.name);
});

test('MCP prove: finds a planted hole, with sessions from the environment only', async () => {
  const app = await startApp({ readNoOwner: true });
  const dir = mkdtempSync(join(tmpdir(), 'review-mcp-'));
  try {
    writeFileSync(join(dir, 'review.prove.json'), JSON.stringify(config(app.base)));
    const res = await handle({ id: 7, method: 'tools/call', params: { name: 'prove', arguments: { config: 'review.prove.json' } } }, { cwd: dir, env: ENV });
    const report = JSON.parse(res.result.content[0].text);
    assert.deepEqual([...new Set(report.findings.map((f) => f.rule))], ['FR-P01']);
    const noEnv = await handle({ id: 8, method: 'tools/call', params: { name: 'prove', arguments: { config: 'review.prove.json' } } }, { cwd: dir, env: {} });
    assert.equal(noEnv.result.isError, true);
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('MCP over real stdio: one JSON line in, one JSON line out', async () => {
  const p = spawn(process.execPath, [new URL('../src/cli.js', import.meta.url).pathname, 'mcp'], { stdio: ['pipe', 'pipe', 'inherit'] });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stdin.write('{"jsonrpc":"2.0","id":1,"method":"ping"}\nnot json\n{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_rules","arguments":{}}}\n');
  p.stdin.end();
  await new Promise((r) => p.on('close', r));
  const lines = out.trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lines[0], { jsonrpc: '2.0', id: 1, result: {} });
  assert.equal(lines.find((l) => l.error)?.error.code, -32700);
  assert.equal(JSON.parse(lines.find((l) => l.id === 2).result.content[0].text).length, RULES.length);
});

test('scan given a file stops with the folder to give, in the CLI and over MCP, instead of a clean "0 files"', async () => {
  const folder = new URL('./fixtures/FR-B03', import.meta.url).pathname.replace(/\/$/, '');
  const file = join(folder, 'js-acl.bad.ts');
  for (const args of [['scan', file], [file], ['scan', file, '--format', 'sarif'], ['scan', file, '--fail-on', 'none']]) {
    const [o, s] = io();
    await assert.rejects(main(args, s), new RegExp(`is a file, and scan reads a folder: give the folder that holds it, ${folder}`), args.join(' '));
    assert.equal(o.out, '', args.join(' '));
  }
  const cli = spawnSync(process.execPath, [new URL('../src/cli.js', import.meta.url).pathname, 'scan', file], { encoding: 'utf8', timeout: 20_000 });
  assert.equal(cli.status, 2); assert.equal(cli.stdout, ''); assert.match(cli.stderr, /^[^\n]*is a file, and scan reads a folder/);
  const [o, s] = io();
  assert.equal(await main(['scan', folder, '--only', 'FR-B03', '--fail-on', 'none'], s), 0, o.err);
  const res = await handle({ id: 9, method: 'tools/call', params: { name: 'scan', arguments: { dir: file } } });
  assert.equal(res.result.isError, true);
  assert.match(res.result.content[0].text, /is a file, and scan reads a folder/);
});
