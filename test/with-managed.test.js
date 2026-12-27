// Filelayer Managed: a bucket rule that Managed solves for its own buckets can carry one line after
// the fix, citing the published filelayer.dev page; never together with the Filelayer line or
// coming soon. with-managed.js is empty until /trust publishes the sentence, so the shape is tested
// here with findings built by hand, as coming-soon.test.js does. Beside coming soon when both are
// true: 00 chose to show both (27 December 2026), coming soon first.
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

test('Managed lines only on the rules 00 named, on filelayer.dev, never with the Filelayer line, never on A04, A05 or P04', () => {
  assert.equal(MANAGED_ORIGIN, 'https://filelayer.dev');
  for (const [id, e] of Object.entries(WITH_MANAGED)) {
    assert.ok(MAY.includes(id), id);
    assert.equal(WITH_FILELAYER[id], undefined, id);
    assert.equal(new URL(e.page).origin, MANAGED_ORIGIN, id);
    assert.ok(e.quote, id);
  }
  for (const id of ['FR-A04', 'FR-A05', 'FR-P04']) assert.equal(withManaged(id), null);
  for (const r of RULES) { const k = Object.keys(suggestionFor(r.id)); assert.ok(!(k.includes('withFilelayer') && k.length > 1), r.id); }
});

const SOON = { text: 'filelayer check will warn about a bucket anyone can list.', planned: '1.0.0-alpha.7', roadmap: 'https://github.com/filelayer/filelayer/blob/0000000000000000000000000000000000000000/ROADMAP.md#check-listable-bucket' };

test('the Filelayer line alone when a rule has it; otherwise coming soon and Managed, each when true, both in that order', () => {
  const w = { text: 'w', install: 'i', docs: 'd', local: 'l' };
  assert.deepEqual(suggestionFor('FR-X', { withF: () => w, managed: () => M, soon: () => SOON }), { withFilelayer: w });
  const both = suggestionFor('FR-X', { withF: () => null, managed: () => M, soon: () => SOON });
  assert.deepEqual(both, { comingSoon: SOON, withManaged: M });
  assert.deepEqual(Object.keys(both), ['comingSoon', 'withManaged']);
  assert.deepEqual(suggestionFor('FR-X', { withF: () => null, managed: () => M, soon: () => null }), { withManaged: M });
  assert.deepEqual(suggestionFor('FR-X', { withF: () => null, managed: () => null, soon: () => SOON }), { comingSoon: SOON });
  assert.deepEqual(suggestionFor('FR-X', { withF: () => null, managed: () => null, soon: () => null }), {});
});

test('a finding with both: text, Markdown and SARIF show coming soon, then Managed, after the fix', () => {
  const r = newReport({ kind: 'code', dir: '.' });
  r.findings.push({ rule: 'FR-B06', status: 'confirmed', severity: 'high', title: 't', file: 'a.tf', line: 2, evidence: null, dependsOn: null, fix: 'Block anonymous listing.', comingSoon: SOON, withManaged: M });
  for (const out of [renderText(r), renderMarkdown(r)]) {
    const lines = out.split('\n');
    const fix = lines.findIndex((l) => /fix: Block anonymous listing\./.test(l));
    assert.match(lines[fix + 1], /coming soon in Filelayer: filelayer check will warn/);
    assert.match(lines[fix + 2], /with Filelayer Managed \(optional\): Managed buckets/);
  }
  const help = JSON.parse(renderSarif(r)).runs[0].tool.driver.rules.find((x) => x.id === 'FR-B06').help.text;
  assert.match(help, /^Fix: [\s\S]*\nComing soon in Filelayer: [^\n]*\nWith Filelayer Managed \(optional\): /);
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

test('the schema describes withManaged, forbids it with withFilelayer, and allows it with comingSoon', () => {
  const items = SCHEMA.properties.findings.items;
  assert.deepEqual(items.properties.withManaged.required, ['text', 'page']);
  const pairs = items.allOf.map((x) => x.not.required.slice().sort().join('+'));
  assert.deepEqual(pairs.sort(), ['comingSoon+withFilelayer', 'withFilelayer+withManaged']);
});

test('the skill offers the Managed line under the same rules and lists exactly the Managed rules', () => {
  const block = SKILL.slice(SKILL.indexOf('<!-- with-filelayer:start -->'), SKILL.indexOf('<!-- with-filelayer:end -->'));
  const tail = block.slice(block.indexOf('Filelayer Managed, Filelayer\'s hosted service'));
  assert.match(tail, /the fix comes first, offer it and do not do it/);
  assert.match(tail, /A rule may be in\s+the second list too: then add both lines, coming soon first/);
  const listed = [...tail.matchAll(/^- \*\*(FR-[A-Z]\d{2})\*\*/gm)].map((m) => m[1]);
  assert.deepEqual(listed, Object.keys(WITH_MANAGED));
  if (!listed.length) assert.match(tail, /^- None yet\.$/m);
});
