// What a pasted signed URL says about itself, field by field (D196 item 8, 27 December 2026): the
// provider, the operation, when it was signed and when it ends, the signing algorithm, what kind of
// key signed it, the headers the signature covers, and the content type and disposition it asks the
// storage service to answer with. Offline, like analyze.js: stripSecrets() runs first, and nothing
// here returns the path (the object key), the bucket in the path, an access key id, an account or a
// file name from a disposition. The host is returned, as analyze.js does in its evidence, and it may
// carry the bucket, the storage account or (on R2) the account id. Every value copied from the URL
// passes fields.js's whitelist first, so no newline, escape or huge value reaches a report (06, I1).
import { stripSecrets } from './sanitize.js';
import { UNRECOGNISED, echo, TOKEN, SERVICE_VERSION, mediaType, headerList, hostForReport, parseAmzDate, isoDate, fromEpoch, V4_MAX_SECONDS } from './fields.js';

function jwtPayload(token) {
  const seg = (token ?? '').split('.')[1];
  if (!seg) return null;
  try { const b = seg.replace(/-/g, '+').replace(/_/g, '/'); const p = JSON.parse(atob(b + '='.repeat((4 - (b.length % 4)) % 4))); return p && typeof p === 'object' ? p : null; } catch { return null; }
}
const AZURE_PERMS = { r: 'read', a: 'add', c: 'create', w: 'write', d: 'delete', x: 'delete version', y: 'permanent delete', l: 'list', t: 'tags', f: 'find', m: 'move', e: 'execute', o: 'ownership', p: 'permissions', i: 'set immutability policy' };
const dispositionType = (v) => { const t = (v ?? '').split(';')[0].trim().toLowerCase(); return t === 'inline' || t === 'attachment' ? t : t ? 'other' : null; };
const GOOG_KEYS = { 'GOOG4-HMAC-SHA256': 'an HMAC key (long-term)', 'GOOG4-RSA-SHA256': 'a service account (RSA)' };
const isGcsHost = (h) => h === 'storage.googleapis.com' || h.endsWith('.storage.googleapis.com');

/**
 * @param {string} raw one pasted URL
 * @param {{ now?: Date, label?: string }} [opts]
 * @returns {object} the fields the URL states; a field the URL does not state is null
 */
export function inspectUrl(raw, opts = {}) {
  const now = opts.now ?? new Date();
  const label = opts.label ?? 'URL';
  const { url, removed } = stripSecrets(raw);
  let u;
  try { u = new URL(url); } catch { return { label, provider: null, problem: 'not an absolute URL' }; }
  if (!/^https?:$/.test(u.protocol)) return { label, provider: null, problem: 'not an http or https URL' };
  const p = new Map();
  for (const [k, v] of u.searchParams) if (!p.has(k.toLowerCase())) p.set(k.toLowerCase(), v);
  const host = u.hostname.toLowerCase();
  const out = { label, provider: null, host: hostForReport(host), operation: null, signedAt: null, startsAt: null, expiresAt: null, lifetimeSeconds: null, secondsLeft: null, algorithm: null, key: null, signedHeaders: null, answerContentType: null, answerDisposition: null, removed };
  const ends = (signedAt, expiresAt) => {
    out.signedAt = signedAt ? signedAt.toISOString() : null;
    out.expiresAt = expiresAt ? expiresAt.toISOString() : null;
    out.lifetimeSeconds = signedAt && expiresAt ? Math.round((expiresAt - signedAt) / 1000) : null;
    out.secondsLeft = expiresAt ? Math.round((expiresAt - now) / 1000) : null;
  };
  // A V4 signature's expiry above seven days is refused by the storage service: no lifetime to report.
  const v4ends = (signedAt, exp, param, scheme) => {
    if (signedAt && Number.isInteger(exp) && exp > V4_MAX_SECONDS) { ends(signedAt, null); out.problem = `${param} is ${exp} seconds, above the ${V4_MAX_SECONDS} (7 days) ${scheme} allows, so the URL is not valid`; return; }
    ends(signedAt, signedAt && Number.isInteger(exp) && exp > 0 ? new Date(signedAt.getTime() + exp * 1000) : null);
  };
  const awsKey = (id) => (/^AKIA[A-Z0-9]{12,}$/.test(id ?? '') ? 'long-term IAM user access key (AKIA...)' : /^ASIA[A-Z0-9]{12,}$/.test(id ?? '') ? 'temporary credentials (ASIA...)' : 'not in AWS format');

  if (p.has('x-amz-algorithm') || p.has('x-amz-credential')) {
    // An X-Amz signature on a Google Cloud Storage host is GCS's S3-compatible signing, not S3 (I6).
    const gcs = isGcsHost(host);
    out.provider = host.endsWith('.r2.cloudflarestorage.com') ? 'Cloudflare R2' : gcs ? 'Google Cloud Storage (S3-compatible signature)' : 'S3 (Signature Version 4)';
    out.algorithm = echo(p.get('x-amz-algorithm'), TOKEN);
    v4ends(parseAmzDate(p.get('x-amz-date')), Number(p.get('x-amz-expires')), 'X-Amz-Expires', 'Signature Version 4');
    out.key = out.provider === 'Cloudflare R2' ? 'an R2 API token key (R2 does not show whether it is long-term)' : gcs ? 'not read: the AWS key id formats do not apply to Google Cloud Storage' : awsKey((p.get('x-amz-credential') ?? '').split('/')[0]);
    out.operation = echo(p.get('x-id'), TOKEN);
    out.signedHeaders = headerList(p.get('x-amz-signedheaders'));
    out.answerContentType = mediaType(p.get('response-content-type'));
    out.answerDisposition = dispositionType(p.get('response-content-disposition'));
  } else if (p.has('awsaccesskeyid') && p.has('expires')) {
    out.provider = 'S3 (Signature Version 2)';
    out.algorithm = 'Signature Version 2 (HMAC-SHA1)';
    ends(null, fromEpoch(Number(p.get('expires'))));
    out.key = awsKey(p.get('awsaccesskeyid'));
    out.answerContentType = mediaType(p.get('response-content-type'));
    out.answerDisposition = dispositionType(p.get('response-content-disposition'));
  } else if (/\/storage\/v1\/object\/sign\//.test(u.pathname) && p.has('token')) {
    out.provider = 'Supabase Storage';
    out.operation = 'download';
    out.algorithm = 'a JWT signed with the project\'s URL signing key';
    const c = jwtPayload(p.get('token'));
    ends(c ? fromEpoch(c.iat) : null, c ? fromEpoch(c.exp) : null);
    out.key = 'the project\'s URL signing key';
  } else if ([...p.keys()].some((k) => k.startsWith('x-goog-')) || p.has('googleaccessid')) {
    out.provider = 'Google Cloud Storage';
    if (p.has('x-goog-algorithm')) {
      // Only the two algorithms Google documents are named; anything else is not guessed at (I6).
      const alg = (p.get('x-goog-algorithm') ?? '').toUpperCase();
      out.algorithm = GOOG_KEYS[alg] ? alg : UNRECOGNISED;
      v4ends(parseAmzDate(p.get('x-goog-date')), Number(p.get('x-goog-expires')), 'X-Goog-Expires', 'V4 signing');
      out.key = GOOG_KEYS[alg] ?? UNRECOGNISED;
      out.signedHeaders = headerList(p.get('x-goog-signedheaders'));
    } else {
      out.algorithm = 'V2 signing (GoogleAccessId and Expires)';
      ends(null, fromEpoch(Number(p.get('expires'))));
      out.key = 'a service account';
    }
    out.answerContentType = mediaType(p.get('response-content-type'));
    out.answerDisposition = dispositionType(p.get('response-content-disposition'));
  } else if (p.has('sv') && p.has('se') && removed.includes('sig')) {
    out.provider = 'Azure Blob Storage';
    out.algorithm = `shared access signature, service version ${echo(p.get('sv'), SERVICE_VERSION) ?? UNRECOGNISED}`;
    // An Azure SAS states a start time (st), not when it was signed: the lifetime counts from it.
    const st = isoDate(p.get('st')); const se = isoDate(p.get('se'));
    ends(st, se);
    out.signedAt = null; out.startsAt = st ? st.toISOString() : null;
    const sp = new Set((p.get('sp') ?? '').replace(/[^a-z]/gi, ''));
    out.operation = sp.size ? [...sp].map((c) => AZURE_PERMS[c] ?? `unrecognised (${c})`).join(', ') : null;
    out.key = p.has('skoid') ? 'a user delegation key' : p.has('si') ? 'a stored access policy' : `the storage account key${p.has('ss') ? ' (account SAS)' : ''}`;
    out.answerContentType = mediaType(p.get('rsct'));
    out.answerDisposition = dispositionType(p.get('rscd'));
  } else {
    out.problem = 'not a recognised signed URL';
  }
  return out;
}

const span = (s) => {
  const a = Math.abs(s);
  const f = (n, w) => `${Number.isInteger(n) ? n : n.toFixed(1)} ${w}${n === 1 ? '' : 's'}`;
  return a >= 86400 ? f(a / 86400, 'day') : a >= 3600 ? f(a / 3600, 'hour') : a >= 60 ? f(Math.round(a / 60), 'minute') : f(a, 'second');
};

/** The lines the text report prints for one inspected URL. */
export function inspectLines(i) {
  if (!i.provider) return [`${i.label}: ${i.problem}`];
  const l = [`${i.label} (${i.provider}, ${i.host})`];
  l.push(`  operation: ${i.operation ?? 'not stated in the URL'}`);
  if (i.startsAt) l.push(`  valid from: ${i.startsAt}`);
  else l.push(`  signed at: ${i.signedAt ?? 'not stated in the URL'}`);
  l.push(`  ends: ${i.expiresAt ? `${i.expiresAt} (${i.secondsLeft <= 0 ? `expired ${span(i.secondsLeft)} ago` : `in ${span(i.secondsLeft)}`})` : i.problem ? `never valid: ${i.problem}` : 'not stated in the URL'}`);
  if (i.lifetimeSeconds !== null) l.push(`  valid for: ${span(i.lifetimeSeconds)} from ${i.startsAt ? 'its start time' : 'signing'}`);
  l.push(`  algorithm: ${i.algorithm ?? 'not stated in the URL'}`);
  l.push(`  signed by: ${i.key ?? 'not stated in the URL'}`);
  if (i.signedHeaders) l.push(`  headers the signature covers: ${i.signedHeaders.length ? i.signedHeaders.join(', ') : 'none listed'}`);
  l.push(`  asks the storage to answer with: Content-Type ${i.answerContentType ?? '(the stored one)'}, disposition ${i.answerDisposition ?? '(the stored one)'}`);
  if (i.removed.length) l.push(`  removed before reading: ${i.removed.join(', ')}`);
  return l;
}
