// Ported from @filelayer/audit (Apache-2.0, same maintainer). Network only through
// src/net/client.js, with origins derived from what the user named; see allowedOrigins below.
// Capability A: bucket and storage configuration, read-only, with the user's
// own credentials. Interface frozen 2026-11-28 (D075, D2); consumed by
// `npx filelayer init`.
//
// Guarantees, each with a test:
//  - only GET, HEAD and OPTIONS leave this module (client.js refuses others);
//  - no anonymous probe before the owner's credentials have proved access;
//  - provider answers never throw: they become notChecked with a reason;
//    only wrong usage throws (TypeError);
//  - no secret appears in the report or in any error.
// On R2, a privacy check by behaviour is only made against a public host
// (r2.dev or a custom domain given as publicUrl). The S3 endpoint refuses
// every anonymous request, so a 403 there says nothing.

import { randomUUID } from 'node:crypto';
import { makeClient, tags, tag, errorCode } from './client.js';
import { presign } from './sigv4.js';
import { newReport, addFinding } from './legacy-report.js';
import { makeClient as makeNetClient } from '../net/client.js';

const PUBLIC_GROUPS = ['http://acs.amazonaws.com/groups/global/AllUsers', 'http://acs.amazonaws.com/groups/global/AuthenticatedUsers'];
import { WRITE_METHODS, classifyCors, brokenConditions, judgeCors, headerList } from '../cors.js';
const R2_HOST = /\.r2\.cloudflarestorage\.com$/;
const R2_DEV = /\.r2\.dev$/;
const CF_API = 'https://api.cloudflare.com/client/v4';

// S3 bucket naming rules. The bucket name becomes part of a host name, so anything else could send
// signed requests to another host (review N128).
export const BUCKET_NAME = /^(?!xn--)(?!.*\.\.)(?!\d{1,3}(\.\d{1,3}){3}$)[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
function validate(o) {
  if (!o || typeof o !== 'object') throw new TypeError('checkStorage needs an options object');
  if (!['s3', 'r2', 's3-compatible'].includes(o.provider)) throw new TypeError('provider must be "s3", "r2" or "s3-compatible"');
  if (typeof o.bucket !== 'string' || !o.bucket) throw new TypeError('bucket is required');
  if (!BUCKET_NAME.test(o.bucket)) throw new TypeError('bucket is not a valid bucket name (3 to 63 of a-z 0-9 . -, starting and ending with a letter or digit)');
  if (o.region !== undefined && !/^[a-z0-9-]{1,32}$/.test(String(o.region))) throw new TypeError('region is not a valid region name');
  const c = o.credentials;
  if (!c || typeof c.accessKeyId !== 'string' || typeof c.secretAccessKey !== 'string' || !c.accessKeyId || !c.secretAccessKey)
    throw new TypeError('credentials.accessKeyId and credentials.secretAccessKey are required');
  if (o.provider !== 's3' && !o.endpoint) throw new TypeError(`endpoint is required for provider "${o.provider}"`);
  for (const k of ['endpoint', 'publicUrl', 'corsOrigin']) {
    if (o[k] === undefined) continue;
    try {
      new URL(o[k]);
    } catch {
      throw new TypeError(`${k} must be an absolute URL`);
    }
  }
  if (o.cloudflare && (typeof o.cloudflare.accountId !== 'string' || typeof o.cloudflare.apiToken !== 'string'))
    throw new TypeError('cloudflare needs accountId and apiToken');
}

/** Does a CORS AllowedOrigin pattern (S3 allows one "*" wildcard) match origin? */
function originMatches(pattern, origin) {
  if (pattern === '*') return true;
  const re = new RegExp('^' + pattern.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', 'i');
  return re.test(origin);
}

/** S3 GetBucketCors XML into plain rules. */
function parseCorsXml(xml) {
  return tags(xml, 'CORSRule').map((r) => ({
    origins: tags(r, 'AllowedOrigin'),
    methods: tags(r, 'AllowedMethod').map((m) => m.toUpperCase()),
    headers: tags(r, 'AllowedHeader').map((h) => h.toLowerCase()),
    expose: tags(r, 'ExposeHeader'),
  }));
}

/** Cloudflare R2 CORS API result into the same plain rules. A field present but not a list of
 * strings is named in `unreadable`, never read as an empty list (06, review of PR 2, R1). */
function parseCorsCf(result) {
  return (result?.rules ?? []).map((r) => {
    const unreadable = [];
    const list = (x, label) => {
      if (x === undefined || x === null) return [];
      if (Array.isArray(x) && x.every((e) => typeof e === 'string')) return x;
      unreadable.push(label);
      return [];
    };
    return {
      origins: list(r.allowed?.origins, 'AllowedOrigins'),
      methods: list(r.allowed?.methods, 'AllowedMethods').map((m) => m.toUpperCase()),
      headers: list(r.allowed?.headers, 'AllowedHeaders').map((h) => h.toLowerCase()),
      expose: list(r.exposeHeaders, 'ExposeHeaders'),
      unreadable,
    };
  });
}

const allowsUploadFrom = (rules, origin) =>
  rules.some((r) => r.origins.some((p) => originMatches(p, origin)) && r.methods.includes('PUT') && (r.headers.includes('*') || r.headers.includes('content-type')));

/**
 * @param {object} opts see README "Bucket checks"
 * @returns {Promise<ReturnType<typeof newReport>>}
 */
export async function checkStorage(opts) {
  validate(opts);
  const o = { region: opts.provider === 'r2' ? 'auto' : 'us-east-1', ...opts };
  const skip = new Set();
  const only = o.only ? new Set(o.only) : null;
  // Every origin this run may reach: the endpoint the user named (or AWS's for the region), the
  // bucket's virtual host on it, the public URL the user named, and fixed provider hosts.
  const base = new URL(o.endpoint ?? `https://s3.${o.region}.amazonaws.com`);
  const region = String(o.region).replace(/[^a-z0-9-]/g, '');
  const allowed = [base.origin, `${base.protocol}//${o.bucket}.${base.host}`];
  if (o.publicUrl) allowed.push(new URL(o.publicUrl).origin);
  if (o.cloudflare) allowed.push(new URL(CF_API).origin);
  if (o.provider === 's3' && !o.endpoint) allowed.push(`https://sts.${region}.amazonaws.com`, new RegExp(`^https://\\d{12}\\.s3-control\\.${region}\\.amazonaws\\.com$`));
  const net = makeNetClient({ allowedOrigins: allowed, fetchImpl: o.fetch });
  const client = makeClient({ ...o, request: net });
  const isR2 = o.provider === 'r2' || R2_HOST.test(client.base.hostname);
  const bucketUrl = client.objectUrl(o.bucket);
  const report = newReport({ kind: 'storage', provider: isR2 ? 'r2' : o.provider, bucket: o.bucket, host: bucketUrl.host, access: 'none' });

  const wants = (id) => !skip.has(id) && (!only || only.has(id));
  const checked = (id, method) => report.checked.push({ rule: id, method });
  const notChecked = (id, reason) => {
    if (wants(id)) report.notChecked.push({ rule: id, reason });
  };
  const find = (id, method, f) => addFinding(report, id, { ...f, evidence: { method, ...(f.evidence ?? {}) } });
  const describe = (res) => ('error' in res ? res.error : `HTTP ${res.status}${errorCode(res) ? ' ' + errorCode(res) : ''}`);

  // 1. Prove the owner's credentials reach this bucket before anything else.
  let head = await client.request({ method: 'HEAD', url: bucketUrl });
  let proof = 'HeadBucket';
  if (!('error' in head) && head.status === 403) {
    // P11 (pending test): an R2 object token may not be allowed HeadBucket.
    const list = await client.request({ method: 'GET', url: client.objectUrl(o.bucket, '', { 'list-type': '2', 'max-keys': '1' }) });
    if (!('error' in list) && list.status === 200) {
      head = list;
      proof = 'ListObjectsV2';
    }
  }
  if ('error' in head || head.status !== 200) {
    const why =
      'error' in head
        ? `The bucket could not be reached (${head.error}).`
        : head.status === 404
          ? 'The bucket does not exist, or these credentials cannot see it (HTTP 404).'
          : `These credentials could not read the bucket (${describe(head)}).`;
    report.notChecked.push({ reason: `${why} Nothing else was checked: no anonymous probe runs on a bucket the caller has not proved access to.` });
    return report;
  }
  report.target.access = 'object';
  report.target.ownershipProof = proof;

  // Bucket-level configuration reads. A 403 means the credentials are scoped
  // to objects; a 501 or NotImplemented means the service does not support it.
  const cfg = async (query) => client.request({ method: 'GET', url: client.objectUrl(o.bucket, '', { [query]: '' }) });
  const unsupported = (res) => !('error' in res) && (res.status === 501 || errorCode(res) === 'NotImplemented');
  const cannotRead = (res, what) =>
    'error' in res ? `${what} could not be read (${res.error}).` : unsupported(res) ? `This storage service does not support reading ${what}.` : `${what} could not be read with these credentials (${describe(res)}).`;
  const markAccess = (res) => {
    if (!('error' in res) && res.status === 200 && report.target.access === 'object') report.target.access = 'bucket';
  };

  // Cloudflare account API, only when the user gives a token for it.
  const cf = async (path) => {
    if (!o.cloudflare) return null;
    const url = new URL(`${CF_API}/accounts/${encodeURIComponent(o.cloudflare.accountId)}/r2/buckets/${encodeURIComponent(o.bucket)}${path}`);
    const res = await client.request({ method: 'GET', url, signed: false, headers: { authorization: `Bearer ${o.cloudflare.apiToken}` } });
    if ('error' in res || res.status !== 200) return { failed: describe(res) };
    try {
      const body = JSON.parse(res.text);
      if (body?.success !== true) return { failed: 'the Cloudflare API refused the request' };
      report.target.access = 'account';
      return { result: body.result };
    } catch {
      return { failed: 'the Cloudflare API answer could not be read' };
    }
  };

  if (!isR2) {
    // FLA-S01: bucket policy makes it public.
    if (wants('FLA-S01')) {
      const r = await cfg('policyStatus');
      markAccess(r);
      const isPublic = !('error' in r) && r.status === 200 && /^true$/i.test(tag(r.text, 'IsPublic') ?? '');
      if (!('error' in r) && r.status === 200 && o.provider === 's3-compatible' && !isPublic) {
        // Seen on MinIO: IsPublic stays false under a policy that opens every
        // object to anyone. A "false" from a non-AWS service proves nothing.
        notChecked('FLA-S01', 'This storage service reports a policy status, but its "not public" answer is not reliable outside AWS. The anonymous probes (FLA-S04, FLA-S05) test the behaviour instead.');
      } else if (!('error' in r) && r.status === 200) {
        checked('FLA-S01', 'config');
        if (isPublic) {
          find('FLA-S01', 'config', {
            message: 'The bucket policy makes this bucket public: the storage service itself reports IsPublic for it.',
            fix: 'Remove the statements that grant access to Principal "*" (or add a condition that limits them), and turn on Block Public Access for the bucket so a later policy cannot reopen it.',
          });
        }
      } else if (!('error' in r) && r.status === 404 && errorCode(r) === 'NoSuchBucketPolicy') checked('FLA-S01', 'config');
      else notChecked('FLA-S01', cannotRead(r, 'The bucket policy status'));
    }

    // FLA-S02: Block Public Access, bucket level, and account level when readable.
    if (wants('FLA-S02')) {
      const r = await cfg('publicAccessBlock');
      markAccess(r);
      const FLAGS = ['BlockPublicAcls', 'IgnorePublicAcls', 'BlockPublicPolicy', 'RestrictPublicBuckets'];
      const read = (xml) => Object.fromEntries(FLAGS.map((f) => [f, /^true$/i.test(tag(xml, f) ?? '')]));
      let bucketFlags = null;
      if (!('error' in r) && r.status === 200) bucketFlags = read(r.text);
      else if (!('error' in r) && r.status === 404 && errorCode(r) === 'NoSuchPublicAccessBlockConfiguration') bucketFlags = read('');
      if (!bucketFlags) notChecked('FLA-S02', cannotRead(r, 'Block Public Access for the bucket'));
      else if (FLAGS.every((f) => bucketFlags[f])) checked('FLA-S02', 'config');
      else {
        // Bucket level is incomplete: does the account level compensate?
        let accountFlags = null;
        if (o.provider === 's3' && !o.endpoint) {
          const who = await client.request({
            method: 'GET',
            url: new URL(`https://sts.${o.region}.amazonaws.com/?Action=GetCallerIdentity&Version=2011-06-15`),
            service: 'sts',
          });
          const accountId = !('error' in who) && who.status === 200 ? tag(who.text, 'Account') : undefined;
          if (accountId) {
            const a = await client.request({
              method: 'GET',
              url: new URL(`https://${accountId}.s3-control.${o.region}.amazonaws.com/v20180820/configuration/publicAccessBlock`),
              headers: { 'x-amz-account-id': accountId },
            });
            if (!('error' in a) && a.status === 200) accountFlags = read(a.text);
            else if (!('error' in a) && a.status === 404) accountFlags = read('');
          }
        }
        if (!accountFlags) notChecked('FLA-S02', 'Block Public Access is not fully on for the bucket, and the account-level setting could not be read, so whether the account compensates is unknown.');
        else {
          checked('FLA-S02', 'config');
          const open = FLAGS.filter((f) => !bucketFlags[f] && !accountFlags[f]);
          if (open.length)
            find('FLA-S02', 'config', {
              message: `Block Public Access is off for ${open.join(', ')} at both the bucket and the account level, so a policy or ACL can make objects public.`,
              evidence: { bucket: bucketFlags, account: accountFlags },
              fix: 'Turn on all four Block Public Access settings for the bucket (or for the whole account) unless the bucket must serve the public directly.',
            });
        }
      }
    }

    // FLA-S03: ACL grants to everyone, unless ACLs are disabled.
    if (wants('FLA-S03')) {
      const own = await cfg('ownershipControls');
      if (!('error' in own) && own.status === 200 && tag(own.text, 'ObjectOwnership') === 'BucketOwnerEnforced') {
        checked('FLA-S03', 'config');
      } else {
        const r = await cfg('acl');
        markAccess(r);
        if (!('error' in r) && r.status === 200) {
          checked('FLA-S03', 'config');
          const grants = tags(r.text, 'Grant')
            .map((g) => ({ uri: tag(g, 'URI'), permission: tag(g, 'Permission') }))
            .filter((g) => PUBLIC_GROUPS.includes(g.uri));
          if (grants.length)
            find('FLA-S03', 'config', {
              message: `The bucket ACL grants ${grants.map((g) => `${g.permission} to ${g.uri.split('/').pop()}`).join(' and ')}.`,
              evidence: { grants },
              fix: 'Set Object Ownership to "Bucket owner enforced", which disables ACLs, and grant access through policies limited to your own roles.',
            });
        } else notChecked('FLA-S03', cannotRead(r, 'The bucket ACL'));
      }
    }

    // FLA-S06 and FLA-S09: CORS from the configuration.
    if (wants('FLA-S06') || wants('FLA-S09')) {
      const r = await cfg('cors');
      markAccess(r);
      let rules = null;
      if (!('error' in r) && r.status === 200) rules = parseCorsXml(r.text);
      else if (!('error' in r) && r.status === 404 && errorCode(r) === 'NoSuchCORSConfiguration') rules = [];
      if (rules && rules.length === 0 && o.provider === 's3-compatible') {
        // "No configuration" on an S3-compatible service can mean CORS is set
        // for the whole server (MinIO does this). What a browser is allowed
        // to do is then only visible from a preflight.
        await corsByPreflight('FLA-S06');
      } else corsFindings(rules, rules ? 'config' : null, cannotRead(r, 'The CORS configuration'), 'FLA-S06');
    }

    // FLA-S07 and FLA-S08: lifecycle and versioning.
    if (wants('FLA-S07') || wants('FLA-S08')) {
      const lc = await cfg('lifecycle');
      markAccess(lc);
      let rulesXml = null;
      if (!('error' in lc) && lc.status === 200) rulesXml = tags(lc.text, 'Rule').filter((x) => /<Status>\s*Enabled\s*<\/Status>/i.test(x));
      else if (!('error' in lc) && lc.status === 404 && errorCode(lc) === 'NoSuchLifecycleConfiguration') rulesXml = [];
      if (rulesXml === null) {
        notChecked('FLA-S07', cannotRead(lc, 'The lifecycle configuration'));
        notChecked('FLA-S08', cannotRead(lc, 'The lifecycle configuration'));
      } else {
        if (wants('FLA-S07')) {
          checked('FLA-S07', 'config');
          if (!rulesXml.some((x) => x.includes('<AbortIncompleteMultipartUpload>')))
            find('FLA-S07', 'config', {
              message: 'No lifecycle rule aborts incomplete multipart uploads, so abandoned uploads stay in the bucket, and are billed, indefinitely.',
              fix: 'Add a lifecycle rule with AbortIncompleteMultipartUpload (for example after 7 days).',
            });
        }
        if (wants('FLA-S08')) {
          const v = await cfg('versioning');
          if (!('error' in v) && v.status === 200) {
            checked('FLA-S08', 'config');
            if (tag(v.text, 'Status') === 'Enabled' && !rulesXml.some((x) => x.includes('<NoncurrentVersionExpiration>')))
              find('FLA-S08', 'config', {
                message: 'Versioning is on and no lifecycle rule expires noncurrent versions, so a file a user deleted can still be retrieved by anyone with access to object versions.',
                fix: 'Add a NoncurrentVersionExpiration rule that matches how long you promise to keep deleted files, or suspend versioning if you do not need it.',
              });
          } else notChecked('FLA-S08', cannotRead(v, 'Bucket versioning'));
        }
      }
    }

    // FLA-S04 and FLA-S05: anonymous probes, after the ownership proof above.
    if (wants('FLA-S04')) {
      const r = await client.request({ method: 'GET', url: client.objectUrl(o.bucket, '', { 'list-type': '2', 'max-keys': '1' }), signed: false });
      if ('error' in r) notChecked('FLA-S04', `The anonymous listing probe could not run (${r.error}).`);
      else {
        checked('FLA-S04', 'behaviour');
        if (r.status === 200 && r.text.includes('<ListBucketResult'))
          find('FLA-S04', 'behaviour', {
            message: 'An unsigned request lists the bucket: anyone can enumerate every key in it.',
            evidence: { status: r.status },
            fix: 'Remove s3:ListBucket for Principal "*" from the bucket policy (and any public-read ACL), then turn on Block Public Access.',
          });
      }
    }
    await probeObject('FLA-S05', o.probeKey ? client.objectUrl(o.bucket, o.probeKey) : null, 'the storage endpoint');
  } else {
    for (const id of ['FLA-S01', 'FLA-S02', 'FLA-S03', 'FLA-S04', 'FLA-S05', 'FLA-S06', 'FLA-S08'])
      notChecked(id, 'Not part of Cloudflare R2: its public access, CORS and versioning are covered by the FLA-R rules.');
    if (wants('FLA-S07')) {
      const lc = await cfg('lifecycle');
      markAccess(lc);
      if (!('error' in lc) && (lc.status === 200 || (lc.status === 404 && errorCode(lc) === 'NoSuchLifecycleConfiguration'))) {
        checked('FLA-S07', 'config');
        const rules = lc.status === 200 ? tags(lc.text, 'Rule').filter((x) => /<Status>\s*Enabled\s*<\/Status>/i.test(x)) : [];
        if (!rules.some((x) => x.includes('<AbortIncompleteMultipartUpload>')))
          find('FLA-S07', 'config', {
            message: 'No lifecycle rule aborts incomplete multipart uploads, so abandoned uploads stay in the bucket, and are billed, indefinitely.',
            fix: 'Add an object lifecycle rule that aborts incomplete multipart uploads (for example after 7 days).',
          });
      } else notChecked('FLA-S07', cannotRead(lc, 'The lifecycle configuration'));
    }

    // FLA-R01: r2.dev public development URL.
    if (wants('FLA-R01')) {
      const api = await cf('/domains/managed');
      if (api?.result) {
        checked('FLA-R01', 'config');
        if (api.result.enabled === true)
          find('FLA-R01', 'config', {
            message: 'The public development URL (r2.dev) is enabled: every object in the bucket can be read by anyone who has the bucket\'s r2.dev address and the object key.',
            evidence: { domain: api.result.domain ?? null },
            fix: 'Disable the r2.dev URL in the bucket settings. Cloudflare documents r2.dev as rate-limited and for development only; for production, connect a custom domain and do not CNAME it to r2.dev.',
          });
      } else if (o.publicUrl && R2_DEV.test(new URL(o.publicUrl).hostname)) {
        await r2devByBehaviour(api?.failed);
      } else {
        notChecked(
          'FLA-R01',
          api?.failed
            ? `The Cloudflare API could not be read (${api.failed}), and no r2.dev address was given.`
            : 'No Cloudflare account token and no r2.dev address (publicUrl) were given. A 403 from the S3 endpoint says nothing about public access, so nothing is claimed.',
        );
      }
    }

    // FLA-R02: public through a custom domain.
    if (o.publicUrl && !R2_DEV.test(new URL(o.publicUrl).hostname)) {
      await probeObject('FLA-R02', o.probeKey ? new URL(o.probeKey.split('/').map(encodeURIComponent).join('/'), o.publicUrl.replace(/\/?$/, '/')) : null, 'the custom domain');
    } else notChecked('FLA-R02', 'No custom domain was given (publicUrl), so public access through one was not checked.');

    // FLA-R03 and FLA-S09 on R2: account API when available, otherwise a CORS preflight.
    if (wants('FLA-R03') || wants('FLA-S09')) {
      const api = await cf('/cors');
      if (api?.result) corsFindings(parseCorsCf(api.result), 'config', null, 'FLA-R03');
      else await corsByPreflight('FLA-R03');
    }
  }
  return report;

  // ---- helpers that need the report in scope ----

  function corsFindings(rules, method, unreadable, wildcardRule) {
    if (wants(wildcardRule)) {
      if (!rules) notChecked(wildcardRule, unreadable);
      else {
        checked(wildcardRule, method);
        // Every rule open to any origin, judged together: a PUT-only rule beside one that lets any
        // origin read is FR-C01, never "can read no response header but ETag" (06, R5).
        const j = judgeCors(rules);
        if (j?.fr === 'FR-C03')
          find(wildcardRule, method, {
            message: `CORS allows any origin to PUT, with a closed list of headers (${headerList(j.headers)}), no credentials and no exposed header but ETag, and no rule open to any origin allows anything else: a page on any website can upload only with a URL your app signed, and can read no response header but ETag.`,
            evidence: { rule: j.rules[0], allowedHeaders: j.headers, fr: 'FR-C03' },
            fix: 'Nothing is required. To narrow it, list your app\'s own origins in AllowedOrigins instead of "*".',
          });
        else if (j?.beside)
          find(wildcardRule, method, {
            message: `CORS allows any origin to PUT in one rule, and another rule open to any origin allows ${brokenConditions(j.rules[0]).join(', ')}: a page on any website can do more than upload with a URL your app signed.`,
            evidence: { rule: j.rules[0], beside: j.beside, fr: 'FR-C01' },
            fix: 'List your app\'s own origins in AllowedOrigins instead of "*", or keep "*" on a single rule with PUT only, a closed AllowedHeaders list and no ExposeHeaders but ETag.',
          });
        else if (j)
          find(wildcardRule, method, {
            message: `CORS allows any origin with ${brokenConditions(j.rules[0]).join(', ')}: a page on any website can do more than upload with a URL your app signed.`,
            evidence: { rule: j.rules[0], fr: 'FR-C01' },
            fix: 'List your app\'s own origins in AllowedOrigins instead of "*", or keep "*" with PUT only, a closed AllowedHeaders list and no ExposeHeaders but ETag.',
          });
      }
    }
    if (wants('FLA-S09')) {
      if (!o.corsOrigin) notChecked('FLA-S09', 'No app origin was given (corsOrigin), so direct upload from the browser was not checked.');
      else if (!rules) notChecked('FLA-S09', unreadable);
      else {
        checked('FLA-S09', method);
        const origin = new URL(o.corsOrigin).origin;
        if (!allowsUploadFrom(rules, origin))
          find('FLA-S09', method, {
            message: `No CORS rule allows PUT with a Content-Type header from ${origin}, so a direct upload from that page will be refused by the browser.`,
            evidence: { origin },
            fix: `Add a CORS rule with AllowedOrigins ["${origin}"], AllowedMethods ["PUT"] and AllowedHeaders ["content-type"] (plus any other header your upload sends).`,
          });
      }
    }
  }

  async function corsByPreflight(wildcardRule) {
    // A preflight sends no body and changes nothing in the bucket.
    const target = presign({ method: 'PUT', url: client.objectUrl(o.bucket, `cors-preflight-${randomUUID()}`), credentials: o.credentials, region: o.region, expiresSeconds: 60 });
    const preflight = (origin) =>
      client.request({ method: 'OPTIONS', url: target, signed: false, headers: { origin, 'access-control-request-method': 'PUT', 'access-control-request-headers': 'content-type' } });
    const allowed = (res, origin) => {
      if ('error' in res || res.status >= 400) return false;
      const acao = res.headers.get('access-control-allow-origin');
      const methods = (res.headers.get('access-control-allow-methods') ?? '').toUpperCase();
      return (acao === '*' || acao === origin) && (methods === '' || methods.includes('PUT'));
    };
    if (wants(wildcardRule)) {
      const probe = 'https://cors-probe.invalid';
      const res = await preflight(probe);
      if ('error' in res) notChecked(wildcardRule, `The CORS preflight could not run (${res.error}).`);
      else {
        checked(wildcardRule, 'behaviour');
        if (allowed(res, probe)) {
          // What else the same origin may do, each asked by another preflight (OPTIONS only; a
          // preflight changes nothing). A preflight cannot show ExposeHeaders.
          const ask = (m, h) => client.request({ method: 'OPTIONS', url: target, signed: false, headers: { origin: probe, 'access-control-request-method': m, ...(h ? { 'access-control-request-headers': h } : {}) } });
          const methodOk = async (m) => { const r = await ask(m); return !('error' in r) && r.status < 400 && ['*', probe].includes(r.headers.get('access-control-allow-origin')) && (r.headers.get('access-control-allow-methods') ?? '').toUpperCase().split(/\s*,\s*/).some((x) => x === m || x === '*'); };
          const methods = ['PUT'];
          for (const m of ['GET', 'HEAD', 'POST', 'DELETE']) if (await methodOk(m)) methods.push(m);
          const h = await ask('PUT', 'content-type, x-review-probe');
          const anyHeader = !('error' in h) && h.status < 400 && /(^|,)\s*(\*|x-review-probe)\s*(,|$)/i.test(h.headers.get('access-control-allow-headers') ?? '');
          const credentials = /^\s*true\s*$/i.test(res.headers.get('access-control-allow-credentials') ?? '');
          const seen = { origins: ['*'], methods, headers: anyHeader ? ['*'] : ['content-type'], credentials };
          const fr = classifyCors(seen);
          const evidence = { probeOrigin: probe, allowOrigin: res.headers.get('access-control-allow-origin'), methods, anyHeader, credentials, fr };
          if (fr === 'FR-C03')
            find(wildcardRule, 'behaviour', {
              message: 'A CORS preflight from an unrelated origin is allowed to PUT, and nothing else: no other method, no header outside a closed list and no credentials. ExposeHeaders not verified: a preflight does not show ExposeHeaders. To check it, read the bucket\'s CORS configuration (with a key allowed to read it, or on R2 with REVIEW_CLOUDFLARE_ACCOUNT_ID and REVIEW_CLOUDFLARE_API_TOKEN): it should expose no header but ETag.',
              evidence: { ...evidence, exposeHeaders: 'not verified' },
              fix: 'Nothing is required. To narrow it, list your app\'s own origins in the CORS policy instead of "*".',
            });
          else
            find(wildcardRule, 'behaviour', {
              message: `A CORS preflight from an unrelated origin is allowed to PUT and also ${brokenConditions(seen).join(', ')}: any website can do more than upload with a URL your app signed.`,
              evidence,
              fix: 'List your app\'s own origins in the CORS policy instead of "*" (for a self-hosted service, in its server-wide CORS setting), or allow only PUT with a closed header list and no credentials.',
            });
        }
      }
    }
    if (wants('FLA-S09')) {
      if (!o.corsOrigin) notChecked('FLA-S09', 'No app origin was given (corsOrigin), so direct upload from the browser was not checked.');
      else {
        const origin = new URL(o.corsOrigin).origin;
        const res = await preflight(origin);
        if ('error' in res) notChecked('FLA-S09', `The CORS preflight could not run (${res.error}).`);
        else {
          checked('FLA-S09', 'behaviour');
          if (!allowed(res, origin))
            find('FLA-S09', 'behaviour', {
              message: `A CORS preflight from ${origin} for PUT with Content-Type is refused, so a direct upload from that page will fail in the browser.`,
              evidence: { origin, status: res.status },
              fix: `Add a CORS rule for ${origin} with PUT and the content-type header in the bucket settings.`,
            });
        }
      }
    }
  }

  async function r2devByBehaviour(apiFailure) {
    // The public URL is the user's own; nothing is sent but an unsigned GET of
    // a key that does not exist.
    const url = new URL(`probe-${randomUUID()}`, o.publicUrl.replace(/\/?$/, '/'));
    const r = await client.request({ method: 'GET', url, signed: false });
    if ('error' in r) return notChecked('FLA-R01', `The r2.dev address could not be reached (${r.error}).`);
    checked('FLA-R01', 'behaviour');
    if (r.status === 404 || r.status === 200)
      find('FLA-R01', 'behaviour', {
        message: 'The r2.dev address answers anonymous requests for this bucket: every object can be read by anyone with the address and the key.',
        evidence: { status: r.status, ...(apiFailure ? { cloudflareApi: apiFailure } : {}) },
        fix: 'Disable the r2.dev URL in the bucket settings. Cloudflare documents r2.dev as rate-limited and for development only; for production, connect a custom domain and do not CNAME it to r2.dev.',
      });
  }

  async function probeObject(id, url, where) {
    if (!wants(id)) return;
    if (!url) return notChecked(id, `No object key was given (probeKey), so anonymous reads through ${where} were not checked.`);
    const r = await client.request({ method: 'GET', url, signed: false, headers: { range: 'bytes=0-0' } });
    if ('error' in r) return notChecked(id, `The anonymous read probe could not run (${r.error}).`);
    checked(id, 'behaviour');
    if (r.status === 200 || r.status === 206) {
      const sev = id === 'FLA-R02' ? (o.expectPrivate ? 'high' : 'info') : undefined;
      find(id, 'behaviour', {
        severity: sev,
        message: `An unsigned request reads the object you named through ${where} (HTTP ${r.status}).`,
        evidence: { status: r.status },
        fix:
          id === 'FLA-R02'
            ? 'If these files are meant to be private, remove the custom domain from the bucket and serve files through your app after an authorization check, or put the domain behind an access control layer.'
            : 'Remove the policy statement or ACL that grants s3:GetObject to everyone on this key or prefix, then turn on Block Public Access.',
      });
    }
  }
}
