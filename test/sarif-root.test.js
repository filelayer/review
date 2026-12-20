// The Action's report has to name files as code scanning reads them: from the root of the repository.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { main } from '../src/cli.js';

const action = readFileSync(new URL('../action.yml', import.meta.url), 'utf8');
const root = new URL('..', import.meta.url).pathname;
const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'review-root-')));
after(() => rmSync(tmp, { recursive: true, force: true }));
const BAD = "s3.send(new PutObjectCommand({ Bucket: b, Key: k, ACL: 'public-read' }));\n";
const put = (...p) => { const f = join(tmp, ...p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, BAD); };

// ws is the workspace: a repository with two apps. other/ is a second checkout inside it, and sub/ a
// submodule, whose .git is a file. out/ is outside it, and its name starts like the workspace's.
put('ws', 'apps', 'web', 'route.js'); put('ws', 'apps', 'api', 'route.js'); put('ws', '..odd', 'route.js');
put('ws', 'other', 'app', 'route.js'); put('ws', 'sub', 'app', 'route.js'); put('ws-out', 'route.js');
mkdirSync(join(tmp, 'ws', '.git')); mkdirSync(join(tmp, 'ws', 'other', '.git'));
writeFileSync(join(tmp, 'ws', 'sub', '.git'), 'gitdir: ../.git/modules/sub\n');
symlinkSync(join(tmp, 'ws', 'apps', 'web'), join(tmp, 'ws', 'link')); symlinkSync(join(tmp, 'ws-out'), join(tmp, 'ws', 'link-out'));

const script = action.split('run: |')[1].split('\n    - ')[0].split('\n').map((l) => l.replace(/^ {8}/, '')).join('\n');
let n = 0;
// Runs the Action's own first step, from the workspace, as GitHub does. It only ever reads folders this
// file made, and the timeout ends it if the check of the workspace is lost.
function act(path, { category = '', ws = join(tmp, 'ws'), runnerTemp, upload = 'false', summary } = {}) {
  const t = runnerTemp ?? join(tmp, `run${n++}`); mkdirSync(t, { recursive: true });
  const out = join(t, `out${n++}`); writeFileSync(out, '');
  const r = spawnSync('bash', ['-c', script], { cwd: ws, encoding: 'utf8', timeout: 20_000, env: { ...process.env, GITHUB_ACTION_PATH: root, GITHUB_WORKSPACE: ws, RUNNER_TEMP: t, GITHUB_STEP_SUMMARY: join(t, 'summary.md'), GITHUB_OUTPUT: out, REVIEW_PATH: path, REVIEW_FAIL_ON: 'none', REVIEW_CATEGORY: category, REVIEW_UPLOAD: upload, ...(summary === undefined ? {} : { REVIEW_SUMMARY: summary }) } });
  const file = /^sarif=(.*)$/m.exec(readFileSync(out, 'utf8'))?.[1];
  const run = file && JSON.parse(readFileSync(file, 'utf8')).runs[0];
  return { status: r.status, err: r.stderr, log: r.stdout, file, id: run?.automationDetails?.id, files: run?.results.map((x) => x.locations[0].physicalLocation.artifactLocation.uri) };
}

test('the Action names files from the root of the repository, however path is written', () => {
  for (const p of ['apps/web', './apps/web', 'apps/web/', './apps//web/.', 'apps/api/../web', join(tmp, 'ws', 'apps', 'web'), 'link']) {
    const r = act(p);
    assert.deepEqual(r.files, ['apps/web/route.js'], p);
    assert.equal(r.id, 'filelayer-review/apps/web/', p);
  }
  assert.deepEqual(act('..odd').files, ['..odd/route.js']);
});

test('the whole repository keeps its names and its category', () => {
  for (const p of ['.', './', '', join(tmp, 'ws')]) {
    const r = act(p);
    assert.equal(r.id, 'filelayer-review/', p);
    assert.ok(r.files.includes('apps/web/route.js') && r.files.includes('apps/api/route.js'), p);
    assert.ok(r.files.every((f) => existsSync(join(tmp, 'ws', f))), p);
  }
});

test('a path outside the workspace, missing, or a file stops the step with the reason and gives nothing to upload', () => {
  for (const [p, why] of [['..', /outside/], ['../ws-out', /outside/], [join(tmp, 'ws-out'), /outside/], ['link-out', /outside/], ['nope', /no such folder: nope/], ['apps/web/route.js', /not a folder/]]) {
    const r = act(p);
    assert.equal(r.status, 2, p); assert.match(r.err, why, p); assert.ok(!/internal error/.test(r.err), p);
    assert.match(r.log, /could not run/, p); assert.equal(r.file, undefined, p);
  }
  assert.match(action, /- if: \$\{\{ always\(\) && inputs\.upload-sarif == 'true' && steps\.scan\.outputs\.sarif != '' \}\}\n\s+uses: github\/codeql-action\/upload-sarif@/);
});

test('a repository checked out in a folder of the workspace is the root; a submodule and a checkout without git are not', () => {
  assert.deepEqual(act('other/app').files, ['app/route.js']);
  assert.deepEqual(act('other').files, ['app/route.js']);
  assert.deepEqual(act('sub/app').files, ['sub/app/route.js']);
  mkdirSync(join(tmp, '.git'), { recursive: true }); // above the workspace: never reached
  put('plain', 'app', 'route.js');
  assert.deepEqual(act('app', { ws: join(tmp, 'plain') }).files, ['app/route.js']);
});

test('two uses of the Action keep apart: another category and another report file; category sets the name', () => {
  const runnerTemp = join(tmp, 'shared');
  const a = act('apps/web', { runnerTemp }); const b = act('apps/api', { runnerTemp });
  assert.notEqual(a.id, b.id); assert.notEqual(a.file, b.file);
  assert.equal(readdirSync(runnerTemp).filter((f) => f.endsWith('.sarif')).length, 2);
  assert.equal(act('apps/web', { category: 'web' }).id, 'web/');
  assert.equal(act('apps/web', { category: ' team/web/ ' }).id, 'team/web/');
  assert.equal(act('.', { category: 'web' }).id, 'web/');
  // The report's own id wins over the upload's category, so the upload must not name one.
  assert.ok(!/^\s+category: filelayer-review/m.test(action));
});

test('scan by hand: SARIF without --sarif-root is as before, and the options refuse what they cannot do', async () => {
  const run = async (...a) => { let out = ''; const io = { out: { write: (s) => { out += s; } }, err: { write() {} } }; await main(a, io); return out; };
  const web = join(tmp, 'ws', 'apps', 'web');
  const plain = JSON.parse(await run('scan', web, '--format', 'sarif')).runs[0];
  assert.equal(plain.automationDetails, undefined);
  assert.equal(plain.results[0].locations[0].physicalLocation.artifactLocation.uri, 'route.js');
  await assert.rejects(run('scan', web, '--sarif-root', tmp), /only for --format sarif/);
  await assert.rejects(run('scan', web, '--format', 'sarif', '--sarif-category', 'x'), /needs --sarif-root/);
  await assert.rejects(run('scan', web, '--format', 'sarif', '--sarif-root', join(tmp, 'nope')), /no such folder/);
});

test('SARIF writes file names as URIs: brackets, spaces, percent signs and colons are encoded', async () => {
  const { uriPath } = await import('../src/format.js');
  assert.equal(uriPath('apps/web/app/[id]/route.js'), 'apps/web/app/%5Bid%5D/route.js');
  assert.equal(uriPath('my app/100%/a#b?.js'), 'my%20app/100%25/a%23b%3F.js');
  assert.equal(uriPath('c:/x.js'), 'c%3A/x.js');
  assert.equal(uriPath('@scope/a+b=$1,(x)!.js'), '@scope/a+b=$1,(x)!.js');
  assert.equal(uriPath('caf\u00e9.js'), 'caf%C3%A9.js');
  for (const p of ['app/[id]/route.js', 'my app/100%/a#b?.js', 'caf\u00e9/x.js']) assert.equal(decodeURIComponent(uriPath(p)), p);
  put('ws', 'apps', 'shop', 'app', '[id]', 'route.js');
  const r = act('apps/shop');
  assert.equal(r.status, 0, r.err);
  assert.deepEqual(r.files, ['apps/shop/app/%5Bid%5D/route.js']);
  assert.equal(r.id, 'filelayer-review/apps/shop/');
});

test('two uses in one job whose categories GitHub reads as one stop at the second, before the upload', () => {
  put('ws', 'apps-web', 'route.js'); put('ws', 'Apps', 'Web', 'route.js');
  const job = (name) => { const t = join(tmp, name); mkdirSync(t, { recursive: true }); return t; };
  let t = job('clash1');
  assert.equal(act('apps/web', { upload: 'true', runnerTemp: t }).status, 0);
  for (const p of ['apps-web', 'Apps/Web', 'apps/web']) {
    const r = act(p, { upload: 'true', runnerTemp: t });
    assert.equal(r.status, 2, p); assert.equal(r.file, undefined, p);
    assert.match(r.log, new RegExp(`path ${p} goes to category filelayer-review/${p}/, which GitHub reads as the same as filelayer-review/apps/web/, the category of path apps/web earlier`), p);
  }
  // Its own category, a separate job or no upload: each goes through.
  assert.equal(act('apps-web', { upload: 'true', runnerTemp: t, category: 'web-dash' }).status, 0);
  assert.equal(act('apps-web', { upload: 'false', runnerTemp: t }).status, 0);
  assert.equal(act('apps-web', { upload: 'true', runnerTemp: job('clash2') }).status, 0);
  assert.equal(act('apps/api', { upload: 'true', runnerTemp: t }).status, 0);
  assert.equal(act('.', { upload: 'true', runnerTemp: t }).status, 0);
  assert.equal(act('./', { upload: 'true', runnerTemp: t }).status, 2);
});

test('job-summary: false leaves the findings out of the job summary, and the report is the same', () => {
  const summaryOf = (t) => { const f = join(t, 'summary.md'); return existsSync(f) ? readFileSync(f, 'utf8') : ''; };
  const runs = {};
  for (const [name, summary] of [['unset', undefined], ['true', 'true'], ['false', 'false']]) {
    const t = join(tmp, `summary-${name}`); mkdirSync(t, { recursive: true });
    const r = act('apps/web', { runnerTemp: t, summary });
    assert.equal(r.status, 0, r.err);
    runs[name] = { ...r, summary: summaryOf(t), sarif: readFileSync(r.file, 'utf8') };
  }
  assert.match(runs.unset.summary, /## File security review[\s\S]*FR-B01/);
  assert.equal(runs.true.summary, runs.unset.summary);
  assert.equal(runs.false.summary, '');
  assert.equal(runs.false.sarif, runs.unset.sarif);
  assert.match(action, /job-summary:[\s\S]*default: 'true'/);
  // The last step says where the findings are, run as GitHub runs it.
  const last = action.split('run: |').pop().split('\n').map((l) => l.replace(/^ {8}/, '')).join('\n');
  for (const [summary, upload, where] of [['true', 'true', 'see the job summary'], ['false', 'true', 'see code scanning'], ['false', 'false', 'the SARIF report is the sarif output of this action']]) {
    const r = spawnSync('bash', ['-c', last], { encoding: 'utf8', timeout: 20_000, env: { ...process.env, CODE: '1', REVIEW_SUMMARY: summary, REVIEW_UPLOAD: upload } });
    assert.equal(r.status, 1); assert.equal(r.stdout, `File security review: findings at or above the fail-on level (${where}).\n`);
  }
});
