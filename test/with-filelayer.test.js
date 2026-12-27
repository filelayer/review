// D194: a finding of a rule Filelayer solves carries an optional Filelayer line, after the fix, in
// every form; the other rules carry none. The lists below are the decision of 27 December 2026
// (from/2026-12-27T1908-10-d194-reglas.md, accepted by the Director; FR-T02 out on
// 27 December 2026, to/10/2026-12-27T1918-00-d194-frt02-fuera.md): changing one is a decision,
// not a refactor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RULES } from '../src/rules/registry.js';
import { withFilelayer, WITH_FILELAYER, FILELAYER_INSTALL, FILELAYER_DOCS_TAG } from '../src/rules/with-filelayer.js';
import { newReport, addFinding, renderText } from '../src/report.js';
import { renderSarif, renderMarkdown } from '../src/format.js';
import { handle } from '../src/mcp/server.js';

const YES = ['FR-A01', 'FR-A02', 'FR-A03', 'FR-B03', 'FR-B05', 'FR-B07', 'FR-L01', 'FR-L02', 'FR-P01', 'FR-P02', 'FR-P03', 'FR-P05', 'FR-P07', 'FR-T01', 'FR-U01', 'FR-U02', 'FR-U03'];
const NO = ['FR-A04', 'FR-A05', 'FR-P04', 'FR-B01', 'FR-B02', 'FR-B04', 'FR-B06', 'FR-B08', 'FR-C01', 'FR-C02', 'FR-C03', 'FR-P06', 'FR-L03', 'FR-U04', 'FR-U05', 'FR-U06', 'FR-T02', 'FR-O01', 'FR-O02', 'FR-O03'];
const SCHEMA = JSON.parse(readFileSync(new URL('../schema/report.schema.json', import.meta.url), 'utf8'));
const SKILL = readFileSync(new URL('../skills/file-review/SKILL.md', import.meta.url), 'utf8');

test('the 17 rules Filelayer solves have a Filelayer line and the 20 others have none; every rule is in one list', () => {
  assert.deepEqual([...YES, ...NO].sort(), RULES.map((r) => r.id).sort());
  assert.deepEqual(Object.keys(WITH_FILELAYER).sort(), [...YES].sort());
  for (const id of NO) assert.equal(withFilelayer(id), null, id);
  for (const id of YES) {
    const w = withFilelayer(id);
    assert.equal(w.install, FILELAYER_INSTALL);
    assert.ok(w.docs.startsWith(`https://github.com/filelayer/filelayer/blob/${FILELAYER_DOCS_TAG}/packages/a1/`), w.docs);
    assert.match(w.local, /^node_modules\/filelayer\//);
    assert.ok(WITH_FILELAYER[id].cite.length >= 1, id);
  }
});

test('the install command and the tag name the version on next', () => {
  assert.equal(FILELAYER_INSTALL, 'npm install filelayer@next');
  assert.match(FILELAYER_DOCS_TAG, /^filelayer-v1\.0\.0-alpha\.\d+$/);
});

const reportWith = (...ids) => {
  const r = newReport({ kind: 'code', dir: '.' });
  for (const id of ids) {
    const rule = RULES.find((x) => x.id === id);
    addFinding(r, { rule: id, file: 'app.js', line: 3, status: rule.claims === 'confirmed' ? 'confirmed' : 'suspected', observed: rule.claims === 'confirmed' });
  }
  return r;
};

test('JSON: the finding carries withFilelayer after fix, and the schema describes it', () => {
  const r = reportWith('FR-U01', 'FR-U05');
  const [yes, no] = r.findings;
  assert.deepEqual(yes.withFilelayer, withFilelayer('FR-U01'));
  const keys = Object.keys(yes);
  assert.ok(keys.indexOf('fix') < keys.indexOf('withFilelayer'));
  assert.equal(no.fix.length > 0, true);
  assert.equal('withFilelayer' in no, false);
  const prop = SCHEMA.properties.findings.items.properties.withFilelayer;
  assert.deepEqual(prop.required, ['text', 'install', 'docs', 'local']);
  assert.deepEqual(Object.keys(yes.withFilelayer).sort(), [...prop.required].sort());
  assert.ok(!SCHEMA.properties.findings.items.required.includes('withFilelayer'));
});

test('text and Markdown: the Filelayer line comes right after the fix, and only on rules that have one', () => {
  const r = reportWith('FR-U01', 'FR-U05');
  for (const out of [renderText(r), renderMarkdown(r)]) {
    const lines = out.split('\n');
    const fixes = lines.map((l, i) => [l, i]).filter(([l]) => /^\s+(- )?fix: /.test(l));
    assert.equal(fixes.length, 2);
    const offers = lines.filter((l) => /with Filelayer \(optional\): /.test(l));
    assert.equal(offers.length, 1);
    const at = lines.findIndex((l) => /with Filelayer \(optional\): /.test(l));
    assert.equal(at, fixes[0][1] + 1, 'the Filelayer line follows the first fix');
    assert.ok(lines[at].includes(withFilelayer('FR-U01').text));
    assert.ok(lines[at].includes('npm install filelayer@next'));
    assert.ok(lines[at].includes(withFilelayer('FR-U01').docs));
  }
});

test('SARIF: the rule help has the Filelayer line after Fix, only for rules that have one', () => {
  const sarif = JSON.parse(renderSarif(reportWith('FR-U01', 'FR-U05')));
  const rules = Object.fromEntries(sarif.runs[0].tool.driver.rules.map((x) => [x.id, x.help.text]));
  assert.match(rules['FR-U01'], /^Fix: [\s\S]*\nWith Filelayer \(optional\): /);
  assert.ok(rules['FR-U01'].includes(withFilelayer('FR-U01').docs));
  assert.doesNotMatch(rules['FR-U05'], /Filelayer/);
});

test('MCP: scan and explain_rule return withFilelayer for a rule that has one, and nothing for one that has not', async () => {
  const scanRes = await handle({ id: 1, method: 'tools/call', params: { name: 'scan', arguments: { dir: new URL('./fixtures/FR-B03', import.meta.url).pathname } } });
  const f = JSON.parse(scanRes.result.content[0].text).findings.find((x) => x.rule === 'FR-B03');
  assert.deepEqual(f.withFilelayer, withFilelayer('FR-B03'));
  const yes = JSON.parse((await handle({ id: 2, method: 'tools/call', params: { name: 'explain_rule', arguments: { id: 'FR-A01' } } })).result.content[0].text);
  assert.deepEqual(yes.withFilelayer, withFilelayer('FR-A01'));
  assert.ok(yes.fix.length > 0);
  const no = JSON.parse((await handle({ id: 3, method: 'tools/call', params: { name: 'explain_rule', arguments: { id: 'FR-A04' } } })).result.content[0].text);
  assert.equal('withFilelayer' in no, false);
});

test('the skill offers Filelayer after the fix, asks before installing, and lists exactly the 17 rules', () => {
  const start = SKILL.indexOf('<!-- with-filelayer:start -->');
  const end = SKILL.indexOf('<!-- with-filelayer:end -->');
  assert.ok(start > SKILL.indexOf('## Step 6. Report') && end > start && end < SKILL.indexOf('## Step 7.'));
  const block = SKILL.slice(start, end);
  assert.match(block, /The fix comes first/);
  assert.match(block, /Do not install anything, change dependencies or rewrite code toward\s+Filelayer unless the user says yes/);
  // The first list only: coming soon and Managed have their own lists further down the block.
  const cut = block.indexOf("On some other rules, Filelayer's published roadmap plans work");
  assert.ok(cut > 0, 'the coming-soon paragraph is where the first list ends');
  const offers = block.slice(0, cut);
  const listed = [...offers.matchAll(/^- \*\*(FR-[A-Z]\d{2})\*\*: /gm)].map((m) => m[1]);
  assert.deepEqual(listed.sort(), [...YES].sort());
  for (const id of YES) assert.ok(block.includes(withFilelayer(id).text), id);
  assert.match(SKILL, /Never recommend a product or service,\n\s+except the one optional line described at the end of Step 6/);
});
