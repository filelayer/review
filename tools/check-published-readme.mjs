// Check (by hand, needs the network): the first minute of a stranger, from the registry. It installs
// @filelayer/review from npm into an empty folder, reads the README of the package it got, and runs
// every command that README prints, as printed, with npx: scan on a planted finding (each --format,
// and the exit code of each --fail-on on two folders), prove against a small local app with two sessions,
// url - with an expired signed URL, both skill installs and the MCP configuration (tools and
// prompts as the README names them). storage needs a real bucket and credentials: it is reported
// UNVERIFIED, never as a pass. Any README command this file has no step for fails the check.
//
// Exists because every other gate here packs this checkout (AGENTS.md: verify against the published
// artifact). Not part of npm run verify: it needs the network, and its answer changes with a publish.
//
//   node tools/check-published-readme.mjs              # @filelayer/review@latest
//   node tools/check-published-readme.mjs 0.3.3        # a given version
//   node tools/check-published-readme.mjs --json       # one JSON line per step, for the record
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, copyFileSync, rmSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readmeCommands, readmeMcpNames, readmeMentions, CHECKED } from './lib/readme-commands.mjs';
import { startApp, config as proveConfig, ENV as PROVE_ENV } from '../test/app.js';

const argv = process.argv.slice(2);
const json = argv.includes('--json');
const version = argv.find((a) => !a.startsWith('--')) ?? 'latest';
const steps = [];
const step = (name, result, detail = '', ms) => { steps.push({ name, result, detail, ms }); };

const tmp = mkdtempSync(join(tmpdir(), 'review-published-'));
const env = { ...process.env, npm_config_update_notifier: 'false', NO_COLOR: '1' };
const run = (cmd, args, opts = {}) => {
  const t0 = performance.now();
  const r = spawnSync(cmd, args, { cwd: tmp, encoding: 'utf8', timeout: 120000, env, ...opts });
  return { ...r, ms: Math.round(performance.now() - t0) };
};
// The README's npx, resolved to the installed package: no download, so the timing is the tool's.
const npx = (args, opts = {}) => run('npx', ['--no-install', '@filelayer/review', ...args], opts);

let exit = 0;
try {
  writeFileSync(join(tmp, 'package.json'), '{"name":"stranger","version":"1.0.0","private":true}');
  const inst = run('npm', ['install', '--prefer-online', '--ignore-scripts', '--no-audit', '--no-fund', `@filelayer/review@${version}`]);
  if (inst.status !== 0) throw new Error(`npm install @filelayer/review@${version} failed: ${inst.stderr.slice(0, 400)}`);
  const pkgDir = join(tmp, 'node_modules', '@filelayer', 'review');
  const got = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')).version;
  step('install', 'PASS', `@filelayer/review@${got} from npm in ${inst.ms} ms`, inst.ms);
  const others = readdirSync(join(tmp, 'node_modules')).filter((d) => !d.startsWith('.') && d !== '@filelayer');
  const scoped = readdirSync(join(tmp, 'node_modules', '@filelayer')).filter((d) => d !== 'review');
  step('installs nothing else', others.length || scoped.length ? 'FAIL' : 'PASS', [...others, ...scoped].join(', ') || 'node_modules holds only @filelayer/review');
  const node = run(process.execPath, ['--version']).stdout.trim();
  step('node', 'INFO', node);

  const readme = readFileSync(join(pkgDir, 'README.md'), 'utf8');
  const commands = readmeCommands(readme);
  const known = new Set(CHECKED);
  for (const c of commands) if (!known.has(c.kind)) step(`README line ${c.line}`, 'FAIL', `a command this check has no step for: ${c.args.join(' ')}`);
  const mentions = readmeMentions(readme);
  step('README commands read', mentions === commands.length ? 'PASS' : 'FAIL', `${commands.length} read of ${mentions} the README gives${mentions > commands.length ? ': a command in a form this check does not read' : ''}`);
  for (const k of known) if (!commands.some((c) => c.kind === k)) step(`README ${k}`, 'FAIL', 'this check expects the README to print it, and it does not');

  // scan, on two planted findings: a share token from Math.random() is FR-L03 (high), and an object
  // written public-read is FR-B03 (medium), so each --fail-on level has an answer to check.
  writeFileSync(join(tmp, 'share.ts'), "export const link = { token: Math.random().toString(36).slice(2) };\n");
  writeFileSync(join(tmp, 'upload.ts'), "import { PutObjectCommand } from '@aws-sdk/client-s3';\nawait s3.send(new PutObjectCommand({ Bucket: 'uploads', Key: key, ACL: 'public-read' }));\n");
  const first = npx(['.']);
  step('scan . (the first finding)', first.status === 1 && /FR-L03/.test(first.stdout) && /FR-B03/.test(first.stdout) ? 'PASS' : 'FAIL', `exit ${first.status}, ${['FR-L03', 'FR-B03'].filter((id) => first.stdout.includes(id)).join(' and ') || 'neither FR-L03 nor FR-B03'} shown, ${first.ms} ms from npx to exit`, first.ms);
  const formats = /--format ([\w|]+)/.exec(readme)?.[1].split('|') ?? [];
  for (const f of formats) {
    const r = npx(['.', '--format', f, '--fail-on', 'none']);
    let ok = r.status === 0 && /FR-L03/.test(r.stdout) && /FR-B03/.test(r.stdout);
    if (ok && (f === 'json' || f === 'sarif')) { try { JSON.parse(r.stdout); } catch { ok = false; } }
    step(`scan --format ${f}`, ok ? 'PASS' : 'FAIL', `exit ${r.status}`, r.ms);
  }
  // Each level on two folders: both findings (high and medium), and the medium one alone, so a
  // --fail-on that were ignored (exit 1 on any finding) fails on medium-only with high (06 on PR 14).
  mkdirSync(join(tmp, 'medium-only'));
  copyFileSync(join(tmp, 'upload.ts'), join(tmp, 'medium-only', 'upload.ts'));
  const levels = /--fail-on ([\w|]+)/.exec(readme)?.[1].split('|') ?? [];
  const rank = { high: 3, medium: 2, low: 1, none: 4 };
  for (const l of levels) {
    for (const [dir, worst] of [['.', 3], ['medium-only', 2]]) {
      const r = npx([dir, '--fail-on', l]);
      const want = l !== 'none' && worst >= rank[l] ? 1 : 0;
      step(`scan ${dir === '.' ? '' : 'medium-only '}--fail-on ${l}`, r.status === want ? 'PASS' : 'FAIL', `exit ${r.status}, expected ${want}`, r.ms);
    }
  }

  // url -: an expired URL signed with a long-term key, as the README asks for ("paste an expired URL").
  const url = npx(['url', '-', '--fail-on', 'none'], { input: 'https://uploads.s3.amazonaws.com/a/b.pdf?AWSAccessKeyId=AKIAABCDEFGHIJKLMNOP&Expires=1700000000&Signature=abc\n' });
  const urlOk = url.status === 0 && /What each URL says/.test(url.stdout) && !/Signature=abc|AKIAABCDEFGHIJKLMNOP|a\/b\.pdf/.test(url.stdout);
  step('url -', urlOk ? 'PASS' : 'FAIL', `exit ${url.status}; prints "What each URL says"; no signature, key id or path printed`, url.ms);

  // skill install, both, into this folder.
  for (const [name, file] of [['file-review', '.claude/skills/file-review/SKILL.md'], ['user-files', '.claude/skills/user-files/SKILL.md']]) {
    const r = npx(name === 'file-review' ? ['skill', 'install'] : ['skill', 'install', 'user-files']);
    const printed = npx(['skill', 'print', ...(name === 'file-review' ? [] : ['user-files'])]).stdout;
    const ok = r.status === 0 && existsSync(join(tmp, file)) && readFileSync(join(tmp, file), 'utf8') === printed;
    step(`skill install ${name === 'file-review' ? '' : name}`.trim(), ok ? 'PASS' : 'FAIL', `exit ${r.status}; ${file} ${existsSync(join(tmp, file)) ? 'written, equal to skill print' : 'missing'}`, r.ms);
  }

  // prove, against the small app of this repository's tests with one hole open (read without owner):
  // the README's command, with its two variables and the config name it prints.
  const prove = commands.find((c) => c.kind === 'prove');
  const app = await startApp({ readNoOwner: true });
  try {
    const cfgName = prove?.args[1] ?? 'review.prove.json';
    writeFileSync(join(tmp, cfgName), JSON.stringify(proveConfig(app.base)));
    const sessions = Object.keys(prove?.env ?? {}).length === 2 ? Object.fromEntries(Object.keys(prove.env).map((k) => [k, PROVE_ENV[k]])) : PROVE_ENV;
    const r = await spawnAsync('npx', ['--no-install', '@filelayer/review', 'prove', cfgName], { ...env, ...sessions });
    const ok = r.status === 1 && /FR-P01/.test(r.stdout) && !/sid=alice|sid=bob|alice private notes/.test(r.stdout + r.stderr);
    step('prove review.prove.json', ok ? 'PASS' : 'FAIL', `exit ${r.status}; ${/FR-P01/.test(r.stdout) ? 'B read A\'s file: FR-P01' : 'no FR-P01'}; no session or file content printed`, r.ms);
  } finally { await app.close?.(); }

  // MCP, with the command and args of the README's configuration.
  const cfg = commands.find((c) => c.kind === 'mcp-config');
  const names = readmeMcpNames(readme);
  if (!cfg || !names) step('mcp', 'FAIL', 'the README has no MCP configuration or no list of its tools and prompts');
  else {
    const t0 = performance.now();
    const msgs = [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'check', version: '0' } } },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      { jsonrpc: '2.0', id: 3, method: 'prompts/list' },
    ];
    const r = run(cfg.command, cfg.args.map((a) => (a === '-y' ? '--no-install' : a)), { input: msgs.map((m) => JSON.stringify(m)).join('\n') + '\n' });
    const answers = r.stdout.trim().split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } });
    const tools = answers.find((a) => a?.id === 2)?.result?.tools?.map((t) => t.name) ?? [];
    const prompts = answers.find((a) => a?.id === 3)?.result?.prompts?.map((p) => p.name) ?? [];
    const missing = [...names.tools.filter((n) => !tools.includes(n)), ...names.prompts.filter((n) => !prompts.includes(n))];
    const extra = [...tools.filter((n) => !names.tools.includes(n)), ...prompts.filter((n) => !names.prompts.includes(n))];
    step('mcp (README configuration)', !missing.length && !extra.length && answers.find((a) => a?.id === 1)?.result ? 'PASS' : 'FAIL', `tools ${tools.join(', ')}; prompts ${prompts.join(', ')}${missing.length ? `; missing ${missing.join(', ')}` : ''}${extra.length ? `; not in the README ${extra.join(', ')}` : ''}`, Math.round(performance.now() - t0));
  }

  step('storage --provider s3 ...', 'UNVERIFIED', 'needs a real bucket and credentials; not run');
} catch (e) {
  step('check', 'FAIL', e.message);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

function spawnAsync(cmd, args, childEnv) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const p = spawn(cmd, args, { cwd: tmp, env: childEnv });
    let stdout = ''; let stderr = '';
    p.stdout.on('data', (d) => { stdout += d; }); p.stderr.on('data', (d) => { stderr += d; });
    const timer = setTimeout(() => p.kill(), 120000);
    p.on('close', (status) => { clearTimeout(timer); resolve({ status, stdout, stderr, ms: Math.round(performance.now() - t0) }); });
  });
}

for (const s of steps) {
  if (s.result === 'FAIL') exit = 1;
  process.stdout.write(json ? `${JSON.stringify(s)}\n` : `${s.result.padEnd(10)} ${s.name}${s.detail ? `: ${s.detail}` : ''}\n`);
}
const count = (r) => steps.filter((s) => s.result === r).length;
if (!json) process.stdout.write(`\n${count('PASS')} passed, ${count('FAIL')} failed, ${count('UNVERIFIED')} UNVERIFIED (not a pass)\n`);
process.exit(exit);
