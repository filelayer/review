import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import http from 'node:http';
import https from 'node:https';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { listFixtures, scanOne, FIXTURES } from './fixtures.js';
import { DETECTORS } from '../src/scan/detectors.js';
import { RULES } from '../src/rules/registry.js';
import { scan } from '../src/scan/index.js';
import { main } from '../src/cli.js';

const fx = listFixtures();

test('every static rule has a detector, a bad fixture per detector and a good fixture; nothing else claims static', () => {
  for (const r of RULES.filter((x) => x.detector.includes('static'))) {
    const ds = DETECTORS.filter((d) => d.rule === r.id);
    assert.ok(ds.length, `${r.id} says static but has no detector`);
    for (const d of ds) assert.ok(fx.some((f) => f.rule === r.id && f.kind === 'bad' && f.key === d.id.split('/')[1]), `no bad fixture for ${d.id}`);
    assert.ok(fx.some((f) => f.rule === r.id && f.kind === 'good'), `no good fixture for ${r.id}`);
  }
  for (const d of DETECTORS) assert.ok(RULES.find((r) => r.id === d.rule)?.detector.includes('static'), `${d.id}: its rule does not list static`);
});

for (const f of fx) {
  test(`${f.rule}/${f.name} ${f.kind === 'bad' ? 'raises' : 'does not raise'} ${f.rule}`, () => {
    const r = scanOne(f.path, f.name);
    const raised = r.findings.filter((x) => x.rule === f.rule);
    if (f.kind === 'bad') {
      assert.ok(raised.length >= 1, `expected ${f.rule}`);
      for (const x of raised) { assert.ok(x.file && x.line >= 1); assert.ok(x.evidence); assert.ok(x.fix); }
    } else assert.deepEqual(raised.map((x) => `${x.line} ${x.evidence}`), []);
  });
}

test('a scan opens no connection of any kind', () => {
  const calls = [];
  const saved = { fetch: globalThis.fetch, connect: net.Socket.prototype.connect, hr: http.request, sr: https.request };
  globalThis.fetch = (...a) => { calls.push(['fetch', String(a[0])]); throw new Error('network'); };
  net.Socket.prototype.connect = function (...a) { calls.push(['socket', JSON.stringify(a[0])]); throw new Error('network'); };
  http.request = (...a) => { calls.push(['http']); throw new Error('network'); };
  https.request = (...a) => { calls.push(['https']); throw new Error('network'); };
  try { scan(FIXTURES, { ignores: [] }); } finally {
    globalThis.fetch = saved.fetch; net.Socket.prototype.connect = saved.connect; http.request = saved.hr; https.request = saved.sr;
  }
  assert.deepEqual(calls, []);
});

test('secret files are never opened, other languages are reported as not analysed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'review-w-'));
  try {
    writeFileSync(join(dir, '.env.local'), "ACL: 'public-read'\n");
    mkdirSync(join(dir, 'node_modules')); writeFileSync(join(dir, 'node_modules', 'x.js'), "x({ACL: 'public-read'})");
    writeFileSync(join(dir, 'app.py'), 'print(1)');
    const r = scan(dir, { ignores: [] });
    assert.equal(r.findings.length, 0);
    assert.ok(r.notChecked.some((n) => /1 Python files/.test(n.what)));
    assert.ok(r.notChecked.some((n) => /secret or credential/.test(n.what)));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('silencing needs a reason, is listed, and lapses after its date', () => {
  const dir = mkdtempSync(join(tmpdir(), 'review-s-'));
  try {
    writeFileSync(join(dir, 'up.ts'), "s3.send(new PutObjectCommand({ ACL: 'public-read' }))\n");
    writeFileSync(join(dir, 'filelayer-review.json'), JSON.stringify({ ignore: [{ rule: 'FR-B03' }] }));
    assert.throws(() => scan(dir), /needs a reason/);
    writeFileSync(join(dir, 'filelayer-review.json'), JSON.stringify({ ignore: [{ rule: 'FR-B03', reason: 'marketing assets only', until: '2027-01-31' }] }));
    let r = scan(dir, { today: '2027-01-01' });
    assert.equal(r.findings.length, 0); assert.equal(r.suppressed.length, 1);
    r = scan(dir, { today: '2027-02-01' });
    assert.equal(r.findings.length, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('CLI: exit 1 on a finding at or above --fail-on, 0 below it, 2 on a usage error; SARIF is valid JSON', async () => {
  const dir = join(FIXTURES, 'FR-U01');
  const io = () => { const o = { out: '', err: '' }; return [o, { out: { write: (s) => { o.out += s; } }, err: { write: (s) => { o.err += s; } } }]; };
  let [o, s] = io();
  assert.equal(await main(['scan', dir, '--only', 'FR-U01', '--fail-on', 'medium'], s), 1);
  [o, s] = io();
  assert.equal(await main([dir, '--only', 'FR-U01'], s), 0);
  [o, s] = io();
  assert.equal(await main([dir, '--format', 'sarif', '--fail-on', 'none'], s), 0);
  const sarif = JSON.parse(o.out);
  assert.equal(sarif.version, '2.1.0'); assert.ok(sarif.runs[0].results.length >= 3);
  await assert.rejects(main([dir, '--format', 'xml'], s), /--format/);
});
