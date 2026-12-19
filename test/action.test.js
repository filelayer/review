import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync as rf } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const action = readFileSync(new URL('../action.yml', import.meta.url), 'utf8');
const root = new URL('..', import.meta.url).pathname;

test('action.yml: composite, runs its own copy of the CLI, inputs only through env, one third-party action', () => {
  assert.match(action, /using: composite/);
  assert.match(action, /node "\$GITHUB_ACTION_PATH\/src\/cli\.js" scan/);
  assert.ok(!/npx|npm (i|install)|curl|wget/.test(action), 'the action downloads nothing');
  // Inputs reach the shell only through env, never interpolated into run: (script injection).
  for (const block of action.split(/\n\s+- /).filter((b) => /run: \|/.test(b))) assert.ok(!/run: \|[\s\S]*\$\{\{\s*inputs\./.test(block), block);
  // The one third-party action is pinned to a full commit sha.
  assert.deepEqual([...action.matchAll(/uses: ([^\s]+)/g)].map((m) => m[1].split('@')[0]), ['github/codeql-action/upload-sarif']);
  for (const m of action.matchAll(/uses: [^@\s]+@(\S+)/g)) assert.match(m[1], /^[0-9a-f]{40}$/, `not pinned by sha: ${m[1]}`);
  assert.match(action, /upload-sarif:[\s\S]*default: 'true'/);
});

test('the steps that run the CLI receive only REVIEW_* variables: no token or secret (N114)', () => {
  const steps = action.split(/\n    - /).filter((b) => /src\/cli\.js/.test(b));
  assert.ok(steps.length >= 1);
  for (const st of steps) {
    const env = /\n\s+env:\n((?:\s{8}[^\n]+\n)+)/.exec(st + '\n');
    const names = env ? [...env[1].matchAll(/^\s+([A-Za-z0-9_]+):/gm)].map((m) => m[1]) : [];
    for (const n of names) assert.match(n, /^REVIEW_[A-Z0-9_]+$/, `env ${n} in a step that runs the CLI`);
    assert.ok(!/secrets\.|github\.token/.test(st), 'a secret or token reaches the CLI step');
  }
});

test('the step script works on a fixture: SARIF written, exit code passed through', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'review-action-'));
  try {
    const step = action.split('run: |')[1].split('\n    - ')[0].split('\n').map((l) => l.replace(/^ {8}/, '')).join('\n');
    const env = { ...process.env, GITHUB_ACTION_PATH: root, GITHUB_WORKSPACE: root, REVIEW_CATEGORY: '', RUNNER_TEMP: tmp, GITHUB_STEP_SUMMARY: join(tmp, 'summary.md'), GITHUB_OUTPUT: join(tmp, 'out'), REVIEW_PATH: join(root, 'test/fixtures/FR-B01'), REVIEW_FAIL_ON: 'high' };
    const r = spawnSync('bash', ['-c', step], { env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const out = rf(join(tmp, 'out'), 'utf8');
    assert.match(out, /code=1/);
    const sarif = JSON.parse(rf(/sarif=(.*)/.exec(out)[1], 'utf8'));
    assert.ok(sarif.runs[0].results.some((x) => x.ruleId === 'FR-B01'));
    assert.match(rf(join(tmp, 'summary.md'), 'utf8'), /File security review/);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test('the last step fails the job on findings (exit 1) and on a run that could not finish, and passes on 0 (N119)', () => {
  const last = action.split('\n    - ').pop();
  const script = last.split('run: |')[1].split('\n').map((l) => l.replace(/^ {8}/, '')).join('\n');
  const run = (code) => spawnSync('bash', ['-c', script], { env: { ...process.env, CODE: code }, encoding: 'utf8' }).status;
  assert.equal(run('0'), 0);
  assert.equal(run('1'), 1);
  assert.equal(run('2'), 2);
  assert.equal(run('3'), 3);
});
