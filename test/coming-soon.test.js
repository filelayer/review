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

// 06's review of PR 3 (27 December 2026), P1 to P5: the lines are held to the copy of ROADMAP.md at
// ROADMAP_REF kept in tools/data/, offline, by a step of verify.
import { spawnSync } from 'node:child_process';
import { ROADMAP_REF } from '../src/rules/coming-soon.js';
import { roadmapProblems, versionTokens, hasVersion, vendoredPath, entryOf } from '../tools/lib/roadmap.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const RM = readFileSync(new URL(`../${vendoredPath(ROADMAP_REF)}`, import.meta.url), 'utf8').split('\n');
const withEntry = (id, patch) => ({ ...COMING_SOON, [id]: { ...COMING_SOON[id], ...patch, cite: { ...COMING_SOON[id].cite, ...(patch.cite ?? {}) } } });

test('P3: exactly the seven rules whose ROADMAP entry plans a change; FR-L03, FR-U06, FR-C02 and FR-P06 are gone', () => {
  assert.deepEqual(Object.keys(COMING_SOON).sort(), ['FR-B01', 'FR-B02', 'FR-B04', 'FR-B06', 'FR-B08', 'FR-C01', 'FR-U04']);
  for (const id of ['FR-L03', 'FR-U06', 'FR-C02', 'FR-P06']) assert.equal(comingSoon(id), null, id);
});

test('P1: every entry holds against the vendored ROADMAP.md, and verify runs that check offline', () => {
  assert.deepEqual(roadmapProblems(RM, COMING_SOON), []);
  const verify = readFileSync(new URL('../tools/verify.mjs', import.meta.url), 'utf8');
  assert.match(verify, /\['check:coming-soon-roadmap', \['node', 'tools\/check-coming-soon-roadmap\.mjs'\]\]/);
  const gate = readFileSync(new URL('../tools/check-coming-soon-roadmap.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(gate.replace(/\/\/.*$/gm, ''), /fetch\s*\(|node:https?|node:net/);
  const r = spawnSync(process.execPath, ['tools/check-coming-soon-roadmap.mjs'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});

test('P1: a planned version that is not its entry\'s version fails (FR-U04 at 1.0.0-alpha.7; the ROADMAP says alpha.8)', () => {
  const p = roadmapProblems(RM, withEntry('FR-U04', { planned: '1.0.0-alpha.7', cite: { quote: 'Other declared types are not checked.' } }));
  assert.ok(p.some((x) => /FR-U04: planned for 1\.0\.0-alpha\.7, but entry #content-type-check says 1\.0\.0-alpha\.8/.test(x)), p.join('\n'));
});

test('P2: a cited line outside its own entry fails (FR-U04 citing line 34, another entry\'s line)', () => {
  const p = roadmapProblems(RM, withEntry('FR-U04', { planned: '1.0.0-alpha.7', cite: { line: 34, quote: 'By 1.0.0-alpha.7, 9 January 2027.' } }));
  assert.ok(p.some((x) => /FR-U04: ROADMAP\.md:34 is outside its entry #content-type-check \(lines 57-61\)/.test(x)), p.join('\n'));
  assert.deepEqual(entryOf(RM, 'content-type-check'), { start: 57, end: 61, text: RM.slice(56, 61).join('\n') });
});

test('P5: versions are whole tokens: 1.0.0-alpha.1 is not 1.0.0-alpha.10', () => {
  assert.deepEqual(versionTokens('By 1.0.0-alpha.10, 9 January 2027. And 1.0.0-alpha.7.'), ['1.0.0-alpha.10', '1.0.0-alpha.7']);
  assert.equal(hasVersion('By 1.0.0-alpha.10, 9 January 2027.', '1.0.0-alpha.1'), false);
  assert.equal(hasVersion('By 1.0.0-alpha.10, 9 January 2027.', '1.0.0-alpha.10'), true);
  assert.equal(hasVersion('2.1.0-alpha.7', '1.0.0-alpha.7'), false);
  const lines = ['- <a id="x"></a>**Something.** 1.0.0-alpha.10, 1 March 2027.'];
  const e = { text: 't', planned: '1.0.0-alpha.1', anchor: 'x', cite: { line: 1, quote: '1.0.0-alpha.10' } };
  const p = roadmapProblems(lines, { 'FR-B01': e });
  assert.ok(p.some((x) => /whole version/.test(x)) && p.some((x) => /says 1\.0\.0-alpha\.10/.test(x)), p.join('\n'));
  assert.deepEqual(roadmapProblems(lines, { 'FR-B01': { ...e, planned: '1.0.0-alpha.10' } }), []);
});

test('P5: check-neutral-fixes compares the cited version as a whole token too', () => {
  const src = readFileSync(new URL('../tools/check-neutral-fixes.mjs', import.meta.url), 'utf8');
  assert.match(src, /hasVersion\(e\.cite\.quote, e\.planned\)/);
  assert.doesNotMatch(src, /cite\.quote\.includes\(e\.planned\)/);
});

test('P4: README and the skill say the roadmap plans work, never that a release will solve the rule', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.match(readme, /A rule on which Filelayer's published roadmap plans work in a named release has a `coming soon` line instead, which quotes the plan/);
  for (const [name, text] of [['README.md', readme], ['SKILL.md', SKILL.replace(/\s+/g, ' ')]]) {
    assert.doesNotMatch(text, /will solve|plans to solve|planned that will/i, name);
  }
  assert.match(SKILL.replace(/\s+/g, ' '), /The sentence quotes the plan; it does not say the release solves the rule\./);
});
