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
  assert.deepEqual([...action.matchAll(/uses: ([^\s]+)/g)].map((m) => m[1]), ['github/codeql-action/upload-sarif@v3']);
  assert.match(action, /upload-sarif:[\s\S]*default: 'true'/);
});

test('the step script works on a fixture: SARIF written, exit code passed through', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'review-action-'));
  try {
    const step = action.split('run: |')[1].split('\n    - ')[0].split('\n').map((l) => l.replace(/^ {8}/, '')).join('\n');
    const env = { ...process.env, GITHUB_ACTION_PATH: root, RUNNER_TEMP: tmp, GITHUB_STEP_SUMMARY: join(tmp, 'summary.md'), GITHUB_OUTPUT: join(tmp, 'out'), REVIEW_PATH: join(root, 'test/fixtures/FR-B01'), REVIEW_FAIL_ON: 'high' };
    const r = spawnSync('bash', ['-c', step], { env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const out = rf(join(tmp, 'out'), 'utf8');
    assert.match(out, /code=1/);
    const sarif = JSON.parse(rf(join(tmp, 'filelayer-review.sarif'), 'utf8'));
    assert.ok(sarif.runs[0].results.some((x) => x.ruleId === 'FR-B01'));
    assert.match(rf(join(tmp, 'summary.md'), 'utf8'), /File security review/);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});
