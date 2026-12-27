#!/usr/bin/env node
// npx @filelayer/review: the CLI form. Only two commands use the network: `prove` reaches the app
// under test, and `storage` the user's storage service.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderRules, renderText } from './report.js';
import { renderJson, renderSarif, renderMarkdown } from './format.js';
import { scan, UsageError } from './scan/index.js';
import { categoryId, pathInRepository } from './sarif-root.js';
import { requireFolder } from './folder.js';
import { prove, loadConfig } from './prove/index.js';
import { serve } from './mcp/server.js';
import { analyzeUrls } from './url/analyze.js';
import { storage } from './storage/index.js';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ruleById } from './rules/registry.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const HELP = `${pkg.name} ${pkg.version}
Made by Filelayer (https://filelayer.dev). Free and open source, Apache-2.0.

Reviews how an app handles its users' files: who can read or write whose files,
buckets, signed and public URLs, link expiry and revocation, CORS, and content
types served inline. Any app, any stack. No telemetry: only prove
(your app) and storage (your storage service) use the network.

Usage:
  filelayer-review [scan] [dir]      read the code in dir (default: the current folder)
      --format text|json|sarif|markdown   (default text)
      --fail-on high|medium|low|none      exit 1 when a finding is at or above (default high)
      --strict                            exit 3 when part of the folder could not be analysed
      --only FR-B01,FR-U01                run only these rules
      --config <file>                     silencing file (default filelayer-review.json in dir)
      --sarif-root <folder>               with sarif: name files from the root of the repository that
                                          holds dir, looked for up to this folder; for code scanning
      --sarif-category <name>             with --sarif-root: the category code scanning keeps the
                                          report under (default filelayer-review, then dir)
  filelayer-review prove <config>    two real sessions against the running app
      same --format and --fail-on; --strict exits 3 when a check could not run.
      Sessions are read only from REVIEW_SESSION_* environment variables.
      The app must run on this machine, or be named by you outside the config:
      --allow-origin https://staging.example.com or REVIEW_PROVE_ORIGINS=...
  filelayer-review url -             read signed URLs from standard input, one per line (Ctrl-D to end)
      Offline. Signatures and session tokens are removed before parsing, and no URL is printed.
      Paste an expired URL if you can: it says the same things and grants nothing.
  filelayer-review storage --provider s3|r2|s3-compatible --bucket <name> [options]
      Read-only checks of your own bucket: policy, public access blocking, ACLs, anonymous
      listing and reads, CORS, lifecycle and versioning. GET, HEAD and OPTIONS only, to
      the endpoint, bucket and public URL you name here. Also, with your credentials:
      on AWS, if the bucket does not block public access by itself, to
      sts.<region>.amazonaws.com and <account>.s3-control.<region>.amazonaws.com;
      on R2, if you set the two REVIEW_CLOUDFLARE_ variables, to api.cloudflare.com.
      --region <r>  --endpoint <url> (r2, s3-compatible)  --public-url <url>  --probe-key <key>
      --cors-origin <your app's origin>
      Credentials only from REVIEW_AWS_ACCESS_KEY_ID, REVIEW_AWS_SECRET_ACCESS_KEY and
      REVIEW_AWS_SESSION_TOKEN; for R2 settings, REVIEW_CLOUDFLARE_ACCOUNT_ID and
      REVIEW_CLOUDFLARE_API_TOKEN. No other variable is read.
  filelayer-review skill print       write the file-review Agent Skill to standard output
  filelayer-review skill install     add it as .claude/skills/file-review/SKILL.md
  filelayer-review skill print user-files    the user-files skill: how to build file features
  filelayer-review skill install user-files  add it as .claude/skills/user-files/SKILL.md
      --dir <folder>                      install somewhere else; --force replaces an existing file
  filelayer-review mcp               run as an MCP server over stdio
  filelayer-review rules             list every rule
  filelayer-review explain <id>      what a rule detects, why it matters, how to fix it
  filelayer-review --version

Exit codes: 0 nothing at or above --fail-on; 1 a finding at or above it; 2 usage or
configuration error; 3 with --strict, part of the folder could not be analysed.
`;

export async function main(argv, io = { out: process.stdout, err: process.stderr }) {
  const [cmd, ...rest] = argv;
  if (cmd === undefined || cmd === 'scan' || (cmd.startsWith('-') && !['--help', '-h', '--version', '-v'].includes(cmd)) || (!['help', 'rules', 'explain', 'prove', 'skill', 'mcp', 'url', 'storage', '--help', '-h', '--version', '-v'].includes(cmd) && !cmd.startsWith('-'))) {
    return runScan(cmd === 'scan' ? rest : argv, io);
  }
  if (cmd === '--help' || cmd === '-h' || cmd === 'help') { io.out.write(HELP); return 0; }
  if (cmd === '--version' || cmd === '-v') { io.out.write(`${pkg.version}\n`); return 0; }
  if (cmd === 'rules') { io.out.write(renderRules()); return 0; }
  if (cmd === 'explain') {
    const r = ruleById(String(rest[0] ?? '').toUpperCase());
    if (!r) { io.err.write(`unknown rule: ${rest[0] ?? ''}\n`); return 2; }
    io.out.write(`${r.id} ${r.title}\nseverity: ${r.severity}; can claim: ${r.claims}; raised by: ${r.detector.join(', ')}\n\nWhy it matters: ${r.why}\nWhen it is not a problem: ${r.falsePositives}\nFix: ${r.fix}\n`);
    return 0;
  }
  if (cmd === 'prove') return runProve(rest, io);
  if (cmd === 'mcp') { await serve(); return 0; }
  if (cmd === 'url') return runUrl(rest, io);
  if (cmd === 'storage') return runStorage(rest, io);
  if (cmd === 'skill') return runSkill(rest, io);
  io.err.write(`unknown command: ${cmd}\n\n${HELP}`);
  return 2;
}

const RANK = { high: 0, medium: 1, low: 2 };
function parseCommon(args, opt) {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const val = () => { const v = args[++i]; if (v === undefined) throw new UsageError(`${a} needs a value`); return v; };
    if (a === '--format') opt.format = val();
    else if (a === '--fail-on') opt.failOn = val();
    else if (a === '--strict') opt.strict = true;
    else if (a === '--only' && 'only' in opt) opt.only = val().split(',').map((s) => s.trim().toUpperCase());
    else if (a === '--config' && 'config' in opt) opt.config = val();
    else if (a === '--allow-origin' && 'allowOrigins' in opt) opt.allowOrigins.push(val());
    else if (a.startsWith('-') && a !== '-') throw new UsageError(`unknown option ${a}`);
    else opt.positional.push(a);
  }
  if (!['text', 'json', 'sarif', 'markdown'].includes(opt.format)) throw new UsageError(`--format must be text, json, sarif or markdown`);
  if (!['high', 'medium', 'low', 'none'].includes(opt.failOn)) throw new UsageError(`--fail-on must be high, medium, low or none`);
  return opt;
}
const RENDER = () => ({ text: renderText, json: renderJson, sarif: renderSarif, markdown: renderMarkdown });
const failing = (report, failOn) => failOn !== 'none' && report.findings.some((f) => RANK[f.severity] <= RANK[failOn]);

async function runStorage(args, io) {
  const opt = { format: 'text', failOn: 'high', strict: false };
  const map = { '--provider': 'provider', '--bucket': 'bucket', '--region': 'region', '--endpoint': 'endpoint', '--public-url': 'publicUrl', '--probe-key': 'probeKey', '--cors-origin': 'corsOrigin', '--format': 'format', '--fail-on': 'failOn' };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--strict') { opt.strict = true; continue; }
    if (!map[a]) throw new UsageError(`unknown option ${a}`);
    const v = args[++i];
    if (v === undefined) throw new UsageError(`${a} needs a value`);
    opt[map[a]] = v;
  }
  if (!['text', 'json', 'sarif', 'markdown'].includes(opt.format)) throw new UsageError(`--format must be text, json, sarif or markdown`);
  if (!['high', 'medium', 'low', 'none'].includes(opt.failOn)) throw new UsageError(`--fail-on must be high, medium, low or none`);
  const { format, failOn, strict, ...target } = opt;
  let report;
  try { report = await storage({ ...target, ...(io.fetchImpl ? { fetch: io.fetchImpl } : {}) }, io.env ?? process.env); } catch (e) { if (e instanceof TypeError) throw new UsageError(e.message); throw e; }
  io.out.write(RENDER()[format](report));
  if (failing(report, failOn)) return 1;
  if (strict && report.notChecked.length) return 3;
  return 0;
}

async function runUrl(args, io) {
  const opt = parseCommon(args, { format: 'text', failOn: 'high', strict: false, positional: [] });
  if (opt.positional.length !== 1 || opt.positional[0] !== '-') throw new UsageError('url reads from standard input only, so a live URL stays out of your shell history: filelayer-review url -');
  let input = '';
  const stdin = io.stdin ?? process.stdin;
  for await (const chunk of stdin) input += chunk;
  const report = analyzeUrls(input.split(/\r?\n/));
  io.out.write(RENDER()[opt.format](report));
  if (failing(report, opt.failOn)) return 1;
  if (opt.strict && report.notChecked.length) return 3;
  return 0;
}

const SKILL_NAMES = ['file-review', 'user-files'];
const SKILL_ASK = { 'file-review': 'Ask your coding agent to "review file security" or "run the file-review skill".', 'user-files': 'Ask your coding agent to "add file uploads" or "use the user-files skill" when it builds file features.' };

function runSkill(args, io) {
  const [sub, ...more] = args;
  const name = SKILL_NAMES.includes(more[0]) ? more[0] : 'file-review';
  const rest = more[0] === name ? more.slice(1) : more;
  if (more[0] && !more[0].startsWith('-') && !SKILL_NAMES.includes(more[0])) throw new UsageError(`unknown skill ${more[0]}: ${SKILL_NAMES.join(' or ')}`);
  const skill = readFileSync(new URL(`../skills/${name}/SKILL.md`, import.meta.url), 'utf8');
  if (sub === 'print') { if (rest.length) throw new UsageError(`unknown option ${rest[0]}`); io.out.write(skill); return 0; }
  if (sub !== 'install') throw new UsageError('skill needs print or install');
  let dir = `.claude/skills/${name}`; let force = false;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--dir') { dir = rest[++i]; if (!dir) throw new UsageError('--dir needs a folder'); }
    else if (rest[i] === '--force') force = true;
    else throw new UsageError(`unknown option ${rest[i]}`);
  }
  const target = join(resolve(dir), 'SKILL.md');
  if (existsSync(target) && !force) throw new UsageError(`${target} already exists; use --force to replace it`);
  mkdirSync(resolve(dir), { recursive: true });
  writeFileSync(target, skill);
  io.out.write(`wrote ${target}\n${SKILL_ASK[name]}\n`);
  return 0;
}

async function runProve(args, io) {
  const opt = parseCommon(args, { format: 'text', failOn: 'high', strict: false, positional: [], allowOrigins: [] });
  if (opt.positional.length !== 1) throw new UsageError('prove needs one config file: filelayer-review prove review.prove.json');
  const report = await prove(loadConfig(opt.positional[0]), { allowOrigins: opt.allowOrigins });
  io.out.write(RENDER()[opt.format](report));
  if (failing(report, opt.failOn)) return 1;
  if (opt.strict && report.proofs.some((p) => p.result === 'not run')) return 3;
  return 0;
}

// A read that takes long, such as the home folder given by mistake, gave no sign of life until it ended.
// So after slowAfterMs scan calls back, and the CLI says on stderr which folder it is reading, once, and
// goes on: stopping would be a silent cut.
export const sayingSlow = (dir, io) => (seconds, files) => {
  const stop = (io.env ?? process.env).GITHUB_ACTIONS === 'true' ? 'A smaller folder makes it shorter.' : 'Ctrl-C stops it; a smaller folder makes it shorter.'; // no Ctrl-C in a GitHub job
  io.err.write(`Still reading ${resolve(dir)} after ${seconds} s, ${files} ${files === 1 ? 'file' : 'files'} so far: a large folder takes a while. ${stop}\n`);
};

async function runScan(args, io) {
  const opt = { format: 'text', failOn: 'high', strict: false, dir: '.' };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const val = () => { const v = args[++i]; if (v === undefined) throw new UsageError(`${a} needs a value`); return v; };
    if (a === '--format') opt.format = val();
    else if (a === '--fail-on') opt.failOn = val();
    else if (a === '--strict') opt.strict = true;
    else if (a === '--only') opt.only = val().split(',').map((s) => s.trim().toUpperCase());
    else if (a === '--config') opt.config = val();
    else if (a === '--sarif-root') opt.sarifRoot = val();
    else if (a === '--sarif-category') opt.sarifCategory = val();
    else if (a.startsWith('-')) throw new UsageError(`unknown option ${a}`);
    else opt.dir = a;
  }
  if (!['text', 'json', 'sarif', 'markdown'].includes(opt.format)) throw new UsageError(`--format must be text, json, sarif or markdown`);
  if (!['high', 'medium', 'low', 'none'].includes(opt.failOn)) throw new UsageError(`--fail-on must be high, medium, low or none`);
  for (const id of opt.only ?? []) if (!ruleById(id)) throw new UsageError(`--only: ${id} is not a rule`);
  if (opt.sarifRoot !== undefined && opt.format !== 'sarif') throw new UsageError('--sarif-root is only for --format sarif');
  if (opt.sarifCategory !== undefined && opt.sarifRoot === undefined) throw new UsageError('--sarif-category needs --sarif-root');
  let place;
  if (opt.sarifRoot !== undefined) { const prefix = pathInRepository(opt.dir, opt.sarifRoot); place = { prefix, id: categoryId(opt.sarifCategory, prefix) }; }
  requireFolder(opt.dir);
  const report = scan(opt.dir, { only: opt.only, config: opt.config, onSlow: sayingSlow(opt.dir, io), ...(io.slowAfterMs === undefined ? {} : { slowAfterMs: io.slowAfterMs }) });
  const render = { text: renderText, json: renderJson, sarif: renderSarif, markdown: renderMarkdown }[opt.format];
  io.out.write(render(report, place));
  if (opt.failOn !== 'none' && report.findings.some((f) => RANK[f.severity] <= RANK[opt.failOn])) return 1;
  if (opt.strict && report.notChecked.some((n) => /not analysed yet|over 1 MB/.test(n.reason + n.what))) return 3;
  return 0;
}

const invoked = (() => { try { return realpathSync(process.argv[1] ?? '') === fileURLToPath(import.meta.url); } catch { return false; } })();
if (invoked) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => {
    process.stderr.write(`${e instanceof UsageError ? '' : 'internal error: '}${e.message}\n`);
    process.exitCode = 2;
  });
}
