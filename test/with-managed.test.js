// Filelayer Managed: a bucket rule that Managed solves for its own buckets can carry one line after
// the fix, citing the published filelayer.dev page; never together with the Filelayer line or
// coming soon. with-managed.js is empty until /trust publishes the sentence, so the shape is tested
// here with findings built by hand, as coming-soon.test.js does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RULES } from '../src/rules/registry.js';
import { WITH_MANAGED, withManaged, MANAGED_ORIGIN } from '../src/rules/with-managed.js';
import { WITH_FILELAYER } from '../src/rules/with-filelayer.js';
import { COMING_SOON } from '../src/rules/coming-soon.js';
import { newReport, renderText, suggestionFor } from '../src/report.js';
import { renderSarif, renderMarkdown } from '../src/format.js';

// 00, 27 December 2026: the rules that may get a Managed line once the page has their sentence.
const MAY = ['FR-B01', 'FR-B02', 'FR-B04', 'FR-B06', 'FR-B08', 'FR-U05', 'FR-C01'];
const SCHEMA = JSON.parse(readFileSync(new URL('../schema/report.schema.json', import.meta.url), 'utf8'));
const SKILL = readFileSync(new URL('../skills/file-review/SKILL.md', import.meta.url), 'utf8');
const M = { text: 'Managed buckets have no public URL.', page: 'https://filelayer.dev/trust#buckets' };

test('Managed lines only on the rules 00 named, on filelayer.dev, never with another line, never on A04, A05 or P04', () => {
  assert.equal(MANAGED_ORIGIN, 'https://filelayer.dev');
  for (const [id, e] of Object.entries(WITH_MANAGED)) {
    assert.ok(MAY.includes(id), id);
    assert.equal(WITH_FILELAYER[id], undefined, id);
    assert.equal(COMING_SOON[id], undefined, id);
    assert.equal(new URL(e.page).origin, MANAGED_ORIGIN, id);
    assert.ok(e.quote, id);
  }
  for (const id of ['FR-A04', 'FR-A05', 'FR-P04']) assert.equal(withManaged(id), null);
  for (const r of RULES) assert.ok(Object.keys(suggestionFor(r.id)).length <= 1, r.id);
});

test('order: the Filelayer line, else Managed, else coming soon, else nothing; one at most', () => {
  const w = { text: 'w', install: 'i', docs: 'd', local: 'l' };
  const s = { text: 's', planned: 'p', roadmap: 'r' };
  assert.deepEqual(suggestionFor('FR-X', { withF: () => w, managed: () => M, soon: () => s }), { withFilelayer: w });
  assert.deepEqual(suggestionFor('FR-X', { withF: () => null, managed: () => M, soon: () => s }), { withManaged: M });
  assert.deepEqual(suggestionFor('FR-X', { withF: () => null, managed: () => null, soon: () => s }), { comingSoon: s });
  assert.deepEqual(suggestionFor('FR-X', { withF: () => null, managed: () => null, soon: () => null }), {});
});

const report = () => {
  const r = newReport({ kind: 'code', dir: '.' });
  r.findings.push({ rule: 'FR-B06', status: 'confirmed', severity: 'high', title: 't', file: 'a.tf', line: 2, evidence: null, dependsOn: null, fix: 'Block anonymous listing.', withManaged: M });
  r.findings.push({ rule: 'FR-U05', status: 'suspected', severity: 'medium', title: 't', file: 'a.js', line: 4, evidence: null, dependsOn: 'x', fix: 'Use short-lived credentials.' });
  return r;
};

test('text and Markdown: the Managed line follows the fix, with the page', () => {
  for (const out of [renderText(report()), renderMarkdown(report())]) {
    const lines = out.split('\n');
    const at = lines.findIndex((l) => /with Filelayer Managed \(optional\): /.test(l));
    assert.ok(at > 0, out);
    assert.match(lines[at - 1], /fix: Block anonymous listing\./);
    assert.ok(lines[at].includes(M.text) && lines[at].includes(`Source: ${M.page}`));
    assert.equal(lines.filter((l) => /Filelayer Managed/.test(l)).length, 1);
  }
});

test('SARIF: the rule help says Managed after Fix, only for that rule', () => {
  const rules = Object.fromEntries(JSON.parse(renderSarif(report())).runs[0].tool.driver.rules.map((x) => [x.id, x.help.text]));
  assert.match(rules['FR-B06'], /^Fix: [\s\S]*\nWith Filelayer Managed \(optional\): Managed buckets/);
  assert.doesNotMatch(rules['FR-U05'], /Filelayer/);
});

test('the schema describes withManaged and forbids it with either other line', () => {
  const items = SCHEMA.properties.findings.items;
  assert.deepEqual(items.properties.withManaged.required, ['text', 'page']);
  const pairs = items.allOf.map((x) => x.not.required.slice().sort().join('+'));
  assert.deepEqual(pairs.sort(), ['comingSoon+withFilelayer', 'comingSoon+withManaged', 'withFilelayer+withManaged']);
});

test('the skill offers the Managed line under the same rules and lists exactly the Managed rules', () => {
  const block = SKILL.slice(SKILL.indexOf('<!-- with-filelayer:start -->'), SKILL.indexOf('<!-- with-filelayer:end -->'));
  const tail = block.slice(block.indexOf('Filelayer Managed, Filelayer\'s hosted service'));
  assert.match(tail, /the fix comes first, offer it and do not do it/);
  const listed = [...tail.matchAll(/^- \*\*(FR-[A-Z]\d{2})\*\*/gm)].map((m) => m[1]);
  assert.deepEqual(listed, Object.keys(WITH_MANAGED));
  if (!listed.length) assert.match(tail, /^- None yet\.$/m);
});
