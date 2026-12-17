// Ported from @filelayer/audit (Apache-2.0, same maintainer), unchanged.
// Removes every secret part of a signed URL BEFORE anything parses it.
// Pure string work: no URL constructor, no DOM, no network. This file runs in
// the browser page and in the CLI unchanged.

// Query parameters whose value is a secret or a credential. Compared lowercased.
const SECRET_PARAMS = new Set([
  'x-amz-signature', // AWS Signature Version 4
  'signature', // AWS Signature Version 2
  'x-amz-security-token', // STS session token: a credential, not just metadata
  'x-goog-signature', // Google Cloud Storage
  'sig', // Azure SAS
]);

function decodeName(s) {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' ')).toLowerCase();
  } catch {
    return s.toLowerCase();
  }
}

/**
 * @param {string} raw
 * @returns {{ url: string, removed: string[] }}
 *   `url` holds no signature and no session token; `removed` names what was
 *   taken out (names only, never values).
 */
export function stripSecrets(raw) {
  if (typeof raw !== 'string') throw new TypeError('expected a string');
  let s = raw.trim();
  const hash = s.indexOf('#');
  if (hash !== -1) s = s.slice(0, hash);
  const q = s.indexOf('?');
  if (q === -1) return { url: s, removed: [] };
  const base = s.slice(0, q);
  const removed = [];
  const kept = [];
  for (const part of s.slice(q + 1).split('&')) {
    if (part === '') continue;
    const eq = part.indexOf('=');
    const rawName = eq === -1 ? part : part.slice(0, eq);
    const name = decodeName(rawName);
    if (SECRET_PARAMS.has(name)) {
      removed.push(name);
      continue;
    }
    if (name === 'token') {
      // A JWT is header.payload.signature. Keep header and payload, which say
      // when it expires; drop the signature, which is what grants access.
      const value = eq === -1 ? '' : part.slice(eq + 1);
      const segs = value.split('.');
      removed.push('token signature');
      if (segs.length === 3) kept.push(`${rawName}=${segs[0]}.${segs[1]}`);
      continue;
    }
    kept.push(part);
  }
  return { url: kept.length ? `${base}?${kept.join('&')}` : base, removed };
}
