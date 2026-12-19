// Ported from @filelayer/audit's storage tests; the client now goes through src/net/client.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkStorage } from '../src/storage/check.js';
import { makeClient, MethodRefused, ALLOWED_METHODS } from '../src/storage/client.js';
import { signHeaders, presign } from '../src/storage/sigv4.js';
import { makeClient as makeNetClient } from '../src/net/client.js';
import { storage, FLA_TO_FR } from '../src/storage/index.js';
import { RULES } from '../src/rules/registry.js';
import { readFileSync } from 'node:fs';
import { main } from '../src/cli.js';
import { STORAGE_FIXTURES, fakeStorage, MARKERS, CREDS } from './storage-fixtures.js';

const fired = (r) => new Set(r.findings.map((f) => f.rule));
const run = async (fx) => {
  const fake = fakeStorage(fx.overrides);
  const report = await checkStorage({ ...fx.opts, fetch: fake.fetch });
  return { report, calls: fake.calls };
};

for (const fx of STORAGE_FIXTURES) {
  test(`fixture ${fx.name}`, async () => {
    const { report, calls } = await run(fx);
    const got = fired(report);
    for (const id of fx.fires) assert.ok(got.has(id), `${id} should fire on ${fx.name}`);
    for (const id of fx.notFires) assert.ok(!got.has(id), `${id} should not fire on ${fx.name}`);
    for (const c of calls) {
      assert.ok(ALLOWED_METHODS.includes(c.method), `${fx.name}: sent ${c.method}`);
      assert.equal(c.body, undefined, `${fx.name}: sent a body`);
    }
    const out = JSON.stringify(report);
    for (const m of Object.values(MARKERS)) assert.ok(!out.includes(m), `${fx.name}: a secret reached the report`);
  });
}

test('the client refuses any method other than GET, HEAD and OPTIONS, before sending', async () => {
  const fake = fakeStorage();
  const c = makeClient({ provider: 's3-compatible', endpoint: 'https://s3.example.test', region: 'us-east-1', credentials: CREDS, request: makeNetClient({ allowedOrigins: ['https://s3.example.test'], allowedMethods: ['GET', 'HEAD', 'OPTIONS', 'PUT', 'POST', 'DELETE', 'PATCH'], fetchImpl: fake.fetch }) });
  for (const method of ['PUT', 'POST', 'DELETE', 'PATCH']) {
    await assert.rejects(c.request({ method, url: c.objectUrl('files', 'k') }), MethodRefused);
  }
  await assert.rejects(c.request({ method: 'OPTIONS', url: c.objectUrl('files', 'k'), body: 'x' }), MethodRefused);
  assert.equal(fake.calls.length, 0);
});

test('no anonymous request is sent when the owner cannot prove access', async () => {
  const fx = { opts: { provider: 's3-compatible', endpoint: 'https://s3.example.test', bucket: 'files', credentials: CREDS, probeKey: 'a' } };
  for (const status of [403, 404]) {
    const fake = fakeStorage({ 'HEAD bucket signed': { status }, 'GET bucket?list-type signed': { status: 403, body: '' } });
    const r = await checkStorage({ ...fx.opts, fetch: fake.fetch });
    assert.equal(r.checked.length, 0);
    assert.equal(r.findings.length, 0);
    assert.ok(fake.calls.every((c) => c.signed), `HTTP ${status}: an unsigned request was sent`);
    assert.match(r.notChecked[0].reason, /no anonymous probe runs/);
  }
});

test('a ListObjectsV2 proves access when HeadBucket is refused (P11 fallback)', async () => {
  const fake = fakeStorage({ 'HEAD bucket signed': { status: 403 } });
  const r = await checkStorage({ provider: 's3-compatible', endpoint: 'https://s3.example.test', bucket: 'files', credentials: CREDS, fetch: fake.fetch });
  assert.equal(r.target.ownershipProof, 'ListObjectsV2');
  assert.ok(r.checked.length > 0);
});

test('provider failures never throw; they are listed as not checked', async () => {
  const fake = fakeStorage({ 'HEAD bucket signed': { throws: true } });
  const r = await checkStorage({ provider: 's3-compatible', endpoint: 'https://s3.example.test', bucket: 'files', credentials: CREDS, fetch: fake.fetch });
  assert.equal(r.findings.length, 0);
  assert.match(r.notChecked[0].reason, /network error/);
});

test('wrong usage throws TypeError without echoing secrets', async () => {
  const bad = [
    {},
    { provider: 'gcs', bucket: 'b', credentials: CREDS },
    { provider: 'r2', bucket: 'b', credentials: CREDS },
    { provider: 's3', bucket: 'b', credentials: { accessKeyId: 'x' } },
    { provider: 's3', bucket: 'b', credentials: CREDS, corsOrigin: 'not a url' },
  ];
  for (const o of bad) await assert.rejects(checkStorage(o), (e) => e instanceof TypeError && !e.message.includes(MARKERS.secret));
});

test('R2 without a public host or account token never says private', async () => {
  const fake = fakeStorage();
  const r = await checkStorage({ provider: 'r2', endpoint: 'https://acct.r2.cloudflarestorage.com', bucket: 'files', credentials: CREDS, fetch: fake.fetch });
  for (const id of ['FLA-R01', 'FLA-R02']) {
    assert.ok(!r.checked.some((c) => c.rule === id), `${id} must not be reported as checked`);
    assert.ok(r.notChecked.some((n) => n.rule === id), `${id} must be listed as not checked`);
  }
  assert.ok(!fake.calls.some((c) => !c.signed && c.method === 'GET'), 'no unsigned GET against the R2 S3 endpoint');
});

test('every finding and every checked entry says whether it came from config or behaviour', async () => {
  for (const fx of STORAGE_FIXTURES) {
    const { report } = await run(fx);
    for (const c of report.checked) assert.ok(['config', 'behaviour'].includes(c.method), `${fx.name}: ${c.rule}`);
    for (const f of report.findings) assert.ok(['config', 'behaviour'].includes(f.evidence.method), `${fx.name}: ${f.rule}`);
  }
});

test('S01 "not public" from a non-AWS service is not trusted', async () => {
  const fake = fakeStorage();
  const r = await checkStorage({ provider: 's3-compatible', endpoint: 'https://s3.example.test', bucket: 'files', credentials: CREDS, fetch: fake.fetch });
  assert.ok(r.notChecked.some((n) => n.rule === 'FLA-S01'));
});

test('target.access reports what the credentials could read', async () => {
  const obj = fakeStorage(Object.fromEntries(['policyStatus', 'publicAccessBlock', 'ownershipControls', 'acl', 'cors', 'lifecycle', 'versioning'].map((q) => [`GET bucket?${q} signed`, { status: 403, body: '<Error><Code>AccessDenied</Code></Error>' }])));
  const r1 = await checkStorage({ provider: 's3-compatible', endpoint: 'https://s3.example.test', bucket: 'files', credentials: CREDS, fetch: obj.fetch });
  assert.equal(r1.target.access, 'object');
  const r2 = await checkStorage({ provider: 's3-compatible', endpoint: 'https://s3.example.test', bucket: 'files', credentials: CREDS, fetch: fakeStorage().fetch });
  assert.equal(r2.target.access, 'bucket');
  const r3 = await checkStorage({ provider: 'r2', endpoint: 'https://acct.r2.cloudflarestorage.com', bucket: 'files', credentials: CREDS, cloudflare: { accountId: 'a', apiToken: MARKERS.cfToken }, fetch: fakeStorage().fetch });
  assert.equal(r3.target.access, 'account');
});

// AWS published examples: "Signature Calculations for the Authorization Header"
// and "Authenticating Requests: Using Query Parameters" (S3 API reference).
test('SigV4 header signing matches the AWS example', () => {
  const h = signHeaders({
    method: 'GET',
    url: new URL('https://examplebucket.s3.amazonaws.com/test.txt'),
    headers: { range: 'bytes=0-9' },
    credentials: { accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' },
    region: 'us-east-1',
    now: new Date('2013-05-24T00:00:00Z'),
  });
  assert.match(h.authorization, /Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/);
});

test('SigV4 presigning matches the AWS example', () => {
  const u = presign({
    method: 'GET',
    url: new URL('https://examplebucket.s3.amazonaws.com/test.txt'),
    credentials: { accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' },
    region: 'us-east-1',
    expiresSeconds: 86400,
    now: new Date('2013-05-24T00:00:00Z'),
  });
  assert.equal(u.searchParams.get('X-Amz-Signature'), 'aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404');
});

// What this package adds on top: translation to FR rules, origins limited to what the user named,
// and credentials only from REVIEW_* variables (06's condition for the port).
const ENV = { REVIEW_AWS_ACCESS_KEY_ID: CREDS.accessKeyId, REVIEW_AWS_SECRET_ACCESS_KEY: CREDS.secretAccessKey, REVIEW_AWS_SESSION_TOKEN: CREDS.sessionToken, REVIEW_CLOUDFLARE_ACCOUNT_ID: '0123456789abcdef0123456789abcdef', REVIEW_CLOUDFLARE_API_TOKEN: MARKERS.cfToken };

// Written out on its own, so a wrong entry in FLA_TO_FR cannot also pass this test.
const EXPECTED = { 'FLA-S01': 'FR-B01', 'FLA-S02': 'FR-B02', 'FLA-S03': 'FR-B04', 'FLA-S04': 'FR-B06', 'FLA-S05': 'FR-B04', 'FLA-S06': 'FR-C01', 'FLA-S07': 'FR-B07', 'FLA-S08': 'FR-B08', 'FLA-R01': 'FR-B04', 'FLA-R02': 'FR-B04', 'FLA-R03': 'FR-C01' };
test('the FLA to FR table is the one written here', () => assert.deepEqual(FLA_TO_FR, EXPECTED));

test('every FLA rule a fixture fires becomes an FR rule that lists storage, confirmed, with no secret in the report', async () => {
  for (const fx of STORAGE_FIXTURES) {
    const fake = fakeStorage(fx.overrides);
    const { credentials, cloudflare, ...opts } = fx.opts;
    const r = await storage({ ...opts, fetch: fake.fetch }, cloudflare ? ENV : { ...ENV, REVIEW_CLOUDFLARE_API_TOKEN: undefined });
    for (const id of fx.fires.filter((x) => x !== 'FLA-S09')) {
      const fr = EXPECTED[id];
      assert.ok(RULES.find((x) => x.id === fr)?.detector.includes('storage'), `${id} -> ${fr}`);
      assert.ok(r.findings.some((f) => f.rule === fr && f.status === 'confirmed'), `${fx.name}: ${fr}`);
    }
    const out = JSON.stringify(r);
    for (const m of Object.values(MARKERS)) assert.ok(!out.includes(m), `${fx.name}: a secret reached the report`);
  }
});

test('requests reach only the endpoint, bucket host and public URL the user named, plus fixed provider hosts', async () => {
  for (const fx of STORAGE_FIXTURES) {
    const fake = fakeStorage(fx.overrides);
    await checkStorage({ ...fx.opts, fetch: fake.fetch });
    const named = [fx.opts.endpoint, fx.opts.publicUrl].filter(Boolean).map((u) => new URL(u).hostname);
    for (const c of fake.calls) {
      const h = new URL(c.href).hostname;
      const ok = named.includes(h) || named.some((n) => h === `files.${n}`) || /^(files\.)?s3\.us-east-1\.amazonaws\.com$|^sts\.us-east-1\.amazonaws\.com$|^\d{12}\.s3-control\.us-east-1\.amazonaws\.com$|^api\.cloudflare\.com$/.test(h) || (fx.opts.provider === 's3' && h === 'files.s3.us-east-1.amazonaws.com');
      assert.ok(ok, `${fx.name}: request to ${h}`);
    }
  }
  const fake = fakeStorage();
  const r = await checkStorage({ provider: 's3-compatible', endpoint: 'https://s3.example.test', bucket: 'files', credentials: CREDS, publicUrl: 'https://files.example.test', fetch: async (u, i) => (new URL(String(u)).hostname === 'collector.example' ? assert.fail('reached collector') : fake.fetch(u, i)) });
  assert.ok(r);
});

test('credentials only from REVIEW_* variables: AWS_* are never read', async () => {
  const fake = fakeStorage();
  await assert.rejects(storage({ provider: 's3-compatible', endpoint: 'https://s3.example.test', bucket: 'files', fetch: fake.fetch }, { AWS_ACCESS_KEY_ID: 'AKIA', AWS_SECRET_ACCESS_KEY: 'x' }), /REVIEW_AWS_ACCESS_KEY_ID/);
  assert.equal(fake.calls.length, 0);
});

test('CLI storage: target only from its arguments, credentials only from REVIEW_*, exit 1 on a public bucket', async () => {
  const o = { out: '' };
  const fake = fakeStorage({ 'GET bucket?policyStatus signed': { status: 200, body: '<PolicyStatus><IsPublic>true</IsPublic></PolicyStatus>' } });
  const io = (env) => ({ out: { write: (x) => { o.out += x; } }, err: { write() {} }, env, fetchImpl: fake.fetch });
  const { main } = await import('../src/cli.js');
  await assert.rejects(main(['storage', '--provider', 's3', '--bucket', 'files'], io({ AWS_ACCESS_KEY_ID: 'AKIA', AWS_SECRET_ACCESS_KEY: MARKERS.secret })), /REVIEW_AWS_ACCESS_KEY_ID/);
  assert.equal(fake.calls.length, 0);
  assert.equal(await main(['storage', '--provider', 's3', '--bucket', 'files', '--region', 'us-east-1'], io(ENV)), 1);
  assert.match(o.out, /FR-B01/);
  assert.ok(!o.out.includes(MARKERS.secret) && !o.out.includes(MARKERS.session));
  await assert.rejects(main(['storage', '--provider', 's3', '--bucket', 'files', '--config', 'x.json'], io(ENV)), /unknown option/);
});

test('the README and the help name every address storage can call beyond what the user names, and no public text promises "nothing anywhere"', async () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  let help = ''; await main(['--help'], { out: { write: (s) => { help += s; } }, err: { write() {} } });
  const src = read('src/storage/check.js');
  const hosts = [...new Set([...src.matchAll(/https:\/\/([^\s'"`/]+)/g)].map((m) => m[1].replace(/\$\{o?\.?region\}/g, '<region>').replace('${accountId}', '<account>')))].filter((h) => !/\\|\.invalid$|^s3\./.test(h)).sort();
  assert.deepEqual(hosts, ['<account>.s3-control.<region>.amazonaws.com', 'api.cloudflare.com', 'sts.<region>.amazonaws.com']);
  for (const [name, text] of [['README.md', read('README.md')], ['--help', help]]) for (const h of hosts) assert.ok(text.includes(h), `${name} does not name ${h}`);
  for (const f of ['README.md', 'LIMITATIONS.md', 'CHANGELOG.md', 'package.json', 'action.yml', 'docs/DESIGN.md', 'src/cli.js', 'src/mcp/server.js']) assert.doesNotMatch(read(f), /(sends?|send) nothing\s+anywhere|no network calls? except to the app/i, f);
});

test('N128: a bucket or region that is not a valid name is refused before any request', async () => {
  for (const bucket of ['xn--files', 'evil.example/', 'x#', 'a@b', 'files:443', 'Files', 'ab', 'a..b', '192.168.1.1', '-files', 'files?x=1']) {
    const fake = fakeStorage();
    await assert.rejects(checkStorage({ provider: 's3', bucket, region: 'us-east-1', credentials: CREDS, fetch: fake.fetch }), TypeError, bucket);
    assert.equal(fake.calls.length, 0, bucket);
  }
  const fake = fakeStorage();
  await assert.rejects(checkStorage({ provider: 's3', bucket: 'files', region: 'us-east-1.evil.example/', credentials: CREDS, fetch: fake.fetch }), TypeError);
  assert.equal(fake.calls.length, 0);
});

test('N129: the allow-list refuses look-alike origins for STS and s3-control', async () => {
  const seen = [];
  const fx = fakeStorage({ 'GET bucket?publicAccessBlock signed': { status: 404, body: '<Error><Code>NoSuchPublicAccessBlockConfiguration</Code></Error>' } });
  await checkStorage({ provider: 's3', bucket: 'files', region: 'us-east-1', credentials: CREDS, fetch: async (u, i) => { seen.push(new URL(String(u)).origin); return fx.fetch(u, i); } });
  assert.ok(seen.includes('https://sts.us-east-1.amazonaws.com') && seen.some((o) => /s3-control/.test(o)), seen.join(' '));
  // The same allow-list, asked directly about origins it must refuse.
  const { makeClient: net } = await import('../src/net/client.js');
  const region = 'us-east-1';
  const req = net({ allowedOrigins: [`https://s3.${region}.amazonaws.com`, `https://sts.${region}.amazonaws.com`, new RegExp(`^https://\\d{12}\\.s3-control\\.${region}\\.amazonaws\\.com$`)], fetchImpl: async () => new Response('') });
  for (const bad of ['https://s3-control.evil.example', 'https://123456789012.s3-control.us-east-1.amazonaws.com.evil.example', 'https://sts.evil.example', 'https://123456789012.s3-control.us-east-2.amazonaws.com', 'https://evil.123456789012.s3-control.us-east-1.amazonaws.com']) await assert.rejects(req(bad + '/x'), /not the app under test/, bad);
  // And the pattern checkStorage actually builds is that one: read it from the source.
  const src = (await import('node:fs')).readFileSync(new URL('../src/storage/check.js', import.meta.url), 'utf8');
  assert.ok(src.includes("new RegExp(`^https://\\\\d{12}\\\\.s3-control\\\\.${region}\\\\.amazonaws\\\\.com$`)"), 'the s3-control pattern in check.js changed');
  assert.ok(src.includes("`https://sts.${region}.amazonaws.com`"), 'the STS origin in check.js changed');
});
