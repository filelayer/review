// Capability A fixtures, without a network: a fake fetch answers like a
// storage service would. DEFAULTS describe a well-configured bucket; each
// fixture overrides only what makes it wrong (or right, for a clean twin).
// The same rules are also seen to fail against MinIO and LocalStack in
// test/storage-live.test.js, and against the real sandbox in live.yml.

export const MARKERS = { secret: 'MARKERSECRETKEY0000', session: 'MARKERSESSION0000', cfToken: 'MARKERCFTOKEN0000' };
export const CREDS = { accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: MARKERS.secret, sessionToken: MARKERS.session };

const err = (code) => `<Error><Code>${code}</Code><Message>x</Message></Error>`;
const pab = (on) =>
  `<PublicAccessBlockConfiguration>${['BlockPublicAcls', 'IgnorePublicAcls', 'BlockPublicPolicy', 'RestrictPublicBuckets'].map((f) => `<${f}>${on}</${f}>`).join('')}</PublicAccessBlockConfiguration>`;
const cors = (rules) =>
  `<CORSConfiguration>${rules
    .map((r) => `<CORSRule>${r.o.map((x) => `<AllowedOrigin>${x}</AllowedOrigin>`).join('')}${r.m.map((x) => `<AllowedMethod>${x}</AllowedMethod>`).join('')}${(r.h ?? []).map((x) => `<AllowedHeader>${x}</AllowedHeader>`).join('')}</CORSRule>`)
    .join('')}</CORSConfiguration>`;
const ABORT = '<Rule><Status>Enabled</Status><AbortIncompleteMultipartUpload><DaysAfterInitiation>7</DaysAfterInitiation></AbortIncompleteMultipartUpload></Rule>';
const NONCURRENT = '<Rule><Status>Enabled</Status><NoncurrentVersionExpiration><NoncurrentDays>30</NoncurrentDays></NoncurrentVersionExpiration></Rule>';
const cfOk = (result) => ({ status: 200, body: JSON.stringify({ success: true, result }) });

export const DEFAULTS = {
  'HEAD bucket signed': { status: 200 },
  'GET bucket?list-type signed': { status: 200, body: '<ListBucketResult></ListBucketResult>' },
  'GET bucket?policyStatus signed': { status: 200, body: '<PolicyStatus><IsPublic>false</IsPublic></PolicyStatus>' },
  'GET bucket?publicAccessBlock signed': { status: 200, body: pab(true) },
  'GET bucket?ownershipControls signed': { status: 200, body: '<OwnershipControls><Rule><ObjectOwnership>BucketOwnerEnforced</ObjectOwnership></Rule></OwnershipControls>' },
  'GET bucket?acl signed': { status: 200, body: '<AccessControlPolicy><AccessControlList><Grant><Grantee><ID>owner</ID></Grantee><Permission>FULL_CONTROL</Permission></Grant></AccessControlList></AccessControlPolicy>' },
  'GET bucket?cors signed': { status: 200, body: cors([{ o: ['https://app.example.test'], m: ['PUT'], h: ['content-type'] }]) },
  'GET bucket?lifecycle signed': { status: 200, body: `<LifecycleConfiguration>${ABORT}${NONCURRENT}</LifecycleConfiguration>` },
  'GET bucket?versioning signed': { status: 200, body: '<VersioningConfiguration><Status>Enabled</Status></VersioningConfiguration>' },
  'GET bucket?list-type anon': { status: 403, body: err('AccessDenied') },
  'GET object anon': { status: 403, body: err('AccessDenied') },
  'OPTIONS object anon': { status: 403, body: '' },
  STS: { status: 200, body: '<GetCallerIdentityResponse><GetCallerIdentityResult><Account>123456789012</Account></GetCallerIdentityResult></GetCallerIdentityResponse>' },
  S3CONTROL: { status: 200, body: pab(true) },
  'CF managed': cfOk({ enabled: false, domain: 'pub-0000.r2.dev' }),
  'CF cors': cfOk({ rules: [{ allowed: { origins: ['https://app.example.test'], methods: ['PUT'], headers: ['content-type'] } }] }),
  R2DEV: { status: 401, body: '' },
  PUBLIC: { status: 404, body: '' },
};

const NULL_BODY = new Set([101, 204, 205, 304]);

export function fakeStorage(overrides = {}) {
  const calls = [];
  async function fetch(href, init = {}) {
    const u = new URL(href);
    const method = init.method ?? 'GET';
    const headers = init.headers ?? {};
    const signed = Object.keys(headers).some((h) => h.toLowerCase() === 'authorization' && !String(headers[h]).startsWith('Bearer'));
    calls.push({ method, href, signed, body: init.body, headers });
    let key;
    if (u.hostname === 'api.cloudflare.com') key = `CF ${u.pathname.split('/').pop()}`;
    else if (u.hostname.startsWith('sts.')) key = 'STS';
    else if (u.hostname.includes('.s3-control.')) key = 'S3CONTROL';
    else if (u.hostname.endsWith('.r2.dev')) key = 'R2DEV';
    else if (u.hostname === 'files.example.test') key = 'PUBLIC';
    else {
      const virtual = u.hostname.endsWith('.amazonaws.com') && !u.hostname.startsWith('s3.');
      const parts = u.pathname.split('/').filter(Boolean);
      const isObject = virtual ? parts.length > 0 : parts.length > 1;
      const q = [...u.searchParams.keys()].find((k) => !k.toLowerCase().startsWith('x-amz-')) ?? '';
      key = `${method} ${isObject ? 'object' : 'bucket'}${q && !isObject ? '?' + q : ''} ${signed ? 'signed' : 'anon'}`;
    }
    const r = overrides[key] ?? DEFAULTS[key] ?? { status: 404, body: err('NoSuchKey') };
    if (r.throws) throw new TypeError('fetch failed');
    return new Response(NULL_BODY.has(r.status) ? null : (r.body ?? ''), { status: r.status, headers: r.headers ?? {} });
  }
  return { fetch, calls };
}

const S3C = { provider: 's3-compatible', endpoint: 'https://s3.example.test', bucket: 'files', region: 'us-east-1', credentials: CREDS };
const AWS = { provider: 's3', bucket: 'files', region: 'us-east-1', credentials: CREDS };
const R2 = { provider: 'r2', endpoint: 'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com', bucket: 'files', credentials: CREDS };
const CF = { cloudflare: { accountId: '0123456789abcdef0123456789abcdef', apiToken: MARKERS.cfToken } };

/** @type {{ name: string, opts: object, overrides: object, fires: string[], notFires: string[] }[]} */
export const STORAGE_FIXTURES = [
  { name: 's01-policy-public', opts: AWS, overrides: { 'GET bucket?policyStatus signed': { status: 200, body: '<PolicyStatus><IsPublic>true</IsPublic></PolicyStatus>' } }, fires: ['FLA-S01'], notFires: [] },
  { name: 's01-clean', opts: AWS, overrides: {}, fires: [], notFires: ['FLA-S01'] },
  {
    name: 's02-bpa-off-everywhere',
    opts: AWS,
    overrides: { 'GET bucket?publicAccessBlock signed': { status: 404, body: err('NoSuchPublicAccessBlockConfiguration') }, S3CONTROL: { status: 404, body: err('NoSuchPublicAccessBlockConfiguration') } },
    fires: ['FLA-S02'],
    notFires: [],
  },
  { name: 's02-clean-account-compensates', opts: AWS, overrides: { 'GET bucket?publicAccessBlock signed': { status: 200, body: pab(false) } }, fires: [], notFires: ['FLA-S02'] },
  {
    name: 's03-acl-public-read',
    opts: S3C,
    overrides: {
      'GET bucket?ownershipControls signed': { status: 200, body: '<OwnershipControls><Rule><ObjectOwnership>ObjectWriter</ObjectOwnership></Rule></OwnershipControls>' },
      'GET bucket?acl signed': {
        status: 200,
        body: '<AccessControlPolicy><AccessControlList><Grant><Grantee><URI>http://acs.amazonaws.com/groups/global/AllUsers</URI></Grantee><Permission>READ</Permission></Grant></AccessControlList></AccessControlPolicy>',
      },
    },
    fires: ['FLA-S03'],
    notFires: [],
  },
  { name: 's03-clean-acls-disabled', opts: S3C, overrides: {}, fires: [], notFires: ['FLA-S03'] },
  { name: 's04-anonymous-list', opts: S3C, overrides: { 'GET bucket?list-type anon': { status: 200, body: '<ListBucketResult><Contents><Key>a</Key></Contents></ListBucketResult>' } }, fires: ['FLA-S04'], notFires: [] },
  { name: 's04-clean', opts: S3C, overrides: {}, fires: [], notFires: ['FLA-S04'] },
  { name: 's05-anonymous-read', opts: { ...S3C, probeKey: 'public/a.txt' }, overrides: { 'GET object anon': { status: 206, body: 'x' } }, fires: ['FLA-S05'], notFires: [] },
  { name: 's05-clean', opts: { ...S3C, probeKey: 'private/a.txt' }, overrides: {}, fires: [], notFires: ['FLA-S05'] },
  { name: 's06-cors-any-origin', opts: S3C, overrides: { 'GET bucket?cors signed': { status: 200, body: cors([{ o: ['*'], m: ['GET', 'PUT'], h: ['*'] }]) } }, fires: ['FLA-S06'], notFires: [] },
  { name: 's06-clean', opts: S3C, overrides: {}, fires: [], notFires: ['FLA-S06'] },
  {
    name: 's06-server-wide-cors-any-origin',
    opts: S3C,
    overrides: {
      'GET bucket?cors signed': { status: 404, body: err('NoSuchCORSConfiguration') },
      'OPTIONS object anon': { status: 204, headers: { 'access-control-allow-origin': 'https://cors-probe.invalid', 'access-control-allow-methods': 'GET,PUT' } },
    },
    fires: ['FLA-S06'],
    notFires: [],
  },
  { name: 's06-clean-preflight-refused', opts: S3C, overrides: { 'GET bucket?cors signed': { status: 404, body: err('NoSuchCORSConfiguration') } }, fires: [], notFires: ['FLA-S06'] },
  { name: 's07-no-lifecycle', opts: S3C, overrides: { 'GET bucket?lifecycle signed': { status: 404, body: err('NoSuchLifecycleConfiguration') } }, fires: ['FLA-S07'], notFires: [] },
  { name: 's07-clean', opts: S3C, overrides: {}, fires: [], notFires: ['FLA-S07'] },
  { name: 's08-versions-kept', opts: S3C, overrides: { 'GET bucket?lifecycle signed': { status: 200, body: `<LifecycleConfiguration>${ABORT}</LifecycleConfiguration>` } }, fires: ['FLA-S08'], notFires: ['FLA-S07'] },
  { name: 's08-clean', opts: S3C, overrides: {}, fires: [], notFires: ['FLA-S08'] },
  {
    name: 's09-cors-other-origin',
    opts: { ...S3C, corsOrigin: 'https://app.example.test' },
    overrides: { 'GET bucket?cors signed': { status: 200, body: cors([{ o: ['https://other.example.test'], m: ['PUT'], h: ['*'] }]) } },
    fires: ['FLA-S09'],
    notFires: ['FLA-S06'],
  },
  { name: 's09-clean', opts: { ...S3C, corsOrigin: 'https://app.example.test' }, overrides: {}, fires: [], notFires: ['FLA-S09'] },
  { name: 'r01-r2dev-on-config', opts: { ...R2, ...CF }, overrides: { 'CF managed': cfOk({ enabled: true, domain: 'pub-0000.r2.dev' }) }, fires: ['FLA-R01'], notFires: [] },
  { name: 'r01-clean-config', opts: { ...R2, ...CF }, overrides: {}, fires: [], notFires: ['FLA-R01'] },
  { name: 'r01-r2dev-on-behaviour', opts: { ...R2, publicUrl: 'https://pub-0000.r2.dev' }, overrides: { R2DEV: { status: 404, body: '' } }, fires: ['FLA-R01'], notFires: [] },
  { name: 'r01-clean-behaviour', opts: { ...R2, publicUrl: 'https://pub-0000.r2.dev' }, overrides: {}, fires: [], notFires: ['FLA-R01'] },
  { name: 'r02-custom-domain-public', opts: { ...R2, publicUrl: 'https://files.example.test', probeKey: 'a.pdf' }, overrides: { PUBLIC: { status: 206, body: 'x' } }, fires: ['FLA-R02'], notFires: [] },
  { name: 'r02-clean', opts: { ...R2, publicUrl: 'https://files.example.test', probeKey: 'a.pdf' }, overrides: {}, fires: [], notFires: ['FLA-R02'] },
  {
    name: 'r03-cors-any-origin-config',
    opts: { ...R2, ...CF },
    overrides: { 'CF cors': cfOk({ rules: [{ allowed: { origins: ['*'], methods: ['PUT'], headers: ['*'] } }] }) },
    fires: ['FLA-R03'],
    notFires: [],
  },
  { name: 'r03-clean-config', opts: { ...R2, ...CF }, overrides: {}, fires: [], notFires: ['FLA-R03'] },
  {
    name: 'r03-cors-any-origin-preflight',
    opts: R2,
    overrides: { 'OPTIONS object anon': { status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, PUT' } } },
    fires: ['FLA-R03'],
    notFires: [],
  },
  { name: 'r03-clean-preflight', opts: R2, overrides: {}, fires: [], notFires: ['FLA-R03'] },
];
