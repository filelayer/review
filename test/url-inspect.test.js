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
