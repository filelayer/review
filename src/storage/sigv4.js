// Ported from @filelayer/audit (Apache-2.0, same maintainer), unchanged.
// AWS Signature Version 4 with node:crypto: no SDK, no dependencies.
// Used for header-signed requests and for presigned URLs.

import { createHash, createHmac } from 'node:crypto';

const sha256hex = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
const hmac = (key, s) => createHmac('sha256', key).update(s, 'utf8').digest();

/** RFC 3986 encoding, as SigV4 requires. */
export function rfc3986(s) {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

function amzDate(d) {
  return d.toISOString().replace(/[:-]|\.\d{3}/g, '');
}

function canonicalQuery(url) {
  const pairs = [];
  for (const [k, v] of url.searchParams) pairs.push([rfc3986(k), rfc3986(v)]);
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  return pairs.map(([k, v]) => `${k}=${v}`).join('&');
}

function signingKey(secret, day, region, service) {
  return hmac(hmac(hmac(hmac('AWS4' + secret, day), region), service), 'aws4_request');
}

/**
 * Adds SigV4 headers to a request with no body.
 * @param {{ method: string, url: URL, headers?: Record<string,string>, payloadHash?: string, credentials: { accessKeyId: string, secretAccessKey: string, sessionToken?: string }, region: string, service?: string, now?: Date }} r
 * @returns {Record<string,string>} headers to send (host is set by fetch)
 */
export function signHeaders(r) {
  const service = r.service ?? 's3';
  const t = amzDate(r.now ?? new Date());
  const day = t.slice(0, 8);
  const payloadHash = r.payloadHash ?? sha256hex('');
  const h = {};
  for (const [k, v] of Object.entries(r.headers ?? {})) h[k.toLowerCase()] = String(v).trim();
  h['host'] = r.url.host;
  h['x-amz-date'] = t;
  h['x-amz-content-sha256'] = payloadHash;
  if (r.credentials.sessionToken) h['x-amz-security-token'] = r.credentials.sessionToken;
  const names = Object.keys(h).sort();
  const canonical = [
    r.method,
    r.url.pathname || '/',
    canonicalQuery(r.url),
    names.map((n) => `${n}:${h[n]}\n`).join(''),
    names.join(';'),
    payloadHash,
  ].join('\n');
  const scope = `${day}/${r.region}/${service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', t, scope, sha256hex(canonical)].join('\n');
  const sig = createHmac('sha256', signingKey(r.credentials.secretAccessKey, day, r.region, service)).update(toSign, 'utf8').digest('hex');
  const out = { ...h, authorization: `AWS4-HMAC-SHA256 Credential=${r.credentials.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${sig}` };
  delete out.host;
  return out;
}

/**
 * A presigned URL (query-string SigV4, UNSIGNED-PAYLOAD).
 * @param {{ method: string, url: URL, credentials: { accessKeyId: string, secretAccessKey: string, sessionToken?: string }, region: string, expiresSeconds: number, now?: Date }} r
 */
export function presign(r) {
  const t = amzDate(r.now ?? new Date());
  const day = t.slice(0, 8);
  const scope = `${day}/${r.region}/s3/aws4_request`;
  const u = new URL(r.url.href);
  u.searchParams.set('X-Amz-Algorithm', 'AWS4-HMAC-SHA256');
  u.searchParams.set('X-Amz-Credential', `${r.credentials.accessKeyId}/${scope}`);
  u.searchParams.set('X-Amz-Date', t);
  u.searchParams.set('X-Amz-Expires', String(r.expiresSeconds));
  if (r.credentials.sessionToken) u.searchParams.set('X-Amz-Security-Token', r.credentials.sessionToken);
  u.searchParams.set('X-Amz-SignedHeaders', 'host');
  const canonical = [r.method, u.pathname || '/', canonicalQuery(u), `host:${u.host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', t, scope, sha256hex(canonical)].join('\n');
  const sig = createHmac('sha256', signingKey(r.credentials.secretAccessKey, day, r.region, 's3')).update(toSign, 'utf8').digest('hex');
  u.searchParams.set('X-Amz-Signature', sig);
  return u;
}
