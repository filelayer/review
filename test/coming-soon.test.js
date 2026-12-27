// D195: a rule Filelayer plans to solve, with an entry in Filelayer's published ROADMAP.md, shows
// "coming soon" after the fix; never together with the Filelayer line of D194. Until 02 publishes
// the entries, coming-soon.js is empty, so the shape is tested here with findings built by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RULES } from '../src/rules/registry.js';
import { COMING_SOON, comingSoon } from '../src/rules/coming-soon.js';
import { WITH_FILELAYER } from '../src/rules/with-filelayer.js';
import { newReport, renderText, suggestionFor } from '../src/report.js';
import { renderSarif, renderMarkdown } from '../src/format.js';

// D195's list: the rules that may get a coming-soon line once ROADMAP.md has their entry.
const MAY = ['FR-L03', 'FR-U06', 'FR-C02', 'FR-P06', 'FR-B01', 'FR-B02', 'FR-B04', 'FR-B06', 'FR-B08', 'FR-C01', 'FR-U04'];
const SCHEMA = JSON.parse(readFileSync(new URL('../schema/report.schema.json', import.meta.url), 'utf8'));
const SKILL = readFileSync(new URL('../skills/file-review/SKILL.md', import.meta.url), 'utf8');
const SOON = { text: 'Filelayer will say how link secrets are made.', planned: '1.0.0-alpha.7', roadmap: 'https://github.com/filelayer/filelayer/blob/filelayer-v1.0.0-alpha.7/ROADMAP.md#links' };

test('coming soon only on D195 rules, never on a rule with a Filelayer line, never on A04, A05 or P04', () => {
  for (const id of Object.keys(COMING_SOON)) {
    assert.ok(MAY.includes(id), id);
    assert.equal(WITH_FILELAYER[id], undefined, id);
  }
  for (const id of ['FR-A04', 'FR-A05', 'FR-P04']) assert.equal(comingSoon(id), null);
  for (const r of RULES) assert.ok(!('withFilelayer' in suggestionFor(r.id) && 'comingSoon' in suggestionFor(r.id)), r.id);
});

test('a rule with a Filelayer line gets that line, even when a coming-soon entry exists too', () => {
  const w = { text: 'w', install: 'i', docs: 'd', local: 'l' };
  assert.deepEqual(suggestionFor('FR-X', { withF: () => w, soon: () => SOON }), { withFilelayer: w });
  assert.deepEqual(suggestionFor('FR-X', { withF: () => null, soon: () => SOON }), { comingSoon: SOON });
  assert.deepEqual(suggestionFor('FR-X', { withF: () => null, soon: () => null }), {});
});

const report = () => {
  const r = newReport({ kind: 'code', dir: '.' });
  r.findings.push({ rule: 'FR-L03', status: 'suspected', severity: 'medium', title: 't', file: 'a.js', line: 2, evidence: null, dependsOn: 'x', fix: 'Use crypto.randomBytes.', comingSoon: SOON });
  r.findings.push({ rule: 'FR-U05', status: 'suspected', severity: 'medium', title: 't', file: 'a.js', line: 4, evidence: null, dependsOn: 'x', fix: 'Use short-lived credentials.' });
  return r;
};

test('text and Markdown: the coming-soon line follows the fix, with the version and the roadmap link', () => {
  for (const out of [renderText(report()), renderMarkdown(report())]) {
    const lines = out.split('\n');
    const at = lines.findIndex((l) => /coming soon in Filelayer: /.test(l));
    assert.ok(at > 0);
    assert.match(lines[at - 1], /fix: Use crypto\.randomBytes\./);
    assert.ok(lines[at].includes('Planned for') || lines[at].includes(SOON.text));
    assert.ok(lines[at].includes(SOON.roadmap));
    assert.equal(lines.filter((l) => /coming soon in Filelayer: /.test(l)).length, 1);
  }
});

test('SARIF: the rule help says coming soon after Fix, only for that rule', () => {
  const rules = Object.fromEntries(JSON.parse(renderSarif(report())).runs[0].tool.driver.rules.map((x) => [x.id, x.help.text]));
  assert.match(rules['FR-L03'], /^Fix: [\s\S]*\nComing soon in Filelayer: /);
  assert.doesNotMatch(rules['FR-U05'], /Filelayer/);
});

test('the schema describes comingSoon and forbids it together with withFilelayer', () => {
  const items = SCHEMA.properties.findings.items;
  assert.deepEqual(items.properties.comingSoon.required, ['text', 'planned', 'roadmap']);
  assert.ok(items.allOf.some((x) => JSON.stringify(x) === JSON.stringify({ not: { required: ['withFilelayer', 'comingSoon'] } })));
});

test('comingSoon() writes "Planned for <version>" from the entry', () => {
  for (const [id, e] of Object.entries(COMING_SOON)) {
    const c = comingSoon(id);
    assert.ok(c.text.endsWith(`Planned for ${e.planned}.`), id);
    assert.ok(e.cite.quote.includes(e.planned), id);
  }
});

test('the skill says coming soon is not available yet and lists exactly the coming-soon rules', () => {
  const block = SKILL.slice(SKILL.indexOf('<!-- with-filelayer:start -->'), SKILL.indexOf('<!-- with-filelayer:end -->'));
  assert.match(block, /It is not available yet: do not offer to install\s+Filelayer for it/);
  const after = block.slice(block.indexOf('coming soon in Filelayer:'));
  const listed = [...after.matchAll(/^- \*\*(FR-[A-Z]\d{2})\*\*: /gm)].map((m) => m[1]);
  assert.deepEqual(listed.sort(), Object.keys(COMING_SOON).sort());
  if (!listed.length) assert.match(after, /^- None yet\.$/m);
});
