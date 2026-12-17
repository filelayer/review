import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = new URL('../.github/workflows/', import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
const read = (f) => readFileSync(join(dir, f), 'utf8');

test('every action in every workflow (and action.yml) is pinned to a full commit sha', () => {
  for (const [name, text] of [...files.map((f) => [f, read(f)]), ['action.yml', readFileSync(new URL('../action.yml', import.meta.url), 'utf8')]]) {
    for (const m of text.matchAll(/uses:\s*([^\s#]+)/g)) assert.match(m[1], /@[0-9a-f]{40}$/, `${name}: ${m[1]}`);
  }
});

test('no workflow holds an npm token or writes outside publish; id-token only in the publish job', () => {
  for (const f of files) {
    const t = read(f);
    assert.ok(!/NPM_TOKEN|NODE_AUTH_TOKEN|secrets\./.test(t), `${f} uses a secret`);
    assert.ok(!/pull_request_target|workflow_run/.test(t), `${f} has a privileged trigger`);
    assert.match(t, /^permissions:\n\s+contents: read$/m, `${f}: top-level permissions are not read-only`);
    if (f !== 'publish.yml') assert.ok(!/id-token|npm publish/.test(t), `${f} can publish`);
    for (const m of t.matchAll(/run: \|?([\s\S]*?)(?=\n\s*- |\n\S|$)/g)) assert.ok(!/\$\{\{\s*(github\.(event|head_ref)|inputs)\./.test(m[1]), `${f}: an untrusted value is interpolated into run`);
  }
});

test('publish.yml: only on vX.Y.Z tags, refuses a tag that does not name the version, a -dev version or a commit off main, verifies before publishing', () => {
  const t = read('publish.yml');
  assert.match(t, /tags: \['v\*\.\*\.\*'\]/);
  assert.ok(!/branches:|workflow_dispatch/.test(t));
  const order = ['Tag names the package version', 'npm run verify', 'npm publish --provenance'].map((s) => t.indexOf(s));
  assert.ok(order.every((i) => i > 0) && order[0] < order[1] && order[1] < order[2], 'checks, then verify, then publish');
  assert.match(t, /\$TAG" != "v\$v"/); assert.match(t, /-dev/); assert.match(t, /merge-base --is-ancestor "\$GITHUB_SHA" origin\/main/);
});
