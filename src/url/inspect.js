// What a pasted signed URL says about itself, field by field (D196 item 8, 27 December 2026): the
// provider, the operation, when it was signed and when it ends, the signing algorithm, what kind of
// key signed it, the headers the signature covers, and the content type and disposition it asks the
// storage service to answer with. Offline, like analyze.js: stripSecrets() runs first, and nothing
// here returns the path (the object key), the bucket in the path, an access key id, an account or a
// file name from a disposition. The host is returned, as analyze.js does in its evidence.
import { stripSecrets } from './sanitize.js';

const parseAmzDate = (s) => { const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(s ?? ''); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])) : null; };
const isoDate = (s) => { if (!s) return null; const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00Z` : s); return Number.isNaN(d.getTime()) ? null : d; };
function jwtPayload(token) {
  const seg = (token ?? '').split('.')[1];
  if (!seg) return null;
  try { const b = seg.replace(/-/g, '+').replace(/_/g, '/'); const p = JSON.parse(atob(b + '='.repeat((4 - (b.length % 4)) % 4))); return p && typeof p === 'object' ? p : null; } catch { return null; }
}
const AZURE_PERMS = { r: 'read', a: 'add', c: 'create', w: 'write', d: 'delete', x: 'delete version', y: 'permanent delete', l: 'list', t: 'tags', f: 'find', m: 'move', e: 'execute', o: 'ownership', p: 'permissions', i: 'set immutability policy' };
const dispositionType = (v) => { const t = (v ?? '').split(';')[0].trim().toLowerCase(); return t === 'inline' || t === 'attachment' ? t : t ? 'other' : null; };
const typeOnly = (v) => (v ?? '').split(';')[0].trim().toLowerCase() || null;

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
  const out = { label, provider: null, host, operation: null, signedAt: null, startsAt: null, expiresAt: null, lifetimeSeconds: null, secondsLeft: null, algorithm: null, key: null, signedHeaders: null, answerContentType: null, answerDisposition: null, removed };
  const ends = (signedAt, expiresAt) => {
    out.signedAt = signedAt ? signedAt.toISOString() : null;
    out.expiresAt = expiresAt ? expiresAt.toISOString() : null;
    out.lifetimeSeconds = signedAt && expiresAt ? Math.round((expiresAt - signedAt) / 1000) : null;
    out.secondsLeft = expiresAt ? Math.round((expiresAt - now) / 1000) : null;
  };
  const awsKey = (id) => (/^AKIA[A-Z0-9]{12,}$/.test(id ?? '') ? 'long-term IAM user access key (AKIA...)' : /^ASIA[A-Z0-9]{12,}$/.test(id ?? '') ? 'temporary credentials (ASIA...)' : 'not in AWS format');

  if (p.has('x-amz-algorithm') || p.has('x-amz-credential')) {
    out.provider = host.endsWith('.r2.cloudflarestorage.com') ? 'Cloudflare R2' : 'S3 (Signature Version 4)';
    out.algorithm = p.get('x-amz-algorithm') ?? null;
    const signedAt = parseAmzDate(p.get('x-amz-date')); const exp = Number(p.get('x-amz-expires'));
    ends(signedAt, signedAt && Number.isInteger(exp) && exp > 0 ? new Date(signedAt.getTime() + exp * 1000) : null);
    out.key = out.provider === 'Cloudflare R2' ? 'an R2 API token key (R2 does not show whether it is long-term)' : awsKey((p.get('x-amz-credential') ?? '').split('/')[0]);
    out.operation = p.get('x-id') ?? null;
    out.signedHeaders = (p.get('x-amz-signedheaders') ?? '').toLowerCase().split(';').filter(Boolean);
    out.answerContentType = typeOnly(p.get('response-content-type'));
    out.answerDisposition = dispositionType(p.get('response-content-disposition'));
  } else if (p.has('awsaccesskeyid') && p.has('expires')) {
    out.provider = 'S3 (Signature Version 2)';
    out.algorithm = 'Signature Version 2 (HMAC-SHA1)';
    const epoch = Number(p.get('expires'));
    ends(null, Number.isInteger(epoch) && epoch > 0 ? new Date(epoch * 1000) : null);
    out.key = awsKey(p.get('awsaccesskeyid'));
    out.answerContentType = typeOnly(p.get('response-content-type'));
    out.answerDisposition = dispositionType(p.get('response-content-disposition'));
  } else if (/\/storage\/v1\/object\/sign\//.test(u.pathname) && p.has('token')) {
    out.provider = 'Supabase Storage';
    out.operation = 'download';
    out.algorithm = 'a JWT signed with the project\'s URL signing key';
    const c = jwtPayload(p.get('token'));
    ends(c && Number.isInteger(c.iat) ? new Date(c.iat * 1000) : null, c && Number.isInteger(c.exp) ? new Date(c.exp * 1000) : null);
    out.key = 'the project\'s URL signing key';
  } else if ([...p.keys()].some((k) => k.startsWith('x-goog-')) || p.has('googleaccessid')) {
    out.provider = 'Google Cloud Storage';
    if (p.has('x-goog-algorithm')) {
      out.algorithm = p.get('x-goog-algorithm');
      const signedAt = parseAmzDate(p.get('x-goog-date')); const exp = Number(p.get('x-goog-expires'));
      ends(signedAt, signedAt && Number.isInteger(exp) && exp > 0 ? new Date(signedAt.getTime() + exp * 1000) : null);
      out.key = out.algorithm.toUpperCase() === 'GOOG4-HMAC-SHA256' ? 'an HMAC key (long-term)' : 'a service account (RSA)';
      out.signedHeaders = (p.get('x-goog-signedheaders') ?? '').toLowerCase().split(';').filter(Boolean);
    } else {
      out.algorithm = 'V2 signing (GoogleAccessId and Expires)';
      const epoch = Number(p.get('expires'));
      ends(null, Number.isInteger(epoch) && epoch > 0 ? new Date(epoch * 1000) : null);
      out.key = 'a service account';
    }
    out.answerContentType = typeOnly(p.get('response-content-type'));
    out.answerDisposition = dispositionType(p.get('response-content-disposition'));
  } else if (p.has('sv') && p.has('se') && removed.includes('sig')) {
    out.provider = 'Azure Blob Storage';
    out.algorithm = `shared access signature, service version ${p.get('sv')}`;
    // An Azure SAS states a start time (st), not when it was signed: the lifetime counts from it.
    const st = isoDate(p.get('st')); const se = isoDate(p.get('se'));
    ends(st, se);
    out.signedAt = null; out.startsAt = st ? st.toISOString() : null;
    const sp = (p.get('sp') ?? '').replace(/[^a-z]/gi, '');
    out.operation = sp ? [...sp].map((c) => AZURE_PERMS[c] ?? c).join(', ') : null;
    out.key = p.has('skoid') ? 'a user delegation key' : p.has('si') ? 'a stored access policy' : `the storage account key${p.has('ss') ? ' (account SAS)' : ''}`;
    out.answerContentType = typeOnly(p.get('rsct'));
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
  l.push(`  ends: ${i.expiresAt ? `${i.expiresAt} (${i.secondsLeft <= 0 ? `expired ${span(i.secondsLeft)} ago` : `in ${span(i.secondsLeft)}`})` : 'not stated in the URL'}`);
  if (i.lifetimeSeconds !== null) l.push(`  valid for: ${span(i.lifetimeSeconds)} from ${i.startsAt ? 'its start time' : 'signing'}`);
  l.push(`  algorithm: ${i.algorithm ?? 'not stated in the URL'}`);
  l.push(`  signed by: ${i.key ?? 'not stated in the URL'}`);
  if (i.signedHeaders) l.push(`  headers the signature covers: ${i.signedHeaders.length ? i.signedHeaders.join(', ') : 'none listed'}`);
  l.push(`  asks the storage to answer with: Content-Type ${i.answerContentType ?? '(the stored one)'}, disposition ${i.answerDisposition ?? '(the stored one)'}`);
  if (i.removed.length) l.push(`  removed before reading: ${i.removed.join(', ')}`);
  return l;
}
