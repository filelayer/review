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

test('Supabase token: lifetime from the token; junk is not checked', () => {
  const payload = Buffer.from(JSON.stringify({ iat: 1797400000, exp: 1797400000 + 30 * 86400 })).toString('base64url');
  const r = analyzeUrls([`https://p.supabase.co/storage/v1/object/sign/docs/a.pdf?token=eyJhbGciOiJIUzI1NiJ9.${payload}.JWTSIGSECRET`, 'https://storage.googleapis.com/b/k?X-Goog-Algorithm=x&X-Goog-Signature=GSIG', 'not a url'], { now });
  assert.deepEqual(r.findings.map((f) => f.rule), ['FR-U01']);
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
  assert.ok(r.findings.length && r.findings.every((f) => /Azure Blob Storage/.test(f.evidence)), JSON.stringify(r.findings));
  const nosig = analyzeUrls(['https://acct.blob.core.windows.net/c/k?sv=2024-01-01&se=2027-01-01&sp=r'], { now });
  assert.equal(nosig.findings.length, 0); assert.ok(nosig.notChecked.some((n) => /not a recognised signed URL/.test(n.reason)));
});

// Google Cloud Storage and Azure. Each check in URL_CHECKS has one bad URL here that raises its rule,
// and that stops raising it when that check alone is switched off. The list of checks is read from
// the code, so a check added without a bad URL fails the first test.
import { URL_CHECKS } from '../src/url/analyze.js';
const EMAIL = 'signer%40proj-123.iam.gserviceaccount.com';
const gcs4 = ({ alg = 'GOOG4-RSA-SHA256', cred = EMAIL, exp = 300, extra = '' } = {}) => `https://storage.googleapis.com/bkt/users/1/a.pdf?X-Goog-Algorithm=${alg}&X-Goog-Credential=${cred}%2F20261217%2Fauto%2Fstorage%2Fgoog4_request&X-Goog-Date=20261217T100000Z&X-Goog-Expires=${exp}&X-Goog-SignedHeaders=host&X-Goog-Signature=GSIGSECRET${extra}`;
const az = (q) => `https://acct.blob.core.windows.net/files/users/1/a.pdf?sv=2024-11-04&sr=b&${q}&sig=AZSIGSECRET`;
const USER_DELEGATION = 'skoid=00000000-1111-2222-3333-444444444444&sktid=55555555-6666-7777-8888-999999999999&skt=2026-12-17T10:00:00Z&ske=2026-12-18T10:00:00Z&sks=b&skv=2024-11-04';
const BAD = {
  'gcs/lifetime': gcs4({ exp: 604800 }),
  'gcs/hmac-key': gcs4({ alg: 'GOOG4-HMAC-SHA256', cred: 'GOOG1EXAMPLEHMACACCESSID' }),
  'gcs/v2': `https://storage.googleapis.com/bkt/a.pdf?GoogleAccessId=${EMAIL}&Expires=1797500000&Signature=GSIGSECRET`,
  'gcs/inline-type': gcs4({ extra: '&response-content-type=text%2Fhtml' }),
  'azure/lifetime': az(`st=2026-12-17T10:00:00Z&se=2027-03-17T10:00:00Z&sp=r&${USER_DELEGATION}`),
  'azure/account-key': az('st=2026-12-17T10:00:00Z&se=2026-12-17T10:30:00Z&sp=r'),
  'azure/write': az(`st=2026-12-17T10:00:00Z&se=2026-12-17T10:30:00Z&sp=cw&${USER_DELEGATION}`),
  'azure/inline-type': az(`st=2026-12-17T10:00:00Z&se=2026-12-17T10:30:00Z&sp=r&rsct=image%2Fsvg%2Bxml&${USER_DELEGATION}`),
};

test('every Google Cloud Storage and Azure check has a bad URL; each raises its rule only with that check on', () => {
  assert.deepEqual(Object.keys(BAD).sort(), URL_CHECKS.map((c) => c.id).sort());
  for (const c of URL_CHECKS) {
    const on = analyzeUrls([BAD[c.id]], { now }).findings.map((f) => f.rule);
    const off = analyzeUrls([BAD[c.id]], { now, disable: [c.id] }).findings.map((f) => f.rule);
    assert.ok(on.includes(c.rule), `${c.id}: its bad URL does not raise ${c.rule} (${on})`);
    assert.ok(!off.includes(c.rule), `${c.id}: ${c.rule} is still raised with the check off`);
  }
});

test('bad URLs raise exactly the rules expected, nothing else', () => {
  const exact = {
    'gcs/lifetime': ['FR-U01'], 'gcs/hmac-key': ['FR-U05'], 'gcs/v2': ['FR-U06'], 'gcs/inline-type': ['FR-T01'],
    'azure/lifetime': ['FR-U01'], 'azure/account-key': ['FR-U05'], 'azure/write': ['FR-U03'], 'azure/inline-type': ['FR-T01'],
  };
  for (const [id, want] of Object.entries(exact)) assert.deepEqual(rules([BAD[id]]), want, id);
});

test('Google Cloud Storage and Azure URLs that are fine raise nothing', () => {
  assert.deepEqual(rules([gcs4()]), []); // RSA, 5 minutes
  assert.deepEqual(rules([gcs4({ exp: 3600 })]), []); // exactly the threshold
  assert.deepEqual(rules([gcs4({ extra: '&response-content-type=text%2Fhtml&response-content-disposition=attachment%3B%20filename%3Da.html' })]), []);
  assert.deepEqual(rules([gcs4({ extra: '&response-content-type=application%2Fpdf' })]), []);
  assert.deepEqual(rules([az(`st=2026-12-17T10:00:00Z&se=2026-12-17T10:30:00Z&sp=r&${USER_DELEGATION}`)]), []);
  assert.deepEqual(rules([az('st=2026-12-17T10:00:00Z&se=2026-12-17T10:30:00Z&sp=r&si=readers')]), []); // stored access policy
  assert.deepEqual(rules([az(`se=2026-12-17T11:30:00Z&sp=r&${USER_DELEGATION}`)]), []); // no start: 30 min left from now
  assert.deepEqual(rules([az(`st=2026-12-17T10:00:00Z&se=2026-12-17T10:30:00Z&sp=r&rsct=text%2Fhtml&rscd=attachment&${USER_DELEGATION}`)]), []);
});

test('Azure with no start time: what is left from now is a lower bound on the lifetime', () => {
  const r = analyzeUrls([az(`se=2027-12-17&sp=r&${USER_DELEGATION}`)], { now });
  assert.deepEqual(r.findings.map((f) => f.rule), ['FR-U01']);
  assert.match(r.findings[0].evidence, /at least/);
});

test('notes and not-checked: RSA key type unknown, GCS upload size unknown, policy and delegation revocation, delete and plain HTTP', () => {
  const g = analyzeUrls([gcs4()], { now });
  assert.ok(g.notChecked.some((n) => /key type/.test(n.what) && /service account/.test(n.reason)));
  assert.ok(g.notChecked.some((n) => /upload size/.test(n.what)));
  const a = analyzeUrls([az(`st=2026-12-17T10:00:00Z&se=2026-12-17T10:30:00Z&sp=rd&spr=https,http&si=p1`)], { now });
  assert.ok(a.notes.some((n) => /stored access policy/.test(n)) && a.notes.some((n) => /delete/.test(n)) && a.notes.some((n) => /plain HTTP/.test(n)));
});

test('no Google or Azure signature, signing account, key id or object path ever reaches the report (the host is named, as for S3)', () => {
  const all = JSON.stringify(analyzeUrls(Object.values(BAD), { now }));
  for (const s of ['GSIGSECRET', 'AZSIGSECRET', 'signer', 'proj-123', 'GOOG1EXAMPLEHMACACCESSID', '00000000-1111', '55555555-6666', 'users/1/a.pdf']) assert.ok(!all.includes(s), s);
});

test('Azure with a start time counts from it, not from now: signed 2 h ago, 30 min left, is 2 h 30 min', () => {
  const r = analyzeUrls([az(`st=2026-12-17T09:00:00Z&se=2026-12-17T11:30:00Z&sp=r&${USER_DELEGATION}`)], { now });
  assert.deepEqual(r.findings.map((f) => f.rule), ['FR-U01']);
  assert.match(r.findings[0].evidence, /valid for 2\.5 hours from its start time/);
});

test('N202: Azure add-only and create-only SAS are uploads (FR-U03); a SAS of exactly one hour from st is not FR-U01', () => {
  const base = `st=2026-12-17T10:00:00Z&se=2026-12-17T10:30:00Z&${USER_DELEGATION}`;
  assert.deepEqual(rules([az(`${base}&sp=a`)]), ['FR-U03']);
  assert.deepEqual(rules([az(`${base}&sp=c`)]), ['FR-U03']);
  assert.deepEqual(rules([az(`st=2026-12-17T10:00:00Z&se=2026-12-17T11:00:00Z&sp=r&${USER_DELEGATION}`)]), []);
  assert.deepEqual(rules([az(`st=2026-12-17T10:00:00Z&se=2026-12-17T11:00:01Z&sp=r&${USER_DELEGATION}`)]), ['FR-U01']);
  assert.deepEqual(rules([gcs4({ alg: 'goog4-hmac-sha256', cred: 'GOOG1EXAMPLEHMACACCESSID' })]), ['FR-U05']);
});
