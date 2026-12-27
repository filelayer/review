// Signed URLs the user pastes: what each says about itself. Ported from @filelayer/audit's
// analyser (Apache-2.0, same maintainer) onto this package's rules and report. Offline: no
// network, no Node APIs beyond URL and atob. stripSecrets() removes signatures and session
// tokens before anything is parsed, and no URL is ever echoed back.
import { stripSecrets } from './sanitize.js';
import { newReport, addFinding } from '../report.js';
import { inspectUrl } from './inspect.js';
import { parseAmzDate, isoDate, fromEpoch, hostForReport, V4_MAX_SECONDS } from './fields.js';

const DAY = 86400;
const SIGV4_MAX = V4_MAX_SECONDS;
const RENDERS_INLINE = new Set(['text/html', 'application/xhtml+xml', 'image/svg+xml', 'text/xml', 'application/xml', 'text/javascript', 'application/javascript']);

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

// Google Cloud Storage and Azure: one check per finding, each with its own bad URL in
// test/url.test.js, where every check is also seen to fail by switching it off (opts.disable).
// A check reads only parameters that remain after stripSecrets(); none of them echoes a value
// that names an account, a key or an object.
const inlineType = (p, ctKey, cdKey) => {
  const ct = (p.get(ctKey) ?? '').split(';')[0].trim().toLowerCase();
  return RENDERS_INLINE.has(ct) && !(p.get(cdKey) ?? '').toLowerCase().startsWith('attachment') ? ct : null;
};
const expiryNote = (ctx, expiresAt) => {
  const left = Math.round((expiresAt.getTime() - ctx.now.getTime()) / 1000);
  ctx.note(left <= 0 ? `expired ${duration(left)} ago, at ${expiresAt.toISOString()}` : `expires in ${duration(left)}, at ${expiresAt.toISOString()}`);
};

export const URL_CHECKS = [
  {
    id: 'gcs/lifetime', rule: 'FR-U01', provider: 'Google Cloud Storage',
    run(ctx) {
      const { p } = ctx;
      if (!p.has('x-goog-algorithm')) {
        const at = fromEpoch(Number(p.get('expires')));
        if (at) expiryNote(ctx, at);
        ctx.notChecked('lifetime', 'V2 signing does not record when the URL was signed');
        return;
      }
      const signedAt = parseAmzDate(p.get('x-goog-date'));
      const exp = Number(p.get('x-goog-expires'));
      if (!signedAt || !Number.isInteger(exp) || exp <= 0) { ctx.notChecked('lifetime', 'X-Goog-Date or X-Goog-Expires is missing or malformed'); return; }
      // Above the V4 maximum the storage refuses the URL: it is not valid, so not long-lived either.
      if (exp > SIGV4_MAX) { ctx.note(`X-Goog-Expires is ${exp}, above the ${SIGV4_MAX} seconds (7 days) V4 signing allows, so the URL is not valid`); return; }
      if (exp > ctx.max) ctx.find('FR-U01', `valid for ${duration(exp)} from signing (threshold ${duration(ctx.max)})`);
      expiryNote(ctx, new Date(signedAt.getTime() + exp * 1000));
    },
  },
  {
    id: 'gcs/hmac-key', rule: 'FR-U05', provider: 'Google Cloud Storage',
    run(ctx) {
      const alg = (ctx.p.get('x-goog-algorithm') ?? '').toUpperCase();
      if (alg === 'GOOG4-HMAC-SHA256') ctx.find('FR-U05', 'signed with an HMAC key (GOOG4-HMAC-SHA256), a long-term key; a URL it signed stays valid until it expires or the key is rotated or deleted');
      else if (alg === 'GOOG4-RSA-SHA256') ctx.notChecked('key type', 'signed with a service account (RSA): the URL does not say whether a downloaded key or IAM signing was used');
      else ctx.notChecked('key type', 'X-Goog-Algorithm is not one Google Cloud Storage documents (GOOG4-HMAC-SHA256 or GOOG4-RSA-SHA256)');
    },
  },
  {
    id: 'gcs/v2', rule: 'FR-U06', provider: 'Google Cloud Storage',
    run(ctx) {
      if (!ctx.p.has('x-goog-algorithm') && ctx.p.has('googleaccessid')) ctx.find('FR-U06', 'signed with V2 signing (GoogleAccessId and Expires)');
    },
  },
  {
    id: 'gcs/inline-type', rule: 'FR-T01', provider: 'Google Cloud Storage',
    run(ctx) {
      const ct = inlineType(ctx.p, 'response-content-type', 'response-content-disposition');
      if (ct) ctx.find('FR-T01', `asks the storage service to answer with Content-Type ${ct}, so a browser renders or runs the file on the storage domain`);
      ctx.notChecked('upload size', 'a Google Cloud Storage URL does not record its method, so it cannot tell an upload URL');
    },
  },
  {
    id: 'azure/lifetime', rule: 'FR-U01', provider: 'Azure Blob Storage',
    run(ctx) {
      const se = isoDate(ctx.p.get('se')); const st = isoDate(ctx.p.get('st'));
      if (!se) { ctx.notChecked('lifetime', 'se (expiry) is missing or malformed'); return; }
      // With no start time the URL was signed at or before now, so se - now is a lower bound.
      const lifetime = Math.round((se.getTime() - (st ?? ctx.now).getTime()) / 1000);
      if (lifetime > ctx.max) ctx.find('FR-U01', st ? `valid for ${duration(lifetime)} from its start time (threshold ${duration(ctx.max)})` : `valid for at least ${duration(lifetime)} more (no start time in the URL; counted from now; threshold ${duration(ctx.max)})`);
      expiryNote(ctx, se);
    },
  },
  {
    id: 'azure/account-key', rule: 'FR-U05', provider: 'Azure Blob Storage',
    run(ctx) {
      const { p } = ctx;
      if (p.has('skoid')) ctx.note('signed with a user delegation key: revoking the user\'s delegation keys revokes it');
      else if (p.has('si')) ctx.note('bound to a stored access policy: changing or deleting that policy revokes it');
      else ctx.find('FR-U05', `signed with the storage account key (no stored access policy, no user delegation key)${p.has('ss') ? ', as an account SAS' : ''}: only rotating the account key revokes it`);
    },
  },
  {
    id: 'azure/write', rule: 'FR-U03', provider: 'Azure Blob Storage',
    run(ctx) {
      const sp = ctx.p.get('sp') ?? '';
      const letters = [...new Set(sp.replace(/[^a-z]/gi, ''))].join(''); // at most 52 letters echoed
      if (/[acw]/.test(sp)) ctx.find('FR-U03', `grants upload (sp=${letters}); a SAS cannot bound the size of what is uploaded`);
      if (/d/.test(sp)) ctx.note(`also grants delete (sp=${letters})`);
      if (/http(?!s)/.test(ctx.p.get('spr') ?? '')) ctx.note('allows plain HTTP (spr includes http)');
    },
  },
  {
    id: 'azure/inline-type', rule: 'FR-T01', provider: 'Azure Blob Storage',
    run(ctx) {
      const ct = inlineType(ctx.p, 'rsct', 'rscd');
      if (ct) ctx.find('FR-T01', `asks the storage service to answer with Content-Type ${ct} (rsct), so a browser renders or runs the file on the storage domain`);
    },
  },
];

/** Analyse several pasted URLs into one report. Lines that are empty or comments are skipped. */
export function analyzeUrls(lines, opts = {}) {
  const report = newReport({ kind: 'url', count: 0 });
  report.urls = []; // what each URL says about itself, field by field (inspect.js)
  let n = 0;
  for (const raw of lines) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    n++;
    analyzeOne(raw, `URL ${n}`, report, opts);
    report.urls.push(inspectUrl(raw, { now: opts.now, label: `URL ${n}` }));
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
  const isGcs = host === 'storage.googleapis.com' || host.endsWith('.storage.googleapis.com');
  const hadSessionToken = removed.includes('x-amz-security-token');
  let provider = 'unknown';
  if (p.has('x-amz-algorithm') || p.has('x-amz-credential')) provider = isR2 ? 'Cloudflare R2' : isGcs ? 'Google Cloud Storage (S3-compatible signature)' : 'S3 (Signature Version 4)';
  else if (p.has('awsaccesskeyid') && p.has('expires')) provider = 'S3 (Signature Version 2)';
  else if (/\/storage\/v1\/object\/sign\//.test(u.pathname) && p.has('token')) provider = 'Supabase Storage';
  else if ([...p.keys()].some((k) => k.startsWith('x-goog-')) || p.has('googleaccessid')) provider = 'Google Cloud Storage';
  else if (p.has('sv') && p.has('se') && removed.includes('sig')) provider = 'Azure Blob Storage';
  const ev = (t) => `${label} (${provider}, ${hostForReport(host)}): ${t}`;
  const find = (rule, t) => addFinding(report, { rule, status: 'confirmed', observed: true, evidence: ev(t) });
  const note = (t) => report.notes.push(ev(t));

  if (provider === 'unknown') { report.notChecked.push({ what: label, reason: 'not a recognised signed URL (S3 Signature Version 4 or 2, Cloudflare R2, Supabase Storage, Google Cloud Storage, Azure Blob Storage SAS)' }); return; }
  if (provider === 'Google Cloud Storage' || provider === 'Azure Blob Storage') {
    const disabled = new Set(opts.disable ?? []);
    const ctx = { p, now, max, find, note, notChecked: (what, reason) => report.notChecked.push({ what: `${label} ${what}`, reason }) };
    for (const c of URL_CHECKS) if (c.provider === provider && !disabled.has(c.id)) c.run(ctx);
    return;
  }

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

  if (provider === 'S3 (Signature Version 4)' || provider === 'Cloudflare R2' || provider === 'Google Cloud Storage (S3-compatible signature)') {
    if (provider === 'Cloudflare R2') report.notChecked.push({ what: `${label} key type`, reason: 'R2 keys do not show whether they are long-term or temporary' });
    else if (isGcs) report.notChecked.push({ what: `${label} key type`, reason: 'an S3-compatible signature on Google Cloud Storage: the AWS key id formats do not apply' });
    else keyType((p.get('x-amz-credential') ?? '').split('/')[0]);
    const signedAt = parseAmzDate(p.get('x-amz-date'));
    const exp = Number(p.get('x-amz-expires'));
    if (signedAt && Number.isInteger(exp) && exp > 0) {
      // Above the Signature Version 4 maximum the storage refuses the URL: not valid, so not long-lived.
      if (exp > SIGV4_MAX) note(`X-Amz-Expires is ${exp}, above the ${SIGV4_MAX} seconds (7 days) Signature Version 4 allows, so the URL is not valid`);
      else expiry(signedAt, new Date(signedAt.getTime() + exp * 1000), exp);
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
    const at = fromEpoch(Number(p.get('expires')));
    if (at) expiry(null, at, null);
    report.notChecked.push({ what: `${label} lifetime`, reason: 'Signature Version 2 does not record when the URL was signed' });
  }
  if (provider === 'Supabase Storage') {
    const c = jwtPayload(p.get('token'));
    if (c && fromEpoch(c.exp)) {
      const signedAt = fromEpoch(c.iat);
      expiry(signedAt, new Date(c.exp * 1000), signedAt ? c.exp - c.iat : null);
      note('read from the token, not verified; rotating and revoking the project\'s URL signing key makes existing signed URLs fail, but CDN copies can be served until purged');
    } else report.notChecked.push({ what: `${label} lifetime`, reason: 'the token could not be decoded' });
  }
}
