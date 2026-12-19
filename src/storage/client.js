// Ported from @filelayer/audit (Apache-2.0, same maintainer). Requests go through
// src/net/client.js (passed in as o.request), which reaches only the origins check.js allows.
// The only way the storage checks reach the network. It sends GET, HEAD and
// OPTIONS, never a body, and refuses anything else before a byte leaves
// (D075). Errors never carry credentials.

import { signHeaders, rfc3986 } from './sigv4.js';

export const ALLOWED_METHODS = Object.freeze(['GET', 'HEAD', 'OPTIONS']);

export class MethodRefused extends Error {}

/**
 * @param {{ endpoint?: string, region: string, provider: string, pathStyle?: boolean, credentials?: object, fetch?: typeof fetch, timeoutMs?: number, signal?: AbortSignal }} o
 */
export function makeClient(o) {
  const doFetch = o.request;
  if (typeof doFetch !== 'function') throw new TypeError('storage client needs the allow-listed request function');
  const timeoutMs = o.timeoutMs ?? 10000;
  const aws = o.provider === 's3' && !o.endpoint;
  const base = new URL(o.endpoint ?? `https://s3.${o.region}.amazonaws.com`);
  const pathStyle = o.pathStyle ?? !aws;

  /** URL of a bucket or an object in it. */
  function objectUrl(bucket, key = '', query = {}) {
    const k = key.split('/').map(rfc3986).join('/');
    const u = new URL(base.href);
    if (pathStyle) u.pathname = `/${rfc3986(bucket)}/${k}`.replace(/\/$/, key ? '' : '/');
    else {
      u.hostname = `${bucket}.${base.hostname}`;
      u.pathname = `/${k}`;
    }
    for (const [qk, qv] of Object.entries(query)) u.searchParams.set(qk, qv);
    return u;
  }

  /**
   * @param {{ method: string, url: URL, headers?: Record<string,string>, signed?: boolean, service?: string, region?: string, body?: unknown }} r
   * @returns {Promise<{ status: number, headers: Headers, text: string } | { error: string }>}
   */
  async function request(r) {
    if (!ALLOWED_METHODS.includes(r.method)) throw new MethodRefused(`method ${r.method} is not allowed: storage checks only send ${ALLOWED_METHODS.join(', ')}`);
    if (r.body !== undefined) throw new MethodRefused('storage checks never send a request body');
    const headers =
      r.signed === false
        ? { ...(r.headers ?? {}) }
        : signHeaders({ method: r.method, url: r.url, headers: r.headers, credentials: o.credentials, region: r.region ?? o.region, service: r.service });
    const signals = [AbortSignal.timeout(timeoutMs)];
    if (o.signal) signals.push(o.signal);
    try {
      const res = await doFetch(r.url.href, { method: r.method, headers, redirect: 'manual', signal: AbortSignal.any(signals) });
      const text = r.method === 'HEAD' || r.method === 'OPTIONS' ? '' : await res.text();
      return { status: res.status, headers: res.headers, text };
    } catch (e) {
      // Name only: a message could echo the URL, and a presigned URL is a credential.
      return { error: e?.name === 'TimeoutError' ? 'timed out' : 'network error' };
    }
  }

  return { request, objectUrl, base };
}

/** All inner texts of <name>...</name>, in order. */
export function tags(xml, name) {
  const out = [];
  const re = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'g');
  let m;
  while ((m = re.exec(xml ?? ''))) out.push(m[1].trim());
  return out;
}

export const tag = (xml, name) => tags(xml, name)[0];
export const errorCode = (res) => (res && 'text' in res ? tag(res.text, 'Code') : undefined);
