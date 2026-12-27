// Which rule a bucket CORS rule with origin "*" falls under (27 December 2026, 06's conditions).
// FR-C03, informational, only when every condition holds: AllowedMethods within {PUT}; AllowedHeaders
// a closed list, without "*"; no credentials; ExposeHeaders empty or only ETag. If one is missing,
// FR-C01, as before. A rule that allows any origin no write method is neither (reads alone are
// not reported here). Bucket configurations (S3, R2, Terraform, JSON, YAML) have no credentials
// field, so credentials count only when a preflight answer shows them.
//
// What a reader could not read never counts as closed (06, review of PR 2, R1-R5): a field present
// but not a literal list of strings is named in `unreadable` and the rule is FR-C01; a header with
// "*" anywhere in it (S3 accepts "x-amz-*") or an unexpanded "${...}" is not a closed list; and the
// rules of one configuration are judged together (judgeCors): if any rule open to any origin allows
// anything but PUT, GET and HEAD included, the configuration is FR-C01 even when the rule that
// writes is PUT only, because any website can then read from the bucket too.
export const WRITE_METHODS = ['PUT', 'POST', 'DELETE'];
const s = (x) => String(x).trim();

export const anyOrigin = (origins) => (origins ?? []).some((o) => s(o) === '*');
/** A header entry that is not one fixed name: a wildcard anywhere in it, or a template not expanded. */
export const openHeader = (h) => s(h).includes('*') || s(h).includes('${');
const methodsOf = (r) => (r.methods ?? []).map((x) => s(x).toUpperCase());

/** @returns {'FR-C01'|'FR-C03'|null} */
export function classifyCors({ origins, methods, headers = [], expose = [], credentials = false, unreadable = [] }) {
  const m = methodsOf({ methods });
  if (!anyOrigin(origins) || !m.some((x) => WRITE_METHODS.includes(x))) return null;
  const uploadOnly = unreadable.length === 0
    && m.every((x) => x === 'PUT')
    && !headers.some(openHeader)
    && credentials !== true
    && expose.every((e) => s(e).toLowerCase() === 'etag');
  return uploadOnly ? 'FR-C03' : 'FR-C01';
}

/** What a FR-C01 finding says is missing, for its evidence. */
export function brokenConditions({ methods, headers = [], expose = [], credentials = false, unreadable = [] }) {
  const out = [];
  const other = methodsOf({ methods }).filter((x) => x !== 'PUT');
  if (other.length) out.push(`methods ${other.join(', ')}`);
  const open = headers.filter(openHeader);
  if (open.length) out.push(`AllowedHeaders ${open.map((h) => `"${s(h)}"`).join(', ')}`);
  if (credentials === true) out.push('credentials');
  const ex = expose.filter((e) => s(e).toLowerCase() !== 'etag');
  if (ex.length) out.push(`ExposeHeaders ${ex.join(', ')}`);
  for (const f of unreadable) out.push(`${f} not a literal list of names`);
  return out;
}

/**
 * All the rules of one bucket configuration, judged together.
 * @returns {null | { fr: 'FR-C01'|'FR-C03', rules: object[], beside?: object, headers?: string[] }}
 *  rules: the rules that decide it (each FR-C01 rule that writes; else each rule open to any origin
 *  that reads, with `beside` the rule that writes; else, for FR-C03, each PUT-only rule, and
 *  `headers` every header they allow).
 */
export function judgeCors(rules) {
  const wild = rules.filter((r) => anyOrigin(r.origins));
  const writes = wild.filter((r) => classifyCors(r));
  if (!writes.length) return null;
  const bad = writes.filter((r) => classifyCors(r) === 'FR-C01');
  if (bad.length) return { fr: 'FR-C01', rules: bad };
  // A sibling open to any origin with any method at all (none of them a write, or it would be in
  // `writes`), or whose methods could not be read.
  const readers = wild.filter((r) => !writes.includes(r) && (methodsOf(r).length > 0 || (r.unreadable ?? []).length > 0));
  if (readers.length) return { fr: 'FR-C01', rules: readers, beside: writes[0] };
  return { fr: 'FR-C03', rules: writes, headers: [...new Set(writes.flatMap((r) => r.headers ?? []).map((h) => s(h)))] };
}

/** "content-type, authorization", or "none". */
export const headerList = (headers) => (headers.length ? headers.join(', ') : 'none');
