import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { analyzeUrls } from '../src/url/analyze.js';
import { main } from '../src/cli.js';

const now = new Date('2026-12-17T11:00:00Z');
const v4 = (extra = '', key = 'AKIAABCDEFGHIJKLMNOP', exp = 300, host = 'b.s3.amazonaws.com') => `https://${host}/users/1/a.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=${key}%2F20261217%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20261217T100000Z&X-Amz-Expires=${exp}&X-Amz-SignedHeaders=host&X-Amz-Security-Token=SESSIONSECRET&X-Amz-Signature=SIGSECRET${extra}`;
const rules = (urls) => analyzeUrls(urls, { now }).findings.map((f) => f.rule).sort();

test('lifetime over one hour is FR-U01; one hour or less is not', () => {
  assert.deepEqual(rules([v4('', 'ASIAABCDEFGHIJKLMNOP', 604800)]), ['FR-U01']);
  assert.deepEqual(rules([v4('', 'ASIAABCDEFGHIJKLMNOP', 3600)]), []);
});

test('long-term key is FR-U05; temporary is a note', () => {
  assert.deepEqual(rules([v4()]), ['FR-U05']);
  const r = analyzeUrls([v4('', 'ASIAABCDEFGHIJKLMNOP')], { now });
  assert.equal(r.findings.length, 0); assert.ok(r.notes.some((n) => /temporary credentials/.test(n)));
});

test('an inline type that runs is FR-T01 unless the URL also forces attachment', () => {
  assert.deepEqual(rules([v4('&response-content-type=image%2Fsvg%2Bxml', 'ASIAABCDEFGHIJKLMNOP')]), ['FR-T01']);
  assert.deepEqual(rules([v4('&response-content-type=text%2Fhtml&response-content-disposition=attachment', 'ASIAABCDEFGHIJKLMNOP')]), []);
});

test('a presigned PUT without a signed content-length is FR-U03', () => {
  assert.deepEqual(rules([v4('&x-id=PutObject', 'ASIAABCDEFGHIJKLMNOP')]), ['FR-U03']);
  assert.deepEqual(rules([v4('&x-id=PutObject', 'ASIAABCDEFGHIJKLMNOP').replace('SignedHeaders=host', 'SignedHeaders=content-length%3Bhost')]), []);
});

test('Signature Version 2 is FR-U06, and its lifetime is listed as not checked', () => {
  const r = analyzeUrls(['https://b.s3.amazonaws.com/k?AWSAccessKeyId=ASIAABCDEFGHIJKLMNOP&Expires=1797500000&Signature=SIGSECRET'], { now });
  assert.deepEqual(r.findings.map((f) => f.rule), ['FR-U06']);
  assert.ok(r.notChecked.some((n) => /Signature Version 2 does not record/.test(n.reason)));
});

test('Supabase token: lifetime from the token; GCS recognised but not analysed; junk is not checked', () => {
  const payload = Buffer.from(JSON.stringify({ iat: 1797400000, exp: 1797400000 + 30 * 86400 })).toString('base64url');
  const r = analyzeUrls([`https://p.supabase.co/storage/v1/object/sign/docs/a.pdf?token=eyJhbGciOiJIUzI1NiJ9.${payload}.JWTSIGSECRET`, 'https://storage.googleapis.com/b/k?X-Goog-Algorithm=x&X-Goog-Signature=GSIG', 'not a url'], { now });
  assert.deepEqual(r.findings.map((f) => f.rule), ['FR-U01']);
  assert.ok(r.notChecked.some((n) => /Google Cloud Storage/.test(n.reason)));
  assert.ok(r.notChecked.some((n) => /not an absolute URL/.test(n.reason)));
  assert.ok(!JSON.stringify(r).includes('JWTSIGSECRET') && !JSON.stringify(r).includes('GSIG'));
});

test('no signature, session token or key id ever reaches the report', () => {
  const all = JSON.stringify(analyzeUrls([v4('&x-id=PutObject&response-content-type=text%2Fhtml', 'AKIAABCDEFGHIJKLMNOP', 604800)], { now }));
  for (const s of ['SIGSECRET', 'SESSIONSECRET', 'AKIAABCDEFGHIJKLMNOP', 'users/1/a.pdf']) assert.ok(!all.includes(s), s);
});

test('CLI: url reads standard input only and exits 1 on a finding at or above --fail-on', async () => {
  const o = { out: '' };
  const io = (text) => ({ out: { write: (s) => { o.out += s; } }, err: { write() {} }, stdin: Readable.from([text]) });
  await assert.rejects(main(['url', v4()], io('')), /standard input only/);
  assert.equal(await main(['url', '-', '--fail-on', 'medium'], io(v4('', 'AKIAABCDEFGHIJKLMNOP', 604800) + '\n')), 1);
  assert.ok(!o.out.includes('SIGSECRET') && o.out.includes('FR-U01'));
});

test('stripSecrets removes every signature and session token before parsing; Azure is recognised only after it', async () => {
  const { stripSecrets } = await import('../src/url/sanitize.js');
  const { url, removed } = stripSecrets('https://h/k?X-Amz-Signature=S1&x-amz-security-token=S2&Signature=S3&X-Goog-Signature=S4&sig=S5&token=a.b.S6&keep=1#frag');
  assert.equal(url, 'https://h/k?token=a.b&keep=1');
  assert.deepEqual(removed.sort(), ['sig', 'signature', 'token signature', 'x-amz-security-token', 'x-amz-signature', 'x-goog-signature']);
  const r = analyzeUrls(['https://acct.blob.core.windows.net/c/k?sv=2024-01-01&se=2027-01-01&sp=r&sig=AZSIG'], { now });
  assert.ok(r.notChecked.some((n) => /Azure Blob Storage/.test(n.reason)), JSON.stringify(r.notChecked));
});
