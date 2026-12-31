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

test('nothing of a link\'s secret is printed, in any format, on stdout or stderr, nor of a redirect it answers', async () => {
  const { execFile } = await import('node:child_process');
  // Asynchronous: the test app answers from this same process.
  const run = (args, env) => new Promise((resolve) => { execFile(process.execPath, args, { env, encoding: 'utf8' }, (_e, stdout, stderr) => resolve({ stdout, stderr })); });
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { LINK_SECRETS } = await import('./app.js');
  const secrets = [...Object.values(LINK_SECRETS), 'Pw5Zk2Lr9Df3', 'Ty7Mh4', 'Bn8Cx6Vq1Ws4', 'Rk8Wd3Lm6Qs1Zp', 'Gt5Yh2Nb9Vc4', 'Fv7Jw2Ks5Lq8'];
  const pieces = secrets.flatMap((s) => Array.from({ length: s.length - 3 }, (_, i) => s.slice(i, i + 4)));
  for (const flag of [undefined, 'revokedStillWorks']) {
    const app = await startApp(flag ? { [flag]: true } : {});
    const dir = mkdtempSync(join(tmpdir(), 'prove-links-'));
    try {
      writeFileSync(join(dir, 'review.prove.json'), JSON.stringify(config(app.base)));
      for (const format of ['text', 'json', 'sarif', 'markdown']) {
        const r = await run([new URL('../src/cli.js', import.meta.url).pathname, 'prove', join(dir, 'review.prove.json'), '--format', format, '--fail-on', 'none'], { ...process.env, ...ENV });
        const out = `${r.stdout}\n${r.stderr}`;
        for (const piece of pieces) assert.ok(!out.includes(piece), `${flag ?? 'safe'}, ${format}: the output holds ${piece}`);
        // SARIF carries the rules and their places, not the proof lines, so it is only searched.
        if (format !== 'sarif') assert.ok(/links\[0\]/.test(out) && /links\[1\]/.test(out), `${format}: the links are named by their place in the config\n${out.slice(0, 400)}`);
      }
      const r = await prove(config(app.base), { env: ENV });
      assert.deepEqual(r.proofs.filter((p) => / link links\[\d\] stops$/.test(p.check)).map((p) => `${p.check} ${p.result}`), flag ? ['revoked link links[0] stops finding', 'expired link links[1] stops finding'] : ['revoked link links[0] stops ok', 'expired link links[1] stops ok']);
    } finally { rmSync(dir, { recursive: true, force: true }); await app.close(); }
  }
});

test('a query value, a link secret and a path in an error are not printed, also when a request fails', async () => {
  const { renderText } = await import('../src/report.js');
  const secrets = ['Xq3vR8nLp2Wz7KdT', 'QzQz7Kv2Tn9Wb', 'Wr7Wq2Zx4Hm', 'Ln3Pq8Vd2Rc6', 'Gm8Rw1', 'LsTkn9Qw3Er5', 'Px4Tk8Mv2Qn6', 'Sg3Rt7Yu1Io5'];
  const pieces = secrets.flatMap((s) => Array.from({ length: s.length - 3 }, (_, i) => s.slice(i, i + 4)));
  // The app answers A's read of the first file; every other request fails with an error that quotes
  // the whole URL, as a fetch implementation may.
  const fetchImpl = async (u, init) => {
    const url = new URL(String(u));
    if ((init?.method ?? 'GET') === 'GET' && url.pathname === '/api/files/f1' && /sid=alice/.test(init?.headers?.cookie ?? '')) return new Response('alice', { status: 200, headers: { 'content-type': 'text/plain', 'x-content-type-options': 'nosniff' } });
    // A's listing answers, without the file: the listing check is not run, and says so.
    if ((init?.method ?? 'GET') === 'GET' && url.pathname === '/api/files' && /sid=alice/.test(init?.headers?.cookie ?? '')) return new Response('{"files":[]}', { status: 200, headers: { 'content-type': 'application/json' } });
    // An error that names another URL, such as a proxy's.
    if (url.pathname === '/api/files/f2') throw new Error(`request to ${url.href} failed via https://proxy.invalid/Px4Tk8Mv2Qn6?sig=Sg3Rt7Yu1Io5`);
    // Some errors quote the whole URL; some only the path and query as URL encoded them.
    throw new Error(url.pathname === '/api/files/f3' ? `failed on ${url.pathname}${url.search}` : `request to ${url.href} failed`);
  };
  const cfg = config('http://127.0.0.1:9', {
    allowWrites: true,
    files: [
      { read: '/api/files/f1?token=QzQz7Kv2Tn9Wb', list: '/api/files?token=LsTkn9Qw3Er5', id: 'f1', writes: [{ method: 'DELETE', path: '/api/files/f1?token=Wr7Wq2Zx4Hm' }] },
      { read: '/api/files/f2?sig=Ln3Pq8Vd2Rc6' },
      { read: '/api/files/f3?k=Ty4 Gm8Rw1' },
    ],
    links: [{ url: '/s/Xq3vR8nLp2Wz7KdT', state: 'revoked' }],
  });
  const r = await prove(cfg, { env: ENV, fetchImpl });
  const out = JSON.stringify(r) + renderText(r);
  for (const piece of pieces) assert.ok(!out.includes(piece), `the output holds ${piece}`);
  assert.ok(out.includes('/api/files/f1?token=...'), 'the query is shown by its keys');
  assert.ok(r.notChecked.some((n) => n.what === 'listing /api/files?token=...'), JSON.stringify(r.notChecked));
  assert.ok(out.includes('https://proxy.invalid'), 'another URL in an error keeps its origin');
  assert.ok(r.proofs.some((p) => /^B DELETE \/api\/files\/f1\?token=\.\.\., then A reads/.test(p.check)), JSON.stringify(r.proofs.map((p) => p.check)));
});

test('a config that is not valid JSON is reported by place, never by its content', async () => {
  const { execFile } = await import('node:child_process');
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const run = (args) => new Promise((resolve) => { execFile(process.execPath, [new URL('../src/cli.js', import.meta.url).pathname, ...args], { env: { ...process.env, ...ENV }, encoding: 'utf8' }, (e, stdout, stderr) => resolve({ code: e?.code ?? 0, out: `${stdout}\n${stderr}` })); });
  const secret = 'Xq3vR8nLp2Wz7KdT'; const value = 'Cv6Bn2Mk9Lj4';
  const pieces = [secret, value].flatMap((s) => Array.from({ length: s.length - 3 }, (_, i) => s.slice(i, i + 4)));
  const dir = mkdtempSync(join(tmpdir(), 'bad-json-'));
  try {
    // JSON.parse quotes the text next to an unexpected token: here, the link's path.
    writeFileSync(join(dir, 'prove.json'), `{"baseUrl":"http://127.0.0.1:9","links":[{"url":/s/${secret},"state":"revoked"}]}`);
    writeFileSync(join(dir, 'filelayer-review.json'), `{"ignore":[{"rule":"FR-U04","why":${value}}]}`);
    for (const args of [['prove', join(dir, 'prove.json')], ['scan', dir]]) {
      const r = await run(args);
      assert.equal(r.code, 2, `${args[0]}: ${r.out}`);
      assert.match(r.out, /not valid JSON|cannot read it as JSON/, r.out);
      for (const piece of pieces) assert.ok(!r.out.includes(piece), `${args[0]}: the output holds ${piece}\n${r.out}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
