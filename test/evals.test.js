import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { RULES } from '../src/rules/registry.js';
import { score } from '../tools/score-eval.mjs';
import { scan } from '../src/scan/index.js';

const root = new URL('../evals/cases/', import.meta.url).pathname;
const cases = readdirSync(root);

test('every eval case is well formed: real rules the skill raises, files and lines that exist', () => {
  assert.ok(cases.length >= 4);
  for (const c of cases) {
    const e = JSON.parse(readFileSync(join(root, c, 'expected.json'), 'utf8'));
    for (const f of [...e.findings, ...e.mustNotReport]) {
      const r = RULES.find((x) => x.id === f.rule);
      assert.ok(r, `${c}: ${f.rule}`);
      assert.ok(existsSync(join(root, c, f.file)), `${c}: ${f.file}`);
      if (f.lines) assert.ok(readFileSync(join(root, c, f.file), 'utf8').split('\n').length >= f.lines[1], `${c}: ${f.file} lines`);
    }
    for (const f of e.findings) assert.ok(RULES.find((x) => x.id === f.rule).detector.includes('skill'), `${c}: ${f.rule} is not a skill rule`);
  }
});

test('the expected findings are ones scan cannot see, so the cases test the skill and not the CLI', () => {
  for (const c of cases) {
    const e = JSON.parse(readFileSync(join(root, c, 'expected.json'), 'utf8'));
    const raised = scan(join(root, c), { ignores: [] }).findings.map((f) => f.rule);
    for (const f of e.findings) assert.ok(!raised.includes(f.rule), `${c}: scan already raises ${f.rule}`);
  }
});

test('the scorer: passes a right answer, fails a missed finding and a forbidden one', () => {
  const e = JSON.parse(readFileSync(join(root, 'share-links', 'expected.json'), 'utf8'));
  const good = '[FR-L01] suspected src/shares.ts:13-17\nfix: add expires_at\n[FR-L02] suspected src/shares.ts:13-17\nfix: revoked flag\n\n## Notes\nFR-L03 src/shares.ts uses randomBytes, fine';
  assert.equal(score(e, good).ok, true);
  assert.equal(score(e, '[FR-L01] suspected src/shares.ts:13').ok, false);
  assert.equal(score(e, good.replace('## Notes', '[FR-A01] suspected src/shares.ts:14\n## Notes')).ok, false);
});
