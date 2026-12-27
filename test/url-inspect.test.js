// The URL inspector (D196 item 8): what each pasted signed URL states, field by field, offline, and
// never the parts that identify a file or grant access: signature, session token, path, access key
// id, account in a credential, file name in a disposition.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectUrl } from '../src/url/inspect.js';
import { analyzeUrls } from '../src/url/analyze.js';
import { renderText } from '../src/report.js';
import { renderMarkdown } from '../src/format.js';

const now = new Date('2026-12-17T11:00:00Z');
const SECRETS = ['SIGSECRET', 'SESSIONSECRET', 'AZSIG', 'GSIG', 'JWTSIG', 'AKIAABCDEFGHIJKLMNOP', 'ASIAABCDEFGHIJKLMNOP', 'secret-report', 'private-file', 'payroll', 'users/1', 'sa@p.iam', 'sa%40p'];
const payload = Buffer.from(JSON.stringify({ iat: 1797400000, exp: 1797403600 })).toString('base64url');
const URLS = {
  s3put: 'https://b.s3.amazonaws.com/users/1/secret-report.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIAABCDEFGHIJKLMNOP%2F20261217%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20261217T100000Z&X-Amz-Expires=300&X-Amz-SignedHeaders=content-length%3Bhost&x-id=PutObject&X-Amz-Security-Token=SESSIONSECRET&X-Amz-Signature=SIGSECRET',
  s3get: 'https://b.s3.amazonaws.com/users/1/secret-report.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=ASIAABCDEFGHIJKLMNOP%2F20261217%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20261217T100000Z&X-Amz-Expires=7200&X-Amz-SignedHeaders=host&response-content-type=image%2Fsvg%2Bxml%3B%20charset%3Dutf-8&response-content-disposition=inline%3B%20filename%3Dpayroll.svg&X-Amz-Signature=SIGSECRET',
  r2: 'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/files/private-file.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=0123456789abcdef%2F20261217%2Fauto%2Fs3%2Faws4_request&X-Amz-Date=20261217T100000Z&X-Amz-Expires=60&X-Amz-SignedHeaders=host&X-Amz-Signature=SIGSECRET',
  v2: 'https://b.s3.amazonaws.com/users/1/secret-report.pdf?AWSAccessKeyId=AKIAABCDEFGHIJKLMNOP&Expires=1797500000&Signature=SIGSECRET',
  azure: 'https://acct.blob.core.windows.net/c/private-file.docx?sv=2022-11-02&st=2026-12-17T10:00:00Z&se=2026-12-18T10:00:00Z&sp=rwd&sr=b&rscd=attachment%3B%20filename%3Dpayroll.xlsx&sig=AZSIG',
  supabase: `https://p.supabase.co/storage/v1/object/sign/docs/private-file.pdf?token=eyJhbGciOiJIUzI1NiJ9.${payload}.JWTSIG`,
  gcs: 'https://storage.googleapis.com/b/private-file.txt?X-Goog-Algorithm=GOOG4-HMAC-SHA256&X-Goog-Credential=sa%40p.iam.gserviceaccount.com%2F20261217%2Fauto%2Fstorage%2Fgoog4_request&X-Goog-Date=20261217T100000Z&X-Goog-Expires=900&X-Goog-SignedHeaders=host&response-content-type=text%2Fhtml&X-Goog-Signature=GSIG',
};

test('S3 Signature Version 4 upload: operation, times, algorithm, key kind, signed headers', () => {
  const i = inspectUrl(URLS.s3put, { now, label: 'URL 1' });
  assert.equal(i.provider, 'S3 (Signature Version 4)');
  assert.equal(i.operation, 'PutObject');
  assert.equal(i.signedAt, '2026-12-17T10:00:00.000Z');
  assert.equal(i.expiresAt, '2026-12-17T10:05:00.000Z');
  assert.equal(i.lifetimeSeconds, 300);
  assert.equal(i.secondsLeft, -3300);
  assert.equal(i.algorithm, 'AWS4-HMAC-SHA256');
  assert.match(i.key, /^long-term IAM user access key/);
  assert.deepEqual(i.signedHeaders, ['content-length', 'host']);
  assert.deepEqual(i.removed.sort(), ['x-amz-security-token', 'x-amz-signature']);
});

test('S3 download that forces a type: content type without parameters, disposition type without the file name', () => {
  const i = inspectUrl(URLS.s3get, { now });
  assert.equal(i.answerContentType, 'image/svg+xml');
  assert.equal(i.answerDisposition, 'inline');
  assert.match(i.key, /^temporary credentials/);
  assert.equal(i.operation, null);
});

test('R2, Signature Version 2, Azure, Supabase and Google Cloud Storage each say what their URL states', () => {
  const r2 = inspectUrl(URLS.r2, { now });
  assert.equal(r2.provider, 'Cloudflare R2'); assert.equal(r2.lifetimeSeconds, 60); assert.match(r2.key, /R2 does not show/);
  const v2 = inspectUrl(URLS.v2, { now });
  assert.equal(v2.provider, 'S3 (Signature Version 2)'); assert.equal(v2.signedAt, null); assert.equal(v2.lifetimeSeconds, null); assert.ok(v2.expiresAt);
  const az = inspectUrl(URLS.azure, { now });
  assert.equal(az.provider, 'Azure Blob Storage'); assert.equal(az.signedAt, null); assert.equal(az.startsAt, '2026-12-17T10:00:00.000Z');
  assert.equal(az.lifetimeSeconds, 86400); assert.equal(az.operation, 'read, write, delete'); assert.equal(az.key, 'the storage account key'); assert.equal(az.answerDisposition, 'attachment');
  const sb = inspectUrl(URLS.supabase, { now });
  assert.equal(sb.provider, 'Supabase Storage'); assert.equal(sb.lifetimeSeconds, 3600); assert.equal(sb.operation, 'download');
  const gcs = inspectUrl(URLS.gcs, { now });
  assert.equal(gcs.provider, 'Google Cloud Storage'); assert.equal(gcs.key, 'an HMAC key (long-term)'); assert.equal(gcs.lifetimeSeconds, 900); assert.equal(gcs.answerContentType, 'text/html');
});

test('a line that is not a signed URL says so and states nothing', () => {
  assert.deepEqual(inspectUrl('not a url'), { label: 'URL', provider: null, problem: 'not an absolute URL' });
  assert.equal(inspectUrl('https://example.test/a.pdf').problem, 'not a recognised signed URL');
});

test('no signature, session token, path, key id, account or file name in the JSON, text or Markdown report', () => {
  const r = analyzeUrls(Object.values(URLS), { now });
  assert.equal(r.urls.length, Object.keys(URLS).length);
  for (const out of [JSON.stringify(r), renderText(r), renderMarkdown(r)])
    for (const s of SECRETS) assert.ok(!out.includes(s), `${s} reached the report`);
});

test('text and Markdown have a "What each URL says" section with one entry per URL', () => {
  const r = analyzeUrls([URLS.s3put, URLS.azure], { now });
  const text = renderText(r);
  assert.match(text, /What each URL says\n  URL 1 \(S3 \(Signature Version 4\), b\.s3\.amazonaws\.com\)\n    operation: PutObject/);
  assert.match(text, /URL 2 \(Azure Blob Storage[^\n]*\n    operation: read, write, delete\n    valid from: 2026-12-17T10:00:00\.000Z/);
  const md = renderMarkdown(r);
  assert.match(md, /### What each URL says\n\n- URL 1 \(S3/);
});

test('the schema describes urls, with the fields inspectUrl returns', () => {
  const schema = JSON.parse(readFileSync(new URL('../schema/report.schema.json', import.meta.url), 'utf8'));
  const props = Object.keys(schema.properties.urls.items.properties);
  for (const k of Object.keys(inspectUrl(URLS.azure, { now }))) assert.ok(props.includes(k), k);
});

// 06's review of PR 2 (27 December 2026), I1-I6: each test below fails with its fix taken out.
import { stripSecrets } from '../src/url/sanitize.js';
const s3 = (q, host = 'b.s3.amazonaws.com') => `https://${host}/k?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIAABCDEFGHIJKLMNOP%2F20261217%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20261217T100000Z&X-Amz-Expires=300&X-Amz-SignedHeaders=host&X-Amz-Signature=SIGSECRET${q}`;
const gcsU = (q) => `https://storage.googleapis.com/b/k?X-Goog-Credential=x&X-Goog-Date=20261217T100000Z&X-Goog-SignedHeaders=host&X-Goog-Signature=GSIG${q}`;
const azU = (q) => `https://acct.blob.core.windows.net/c/k?sp=r&sig=AZSIG${q}`;
const outputs = (urls) => { const r = analyzeUrls(urls, { now }); return [JSON.stringify(r), renderText(r), renderMarkdown(r)]; };

test('I1: a value copied from the URL cannot forge a line, carry an escape or arrive whole at 10 MB', () => {
  const forged = '%0A%20%20%20%20ends%3A%20FORGED';
  const urls = [
    s3(`&x-id=GetObject${forged}`),
    s3(`&x-id=GetObject%1b%5B31mFORGED`),
    s3(`&response-content-type=text%2Fhtml${forged}`).replace('X-Amz-Algorithm=AWS4-HMAC-SHA256', `X-Amz-Algorithm=AWS4${forged}`).replace('SignedHeaders=host', `SignedHeaders=host%3Bx${forged}`),
    gcsU(`&X-Goog-Algorithm=GOOG4-HMAC-SHA256${forged}&X-Goog-Expires=60`),
    azU(`&sv=2022-11-02${forged}&se=2026-12-18T10:00:00Z&rsct=text%2Fplain${forged}&sp=rq%0A`),
    s3('', 'x`y*z.s3.amazonaws.com'),
  ];
  for (const out of outputs(urls)) {
    assert.ok(!out.includes('FORGED'), 'a forged value reached the report');
    assert.ok(!out.includes('\x1b') && !out.includes('\\u001b'), 'an escape reached the report');
    assert.ok(!out.includes('x`y'), 'a host outside the whitelist reached the report');
  }
  const i = inspectUrl(urls[0], { now });
  assert.equal(i.operation, '(unrecognised)');
  assert.equal(inspectUrl(urls[2], { now }).algorithm, '(unrecognised)');
  assert.deepEqual(inspectUrl(urls[2], { now }).signedHeaders, ['host', '(unrecognised)']);
  assert.equal(inspectUrl(urls[2], { now }).answerContentType, '(unrecognised)');
  assert.match(inspectUrl(urls[4], { now }).algorithm, /service version \(unrecognised\)$/);
  assert.equal(inspectUrl(urls[5], { now }).host, '(unrecognised)');
  const big = 'A'.repeat(10 * 1024 * 1024);
  for (const out of outputs([s3(`&x-id=${big}`), s3(`&response-content-type=text%2F${big}`), s3('').replace('SignedHeaders=host', `SignedHeaders=${'a;'.repeat(5e5)}`), `https://acct.blob.core.windows.net/c/k?sp=${'r'.repeat(1e6)}w&sv=2022-11-02&se=2026-12-18T10:00:00Z&sig=AZSIG`]))
    assert.ok(out.length < 20000, `a ${out.length}-character report from four URLs`);
  assert.equal(inspectUrl(s3('&x-id=PutObject'), { now }).operation, 'PutObject');
});

test('I2: a secret name with TAB, CR or LF inside is still removed, and its value is nowhere', () => {
  const urls = [s3('').replace('X-Amz-Signature=SIGSECRET', 'X-Amz-Sig\tnature=SECRETX'), s3('&X-Amz-Security-To\nken=SECRETY'), `https://acct.blob.core.windows.net/c/k?sv=2022-11-02&se=2026-12-18T10:00:00Z&sp=r&si\tg=SECRETZ`, s3('&X-Amz-Signa\r\nture=SECRETW')];
  assert.deepEqual(stripSecrets(urls[0]).removed, ['x-amz-signature']);
  assert.deepEqual(stripSecrets(urls[1]).removed, ['x-amz-signature', 'x-amz-security-token']);
  assert.deepEqual(stripSecrets(urls[2]).removed, ['sig']);
  assert.deepEqual(stripSecrets(urls[3]).removed, ['x-amz-signature', 'x-amz-signature']);
  for (const u of urls) for (const s of ['SECRETX', 'SECRETY', 'SECRETZ', 'SECRETW']) assert.ok(!stripSecrets(u).url.includes(s), s);
  for (const out of outputs(urls)) for (const s of ['SECRETX', 'SECRETY', 'SECRETZ', 'SECRETW']) assert.ok(!out.includes(s), `${s} reached the report`);
  assert.equal(inspectUrl(urls[2], { now }).provider, 'Azure Blob Storage');
});

test('I3: an impossible X-Amz-Date or X-Goog-Date is not a date', () => {
  for (const d of ['20261317T100000Z', '20260230T100000Z', '20261217T240000Z', '20261217T106000Z']) {
    assert.equal(inspectUrl(s3('').replace('20261217T100000Z', d), { now }).signedAt, null, d);
    assert.equal(inspectUrl(gcsU('&X-Goog-Algorithm=GOOG4-RSA-SHA256&X-Goog-Expires=60').replace('20261217T100000Z', d), { now }).signedAt, null, d);
    assert.ok(analyzeUrls([s3('').replace('20261217T100000Z', d)], { now }).notChecked.some((n) => /lifetime/.test(n.what)), d);
  }
  assert.equal(inspectUrl(s3(''), { now }).signedAt, '2026-12-17T10:00:00.000Z');
});

test('I4: Azure st and se are read only as UTC ISO 8601, never in the machine\'s time zone', () => {
  for (const se of ['1', '2026-12-18T10:00:00', '2026-12-18T10:00', '2026-13-01', '2026-12-18T10:00:00%2B01:00', 'Dec 18 2026']) {
    assert.equal(inspectUrl(azU(`&sv=2022-11-02&se=${se}`), { now }).expiresAt, null, se);
    assert.ok(analyzeUrls([azU(`&sv=2022-11-02&se=${se}`)], { now }).notChecked.some((n) => /se \(expiry\)/.test(n.reason)), se);
  }
  assert.equal(inspectUrl(azU('&sv=2022-11-02&st=2026-12-17T10:00Z&se=2026-12-18'), { now }).expiresAt, '2026-12-18T00:00:00.000Z');
  assert.equal(inspectUrl(azU('&sv=2022-11-02&st=2026-12-17T10:00Z&se=2026-12-18'), { now }).startsAt, '2026-12-17T10:00:00.000Z');
  assert.equal(inspectUrl(azU('&sv=2022-11-02&se=2026-12-18T10:00:00.1234567Z'), { now }).expiresAt, '2026-12-18T10:00:00.123Z');
});

test('I5: a V4 expiry above seven days says the URL is not valid, not how long it lives', () => {
  const s = inspectUrl(s3('').replace('X-Amz-Expires=300', 'X-Amz-Expires=31536000'), { now });
  assert.equal(s.expiresAt, null); assert.equal(s.lifetimeSeconds, null);
  assert.match(s.problem, /X-Amz-Expires is 31536000 seconds, above the 604800 \(7 days\) Signature Version 4 allows/);
  const text = renderText(analyzeUrls([s3('').replace('X-Amz-Expires=300', 'X-Amz-Expires=31536000')], { now }));
  assert.match(text, /ends: never valid: X-Amz-Expires is 31536000/);
  assert.ok(!/valid for: 365 days/.test(text));
  const g = inspectUrl(gcsU('&X-Goog-Algorithm=GOOG4-RSA-SHA256&X-Goog-Expires=604801'), { now });
  assert.equal(g.expiresAt, null); assert.match(g.problem, /X-Goog-Expires is 604801 seconds/);
  assert.equal(inspectUrl(s3('').replace('X-Amz-Expires=300', 'X-Amz-Expires=604800'), { now }).lifetimeSeconds, 604800);
});

test('I6: an unknown X-Goog-Algorithm is unrecognised, and X-Amz on a Google host is not called S3', () => {
  const g = inspectUrl(gcsU('&X-Goog-Algorithm=GOOG4-FOO-SHA256&X-Goog-Expires=60'), { now });
  assert.equal(g.algorithm, '(unrecognised)'); assert.equal(g.key, '(unrecognised)');
  const r = analyzeUrls([gcsU('&X-Goog-Algorithm=GOOG4-FOO-SHA256&X-Goog-Expires=60')], { now });
  assert.ok(!JSON.stringify(r).includes('service account'));
  assert.equal(inspectUrl(gcsU('&X-Goog-Algorithm=GOOG4-RSA-SHA256&X-Goog-Expires=60'), { now }).key, 'a service account (RSA)');
  for (const host of ['storage.googleapis.com', 'bkt.storage.googleapis.com']) {
    const i = inspectUrl(s3('', host), { now });
    assert.equal(i.provider, 'Google Cloud Storage (S3-compatible signature)');
    assert.ok(!/AWS|IAM/.test(i.key) || /do not apply/.test(i.key), i.key);
    for (const out of outputs([s3('', host)])) assert.ok(!out.includes('S3 (Signature Version 4)'), host);
  }
});

test('an epoch Date cannot hold is not a date, and does not throw', () => {
  const p = Buffer.from(JSON.stringify({ iat: 1e20, exp: 1e20 })).toString('base64url');
  const urls = [`https://p.supabase.co/storage/v1/object/sign/d/k?token=eyJhbGciOiJIUzI1NiJ9.${p}.JWTSIG`, 'https://b.s3.amazonaws.com/k?AWSAccessKeyId=AKIAABCDEFGHIJKLMNOP&Expires=99999999999999&Signature=S'];
  assert.doesNotThrow(() => outputs(urls));
  assert.equal(inspectUrl(urls[0], { now }).expiresAt, null);
});

// A V4 URL above 7 days is refused by the storage: the URL check says it is not valid, and does not
// report it as long-lived (FR-U01), the same as the inspector (06 on PR 2, after I5).
test('url -: a Signature Version 4 or GCS V4 URL above 604800 seconds is not valid, not FR-U01', () => {
  for (const u of [
    'https://b.s3.amazonaws.com/k?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=ASIAABCDEFGHIJKLMNOP%2F20261217%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20261217T100000Z&X-Amz-Expires=31536000&X-Amz-SignedHeaders=host&X-Amz-Signature=S',
    'https://storage.googleapis.com/b/k?X-Goog-Algorithm=GOOG4-HMAC-SHA256&X-Goog-Credential=GOOGABC%2F20261217%2Fauto%2Fstorage%2Fgoog4_request&X-Goog-Date=20261217T100000Z&X-Goog-Expires=31536000&X-Goog-SignedHeaders=host&X-Goog-Signature=S',
  ]) {
    const r = analyzeUrls([u], { now });
    assert.ok(!r.findings.some((f) => f.rule === 'FR-U01'), u);
    assert.match(renderText(r), /so the URL is not valid/);
  }
});
