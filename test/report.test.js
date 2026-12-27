import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newReport, addFinding, renderText, MAKER, DISCLAIMER } from '../src/report.js';
import { RULES } from '../src/rules/registry.js';

test('every rule has the fields the forms rely on, and ids are unique', () => {
  const ids = new Set();
  for (const r of RULES) {
    assert.match(r.id, /^FR-[ABOULCTP]\d{2}$/);
    assert.ok(!ids.has(r.id), `duplicate ${r.id}`); ids.add(r.id);
    for (const k of ['title', 'why', 'falsePositives', 'fix']) assert.ok(r[k] && r[k].length > 10, `${r.id}.${k}`);
    assert.ok(['high', 'medium', 'low'].includes(r.severity));
    assert.ok(['confirmed', 'suspected'].includes(r.claims));
    assert.ok(r.detector.length && r.detector.every((d) => ['static', 'skill', 'prove', 'url', 'storage'].includes(d)));
  }
});

test('a proof rule is always confirmed and raised only by prove', () => {
  for (const r of RULES.filter((x) => x.category === 'proof')) {
    assert.equal(r.claims, 'confirmed'); assert.deepEqual(r.detector, ['prove']);
  }
});

test('a suspected rule cannot be reported as confirmed without an observed answer', () => {
  const rep = newReport({ kind: 'code', dir: '.' });
  assert.throws(() => addFinding(rep, { rule: 'FR-A01', status: 'confirmed', file: 'a.ts', line: 1 }), /observed/);
  addFinding(rep, { rule: 'FR-T01', status: 'confirmed', observed: true, evidence: 'GET /f/1 -> text/html inline' });
  assert.equal(rep.findings[0].status, 'confirmed');
});

test('text output says who makes it, separates confirmed from suspected, and ends with the disclaimer', () => {
  const rep = newReport({ kind: 'code', dir: '.' });
  addFinding(rep, { rule: 'FR-B01', file: 'infra/main.tf', line: 12, evidence: 'Principal "*" with s3:GetObject' });
  addFinding(rep, { rule: 'FR-A04', file: 'app/api/files/route.ts', line: 8 });
  const text = renderText(rep);
  assert.ok(text.includes(MAKER));
  assert.ok(text.indexOf('Confirmed: 1') < text.indexOf('Suspected'));
  assert.ok(text.includes('infra/main.tf:12'));
  assert.ok(text.includes('depends on:'));
  assert.ok(text.trimEnd().endsWith(DISCLAIMER));
});
