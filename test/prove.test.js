import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, FLAGS, ENV, config } from './app.js';
import { prove, parseSession } from '../src/prove/index.js';

// Each flag opens one hole; prove must report exactly the rule for it, and nothing on the safe app.
const EXPECT = {
  readNoOwner: ['FR-P01'], listAll: ['FR-P02'], anonRead: ['FR-P03'], workspaceHeader: ['FR-P04'], workspaceQuery: ['FR-P04'],
  revokedStillWorks: ['FR-P05'], inlineHtml: ['FR-T01'], noNosniff: ['FR-T02'], corsReflect: ['FR-P06'], longSigned: ['FR-U01'],
};

test('the safe app gives no finding, and every check runs', async () => {
  const app = await startApp();
  try {
    const r = await prove(config(app.base), { env: ENV });
    assert.deepEqual(r.findings.map((f) => f.rule), []);
    assert.equal(r.proofs.filter((p) => p.result === 'not run').length, 0);
    assert.ok(r.proofs.length >= 15, `only ${r.proofs.length} checks`);
    assert.ok(r.notes.some((n) => /different content from A's/.test(n)), 'a 200 without A\'s content should be a note');
  } finally { await app.close(); }
});

for (const flag of Object.keys(EXPECT)) {
  test(`hole ${flag} is found as ${EXPECT[flag].join(', ')} and confirmed`, async () => {
    const app = await startApp({ [flag]: true });
    try {
      const r = await prove(config(app.base), { env: ENV });
      assert.deepEqual([...new Set(r.findings.map((f) => f.rule))], EXPECT[flag]);
      for (const f of r.findings) { assert.equal(f.status, 'confirmed'); assert.ok(f.evidence); }
    } finally { await app.close(); }
  });
}

test('every flag of the test app is covered by a test', () => {
  assert.deepEqual(FLAGS.filter((f) => !(f in EXPECT) && f !== 'deleteNoOwner'), []);
});

test('writes: refused without allowWrites; with it, B deleting A\'s file is found, and a refused delete is not', async () => {
  const writes = { files: [{ name: 'notes', read: '/api/files/f_a1', writes: [{ method: 'DELETE', path: '/api/files/f_a1' }] }], links: [] };
  let app = await startApp();
  try {
    await assert.rejects(prove(config(app.base, writes), { env: ENV }), /allowWrites/);
    const r = await prove(config(app.base, { ...writes, allowWrites: true }), { env: ENV });
    assert.ok(!r.findings.some((f) => f.rule === 'FR-P07'));
  } finally { await app.close(); }
  app = await startApp({ deleteNoOwner: true });
  try {
    const r = await prove(config(app.base, { ...writes, allowWrites: true }), { env: ENV });
    assert.ok(r.findings.some((f) => f.rule === 'FR-P07'));
  } finally { await app.close(); }
});

test('a baseline A cannot read is listed as not run, never as passed', async () => {
  const app = await startApp();
  try {
    const r = await prove(config(app.base, { files: [{ read: '/api/files/f_b1' }], links: [] }), { env: ENV });
    assert.equal(r.findings.length, 0);
    assert.ok(r.proofs.some((p) => p.result === 'not run'));
    assert.ok(r.notChecked.some((n) => /could not read its own file/.test(n.reason)));
  } finally { await app.close(); }
});

test('sessions: only from the environment, never printed; same session twice is refused', async () => {
  const app = await startApp({ readNoOwner: true });
  try {
    await assert.rejects(prove(config(app.base), { env: { REVIEW_SESSION_A: 'sid=alice' } }), /environment variable is empty/);
    await assert.rejects(prove(config(app.base), { env: { REVIEW_SESSION_A: 'sid=alice', REVIEW_SESSION_B: 'sid=alice' } }), /the same/);
    await assert.rejects(prove({ ...config(app.base), sessions: { a: { cookie: 'sid=alice' }, b: { env: 'REVIEW_SESSION_B' } } }, { env: ENV }), /environment variable/);
    const r = await prove(config(app.base), { env: ENV });
    const all = JSON.stringify(r);
    assert.ok(!all.includes('alice') && !all.includes('sid=bob'), 'a session value or file content appears in the report');
  } finally { await app.close(); }
  assert.deepEqual(parseSession('Authorization: Bearer x\nCookie: a=b', 'a'), { authorization: 'Bearer x', cookie: 'a=b' });
});

test('only the app is reached: a link or file path on another host is refused before any request', async () => {
  const seen = [];
  const fetchImpl = async (u) => { seen.push(String(u)); return new Response('', { status: 404 }); };
  await assert.rejects(prove(config('http://127.0.0.1:9', { files: [{ read: 'https://evil.example/x' }], links: [] }), { env: ENV, fetchImpl }), /starting with \//);
  await assert.rejects(prove(config('http://127.0.0.1:9', { files: [{ read: '//evil.example/x' }], links: [] }), { env: ENV, fetchImpl }), /starting with \//);
  await prove(config('http://127.0.0.1:9'), { env: ENV, fetchImpl });
  assert.ok(seen.length > 0 && seen.every((u) => u.startsWith('http://127.0.0.1:9/')), seen.join(' '));
});
