// Signed URLs the user pastes: what each says about itself. Ported from @filelayer/audit's
// analyser (Apache-2.0, same maintainer) onto this package's rules and report. Offline: no
// network, no Node APIs beyond URL and atob. stripSecrets() removes signatures and session
// tokens before anything is parsed, and no URL is ever echoed back.
import { stripSecrets } from './sanitize.js';
import { newReport, addFinding } from '../report.js';

const DAY = 86400;
const SIGV4_MAX = 604800;
const RENDERS_INLINE = new Set(['text/html', 'application/xhtml+xml', 'image/svg+xml', 'text/xml', 'application/xml', 'text/javascript', 'application/javascript']);

const parseAmzDate = (s) => { const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(s ?? ''); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])) : null; };
function jwtPayload(token) {
  const seg = (token ?? '').split('.')[1];
  if (!seg) return null;
  try { const b = seg.replace(/-/g, '+').replace(/_/g, '/'); const p = JSON.parse(atob(b + '='.repeat((4 - (b.length % 4)) % 4))); return p && typeof p === 'object' ? p : null; } catch { return null; }
}
function duration(seconds) {
  const s = Math.abs(Math.round(seconds));
  const unit = (n, name) => { const v = Number.isInteger(n) ? String(n) : n.toFixed(1); return `${v} ${name}${v === '1' ? '' : 's'}`; };
  if (s >= DAY) return unit(s / DAY, 'day');
  if (s >= 3600) return unit(s / 3600, 'hour');
  if (s >= 60) return unit(Math.round(s / 60), 'minute');
  return unit(s, 'second');
}

/** Analyse several pasted URLs into one report. Lines that are empty or comments are skipped. */
export function analyzeUrls(lines, opts = {}) {
  const report = newReport({ kind: 'url', count: 0 });
  let n = 0;
  for (const raw of lines) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    n++;
    analyzeOne(raw, `URL ${n}`, report, opts);
  }
  report.target.count = n;
  report.checked.unshift(`${n} pasted URL${n === 1 ? '' : 's'}, read offline with signatures and session tokens removed first`);
  return report;
}

function analyzeOne(raw, label, report, opts) {
  const now = opts.now ?? new Date();
  const max = opts.maxExpiresSeconds ?? 3600;
  const { url, removed } = stripSecrets(raw);
  let u;
  try { u = new URL(url); } catch { report.notChecked.push({ what: label, reason: 'not an absolute URL' }); return; }
  if (!/^https?:$/.test(u.protocol)) { report.notChecked.push({ what: label, reason: 'not an http or https URL' }); return; }
  const p = new Map();
  for (const [k, v] of u.searchParams) if (!p.has(k.toLowerCase())) p.set(k.toLowerCase(), v);
  const host = u.hostname.toLowerCase();
  const isR2 = host.endsWith('.r2.cloudflarestorage.com');
  const hadSessionToken = removed.includes('x-amz-security-token');
  let provider = 'unknown';
  if (p.has('x-amz-algorithm') || p.has('x-amz-credential')) provider = isR2 ? 'Cloudflare R2' : 'S3 (Signature Version 4)';
  else if (p.has('awsaccesskeyid') && p.has('expires')) provider = 'S3 (Signature Version 2)';
  else if (/\/storage\/v1\/object\/sign\//.test(u.pathname) && p.has('token')) provider = 'Supabase Storage';
  else if ([...p.keys()].some((k) => k.startsWith('x-goog-')) || p.has('googleaccessid')) provider = 'Google Cloud Storage';
  else if (p.has('sv') && p.has('se') && removed.includes('sig')) provider = 'Azure Blob Storage';
  const ev = (t) => `${label} (${provider}, ${host}): ${t}`;
  const find = (rule, t) => addFinding(report, { rule, status: 'confirmed', observed: true, evidence: ev(t) });
  const note = (t) => report.notes.push(ev(t));

  if (provider === 'unknown') { report.notChecked.push({ what: label, reason: 'not a recognised signed URL (S3 Signature Version 4 or 2, Cloudflare R2, Supabase Storage)' }); return; }
  if (provider === 'Google Cloud Storage' || provider === 'Azure Blob Storage') { report.notChecked.push({ what: label, reason: `${provider} signed URLs are recognised but not analysed yet` }); return; }

  const keyType = (keyId) => {
    if (!/^(AKIA|ASIA)[A-Z0-9]{12,}$/.test(keyId ?? '')) { report.notChecked.push({ what: `${label} key type`, reason: 'the access key id is not in AWS format' }); return; }
    if (keyId.startsWith('AKIA')) find('FR-U05', 'signed with a long-term IAM user access key (AKIA...)');
    else note(`signed with temporary credentials (ASIA...${hadSessionToken ? ', session token present and removed' : ''}); the session's end is not in the URL`);
  };
  const expiry = (signedAt, expiresAt, lifetime) => {
    if (lifetime !== null && lifetime > max) find('FR-U01', `valid for ${duration(lifetime)} from signing (threshold ${duration(max)})`);
    const left = Math.round((expiresAt.getTime() - now.getTime()) / 1000);
    note(left <= 0 ? `expired ${duration(left)} ago, at ${expiresAt.toISOString()}` : `expires in ${duration(left)}, at ${expiresAt.toISOString()}`);
  };

  if (provider === 'S3 (Signature Version 4)' || provider === 'Cloudflare R2') {
    if (provider === 'Cloudflare R2') report.notChecked.push({ what: `${label} key type`, reason: 'R2 keys do not show whether they are long-term or temporary' });
    else keyType((p.get('x-amz-credential') ?? '').split('/')[0]);
    const signedAt = parseAmzDate(p.get('x-amz-date'));
    const exp = Number(p.get('x-amz-expires'));
    if (signedAt && Number.isInteger(exp) && exp > 0) {
      expiry(signedAt, new Date(signedAt.getTime() + exp * 1000), exp);
      if (exp > SIGV4_MAX) note(`X-Amz-Expires is ${exp}, above the ${SIGV4_MAX} seconds Signature Version 4 documents as its maximum`);
    } else report.notChecked.push({ what: `${label} lifetime`, reason: 'X-Amz-Date or X-Amz-Expires is missing or malformed' });
    const rct = (p.get('response-content-type') ?? '').split(';')[0].trim().toLowerCase();
    const rcd = (p.get('response-content-disposition') ?? '').toLowerCase();
    if (RENDERS_INLINE.has(rct) && !rcd.startsWith('attachment')) find('FR-T01', `asks the storage service to answer with Content-Type ${rct}, so a browser renders or runs the file on the storage domain`);
    const op = p.get('x-id');
    if (op === 'PutObject' || op === 'UploadPart') {
      const signed = (p.get('x-amz-signedheaders') ?? '').toLowerCase().split(';');
      if (!signed.includes('content-length')) find('FR-U03', `presigned ${op} whose signed headers do not include content-length`);
    } else report.notChecked.push({ what: `${label} upload size`, reason: 'the operation is not recorded in the URL (no x-id), so it cannot tell an upload URL' });
    if (provider === 'Cloudflare R2') note('what revokes an R2 presigned URL is not stated here: not tested yet');
  }
  if (provider === 'S3 (Signature Version 2)') {
    keyType(p.get('awsaccesskeyid'));
    find('FR-U06', 'signed with Signature Version 2');
    const epoch = Number(p.get('expires'));
    if (Number.isInteger(epoch) && epoch > 0) expiry(null, new Date(epoch * 1000), null);
    report.notChecked.push({ what: `${label} lifetime`, reason: 'Signature Version 2 does not record when the URL was signed' });
  }
  if (provider === 'Supabase Storage') {
    const c = jwtPayload(p.get('token'));
    if (c && Number.isInteger(c.exp)) {
      const signedAt = Number.isInteger(c.iat) ? new Date(c.iat * 1000) : null;
      expiry(signedAt, new Date(c.exp * 1000), signedAt ? c.exp - c.iat : null);
      note('read from the token, not verified; rotating and revoking the project\'s URL signing key makes existing signed URLs fail, but CDN copies can be served until purged');
    } else report.notChecked.push({ what: `${label} lifetime`, reason: 'the token could not be decoded' });
  }
}
