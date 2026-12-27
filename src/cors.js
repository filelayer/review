// Which rule a bucket CORS rule with origin "*" falls under (27 December 2026, 06's conditions).
// FR-C03, informational, only when every condition holds: AllowedMethods within {PUT}; AllowedHeaders
// a closed list, without "*"; no credentials; ExposeHeaders empty or only ETag. If one is missing,
// FR-C01, as before. A rule that allows any origin no write method is neither (reads alone are
// not reported here). Bucket configurations (S3, R2, Terraform, JSON, YAML) have no credentials
// field, so credentials count only when a preflight answer shows them.
export const WRITE_METHODS = ['PUT', 'POST', 'DELETE'];
const s = (x) => String(x).trim();

export const anyOrigin = (origins) => (origins ?? []).some((o) => s(o) === '*');

/** @returns {'FR-C01'|'FR-C03'|null} */
export function classifyCors({ origins, methods, headers = [], expose = [], credentials = false }) {
  const m = (methods ?? []).map((x) => s(x).toUpperCase());
  if (!anyOrigin(origins) || !m.some((x) => WRITE_METHODS.includes(x))) return null;
  const uploadOnly = m.every((x) => x === 'PUT')
    && !headers.some((h) => s(h) === '*')
    && credentials !== true
    && expose.every((e) => s(e).toLowerCase() === 'etag');
  return uploadOnly ? 'FR-C03' : 'FR-C01';
}

/** What a FR-C01 finding says is missing, for its evidence. */
export function brokenConditions({ methods, headers = [], expose = [], credentials = false }) {
  const out = [];
  const other = (methods ?? []).map((x) => s(x).toUpperCase()).filter((x) => x !== 'PUT');
  if (other.length) out.push(`methods ${other.join(', ')}`);
  if (headers.some((h) => s(h) === '*')) out.push('AllowedHeaders "*"');
  if (credentials === true) out.push('credentials');
  const ex = expose.filter((e) => s(e).toLowerCase() !== 'etag');
  if (ex.length) out.push(`ExposeHeaders ${ex.join(', ')}`);
  return out;
}
