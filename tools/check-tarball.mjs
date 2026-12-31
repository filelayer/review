// Gate: what a stranger installs works, with nothing from this checkout. It packs the package,
// installs the tarball into an empty folder (no network needed: there are no dependencies), and
// runs the installed bin: --version, rules, scan on a planted file, skill print, url -, and one MCP
// round trip. Exists because a working tree can pass every test while the tarball misses a file
// the code reads (the skill, the rule pages, package.json itself).
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';

const root = new URL('..', import.meta.url).pathname;
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const tmp = mkdtempSync(join(tmpdir(), 'review-tarball-'));
const problems = [];
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', timeout: 60000, ...opts });
try {
  const packed = run('npm', ['pack', '--silent', '--pack-destination', tmp], { cwd: root });
  const tgz = join(tmp, packed.stdout.trim().split('\n').pop());
  if (packed.status !== 0 || !existsSync(tgz)) throw new Error(`npm pack failed: ${packed.stderr}`);
  const app = join(tmp, 'app');
  run('mkdir', ['-p', app]);
  writeFileSync(join(app, 'package.json'), '{"name":"stranger","version":"1.0.0","private":true}');
  const inst = run('npm', ['install', '--offline', '--no-audit', '--no-fund', tgz], { cwd: app });
  if (inst.status !== 0) throw new Error(`npm install of the tarball failed: ${inst.stderr}`);
  const bin = join(app, 'node_modules', '.bin', 'filelayer-review');
  const ver = run(bin, ['--version'], { cwd: app });
  if (ver.stdout.trim() !== pkg.version) problems.push(`--version printed "${ver.stdout.trim()}", expected ${pkg.version}`);
  const rules = run(bin, ['rules'], { cwd: app });
  if (!/FR-B01/.test(rules.stdout)) problems.push('rules did not list FR-B01');
  writeFileSync(join(app, 'up.ts'), "await s3.send(new PutObjectCommand({ Bucket: 'u', Key: k, ACL: 'public-read' }));\n");
  const scan = run(bin, ['up.ts'.replace('up.ts', '.'), '--format', 'json', '--fail-on', 'none'], { cwd: app });
  try { if (!JSON.parse(scan.stdout).findings.some((f) => f.rule === 'FR-B03')) problems.push('scan of the installed package did not raise FR-B03'); } catch { problems.push(`scan did not print JSON: ${scan.stderr.slice(0, 200)}`); }
  const skill = run(bin, ['skill', 'print'], { cwd: app });
  if (!/^---\nname: file-review/.test(skill.stdout)) problems.push('skill print did not print the skill');
  const url = run(bin, ['url', '-', '--fail-on', 'none'], { cwd: app, input: 'https://b.s3.amazonaws.com/k?AWSAccessKeyId=ASIAABCDEFGHIJKLMNOP&Expires=1797500000&Signature=SIG\n' });
  if (!/FR-U06/.test(url.stdout)) problems.push('url - did not raise FR-U06');
  const mcp = run(bin, ['mcp'], { cwd: app, input: '{"jsonrpc":"2.0","id":1,"method":"prompts/get","params":{"name":"file-review"}}\n' });
  try { if (!/name: file-review/.test(JSON.parse(mcp.stdout.trim()).result.messages[0].content.text)) problems.push('MCP prompt is not the skill'); } catch { problems.push(`MCP did not answer: ${mcp.stderr.slice(0, 200)}`); }
  const skills = readdirSync(join(root, 'skills')).filter((d) => existsSync(join(root, 'skills', d, 'SKILL.md'))).map((d) => `skills/${d}/SKILL.md`);
  const uf = run(bin, ['skill', 'print', 'user-files'], { cwd: app });
  if (!/^---\nname: user-files/.test(uf.stdout)) problems.push('skill print user-files did not print that skill');
  for (const f of ['LICENSE', 'README.md', 'LIMITATIONS.md', 'CHANGELOG.md', 'docs/DESIGN.md', ...skills, 'schema/report.schema.json', 'rules/FR-B01.md']) if (!existsSync(join(app, 'node_modules', '@filelayer', 'review', f))) problems.push(`tarball lacks ${f}`);
  // A relative link in a shipped page must lead to a shipped file.
  const shipped = join(app, 'node_modules', '@filelayer', 'review');
  for (const f of ['README.md', 'LIMITATIONS.md', 'CHANGELOG.md', 'docs/DESIGN.md']) for (const m of readFileSync(join(shipped, f), 'utf8').matchAll(/\]\((?!https?:|#)([^)#\s]+)/g)) if (!existsSync(join(shipped, dirname(f), m[1]))) problems.push(`${f} links to ${m[1]}, which is not in the tarball`);
  for (const f of ['test', 'tools', 'evals', 'demo', 'action.yml', '.git']) if (existsSync(join(app, 'node_modules', '@filelayer', 'review', f))) problems.push(`tarball ships ${f}`);
} catch (e) { problems.push(e.message); } finally { rmSync(tmp, { recursive: true, force: true }); }
if (problems.length) { console.error(`check:tarball FAILED\n${problems.join('\n')}`); process.exit(1); }
console.log('check:tarball ok: packed, installed in an empty folder, and the installed bin ran rules, scan, skill print, url and MCP');
