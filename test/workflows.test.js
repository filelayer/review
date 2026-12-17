import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = new URL('../.github/workflows/', import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
const read = (f) => readFileSync(join(dir, f), 'utf8');
// Comments removed, so a rule that only appears in a comment does not count (N151 c).
const code = (t) => t.split('\n').filter((l) => !/^\s*#/.test(l)).map((l) => l.replace(/\s+#.*$/, '')).join('\n');
// The lines of the top-level permissions block (N151 a): an extra line after contents: read is caught.
const topPermissions = (t) => {
  const m = code(t).match(/^permissions:[^\n]*\n((?:[ \t]+[^\n]*\n?)*)/m);
  return m ? m[1].split('\n').map((l) => l.trim()).filter(Boolean) : null;
};
// Each step as text, from its "- " to the next step at the same indent or less.
const steps = (t) => {
  const lines = t.split('\n'); const out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(\s*)- /); if (!m) continue;
    let j = i + 1;
    while (j < lines.length && (lines[j].trim() === '' || lines[j].match(/^\s*/)[0].length > m[1].length)) j++;
    out.push(lines.slice(i, j).join('\n'));
  }
  return out;
};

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
    assert.deepEqual(topPermissions(t), ['contents: read'], `${f}: top-level permissions must be exactly contents: read`);
    const checkouts = steps(t).filter((s) => /uses:\s*actions\/checkout@/.test(s));
    assert.ok(checkouts.length > 0, `${f}: no checkout step found`);
    for (const s of checkouts) assert.match(code(s), /^\s+persist-credentials: false\s*$/m, `${f}: checkout keeps the token in .git/config`);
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
  const check = code(steps(t).find((s) => s.includes('Tag names the package version')) ?? '');
  assert.match(check, /\$TAG" != "v\$v"/); assert.match(check, /-dev/); assert.match(check, /merge-base --is-ancestor "\$GITHUB_SHA" origin\/main/);
});
