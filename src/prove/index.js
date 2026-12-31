// prove: two real sessions against the running app. The user (or the agent, through the skill)
// describes the app in a small JSON file; the sessions come from environment variables only and
// are never printed. Every request goes through src/net/client.js, which reaches only baseUrl's
// origin and never follows a redirect. By default only GET, HEAD and OPTIONS are sent.
//
// A finding here is always confirmed: it is an answer the app gave. A check that could not run
// (A could not read its own file, so a refusal to B would mean nothing) is listed as not run,
// never as passed.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { makeClient } from '../net/client.js';
import { newReport, addFinding } from '../report.js';
import { UsageError } from '../scan/index.js';
import { jsonErrorPlace } from '../json-error.js';

const WORKSPACE_HEADERS = ['x-workspace-id', 'x-workspace', 'x-org-id', 'x-organization-id', 'x-tenant-id', 'x-team-id', 'x-account-id'];
const WORKSPACE_PARAMS = ['workspace', 'workspaceId', 'workspace_id', 'org', 'orgId', 'org_id', 'organization', 'tenant', 'tenantId', 'team', 'teamId'];
const RISKY_INLINE = /^(text\/html|application\/xhtml\+xml|image\/svg\+xml|text\/xml|application\/xml|text\/javascript|application\/javascript|application\/x-javascript)\b/i;
const ONE_HOUR = 3600;
// Sessions may only come from variables with this prefix, so a config cannot name GITHUB_TOKEN or
// any other secret of the environment and have it sent as a cookie (review of T3, finding T3-1).
export const SESSION_PREFIX = /^REVIEW_SESSION_[A-Z0-9_]+$/;
// The app under test must be on this machine, or at an origin the user named outside the config:
// in REVIEW_PROVE_ORIGINS (comma-separated) or, from the CLI, with --allow-origin. A config can
// come from the repository being reviewed, so it never decides where sessions are sent.
const LOOPBACK = (host) => host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || /^127(\.\d{1,3}){3}$/.test(host);

export function loadConfig(path) {
  let cfg;
  try { cfg = JSON.parse(readFileSync(path, 'utf8')); } catch (e) { throw new UsageError(`${path}: cannot read it as JSON (${e instanceof SyntaxError ? jsonErrorPlace(e) : e.code ?? 'error'})`); }
  return cfg;
}

/** "Cookie: a=b" or "Authorization: Bearer x" (one per line); a bare value is a Cookie. */
export function parseSession(value, name) {
  if (!value || !String(value).trim()) throw new UsageError(`session ${name}: the environment variable is empty or not set`);
  const headers = {};
  for (const line of String(value).split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = /^([A-Za-z0-9-]+):\s*(.*)$/.exec(line);
    if (m && !/=/.test(m[1])) headers[m[1].toLowerCase()] = m[2];
    else headers.cookie = headers.cookie ? `${headers.cookie}; ${line}` : line;
  }
  return headers;
}

function validate(cfg, env, allowOrigins) {
  if (!cfg || typeof cfg !== 'object') throw new UsageError('the config must be a JSON object');
  let base;
  try { base = new URL(cfg.baseUrl); } catch { throw new UsageError('baseUrl must be a full http or https URL'); }
  if (!/^https?:$/.test(base.protocol)) throw new UsageError('baseUrl must be http or https');
  const sess = cfg.sessions ?? {};
  for (const who of ['a', 'b']) {
    if (!sess[who]?.env) throw new UsageError(`sessions.${who}.env must name an environment variable (sessions are never read from the config or the command line)`);
    if (!SESSION_PREFIX.test(sess[who].env)) throw new UsageError(`sessions.${who}.env must start with REVIEW_SESSION_ (got ${String(sess[who].env).slice(0, 40)}); no other variable is ever read`);
  }
  const named = [...String(env.REVIEW_PROVE_ORIGINS ?? '').split(','), ...(allowOrigins ?? [])].map((o) => o.trim()).filter(Boolean).map((o) => { try { return new URL(o).origin; } catch { throw new UsageError(`not an origin: ${o}`); } });
  if (!LOOPBACK(base.hostname) && !named.includes(base.origin)) throw new UsageError(`baseUrl ${base.origin} is not on this machine. To test it, name it yourself outside the config: REVIEW_PROVE_ORIGINS=${base.origin} (or --allow-origin ${base.origin} on the command line)`);
  const a = parseSession(env[sess.a.env], `a (${sess.a.env})`);
  const b = parseSession(env[sess.b.env], `b (${sess.b.env})`);
  if (JSON.stringify(a) === JSON.stringify(b)) throw new UsageError('sessions a and b are the same: give two different users');
  const files = Array.isArray(cfg.files) ? cfg.files : [];
  const links = Array.isArray(cfg.links) ? cfg.links : [];
  if (!files.length && !links.length) throw new UsageError('give at least one entry in files or links');
  const rel = (p, where) => { if (typeof p !== 'string' || !p.startsWith('/') || p.startsWith('//')) throw new UsageError(`${where} must be a path starting with / on baseUrl`); return p; };
  files.forEach((f, i) => {
    rel(f.read, `files[${i}].read`);
    if (f.list !== undefined) { rel(f.list, `files[${i}].list`); if (!f.id) throw new UsageError(`files[${i}].id is needed to look for the file in the listing`); }
    for (const w of f.writes ?? []) { rel(w.path, `files[${i}].writes.path`); if (!/^(PUT|PATCH|POST|DELETE)$/i.test(w.method ?? '')) throw new UsageError(`files[${i}].writes.method must be PUT, PATCH, POST or DELETE`); }
    if (f.writes?.length && cfg.allowWrites !== true) throw new UsageError(`files[${i}].writes needs "allowWrites": true, and must act only on files you created for this test`);
  });
  links.forEach((l, i) => { rel(l.url, `links[${i}].url`); if (!['revoked', 'expired'].includes(l.state)) throw new UsageError(`links[${i}].state must be revoked or expired`); });
  return { base, a, b, files, links, origin: cfg.origin ?? 'https://not-your-app.invalid', allowWrites: cfg.allowWrites === true };
}

export async function prove(cfg, options = {}) {
  const env = options.env ?? process.env;
  const v = validate(cfg, env, options.allowOrigins);
  const request = makeClient({
    allowedOrigins: [v.base.origin],
    allowedMethods: v.allowWrites ? ['GET', 'HEAD', 'OPTIONS', 'PUT', 'PATCH', 'POST', 'DELETE'] : ['GET', 'HEAD', 'OPTIONS'],
    fetchImpl: options.fetchImpl,
  });
  const report = newReport({ kind: 'app', baseUrl: v.base.origin });
  report.proofs = [];
  const who = { a: v.a, b: v.b, nobody: {} };

  const call = async (as, method, path, extra = {}) => {
    const url = new URL(path, v.base);
    let res;
    try { res = await request(url, { method, headers: { ...who[as], ...extra } }); } catch (e) { return { status: 0, error: scrub(e.message, url, path), line: `${method} ${url.pathname}${queryKeys(url)}`, as }; }
    const buf = Buffer.from(await res.arrayBuffer().catch(() => new ArrayBuffer(0)));
    const h = (n) => res.headers?.get?.(n) ?? null;
    return { status: res.status, line: `${method} ${url.pathname}${queryKeys(url)}`, as, hash: createHash('sha256').update(buf).digest('hex'), size: buf.length, text: buf.toString('utf8'), type: h('content-type'), disposition: h('content-disposition'), nosniff: h('x-content-type-options'), location: h('location'), acao: h('access-control-allow-origin'), acac: h('access-control-allow-credentials') };
  };
  const answer = (r) => r.status === 0 ? `no answer (${clean(r.error, 80)})` : `${r.status}${r.location ? ` -> ${clean(originOf(r.location), 120)} (the rest of the location is not shown)` : ''}${r.size !== undefined ? `, ${r.size} bytes` : ''}`;
  const record = (check, r, result, rule) => report.proofs.push({ check, request: r?.line ?? null, as: r?.as ?? null, answer: r ? answer(r) : null, result, rule: rule ?? null });
  const sameObject = (base, r) => (ok(r) && ok(base) && r.hash === base.hash && r.size > 0) || (redirect(r) && redirect(base) && stripQuery(r.location) === stripQuery(base.location));
  const found = (rule, r, base, evidence) => { addFinding(report, { rule, status: 'confirmed', observed: true, evidence: `${r.line} as ${r.as}: ${answer(r)}${evidence ? `; ${evidence}` : ''}` }); };

  for (const f of v.files) {
    const label = f.name ?? shown(f.read);
    const base = await call('a', 'GET', f.read);
    if (!ok(base) && !redirect(base)) {
      record(`A reads ${label} (baseline)`, base, 'not run');
      report.notChecked.push({ what: `${label}`, reason: `A could not read its own file (${answer(base)}), so no refusal to B would mean anything` });
      continue;
    }
    record(`A reads ${label} (baseline)`, base, 'ok');

    // Reads by B and by nobody.
    let bReads = false;
    for (const [as, rule] of [['b', 'FR-P01'], ['nobody', 'FR-P03']]) {
      const r = await call(as, 'GET', f.read);
      const leak = sameObject(base, r);
      if (as === 'b') bReads = leak;
      record(`${as === 'b' ? 'B' : 'Nobody'} reads A's ${label}`, r, leak ? 'finding' : 'ok', leak ? rule : null);
      if (leak) found(rule, r, base, ok(r) ? `same content as A's (sha256 ${r.hash.slice(0, 12)})` : 'same redirect target as A\'s');
      else if (ok(r) && r.size > 0) report.notes.push(`${r.line} as ${as === 'b' ? 'B' : 'nobody'} answered ${r.status} with different content from A's; not counted. Check what it returned.`);
    }

    // B naming A's workspace. Only meaningful when B's plain read was refused.
    if (f.workspace && bReads) {
      record(`B names A's workspace for ${label}`, null, 'not run');
      report.notChecked.push({ what: `B naming A's workspace for ${label}`, reason: 'B already reads the file without naming it (FR-P01)' });
    } else if (f.workspace) {
      const hdrs = Object.fromEntries(WORKSPACE_HEADERS.map((h) => [h, String(f.workspace)]));
      const viaHeader = await call('b', 'GET', f.read, hdrs);
      const u = new URL(f.read, v.base); for (const p of WORKSPACE_PARAMS) u.searchParams.set(p, String(f.workspace));
      const viaQuery = await call('b', 'GET', `${u.pathname}${u.search}`);
      for (const [r, how] of [[viaHeader, 'in headers'], [viaQuery, 'in the query']]) {
        const leak = sameObject(base, r);
        record(`B names A's workspace ${how} for ${label}`, r, leak ? 'finding' : 'ok', leak ? 'FR-P04' : null);
        if (leak) found('FR-P04', r, base, `A's workspace named ${how}`);
      }
    }

    // Listings.
    if (f.list) {
      const la = await call('a', 'GET', f.list);
      if (!(ok(la) && la.text.includes(String(f.id)))) {
        record(`A's listing holds ${label} (baseline)`, la, 'not run');
        report.notChecked.push({ what: `listing ${shown(f.list)}`, reason: `A's own listing did not show ${f.id}` });
      } else {
        record(`A's listing holds ${label} (baseline)`, la, 'ok');
        for (const [as, rule] of [['b', 'FR-P02'], ['nobody', 'FR-P03']]) {
          const r = await call(as, 'GET', f.list);
          const leak = ok(r) && r.text.includes(String(f.id));
          record(`${as === 'b' ? 'B' : 'Nobody'} lists and sees ${label}`, r, leak ? 'finding' : 'ok', leak ? rule : null);
          if (leak) found(rule, r, base, `the listing holds ${f.id}`);
        }
      }
    }

    // What A's own read looks like to a browser.
    if (ok(base) && base.type && !/^application\/json\b/i.test(base.type)) {
      const inline = !/^\s*attachment/i.test(base.disposition ?? '');
      if (RISKY_INLINE.test(base.type) && inline) {
        record(`${label} is served inline as ${clean(base.type, 60)}`, base, 'finding', 'FR-T01');
        addFinding(report, { rule: 'FR-T01', status: 'confirmed', observed: true, evidence: `${base.line} as a: Content-Type ${clean(base.type, 60)}, Content-Disposition ${clean(base.disposition ?? 'absent', 60)}` });
      } else record(`${label} is not served inline with a type that runs`, base, 'ok');
      if (!/nosniff/i.test(base.nosniff ?? '')) {
        record(`${label} carries X-Content-Type-Options: nosniff`, base, 'finding', 'FR-T02');
        addFinding(report, { rule: 'FR-T02', status: 'confirmed', observed: true, evidence: `${base.line} as a: no X-Content-Type-Options header` });
      } else record(`${label} carries X-Content-Type-Options: nosniff`, base, 'ok');
    }

    // Signed URL lifetime, from a redirect or from a URL in a JSON answer.
    const signed = [base.location, ...(ok(base) && /json/i.test(base.type ?? '') ? base.text.match(/https?:\/\/[^"\s]+/g) ?? [] : [])].filter(Boolean);
    for (const s of signed) {
      const life = lifetime(s);
      if (life === null) continue;
      const long = life > ONE_HOUR;
      record(`signed URL for ${label} lives ${life} s`, base, long ? 'finding' : 'ok', long ? 'FR-U01' : null);
      if (long) addFinding(report, { rule: 'FR-U01', status: 'confirmed', observed: true, evidence: `${base.line} as a: signed URL valid for ${life} s (the URL itself is not printed)` });
    }

    // CORS from a foreign origin.
    const pre = await call('nobody', 'OPTIONS', f.read, { origin: v.origin, 'access-control-request-method': 'GET' });
    const simple = await call('a', 'GET', f.read, { origin: v.origin });
    for (const [r, what] of [[pre, 'preflight'], [simple, 'request with A\'s session']]) {
      const allowed = (r.acao === v.origin || r.acao === '*') && /^true$/i.test(r.acac ?? '');
      record(`${v.origin} ${what} on ${label}`, r, allowed ? 'finding' : 'ok', allowed ? 'FR-P06' : null);
      if (allowed) found('FR-P06', r, base, `Access-Control-Allow-Origin ${clean(r.acao, 80)}, Access-Control-Allow-Credentials true`);
    }

    // Writes by B, only when allowed, and judged by what A then reads.
    for (const w of f.writes ?? []) {
      const r = await call('b', w.method.toUpperCase(), w.path);
      const after = await call('a', 'GET', f.read);
      const changed = !(ok(after) || redirect(after)) || !sameObject(base, after);
      record(`B ${w.method.toUpperCase()} ${shown(w.path)}, then A reads ${label}`, r, changed ? 'finding' : 'ok', changed ? 'FR-P07' : null);
      if (changed) addFinding(report, { rule: 'FR-P07', status: 'confirmed', observed: true, evidence: `${r.line} as b: ${answer(r)}; then ${after.line} as a: ${answer(after)}` });
    }
  }

  // A link's path is its secret, so nothing of it is printed: not the path, not a part of it (a
  // prefix is part of the secret), not an error that may quote it. The link is named by its place in
  // the config, and a redirect by its origin only. Until 0.3.6 the path was printed with the first
  // four characters of every long segment, which showed four characters of the secret (06 on the
  // two-session run over the Clerk kit, 31 Dec 2026).
  for (const [i, l] of v.links.entries()) {
    const raw = await call('nobody', 'GET', l.url);
    const name = `links[${i}]`;
    const r = { ...raw, line: `GET ${name} (its path is the link's secret, not shown)`, location: raw.location ? originOf(raw.location) : raw.location, error: raw.status === 0 ? 'the request failed; the error is not shown, as it may quote the path' : raw.error };
    const served = ok(r) || redirect(r);
    record(`${l.state} link ${name} stops`, r, served ? 'finding' : 'ok', served ? 'FR-P05' : null);
    if (served) addFinding(report, { rule: 'FR-P05', status: 'confirmed', observed: true, evidence: `GET ${name} (${l.state}) as nobody: ${answer(r)}` });
  }

  const ran = report.proofs.filter((p) => p.result !== 'not run').length;
  report.checked.push(`${ran} checks against ${v.base.origin}, as A, B and nobody`, v.allowWrites ? 'writes by B allowed' : 'read-only (GET, HEAD, OPTIONS)');
  report.notChecked.push({ what: 'routes not listed in the config', reason: 'prove only checks what it is given' });
  report.findings.sort((x, y) => x.rule.localeCompare(y.rule));
  return report;
}

const ok = (r) => r.status >= 200 && r.status < 300;
const redirect = (r) => r.status >= 300 && r.status < 400 && !!r.location;
const stripQuery = (u) => String(u).split('?')[0];
// Text that came from the app under test is cut and stripped of anything but printable ASCII, so
// what reaches the agent's report is a status, a size, a hash and short header values.
const clean = (t, n) => String(t ?? '').replace(/[^\x20-\x7E]/g, '?').slice(0, n);
// A request's query is shown by its keys only: a value may be a token.
// A path from the config is shown the same way, wherever it is printed.
const shown = (p) => { try { const u = new URL(p, 'http://x'); return `${u.pathname}${queryKeys(u)}`; } catch { return '(a path that is not a URL, not shown)'; } };
// An error may quote the URL it failed on: every URL in it is cut to its origin, and the request's
// own path and query, as URL wrote them or as written in the config, are taken out, and its path
// alone last, so that it never cuts a longer match in two.
const scrub = (m, url, path) => String(m ?? '').split(url.href).join(url.origin).split(`${url.pathname}${url.search}`).join(shown(path)).split(path).join(shown(path)).split(url.pathname).join(shown(path).split('?')[0]).replace(/\b(https?:\/\/[^\s/'"?#]+)[^\s'"]*/g, '$1');
const queryKeys = (url) => { const k = [...new Set(url.searchParams.keys())]; return k.length ? `?${k.map((x) => `${clean(x, 30)}=...`).join('&')}` : ''; };
// A redirect is shown by its origin only: its path may be a signed or secret URL's.
const originOf = (u) => { try { return new URL(u).origin; } catch { return '(a location that is not a full URL, not shown)'; } };

function lifetime(u) {
  let url; try { url = new URL(u); } catch { return null; }
  const q = url.searchParams;
  for (const k of ['X-Amz-Expires', 'X-Goog-Expires']) if (q.has(k)) return Number(q.get(k));
  return null;
}
