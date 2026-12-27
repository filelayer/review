// Every kind of report this package makes is one the published schema accepts. Until 27 December
// 2026 nothing tested that, and the bucket check's reports (target.kind "storage") were outside the
// schema's enum. The kinds are found in the source, not listed here, so a new kind fails this test
// until the schema has it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { newReport } from '../src/report.js';

const SCHEMA = JSON.parse(readFileSync(new URL('../schema/report.schema.json', import.meta.url), 'utf8'));
const SRC = new URL('../src/', import.meta.url).pathname;
const files = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? files(p) : p.endsWith('.js') ? [p] : []; });

test('every report kind made in src/ is in the schema, and a report of each kind has every required field', () => {
  const kinds = new Set(files(SRC).flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/newReport\(\{\s*kind:\s*'([a-z]+)'/g)].map((m) => m[1])));
  assert.ok(kinds.size >= 4, [...kinds].join(' '));
  const allowed = SCHEMA.properties.target.properties.kind.enum;
  for (const k of kinds) {
    assert.ok(allowed.includes(k), `target.kind "${k}" is made in src/ but not allowed by schema/report.schema.json`);
    const r = newReport({ kind: k });
    for (const field of SCHEMA.required) assert.ok(field in r, `${k}: ${field}`);
  }
});
