// The only module in this package allowed to open a network connection
// (tools/check-no-network.mjs enforces that). It reaches only the origins its caller allows: for
// prove, the app under test; for storage, the list built in src/storage/check.js. It never follows a redirect to anything else, and sends only the methods it was
// allowed. There is no telemetry and no other destination.
export function makeClient({ allowedOrigins, allowedMethods = ['GET', 'HEAD', 'OPTIONS'], fetchImpl = globalThis.fetch }) {
  const patterns = allowedOrigins.filter((o) => o instanceof RegExp);
  const origins = new Set(allowedOrigins.filter((o) => !(o instanceof RegExp)).map((o) => new URL(o).origin));
  const methods = new Set(allowedMethods.map((m) => m.toUpperCase()));
  if (origins.size === 0 && patterns.length === 0) throw new TypeError('no origin allowed');
  return async function request(url, init = {}) {
    const u = new URL(url);
    const method = (init.method ?? 'GET').toUpperCase();
    if (!origins.has(u.origin) && !patterns.some((re) => re.test(u.origin))) throw new Error(`refused: ${u.origin} is not the app under test`);
    if (!methods.has(method)) throw new Error(`refused: ${method} is not allowed in this run`);
    return fetchImpl(u, { ...init, method, redirect: 'manual' });
  };
}
