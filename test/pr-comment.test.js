import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { codeSpan, inChangedFiles, commentBody, plan, annotations, MARKER, BOT, MAX_FINDINGS, MAX_BODY } from '../src/pr-comment.js';
import { symlinkSync, mkdirSync } from 'node:fs';
import { scan } from '../src/scan/index.js';
import { renderJson, renderSarif, renderMarkdown } from '../src/format.js';

const root = new URL('..', import.meta.url).pathname;
const f = (over = {}) => ({ rule: 'FR-A04', status: 'suspected', severity: 'high', file: 'app/api/files/route.ts', line: 14, evidence: "headers.get('x-workspace-id')", ...over });
const bot = (id, body) => ({ id, body, user: { login: BOT, type: 'Bot' } });

// What a code span shows, read the way CommonMark reads one: the fence, then one space stripped on
// each side when both are there and the content is not all spaces.
function spanContent(s) {
  const fence = /^`+/.exec(s)[0];
  assert.ok(s.endsWith(fence) && s.length >= fence.length * 2, s);
  let c = s.slice(fence.length, s.length - fence.length);
  assert.ok(!c.includes(fence) || new RegExp(`(^|[^\`])${fence}([^\`]|$)`).test(c) === false, `fence ${fence} closes early in ${s}`);
  if (c.startsWith(' ') && c.endsWith(' ') && c.trim() !== '') c = c.slice(1, -1);
  return c;
}

test('codeSpan: any text from the pull request stays literal inside one code span on one line', () => {
  for (const t of ['plain', 'a`b', '``x``', '`start', 'end`', ' both ', '@octocat', '<img src=x onerror=alert(1)>', '[x](https://evil.example)', 'line1\nline2\r\nline3', '``` fenced ```']) {
    const s = codeSpan(t);
    assert.ok(!/\n/.test(s), s);
    assert.equal(spanContent(s), t.replace(/[\r\n]+/g, ' '), `${JSON.stringify(t)} -> ${s}`);
  }
  assert.ok(codeSpan('x'.repeat(1000)).length < 320);
  assert.equal(spanContent(codeSpan('')), ' ');
});

test('inChangedFiles: a finding counts only when its file, under the scanned folder, is changed', () => {
  const list = [f(), f({ file: 'lib/other.ts' }), f({ file: undefined })];
  assert.deepEqual(inChangedFiles(list, ['app/api/files/route.ts', ''], '.').map((x) => x.file), ['app/api/files/route.ts']);
  assert.deepEqual(inChangedFiles(list, ['demo/app/api/files/route.ts\n'], 'demo').map((x) => x.file), ['app/api/files/route.ts']);
  assert.deepEqual(inChangedFiles(list, ['demo/app/api/files/route.ts'], './demo/').map((x) => x.file), ['app/api/files/route.ts']);
  assert.deepEqual(inChangedFiles(list, ['app/api/files/route.ts'], 'demo'), []);
});

test('commentBody: starts with the marker; text from the pull request appears only inside code spans', () => {
  const hostile = f({ file: 'a/@octocat <b>x</b>.ts', evidence: '`@everyone` [click](https://evil.example) <script>' });
  const body = commentBody([hostile], { head: 'abcdef1234567890', scanned: '.' });
  assert.ok(body.startsWith(`${MARKER}\n`));
  assert.match(body, / at abcdef1: 1 finding /);
  // Remove every code span; what is left must hold nothing from the pull request.
  const outside = body.replace(/(`+)(?:(?!\1)[\s\S])*?\1/g, '');
  for (const bad of ['@octocat', '@everyone', '<b>', '<script>', 'evil.example']) assert.ok(!outside.includes(bad), `${bad} outside a code span:\n${body}`);
  assert.ok(body.includes('https://github.com/filelayer/review/blob/main/rules/FR-A04.md'));
  for (const [, url] of outside.matchAll(/\]\((https?:[^)]+)\)/g)) assert.match(url, /^https:\/\/github\.com\/filelayer\/review\/blob\/main\/rules\/FR-[A-Z]\d\d\.md$/);
  assert.ok(!commentBody([f()], { head: 'not a sha; @x' }).includes('@x'));
});

test('commentBody: high before medium, confirmed before suspected, capped at MAX_FINDINGS and under 65536 characters', () => {
  const body = commentBody([f({ rule: 'FR-U03', severity: 'medium', status: 'confirmed' }), f({ status: 'suspected' }), f({ rule: 'FR-B04', status: 'confirmed' })], {});
  const ids = [...body.matchAll(/^- \[(FR-[A-Z]\d\d)\]/gm)].map((m) => m[1]);
  assert.deepEqual(ids, ['FR-B04', 'FR-A04', 'FR-U03']);
  const many = Array.from({ length: MAX_FINDINGS + 5 }, (_, i) => f({ line: i + 1, evidence: 'x'.repeat(5000) }));
  const b = commentBody(many, {});
  assert.equal([...b.matchAll(/^- \[/gm)].length, MAX_FINDINGS);
  assert.match(b, /And 5 more: the job summary lists every finding\./);
  assert.ok(b.length < MAX_BODY);
  assert.match(commentBody([], { head: 'abcdef1' }), /no findings in the files this pull request changes/);
});

test('plan: only the bot\'s own comment with the marker is ours, never a person\'s copy of it', () => {
  const body = commentBody([f()], {});
  const person = { id: 1, body: `${MARKER}\nI pasted the marker`, user: { login: 'someone', type: 'User' } };
  const spoof = { id: 2, body: `${MARKER}\nlogin spoof`, user: { login: BOT, type: 'User' } };
  assert.deepEqual(plan([person, spoof], body, true), { action: 'create', remove: [] });
  assert.deepEqual(plan([person], body, false), { action: 'none', remove: [] });
  assert.deepEqual(plan([person, bot(5, `${MARKER}\nold`)], body, true), { action: 'update', id: 5, remove: [] });
  assert.deepEqual(plan([bot(5, body)], body, true), { action: 'none', id: 5, remove: [] });
  // A comment of ours that once had findings is edited to say there are none, not deleted.
  assert.deepEqual(plan([bot(5, body)], commentBody([], {}), false), { action: 'update', id: 5, remove: [] });
  assert.deepEqual(plan([bot(9, 'x'), bot(3, 'y'), bot(7, 'z')].map((c) => ({ ...c, body: `${MARKER}\n${c.body}` })), body, true), { action: 'update', id: 3, remove: [7, 9] });
});

// D210: two runs on the same pull request at the same time, as action.yml does it: list, create
// if none, list again and delete what plan calls extra. Every interleaving of the two runs' steps
// must end with one comment.
test('two runs at the same time end with one comment, in every order of their steps', () => {
  const steps = ['list', 'write', 'relist'];
  const orders = [];
  const walk = (a, b, seq) => { if (a === 3 && b === 3) return orders.push(seq); if (a < 3) walk(a + 1, b, [...seq, 'A']); if (b < 3) walk(a, b + 1, [...seq, 'B']); };
  walk(0, 0, []);
  assert.equal(orders.length, 20);
  for (const order of orders) {
    let store = []; let next = 100;
    const state = { A: { i: 0 }, B: { i: 0 } };
    const body = { A: commentBody([f()], { head: 'aaaaaaa' }), B: commentBody([f()], { head: 'bbbbbbb' }) };
    for (const who of order) {
      const s = state[who]; const step = steps[s.i++];
      if (step === 'list') s.plan = plan(store, body[who], true);
      if (step === 'write') {
        if (s.plan.action === 'create') store.push(bot(next++, body[who]));
        if (s.plan.action === 'update') store = store.map((c) => (c.id === s.plan.id ? { ...c, body: body[who] } : c));
        if (s.plan.action === 'update' && !store.some((c) => c.id === s.plan.id)) throw new Error('updated a deleted comment');
      }
      if (step === 'relist') { const p = plan(store, body[who], true); store = store.filter((c) => !p.remove.includes(c.id)); }
    }
    assert.equal(store.length, 1, `order ${order.join('')}: ${store.length} comments`);
  }
});

test('src/action/pr-comment.js: reads the files, writes the body, prints the plan', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pr-comment-'));
  try {
    writeFileSync(join(dir, 'r.json'), JSON.stringify({ findings: [f(), f({ file: 'lib/x.ts' })] }));
    writeFileSync(join(dir, 'c.txt'), 'demo/app/api/files/route.ts\n');
    writeFileSync(join(dir, 'm.json'), `${JSON.stringify(bot(4, `${MARKER}\nold`))}\n${JSON.stringify({ id: 2, body: 'hi', user: { login: 'a', type: 'User' } })}\n`);
    const r = spawnSync(process.execPath, [join(root, 'src/action/pr-comment.js'), join(dir, 'r.json'), join(dir, 'c.txt'), join(dir, 'm.json'), 'abcdef1', 'demo', join(dir, 'body.md'), join(dir, 'ann.txt')], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), { action: 'update', id: 4, remove: [], findings: 1 });
    assert.ok(readFileSync(join(dir, 'body.md'), 'utf8').includes('`demo/app/api/files/route.ts:14`'));
    assert.match(readFileSync(join(dir, 'ann.txt'), 'utf8'), /^::error file=demo\/app\/api\/files\/route\.ts,line=14,title=FR-A04 [^\n]*\n$/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// Seen in PR 29's action-e2e (run 53282506970): with exactly one comment, gh api --paginate --jq '.[]'
// prints one line, which JSON.parse reads as one object rather than a list. The script stopped with
// "comments.json is not a list of comments", so the cleanup after writing was skipped and the next
// push could not plan, so the comment was never edited. Every count of comments is read as a list.
test('src/action/pr-comment.js: one comment, zero comments, or a JSON array are all a list of comments', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pr-comment-'));
  const run = (comments) => {
    writeFileSync(join(dir, 'm.json'), comments);
    const r = spawnSync(process.execPath, [join(root, 'src/action/pr-comment.js'), join(dir, 'r.json'), join(dir, 'c.txt'), join(dir, 'm.json'), 'abcdef1', 'demo', join(dir, 'body.md'), join(dir, 'ann.txt')], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  try {
    writeFileSync(join(dir, 'r.json'), JSON.stringify({ findings: [f()] }));
    writeFileSync(join(dir, 'c.txt'), 'demo/app/api/files/route.ts\n');
    const one = `${JSON.stringify(bot(4, `${MARKER}\nold`))}\n`;
    assert.deepEqual(run(one), { action: 'update', id: 4, remove: [], findings: 1 });
    assert.deepEqual(run(one.trim()), { action: 'update', id: 4, remove: [], findings: 1 });
    assert.deepEqual(run(`${JSON.stringify({ id: 2, body: 'hi', user: { login: 'a', type: 'User' } })}\n`), { action: 'create', remove: [], findings: 1 });
    assert.deepEqual(run(''), { action: 'create', remove: [], findings: 1 });
    assert.deepEqual(run(JSON.stringify([bot(4, `${MARKER}\nold`), bot(7, `${MARKER}\nnew`)])), { action: 'update', id: 4, remove: [7], findings: 1 });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// 06 on D226: a file name or a line of evidence from the pull request must not end the annotation
// and start another workflow command in the log.
test('annotations: a hostile file name or evidence cannot start another workflow command', () => {
  const hostile = f({ file: 'a\n::add-mask::x,b:c%0A.ts', evidence: 'x\r\n::stop-commands::tok\n::error file=z::pwned %' });
  const out = annotations([hostile, f({ rule: 'FR-U03', severity: 'medium' }), f({ rule: 'FR-T02', severity: 'low', line: undefined })], '.');
  assert.equal(out.length, 3);
  for (const l of out) assert.ok(!/[\r\n]/.test(l), l);
  assert.match(out[0], /^::error file=a%0A%3A%3Aadd-mask%3A%3Ax%2Cb%3Ac%250A\.ts,line=14,title=FR-A04 /);
  assert.ok(out[0].includes('x%0D%0A::stop-commands::tok%0A::error file=z::pwned %25'));
  assert.match(out[1], /^::warning /); assert.match(out[2], /^::notice file=app\/api\/files\/route\.ts,title=/);
  assert.equal(annotations(Array.from({ length: MAX_FINDINGS + 3 }, () => f()), '.').length, MAX_FINDINGS);
});

// 06 on D226: actions/checkout can leave a token in .git/config, and a pull request can add a link
// to it, or to any file outside the tree. scan does not follow links and does not read .git/.
test('scan reads nothing through a symlink and nothing under .git/: a token there reaches no output', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pr-link-'));
  const TOKEN = 'ghs_FAKEtoken0123456789abcdefFAKEtoken01';
  const route = `${readFileSync(join(root, 'demo/app/api/files/route.ts'), 'utf8')}\n// ${TOKEN}\n`;
  try {
    mkdirSync(join(dir, 'outside')); mkdirSync(join(dir, 'tree', '.git'), { recursive: true }); mkdirSync(join(dir, 'tree', 'app'));
    writeFileSync(join(dir, 'outside', 'route.ts'), route);
    writeFileSync(join(dir, 'tree', '.git', 'route.ts'), route);
    writeFileSync(join(dir, 'tree', '.git', 'config'), `[http]\n\textraheader = AUTHORIZATION: basic ${TOKEN}\n`);
    symlinkSync(join(dir, 'outside', 'route.ts'), join(dir, 'tree', 'app', 'route.ts'));
    symlinkSync(join(dir, 'tree', '.git', 'config'), join(dir, 'tree', 'app', 'config.ts'));
    symlinkSync(join(dir, 'outside'), join(dir, 'tree', 'linkdir'));
    const r = await scan(join(dir, 'tree'));
    assert.equal(r.findings.length, 0); assert.equal(r.target.files, 0);
    for (const out of [renderJson(r), renderSarif(r), renderMarkdown(r)]) assert.ok(!out.includes(TOKEN), out);
    // The control: the same file, copied in, is read and found.
    writeFileSync(join(dir, 'tree', 'app', 'copy.ts'), route);
    assert.ok((await scan(join(dir, 'tree'))).findings.some((x) => x.rule === 'FR-A04' && x.file === 'app/copy.ts'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// D226 and 06: the Action scans a pull request's code on pull_request, which is safe only because
// scan reads text and never runs or imports anything from the tree: not a package.json script, not
// a config file written in JavaScript, not a module a file imports.
test('scan runs and imports nothing from the tree it reads', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pr-exec-'));
  const mark = join(dir, 'ran');
  const touch = (why) => `require('node:fs').appendFileSync(${JSON.stringify(mark)}, ${JSON.stringify(`${why}\n`)});\n`;
  try {
    mkdirSync(join(dir, 'tree', 'app'), { recursive: true });
    writeFileSync(join(dir, 'tree', 'package.json'), JSON.stringify({ name: 'x', scripts: { preinstall: `node -e "${touch('script').replace(/"/g, '\\"')}"`, prepare: 'node side.cjs', test: 'node side.cjs' } }));
    for (const n of ['next.config.js', 'vite.config.cjs', 'eslint.config.cjs', 'side.cjs', 'app/side.cjs']) writeFileSync(join(dir, 'tree', n), touch(n));
    writeFileSync(join(dir, 'tree', 'app', 'route.cjs'), `require('./side.cjs');\n${touch('route')}`);
    writeFileSync(join(dir, 'tree', 'app', 'page.mjs'), `import './side.cjs';\nawait import('../next.config.js');\n`);
    const r = spawnSync(process.execPath, [join(root, 'src/cli.js'), 'scan', join(dir, 'tree'), '--format', 'json', '--fail-on', 'none'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(JSON.parse(r.stdout).target.files >= 6, 'the files were read');
    assert.throws(() => readFileSync(mark, 'utf8'), { code: 'ENOENT' }, 'scan ran code from the tree');
    // The control: the same files do leave the mark when something runs them.
    assert.equal(spawnSync(process.execPath, [join(dir, 'tree', 'app', 'route.cjs')]).status, 0);
    assert.match(readFileSync(mark, 'utf8'), /app\/side\.cjs\nroute\n/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
