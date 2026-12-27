// FR-C01 and FR-C03 (27 December 2026, 06's conditions, from/done/2026-12-27T1959 and T2003).
// FR-C03, information only, needs every one: origin "*"; AllowedMethods exactly {PUT};
// AllowedHeaders a closed list, without "*"; no credentials; ExposeHeaders empty or only ETag.
// One case per broken condition, each of which must give FR-C01, in the classifier, in a bucket
// configuration read by the storage check, and in what a CORS preflight shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyCors } from '../src/cors.js';
import { storage } from '../src/storage/index.js';
import { fakeStorage, CREDS, MARKERS } from './storage-fixtures.js';

const QUIET = { origins: ['*'], methods: ['PUT'], headers: ['content-type'], expose: [], credentials: false };
const BROKEN = {
  GET: { methods: ['PUT', 'GET'] },
  HEAD: { methods: ['PUT', 'HEAD'] },
  POST: { methods: ['PUT', 'POST'] },
  DELETE: { methods: ['PUT', 'DELETE'] },
  'headers "*"': { headers: ['*'] },
  credentials: { credentials: true },
  'an exposed header other than ETag': { expose: ['ETag', 'x-amz-meta-owner'] },
};

test('the upload rule is FR-C03, with ETag exposed in any case, and with no header at all', () => {
  assert.equal(classifyCors(QUIET), 'FR-C03');
  assert.equal(classifyCors({ ...QUIET, expose: ['ETag'] }), 'FR-C03');
  assert.equal(classifyCors({ ...QUIET, expose: ['etag'] }), 'FR-C03');
  assert.equal(classifyCors({ ...QUIET, headers: [] }), 'FR-C03');
});

for (const [name, change] of Object.entries(BROKEN))
  test(`classifier: the upload rule with ${name} is FR-C01`, () => assert.equal(classifyCors({ ...QUIET, ...change }), 'FR-C01'));

test('no write method or no wildcard origin is neither rule', () => {
  assert.equal(classifyCors({ ...QUIET, methods: ['GET'] }), null);
  assert.equal(classifyCors({ ...QUIET, origins: ['https://app.example.test'], methods: ['PUT', 'GET'], headers: ['*'] }), null);
});

// ---- the storage check, from a configuration and from a preflight ----

const ENV = { REVIEW_AWS_ACCESS_KEY_ID: CREDS.accessKeyId, REVIEW_AWS_SECRET_ACCESS_KEY: CREDS.secretAccessKey };
const S3C = { provider: 's3-compatible', endpoint: 'https://s3.example.test', bucket: 'files', region: 'us-east-1' };
const R2 = { provider: 'r2', endpoint: 'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com', bucket: 'files' };
const xml = (r) => `<CORSConfiguration><CORSRule>${r.origins.map((x) => `<AllowedOrigin>${x}</AllowedOrigin>`).join('')}${r.methods.map((x) => `<AllowedMethod>${x}</AllowedMethod>`).join('')}${r.headers.map((x) => `<AllowedHeader>${x}</AllowedHeader>`).join('')}${(r.expose ?? []).map((x) => `<ExposeHeader>${x}</ExposeHeader>`).join('')}</CORSRule></CORSConfiguration>`;
const corsRules = (r) => r.findings.filter((f) => f.rule === 'FR-C01' || f.rule === 'FR-C03').map((f) => f.rule);

async function fromConfig(rule) {
  const fake = fakeStorage({ 'GET bucket?cors signed': { status: 200, body: xml(rule) } });
  return storage({ ...S3C, fetch: fake.fetch }, ENV);
}

test('storage, configuration: the upload rule is FR-C03 and FR-C01 is not raised; both are listed as checked', async () => {
  const r = await fromConfig(QUIET);
  assert.deepEqual(corsRules(r), ['FR-C03']);
  assert.ok(r.checked.some((c) => /FR-C01/.test(c) && /FR-C03/.test(c)), r.checked.join(' | '));
});

for (const [name, change] of Object.entries(BROKEN)) {
  if (name === 'credentials') continue; // a bucket configuration has no credentials field: preflight below
  test(`storage, configuration: the upload rule with ${name} is FR-C01`, async () => {
    assert.deepEqual(corsRules(await fromConfig({ ...QUIET, ...change })), ['FR-C01']);
  });
}

// A preflight answers for the method and headers asked; this fake answers like a bucket holding `rule`.
function preflightBucket(rule) {
  const fake = fakeStorage();
  return async (href, init = {}) => {
    if ((init.method ?? 'GET') !== 'OPTIONS') return fake.fetch(href, init);
    const h = Object.fromEntries(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
    const method = h['access-control-request-method'];
    const asked = (h['access-control-request-headers'] ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    const okHeaders = rule.headers.includes('*') || asked.every((x) => rule.headers.includes(x));
    if (!rule.methods.includes(method) || !okHeaders) return new Response(null, { status: 403 });
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-methods': method };
    if (asked.length) headers['access-control-allow-headers'] = asked.join(', ');
    if (rule.credentials) headers['access-control-allow-credentials'] = 'true';
    return new Response(null, { status: 200, headers });
  };
}

test('storage, preflight: a bucket with the upload rule is FR-C03, and the finding says ExposeHeaders was not verified and how to check it (06)', async () => {
  const r = await storage({ ...R2, fetch: preflightBucket(QUIET) }, ENV);
  assert.deepEqual(corsRules(r), ['FR-C03']);
  const f = r.findings.find((x) => x.rule === 'FR-C03');
  assert.match(f.evidence, /not verified: a preflight does not show ExposeHeaders/);
  assert.match(f.evidence, /read the bucket's CORS configuration/);
});

test('storage, configuration: FR-C03 read from the whole configuration does not say not verified', async () => {
  const r = await fromConfig(QUIET);
  assert.doesNotMatch(r.findings.find((x) => x.rule === 'FR-C03').evidence, /not verified/);
});

for (const [name, change] of Object.entries(BROKEN)) {
  if (name.startsWith('an exposed header')) continue; // a preflight cannot show ExposeHeaders (LIMITATIONS)
  test(`storage, preflight: a bucket with the upload rule and ${name} is FR-C01`, async () => {
    const r = await storage({ ...R2, fetch: preflightBucket({ ...QUIET, ...change }) }, ENV);
    assert.deepEqual(corsRules(r), ['FR-C01']);
    assert.ok(!JSON.stringify(r).includes(MARKERS.secret));
  });
}

test('storage, preflight: a bucket that refuses the upload preflight raises neither', async () => {
  const r = await storage({ ...R2, fetch: preflightBucket({ ...QUIET, methods: ['GET'] }) }, ENV);
  assert.deepEqual(corsRules(r), []);
});

test('storage, R2 configuration from the Cloudflare API: the upload rule is FR-C03, and with another exposed header FR-C01', async () => {
  const env = { ...ENV, REVIEW_CLOUDFLARE_ACCOUNT_ID: '0123456789abcdef0123456789abcdef', REVIEW_CLOUDFLARE_API_TOKEN: MARKERS.cfToken };
  const cf = (rule) => fakeStorage({ 'CF cors': { status: 200, body: JSON.stringify({ success: true, result: { rules: [rule] } }) } });
  const put = { allowed: { origins: ['*'], methods: ['PUT'], headers: ['content-type'] } };
  assert.deepEqual(corsRules(await storage({ ...R2, fetch: cf(put).fetch }, env)), ['FR-C03']);
  assert.deepEqual(corsRules(await storage({ ...R2, fetch: cf({ ...put, exposeHeaders: ['ETag', 'x-amz-meta-owner'] }).fetch }, env)), ['FR-C01']);
});

test('storage on R2: a rule the R2 probe checked is not also listed as not checked, and a reason is said once per rule', async () => {
  const r = await storage({ ...R2, fetch: fakeStorage().fetch }, ENV);
  const rules = r.checked.find((c) => c.startsWith('rules ')).split(' ');
  assert.ok(rules.includes('FR-C01'));
  assert.ok(!r.notChecked.some((n) => rules.includes(n.what)), JSON.stringify(r.notChecked.map((n) => n.what)));
  const keys = r.notChecked.map((n) => `${n.what} ${n.reason}`);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(r.notChecked.some((n) => n.what === 'FR-B06'), 'what R2 really does not check stays listed');
});
