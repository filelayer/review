import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const gate = new URL('../tools/check-demo-version.mjs', import.meta.url).pathname;
const run = (version, start) => {
  const root = mkdtempSync(join(tmpdir(), 'demo-version-'));
  try {
    writeFileSync(join(root, 'package.json'), JSON.stringify({ version }));
    mkdirSync(join(root, 'demo'));
    writeFileSync(join(root, 'demo', 'package.json'), JSON.stringify({ scripts: { start } }));
    return spawnSync(process.execPath, [gate, root], { encoding: 'utf8' });
  } finally { rmSync(root, { recursive: true, force: true }); }
};

test('check:demo-version holds the demo to the checkout version, never a tag or another version', () => {
  assert.equal(run('1.2.3', 'npx --yes @filelayer/review@1.2.3 . --fail-on none').status, 0);
  for (const start of ['npx --yes @filelayer/review@latest .', 'npx --yes @filelayer/review@1.2.2 .', 'npx --yes @filelayer/review .', 'node scan.js']) {
    const r = run('1.2.3', start);
    assert.equal(r.status, 1, `${start}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /check:demo-version FAILED/);
  }
  // this checkout itself
  assert.equal(spawnSync(process.execPath, [gate], { encoding: 'utf8' }).status, 0);
});
