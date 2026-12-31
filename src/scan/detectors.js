// Static detectors. Each one has an id (<rule>/<key>), the file kinds it reads, and a function
// that returns hits {line, evidence}. Each is kept narrow on purpose: a static finding the user
// has to argue with costs more than one it does not raise. Every detector has a bad and a good
// fixture under test/fixtures/<rule>/, and tools/check-mutation.mjs removes each detector in turn
// and requires its bad fixture to stop raising the rule.
import { judgeCors, brokenConditions, headerList } from '../cors.js';
import { blankStrings, lexJs, blankHashComments, blankPyComments, pyNumericConsts, pySeconds, lineAt, balanced, closings, evalNumber, numericConsts } from './text.js';
import { sqlViews, storagePolicies, publicBuckets } from './sql.js';
import { bucketPolicies, yamlMapping } from './policy.js';
import { jsScopes, pyScopes } from './scope.js';
import { sqlFileTables, prismaFileModels, drizzleFileTables, uploadKeys, unscopedListings, topLevel, mentionsOwner, assignedObject } from './ownership.js';

const ONE_HOUR = 3600;
const cut = (s, n = 140) => s.replace(/\s+/g, ' ').trim().slice(0, n);
const CORE_IMPORT = /\bfrom\s*['"]@filelayer\/core['"]|\brequire\(\s*['"]@filelayer\/core['"]\s*\)|\bimport\(\s*['"]@filelayer\/core['"]\s*\)/;
const CORE_PUT_NOTE = "Filelayer's delivery never serves an active type, such as HTML, SVG, XML or script, inline. Any other type is served as the client declared it when it is a plain type/subtype, and as application/octet-stream otherwise. When Filelayer serves the bytes it adds nosniff; when it redirects, the type and the disposition are signed into the URL. Not covered if the app serves the bytes itself or builds its own signed URL.";
// Whether offset lies inside the arguments of the last call opened with `open` before it.
function insideCall(text, offset, open) {
  const at = text.lastIndexOf(open, offset); if (at < 0) return false;
  let depth = 0;
  for (let i = at + open.length; i < offset; i++) { const c = text[i]; if (c === '(') depth++; else if (c === ')' && --depth < 0) return false; }
  return true;
}
// N14 (06 on PR 20): the note is about Filelayer's own put, so the receiver of .files.put( has to be a
// name this file gets from @filelayer/core: an import of it, or a variable set from one, as in
// `const fl = await Filelayer.quickstart()`, `new Filelayer(...)` or `filelayer(...)`. Any other
// receiver, `this.fl`, a parameter or a name imported from another module, cannot be told apart from
// another library's put, so it stays a finding.
const IDENT = /^[A-Za-z_$][\w$]*$/;
function coreNames(text) {
  const names = new Set();
  const add = (n) => { n = n.trim(); if (IDENT.test(n)) names.add(n); };
  // import Default, { A, B as C } from '@filelayer/core'; import * as ns from '@filelayer/core'
  for (const m of text.matchAll(/\bimport\s+(?!type\s)([^;'"]*?)\s*from\s*['"]@filelayer\/core['"]/g)) {
    const clause = m[1];
    // the default name is what comes before any { or *: `import D, { A }`, `import D, * as ns`
    add(clause.split(/[{*]/)[0].replace(/,\s*$/, ''));
    const braces = /\{([^}]*)\}/.exec(clause);
    if (braces) for (const part of braces[1].split(',')) add(part.replace(/^\s*type\s+/, '').split(/\s+as\s+/).pop());
    const ns = /\*\s*as\s+([A-Za-z_$][\w$]*)/.exec(clause); if (ns) names.add(ns[1]);
  }
  // const { A, B: C } = require('@filelayer/core'); const core = await import('@filelayer/core')
  for (const m of text.matchAll(/\b(?:const|let|var)\s+(\{[^}]*\}|[A-Za-z_$][\w$]*)\s*=\s*(?:await\s+)?(?:require|import)\(\s*['"]@filelayer\/core['"]\s*\)/g)) {
    if (m[1].startsWith('{')) for (const part of m[1].slice(1, -1).split(',')) add(part.split(':').pop());
    else names.add(m[1]);
  }
  // const fl = await Filelayer.quickstart(...), new Filelayer(...), core.filelayer(...)
  for (const m of text.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;]*)?=\s*(?:await\s+)?(?:new\s+)?([A-Za-z_$][\w$]*)/g)) if (names.has(m[2])) names.add(m[1]);
  return names;
}
// Whether the .files.put( call around offset is made on a name from @filelayer/core.
function coreReceiver(text, offset) {
  const at = text.lastIndexOf('.files.put(', offset); if (at < 0) return false;
  const r = /(?<![\w$.])([A-Za-z_$][\w$]*)\s*$/.exec(text.slice(0, at));
  return !!r && coreNames(text).has(r[1]);
}
const hit = (text, offset, evidence, extra = {}) => ({ line: lineAt(text, offset), evidence: cut(evidence), ...extra });

const REQUEST = /(searchParams\.get\(|\breq\.(body|query|params|headers)\b|\brequest\.(body|query|params)\b|\bctx\.(query|params|request\.body)\b|\bc\.req\.(query|param|header|json)\b|\b(req|request)\.headers\.get\(|\breq\.get\(|\bformData\.get\(|\bbody\.[A-Za-z_]|\bfile\.type\b)/;

const views = new WeakMap();
const sql = (file) => { if (!views.has(file)) views.set(file, sqlViews(file.text)); return views.get(file); };
const sqlHits = (file, read) => read(sql(file)).map(({ at, evidence, notChecked }) => hit(sql(file).text, at, evidence, notChecked ? { notChecked } : {}));

const read = new WeakMap();
const js = (file) => { if (!read.has(file)) read.set(file, lexJs(file.text)); return read.get(file); };
// The code that speaks for a position: its route or function and what that uses (src/scan/scope.js).
const scopes = new WeakMap();
function speaksFor(file, at, options) {
  if (!scopes.has(file)) scopes.set(file, file.kind === 'js' ? jsScopes(js(file).text, js(file).code, js(file).ends) : pyScopes(prep(file)));
  return scopes.get(file)(at, spend, options);
}
const ORIGIN_LIST = /allowed(Origins)?\s*\.(includes|has)\(|ALLOWED_ORIGINS/i;
const MEMBER_CHECK = /\b(isMember|membership|memberships|members\.find|assertMember|requireMember|hasAccess|checkAccess|authorize|can\(|ability|permission)/i;
const TYPE_LIST = /\b(ALLOWED_TYPES|allowedTypes|allowedMimeTypes|ALLOWED_MIME|acceptedTypes)\b|\.includes\(\s*\w*[tT]ype\s*\)/;
// A hit, unless the code says the check. If only callers in this file say it and the function is
// exported, the hit is listed as not checked: neither a finding nor silence.
const unlessSaid = (said, h) => (said === false ? [h] : typeof said === 'string' ? [{ ...h, notChecked: `${said} is exported; every call in this file has the check, but another file may call it without` }] : []);
// "attachment" where it is a header's value or asks for one, not a table or a path called attachments.
const SAYS_ATTACHMENT = /['"`]\s*attachment(?![\w/-])|disposition[^\n]{0,80}\battachment\b|\.attachment\s*\(|\bcontentDisposition\s*\(|nosniff/i;

// Strips comments once per file and kind.
const prepared = new WeakMap();
let current = null; // the file being read, for calls()
function prep(file) {
  current = file;
  if (!prepared.has(file)) {
    const t = file.kind === 'js' ? js(file).text
      : file.kind === 'sql' ? sql(file).text
      : file.kind === 'python' ? blankPyComments(file.text)
      : file.kind === 'terraform' || file.kind === 'yaml' || file.kind === 'firebase' ? blankHashComments(file.text)
      : file.kind === 'prisma' ? file.text.replace(/\/\/[^\n]*/g, (c) => ' '.repeat(c.length))
      : file.text;
    prepared.set(file, t);
  }
  return prepared.get(file);
}

// How much text one detector may read in one file through nested or unclosed calls and blocks, where
// each one contains all the next. Any real file stays far below. Past it the detector stops and scan
// lists the file as not checked: never a time limit, so the result is the same on every machine (N221).
let left = Infinity; let cutAt = null;
const spend = (n, at) => { left -= n; if (left < 0) cutAt ??= at; return left >= 0; };
/** Runs a detector's function over a file: its hits, and the line where it had to stop, or null. */
export function runOn(run, file) {
  left = Math.max(500_000, file.text.length * 4); cutAt = null;
  const hits = run(file);
  const cut = cutAt === null ? null : lineAt(prep(file), cutAt);
  left = Infinity; cutAt = null;
  return { hits, cut };
}

const codeOnly = new Map();
function* calls(text, name) {
  if (current?.kind === 'js' && js(current).text === text) { if (!codeOnly.has(text)) codeOnly.set(text, js(current)); }
  if (!codeOnly.has(text)) { if (codeOnly.size > 50) codeOnly.clear(); codeOnly.set(text, { code: blankStrings(text), ends: closings(text) }); }
  const { code, ends } = codeOnly.get(text);
  for (const m of code.matchAll(new RegExp(`\\b${name}\\s*\\(`, 'g'))) {
    const open = m.index + m[0].length - 1; const end = ends.get(open) ?? text.length;
    if (!spend(end - open, m.index)) return;
    yield { at: m.index, end, args: text.slice(open + 1, end) };
  }
}
// Every block whose header, up to its {, matches `re`.
function* blocks(text, re) {
  for (const m of text.matchAll(re)) {
    const body = balanced(text, m.index + m[0].length - 1);
    if (!spend(body.length, m.index)) return;
    yield { m, body };
  }
}

// Bucket CORS rules in a file, grouped by configuration and judged together by src/cors.js. Results
// are kept per file so the FR-C01 and FR-C03 detectors read the file once between them. Each parser
// reads a list only when it is a literal list of strings; a field present in any other shape (a
// JSON string, a YAML scalar, alias or tag, a Terraform variable, local or function call) is named
// in `unreadable`, which src/cors.js never reads as a closed list (06, review of PR 2, R1-R3).
const corsCache = new WeakMap();
const corsEvidence = (j, r) => {
  if (j.fr === 'FR-C03') return `AllowedOrigins ["*"] with PUT only, AllowedHeaders [${headerList(j.headers)}], no exposed header but ETag`;
  const extras = brokenConditions(r).filter((x) => !x.startsWith('methods')).map((x) => `, ${x}`).join('');
  const methods = r.methods.length ? r.methods.join(', ') : 'methods not read';
  return `AllowedOrigins ["*"] with ${methods}${j.beside ? ' beside a PUT rule for any origin' : ''}${extras}`;
};
function corsHits(file, kind) {
  if (corsCache.has(file)) return corsCache.get(file);
  const t = prep(file); const out = [];
  const groups = new Map(); // configuration -> [{ offset, rule }]
  const add = (group, offset, r) => { if (!groups.has(group)) groups.set(group, []); groups.get(group).push({ offset, r }); };
  if (kind === 'terraform') {
    // A literal list of quoted strings, or unreadable (var., local., concat(...), anything else).
    const list = (body, name, r, field) => {
      const m = new RegExp(`(?<![\\w-])${name}\\s*=\\s*`).exec(body);
      if (!m) return [];
      const rest = body.slice(m.index + m[0].length);
      const lit = /^\[((?:\s*"[^"\n]*"\s*,?)*)\s*\]/.exec(rest);
      if (!lit) { r.unreadable.push(field); return []; }
      return [...lit[1].matchAll(/"([^"]*)"/g)].map((x) => x[1]);
    };
    const resources = [...blocks(t, /(?<![\w-])resource\s+"[^"]*"\s+"[^"]*"\s*\{/g)].map(({ m, body }) => [m.index, m.index + m[0].length + body.length]);
    for (const { m, body } of blocks(t, /(?<![\w-])cors_rule\s*\{/g)) {
      const r = { unreadable: [] };
      Object.assign(r, { origins: list(body, 'allowed_origins', r, 'AllowedOrigins'), methods: list(body, 'allowed_methods', r, 'AllowedMethods'), headers: list(body, 'allowed_headers', r, 'AllowedHeaders'), expose: list(body, 'expose_headers', r, 'ExposeHeaders') });
      const home = resources.find(([a, b]) => m.index > a && m.index < b);
      add(home ? home[0] : -1, m.index, r);
    }
  } else if (kind === 'json') {
    let data; try { data = JSON.parse(t); } catch { corsCache.set(file, out); return out; }
    let cursor = 0;
    const strings = (x) => Array.isArray(x) && x.every((e) => typeof e === 'string');
    const field = (v, names, r, label) => {
      const got = [];
      for (const n of names) if (Object.hasOwn(v, n)) { if (strings(v[n])) got.push(...v[n]); else if (!r.unreadable.includes(label)) r.unreadable.push(label); }
      return got;
    };
    const stack = [[data, null]]; // not recursive: a file may nest deeper than the call stack
    while (stack.length) {
      const [v, parent] = stack.pop();
      if (!v || typeof v !== 'object') continue;
      if (!Array.isArray(v) && Object.hasOwn(v, 'AllowedOrigins')) {
        const at = t.indexOf('"AllowedOrigins"', cursor);
        cursor = at < 0 ? t.length : at + 1;
        if (Array.isArray(v.AllowedOrigins)) {
          const r = { unreadable: [] };
          // S3 API: ExposeHeaders; CloudFormation: ExposedHeaders. Both are read when both are there.
          Object.assign(r, { origins: v.AllowedOrigins, methods: field(v, ['AllowedMethods'], r, 'AllowedMethods'), headers: field(v, ['AllowedHeaders'], r, 'AllowedHeaders'), expose: field(v, ['ExposeHeaders', 'ExposedHeaders'], r, 'ExposeHeaders') });
          add(parent ?? v, Math.max(at, 0), r);
        }
      }
      const inside = Object.values(v); for (let i = inside.length - 1; i >= 0; i--) stack.push([inside[i], v]);
    }
  } else {
    // YAML: each rule is the mapping that holds AllowedOrigins; its configuration, the line it hangs from.
    const item = (raw, r, label) => {
      const x = raw.replace(/^\s*-\s*/, '').trim();
      if (/^["'].*["']$/.test(x)) return x.slice(1, -1);
      if (/^[!&*{[|>]/.test(x) && !r.unreadable.includes(label)) r.unreadable.push(label); // tag, anchor, alias, nested
      return x;
    };
    const field = (block, name, r, label) => {
      const m = new RegExp(`(?<![\\w-])["']?${name}["']?\\s*:[ \\t]*`).exec(block);
      if (!m) return [];
      const rest = block.slice(m.index + m[0].length);
      const flow = /^\[([^\][]*)\]/.exec(rest);
      const blockList = /^(?:\s*\n[ \t]*-[^\n]+)+/.exec(rest);
      if (!flow && !blockList) { r.unreadable.push(label); return []; } // a scalar, an alias, a tag, or nothing
      return (flow ? flow[1].split(',') : blockList[0].split('\n')).filter((x) => x.trim()).map((x) => item(x, r, label)).filter(Boolean);
    };
    const indent = (i) => /^[ \t]*/.exec(t.slice(i))[0].length;
    const lineStart = (i) => t.lastIndexOf('\n', i - 1) + 1;
    const parentOf = (from) => {
      const at = lineStart(from); const col = indent(at);
      for (let p = at; p > 0;) {
        p = lineStart(p - 1); const l = t.slice(p, t.indexOf('\n', p) < 0 ? t.length : t.indexOf('\n', p));
        if (!l.trim()) continue;
        const c = indent(p);
        if (c < col || (c === col && !/^[ \t]*-/.test(l))) return p;
      }
      return -1;
    };
    for (const m of t.matchAll(/(?<![\w-])["']?AllowedOrigins["']?\s*:/g)) {
      const st = m.index; const line = t.slice(t.lastIndexOf('\n', st) + 1, st); const brace = line.lastIndexOf('{');
      const [from, to] = brace >= 0 ? [st - line.length + brace, st - line.length + brace + balanced(t, st - line.length + brace).length + 2] : yamlMapping(t, st);
      if (!spend(to - from, st)) break;
      const block = t.slice(from, to); const r = { unreadable: [] };
      Object.assign(r, { origins: field(block, 'AllowedOrigins', r, 'AllowedOrigins'), methods: field(block, 'AllowedMethods', r, 'AllowedMethods'), headers: field(block, 'AllowedHeaders', r, 'AllowedHeaders'), expose: field(block, 'Exposed?Headers', r, 'ExposeHeaders') });
      add(parentOf(from), st, r);
    }
  }
  for (const rules of groups.values()) {
    const j = judgeCors(rules.map((x) => x.r));
    if (!j) continue;
    for (const { offset, r } of rules) if (j.rules.includes(r)) out.push({ ...hit(t, offset, corsEvidence(j, r)), rule: j.fr });
  }
  corsCache.set(file, out);
  return out;
}

export const DETECTORS = [
  // FR-U01: signed download URLs that live longer than one hour.
  {
    id: 'FR-U01/aws-sdk', rule: 'FR-U01', kinds: ['js'],
    run(file) {
      const t = prep(file); const consts = numericConsts(t); const out = [];
      for (const { at, args } of calls(t, 'getSignedUrl')) {
        if (/PutObject|UploadPart|createPresignedPost/.test(args)) continue;
        const m = /\b(expiresIn|Expires)\s*:\s*([^,}\n]+)/.exec(args);
        if (!m) continue;
        const s = evalNumber(m[2], consts, 0, at);
        if (s !== null && s > ONE_HOUR) out.push(hit(t, at, `getSignedUrl(... ${m[1]}: ${m[2].trim()}) = ${s} s`));
      }
      return out;
    },
  },
  {
    id: 'FR-U01/supabase', rule: 'FR-U01', kinds: ['js'],
    run(file) {
      const t = prep(file); const consts = numericConsts(t); const out = [];
      for (const name of ['createSignedUrl', 'createSignedUrls']) for (const { at, args } of calls(t, name)) {
        const parts = splitTop(args);
        const s = parts[1] !== undefined ? evalNumber(parts[1], consts, 0, at) : null;
        if (s !== null && s > ONE_HOUR) out.push(hit(t, at, `${name}(..., ${parts[1].trim()}) = ${s} s`));
      }
      return out;
    },
  },
  {
    id: 'FR-U01/gcs', rule: 'FR-U01', kinds: ['js'],
    run(file) {
      const t = prep(file); const consts = numericConsts(t); const out = [];
      for (const { at, args } of calls(t, 'getSignedUrl')) {
        if (!/action\s*:\s*['"]read['"]/.test(args)) continue;
        const m = /expires\s*:\s*Date\.now\(\)\s*\+\s*([^,}\n]+)/.exec(args);
        const ms = m ? evalNumber(m[1], consts, 0, at) : null;
        if (ms !== null && ms / 1000 > ONE_HOUR) out.push(hit(t, at, `getSignedUrl({ action: 'read', expires: Date.now() + ${m[1].trim()} }) = ${ms / 1000} s`));
      }
      return out;
    },
  },

  // FR-U03: presigned uploads that do not bind the size.
  {
    id: 'FR-U03/presigned-post', rule: 'FR-U03', kinds: ['js'],
    run(file) {
      const t = prep(file); const out = [];
      for (const { at, args } of calls(t, 'createPresignedPost')) {
        let params = splitTop(args)[1]?.trim() ?? '';
        // createPresignedPost(s3, params) with params assigned above in this file: read that object;
        // a name not assigned here (a function's parameter) is built elsewhere, unknown.
        if (/^[A-Za-z_$][\w$]*$/.test(params)) params = assignedObject(t, params, at) ?? '';
        if (!params.startsWith('{')) continue;
        const cond = topLevel(balanced(params, 0)).map(({ text }) => /^\s*Conditions\s*:([\s\S]*)$/.exec(text)?.[1]).find((v) => v !== undefined);
        const bound = cond === undefined ? false : /content-length-range/.test(cond) || jsAssigned(t, cond, at);
        if (bound === null) continue; // Conditions: a name not assigned in this file: unknown
        if (!bound) out.push(hit(t, at, 'createPresignedPost without a content-length-range condition'));
      }
      return out;
    },
  },
  {
    id: 'FR-U03/presigned-put', rule: 'FR-U03', kinds: ['js'],
    run(file) {
      const t = prep(file); const out = [];
      for (const { at, args } of calls(t, 'getSignedUrl')) {
        const m = /new\s+PutObjectCommand\s*\(/.exec(args);
        if (!m) continue;
        const params = balanced(args, m.index + m[0].length - 1);
        if (!/\bContentLength\b/.test(params)) out.push(hit(t, at, 'getSignedUrl(new PutObjectCommand({...})) without ContentLength'));
      }
      return out;
    },
  },

  // FR-B03: objects written with a public ACL.
  {
    id: 'FR-B03/js-acl', rule: 'FR-B03', kinds: ['js'],
    run(file) {
      const t = prep(file); const out = [];
      for (const m of t.matchAll(/\bACL\s*:\s*['"`](public-read|public-read-write)['"`]/g)) out.push(hit(t, m.index, m[0]));
      return out;
    },
  },
  {
    id: 'FR-B03/terraform-acl', rule: 'FR-B03', kinds: ['terraform'],
    run(file) {
      const t = prep(file); const out = [];
      for (const m of t.matchAll(/\bacl\s*=\s*"(public-read|public-read-write)"/g)) out.push(hit(t, m.index, m[0]));
      return out;
    },
  },

  // FR-B01: bucket policies that let anyone read.
  {
    id: 'FR-B01/policy', rule: 'FR-B01', kinds: ['terraform', 'json', 'yaml'],
    run(file) {
      const t = prep(file);
      return bucketPolicies(t, file.kind, spend).map(({ at, evidence, notChecked }) => hit(t, at, evidence, notChecked ? { notChecked } : {}));
    },
  },

  // FR-B02: public access blocking turned off.
  {
    id: 'FR-B02/terraform', rule: 'FR-B02', kinds: ['terraform'],
    run(file) {
      const t = prep(file); const out = [];
      for (const { m, body } of blocks(t, /resource\s+"aws_s3_bucket_public_access_block"\s+"[^"]+"\s*\{/g)) {
        const off = /(block_public_acls|ignore_public_acls|block_public_policy|restrict_public_buckets)\s*=\s*false/.exec(body);
        if (off) out.push(hit(t, m.index + m[0].length + off.index, off[0]));
      }
      return out;
    },
  },
  {
    id: 'FR-B02/cloudformation', rule: 'FR-B02', kinds: ['yaml', 'json'],
    run(file) {
      const t = prep(file); const out = [];
      for (const m of t.matchAll(/(?<![\w-])["']?PublicAccessBlockConfiguration["']?\s*:\s*/g)) {
        const i = m.index + m[0].length; const inBraces = t[i] === '{';
        const first = i + /^[ \t\r\n]*/.exec(t.slice(i, i + 500))[0].length;
        const [from, to] = inBraces ? [i, i + balanced(t, i).length + 1] : file.kind === 'yaml' ? yamlMapping(t, first) : [i, i];
        if (!spend(to - from, m.index)) break;
        const off = /(BlockPublicAcls|IgnorePublicAcls|BlockPublicPolicy|RestrictPublicBuckets)["']?\s*:\s*["']?false/i.exec(t.slice(from, to));
        if (off) out.push(hit(t, from + off.index, off[0]));
      }
      return out;
    },
  },

  // FR-B04: buckets and stores declared public.
  {
    id: 'FR-B04/supabase-js', rule: 'FR-B04', kinds: ['js'],
    run(file) {
      const t = prep(file); const out = [];
      for (const name of ['createBucket', 'updateBucket']) for (const { at, args } of calls(t, name)) {
        if (/\bpublic\s*:\s*true\b/.test(args)) out.push(hit(t, at, `${name}(..., { public: true })`));
      }
      return out;
    },
  },
  {
    id: 'FR-B04/supabase-sql', rule: 'FR-B04', kinds: ['sql'],
    run(file) { return sqlHits(file, publicBuckets); },
  },
  {
    id: 'FR-B04/gcs', rule: 'FR-B04', kinds: ['js', 'terraform'],
    run(file) {
      const t = prep(file); const out = [];
      if (file.kind === 'js') {
        // makePublic is also a method of the app's own models (page.makePublic()): read in a file
        // that uses Google Cloud Storage or Firebase Storage, or after .file(...), the shape of
        // GCS's API, which a route calls on a bucket imported from the app's own module (06 on PR 13).
        const gcs = /['"]@google-cloud\/storage['"]|['"]firebase-admin(?:\/storage)?['"]/.test(file.text);
        for (const m of t.matchAll(/(\.file\s*\((?:[^()]|\([^()]*\))*\)\s*)?\.makePublic\s*\(|predefinedAcl\s*:\s*['"]publicRead['"]/g)) if (gcs || m[1] || !/makePublic/.test(m[0])) out.push(hit(t, m.index, m[0].replace(/^[\s\S]*(?=\.makePublic)/, '')));
      } else {
        for (const { m, body } of blocks(t, /resource\s+"google_storage_bucket_iam_(member|binding)"\s+"[^"]+"\s*\{/g)) {
          if (/"allUsers"|"allAuthenticatedUsers"/.test(body) && /objectViewer|legacyObjectReader|objectReader/.test(body)) out.push(hit(t, m.index, `google_storage_bucket_iam_${m[1]} grants allUsers object read`));
        }
      }
      return out;
    },
  },
  {
    id: 'FR-B04/firebase-rules', rule: 'FR-B04', kinds: ['firebase'],
    run(file) {
      const t = prep(file); const out = [];
      if (!/service\s+firebase\.storage/.test(t)) return out;
      for (const m of t.matchAll(/allow\s+(?!\s)([a-z, ]{1,120}?)\s*(?::\s*if\s+true\s*)?;/g)) {
        if (/:\s*if\s+(?!true)/.test(m[0])) continue;
        if (/\b(read|get|list|write|create|update|delete)\b/.test(m[1])) out.push(hit(t, m.index, m[0]));
      }
      return out;
    },
  },

  // FR-B05: storage rules tied to nothing but being signed in, or to the bucket name.
  {
    id: 'FR-B05/supabase-policy', rule: 'FR-B05', kinds: ['sql'],
    run(file) { return sqlHits(file, storagePolicies); },
  },
  {
    id: 'FR-B05/firebase-rules', rule: 'FR-B05', kinds: ['firebase'],
    run(file) {
      const t = prep(file); const out = [];
      if (!/service\s+firebase\.storage/.test(t)) return out;
      for (const m of t.matchAll(/allow\s+(?!\s)[a-z, ]{1,120}:\s*if\s+request\.auth\s*!=\s*null\s*;/g)) out.push(hit(t, m.index, m[0]));
      return out;
    },
  },

  // FR-C01 and FR-C03: bucket CORS with origin "*" and a write method. src/cors.js decides which:
  // FR-C03 (informational) only when the rule allows PUT alone, a closed header list, no
  // credentials and no exposed header but ETag, and no other rule of the same configuration open to
  // any origin allows anything else; FR-C01 otherwise.
  ...['FR-C01', 'FR-C03'].flatMap((rule) => [
    { id: `${rule}/terraform`, rule, kinds: ['terraform'], run: (file) => corsHits(file, 'terraform').filter((h) => h.rule === rule) },
    { id: `${rule}/json-yaml`, rule, kinds: ['json', 'yaml'], run: (file) => corsHits(file, file.kind).filter((h) => h.rule === rule) },
  ]),

  // FR-C02: API CORS that reflects any origin with credentials.
  {
    id: 'FR-C02/cors-options', rule: 'FR-C02', kinds: ['js'],
    run(file) {
      const t = prep(file); const out = [];
      for (const { at, args } of calls(t, 'cors')) {
        if (!/credentials\s*:\s*true/.test(args)) continue;
        if (/origin\s*:\s*(true|['"]\*['"])/.test(args) || /origin\s*:\s*(?:\(\s*)?([A-Za-z_$]\w*)\s*(?:\)\s*)?=>\s*\1\b/.test(args)) out.push(hit(t, at, `cors(${cut(args, 80)})`));
      }
      return out;
    },
  },
  {
    id: 'FR-C02/reflected-header', rule: 'FR-C02', kinds: ['js'],
    run(file) {
      const t = prep(file); const out = [];
      if (!/Access-Control-Allow-Credentials['"]?\s*[,:]\s*['"]true['"]/i.test(t)) return out;
      for (const m of t.matchAll(/['"]Access-Control-Allow-Origin['"]\s*[,:]\s*([^\n]+)/gi)) {
        if (/(headers\.get\(\s*['"]origin['"]\s*\)|headers\.origin|headers\[\s*['"]origin['"]\s*\]|\bget\(\s*['"]origin['"]\s*\))/i.test(m[1])) {
          const scope = speaksFor(file, m.index); if (scope === null) break;
          out.push(...unlessSaid(scope(ORIGIN_LIST), hit(t, m.index, `Access-Control-Allow-Origin set to the request origin, with credentials`)));
        }
      }
      return out;
    },
  },

  // FR-L03: tokens and ids from guessable sources.
  {
    id: 'FR-L03/weak-random', rule: 'FR-L03', kinds: ['js'],
    run(file) {
      const t = prep(file); const out = [];
      const lines = t.split('\n');
      lines.forEach((l, i) => {
        // The guessable source must be in the value assigned to the name, not anywhere on the line.
        for (const m of l.matchAll(/\b(token|share|link|slug|secret|access[_-]?key|invite|code)\w*\s*[:=](?!=)/gi)) {
          const value = assignedValue(l.slice(m.index + m[0].length, m.index + m[0].length + 160));
          if (/Math\.random\(\)|Date\.now\(\)\.toString\(\s*(16|32|36)\s*\)/.test(value)) { out.push({ line: i + 1, evidence: cut(l) }); break; }
        }
      });
      return out;
    },
  },

  // Ownership (D196 item 7). FR-O01 hits carry the table name: scan drops them when an ALTER TABLE in
  // any SQL file of the project adds an owner column to that table (see scan/index.js).
  { id: 'FR-O01/sql', rule: 'FR-O01', kinds: ['sql'], run: (file) => { const t = prep(file); return sqlFileTables(t).map((h) => hit(t, h.at, h.evidence, { table: h.name })); } },
  { id: 'FR-O01/prisma', rule: 'FR-O01', kinds: ['prisma'], run: (file) => { const t = prep(file); return prismaFileModels(t).map((h) => hit(t, h.at, h.evidence, { table: h.also ?? h.name })); } },
  { id: 'FR-O01/drizzle', rule: 'FR-O01', kinds: ['js'], run: (file) => { const t = prep(file); return drizzleFileTables(t).map((h) => hit(t, h.at, h.evidence, { table: h.name })); } },
  { id: 'FR-O02/upload-key', rule: 'FR-O02', kinds: ['js'], run: (file) => { const t = prep(file); return uploadKeys(t).map((h) => hit(t, h.at, h.evidence)); } },
  {
    id: 'FR-O03/listing', rule: 'FR-O03', kinds: ['js'],
    // Only a listing whose own function (or what it uses) answers requests: a job beside a route may
    // list everything on purpose.
    run(file) {
      const t = prep(file); if (!ANSWERS.test(t)) return [];
      return unscopedListings(t).filter((h) => { const scope = speaksFor(file, h.at); return scope !== null && scope(ANSWERS) !== false; }).map((h) => hit(t, h.at, h.evidence));
    },
  },

  // FR-A04: the workspace taken from what the browser sends, in a file that handles files.
  {
    id: 'FR-A04/request-workspace', rule: 'FR-A04', kinds: ['js'],
    run(file) {
      const t = prep(file); const out = [];
      if (!handlesFiles(t)) return out;
      const re = /(headers\.get\(\s*['"]x-(workspace|org|organization|tenant|team|account)[\w-]*['"]\s*\)|req\.headers\[\s*['"]x-(workspace|org|organization|tenant|team|account)[\w-]*['"]\s*\]|searchParams\.get\(\s*['"](workspace|org|organization|tenant|team)(_?id)?['"]\s*\)|req\.query\.(workspace|org|organization|tenant|team)(_?[iI]d)?\b|c\.req\.(header|query)\(\s*['"](x-)?(workspace|org|organization|tenant|team)[\w-]*['"]\s*\))/gi;
      for (const m of t.matchAll(re)) {
        const scope = speaksFor(file, m.index, { middleware: true }); if (scope === null) break;
        out.push(...unlessSaid(scope(MEMBER_CHECK), hit(t, m.index, `${m[0]} with no membership check in this route or what it uses`)));
      }
      return out;
    },
  },

  // FR-A05: a role granted by default.
  {
    id: 'FR-A05/role-fallback', rule: 'FR-A05', kinds: ['js'],
    run(file) {
      const t = prep(file); const out = [];
      t.split('\n').forEach((l, i) => {
        if (!/\b(role|permission|access(Level)?)\b/i.test(l)) return;
        const m = /(\?\?|\|\|)\s*(['"`])(viewer|member|editor|admin|owner|write|read|reader|writer)\2/.exec(l);
        if (!m || !/\b(role|permission|accessLevel)\s*[:=]/i.test(l)) return;
        // A membership: the line names who (user, workspace, member...) or the value was looked up
        // (const m = await db...). A role read from a parsed document is neither (cold pass,
        // 30 Dec 2026).
        const base = /([A-Za-z_$][\w$]*)\s*(?:\?\.|\.|\[)[^?|]*$/.exec(l.slice(0, m.index))?.[1];
        const looked = base && new RegExp(`\\b(?:const|let|var)\\s+${base}\\s*=\\s*await\\b`).test(t);
        // A value a React hook returned (const { data: workspace } = useSWR(...)) is browser state: a
        // default there changes what the page shows, and the server answers by its own check (cold
        // pass, 30 Dec 2026).
        const fromHook = base && new RegExp(`\\b${base}\\b[^=;]*=\\s*use[A-Z]\\w*\\s*[<(]`).test(t);
        if (fromHook) return;
        if (mentionsOwner(l.replace(/\b(role|permission|access(Level)?)\b/gi, '')) || looked) out.push({ line: i + 1, evidence: cut(l) });
      });
      return out;
    },
  },

  // FR-U04: content type taken from the client for an upload or a signed download.
// In files.put of @filelayer/core the type is stored, and Filelayer's own delivery decides how it is
// served: a type that can run in the browser is never served inline (packages/core/src/delivery.ts,
// safeContentType and the disposition it forces). So that call is a note, not a finding. It is not
// left out: an app that serves the bytes or a signed URL itself makes the client's type count again,
// and scan cannot see how the file is served (06 on the pass over our own examples, 31 Dec 2026).
  {
    id: 'FR-U04/client-type', rule: 'FR-U04', kinds: ['js'],
    run(file) {
      const t = prep(file); const out = [];
      if (!/PutObjectCommand|createPresignedPost|GetObjectCommand|\.upload\(|\.put\(/.test(t)) return out;
      const fromBody = new Set();
      for (const m of t.matchAll(/(?:const|let|var)\s*\{([^{}]*)\}\s*=\s*(?:await\s+)?(?:req\.body|request\.json\(\)|req\.json\(\)|c\.req\.json\(\)|body)(?![\w$])/g)) {
        for (const name of m[1].split(',').map((s) => s.split(':').pop().trim())) if (/type/i.test(name)) fromBody.add(name);
      }
      for (const m of t.matchAll(/\b(ContentType|ResponseContentType|contentType)\s*:\s*([^,}\n]+)/g)) {
        const v = m[2].trim();
        if (!REQUEST.test(v) && !fromBody.has(v)) continue;
        const scope = speaksFor(file, m.index, { middleware: true }); if (scope === null) break;
        const core = CORE_IMPORT.test(t) && insideCall(t, m.index, '.files.put(') && coreReceiver(t, m.index);
        out.push(...unlessSaid(scope(TYPE_LIST), hit(t, m.index, `${m[1]}: ${v} comes from the request`, core ? { asNote: CORE_PUT_NOTE } : {})));
      }
      return out;
    },
  },

  // FR-T01: a route streams stored files back with a stored or client type and never as attachment.
  {
    id: 'FR-T01/inline-serve', rule: 'FR-T01', kinds: ['js'],
    run(file) {
      const t = prep(file); const out = [];
      if (!/GetObjectCommand|\.download\(|createReadStream|readFile\(|\.get\(\s*\w+\s*\)\.(arrayBuffer|stream)/.test(t)) return out;
      for (const m of t.matchAll(/['"]Content-Type['"]\s*[,:]\s*([^)\n,}]+)/gi)) {
        const v = m[1].trim();
        if (/^['"`]/.test(v)) continue; // a fixed literal type
        // Only a header on a response to the browser; a header on a request to the bucket is not served.
        const before = t.slice(Math.max(0, m.index - 300), m.index);
        if (!/(new\s+(Next)?Response\s*\(|\.setHeader\s*\(|\.writeHead\s*\(|\bres\.(set|header|type)\s*\(|\bc\.header\s*\(|\breply\.(header|type)\s*\(|\b(res|response)\.headers\.set\s*\()/.test(before)) continue;
        if (/\bfetch\s*\(|method\s*:\s*['"](PUT|POST)['"]/.test(before.slice(-150))) continue;
        const scope = speaksFor(file, m.index, { middleware: true }); if (scope === null) break;
        out.push(...unlessSaid(scope(SAYS_ATTACHMENT), hit(t, m.index, `Content-Type: ${v} with no Content-Disposition: attachment in this route or what it uses`)));
      }
      return out;
    },
  },
  // Python (boto3, django-storages, Django, FastAPI and Starlette). Same rules as above, read the
  // same lexical way: a value the detector cannot work out (a variable from elsewhere, settings.X)
  // never raises.
  {
    id: 'FR-U01/boto3-presign', rule: 'FR-U01', kinds: ['python'],
    run(file) {
      const t = prep(file); const consts = pyNumericConsts(t); const out = [];
      for (const { at, args } of calls(t, 'generate_presigned_url')) {
        if (pyMethod(args) !== 'get_object') continue;
        const e = pyKw(args, 'ExpiresIn');
        const s = e === undefined ? null : pySeconds(e, consts, at);
        if (s !== null && s > ONE_HOUR) out.push(hit(t, at, `generate_presigned_url('get_object', ExpiresIn=${e.trim()}) = ${s} s`));
      }
      return out;
    },
  },
  {
    id: 'FR-U03/boto3-presigned-post', rule: 'FR-U03', kinds: ['python'],
    run(file) {
      const t = prep(file); const out = [];
      for (const { at, args } of calls(t, 'generate_presigned_post')) {
        // boto3 takes Bucket, Key, Fields, Conditions and ExpiresIn: any other keyword is the app's own
        // method (storage.generate_presigned_post(object_name=, file_size=)), read where it is defined.
        const kws = splitTop(args).map((a) => /^\s*(\w+)\s*=(?!=)/.exec(a)?.[1]).filter(Boolean);
        if (kws.some((k) => !['Bucket', 'Key', 'Fields', 'Conditions', 'ExpiresIn'].includes(k))) continue;
        const cond = pyKw(args, 'Conditions');
        const bound = cond === undefined ? /content-length-range/.test(args) : /content-length-range/.test(cond) || pyAssigned(t, cond, at);
        if (bound === null) continue; // Conditions=name not assigned in this file: unknown
        if (!bound) out.push(hit(t, at, 'generate_presigned_post without a content-length-range condition'));
      }
      return out;
    },
  },
  {
    id: 'FR-U03/boto3-presigned-put', rule: 'FR-U03', kinds: ['python'],
    run(file) {
      const t = prep(file); const out = [];
      for (const { at, args } of calls(t, 'generate_presigned_url')) {
        if (pyMethod(args) !== 'put_object') continue;
        const params = pyKw(args, 'Params')?.trim();
        if (!params || !params.startsWith('{')) continue; // built elsewhere: unknown, not raised
        if (!/['"]ContentLength['"]/.test(params)) out.push(hit(t, at, "generate_presigned_url('put_object', Params={...}) without ContentLength"));
      }
      return out;
    },
  },
  {
    id: 'FR-B03/boto3-acl', rule: 'FR-B03', kinds: ['python'],
    run(file) {
      const t = prep(file); const out = [];
      for (const m of t.matchAll(/\bACL['"]?\s*[:=]\s*['"](public-read|public-read-write)['"]/g)) {
        if (/\b(create_bucket|put_bucket_acl)\s*\([^)]*$/.test(t.slice(Math.max(0, m.index - 300), m.index))) continue; // a bucket ACL, not objects
        out.push(hit(t, m.index, m[0]));
      }
      return out;
    },
  },
  {
    id: 'FR-B03/django-storages-acl', rule: 'FR-B03', kinds: ['python'],
    run(file) {
      const t = prep(file); const out = [];
      for (const m of t.matchAll(/\b(AWS_DEFAULT_ACL|GS_DEFAULT_ACL|default_acl)['"]?\s*[:=]\s*['"](public-read|public-read-write|publicRead)['"]/g)) out.push(hit(t, m.index, `${m[0]}: every file this storage writes is public`));
      return out;
    },
  },
  {
    id: 'FR-T01/django-file-response', rule: 'FR-T01', kinds: ['python'],
    run(file) {
      const t = prep(file); const out = [];
      if (!/\b(from|import)\s+django\b/.test(t) || !pyHandlesFiles(t)) return out;
      for (const { at, args } of calls(t, 'FileResponse')) {
        if (/\bas_attachment\s*=\s*True\b/.test(args)) continue;
        if (pySafeLiteralType(pyKw(args, 'content_type'))) continue;
        const said = pySaysAttachment(file, at); if (said === null) break; if (said) continue;
        out.push(hit(t, at, 'FileResponse(...) without as_attachment=True: served inline, type taken from the stored name'));
      }
      return out;
    },
  },
  {
    id: 'FR-T01/django-http-response', rule: 'FR-T01', kinds: ['python'],
    run(file) {
      const t = prep(file); const out = [];
      if (!/\b(from|import)\s+django\b/.test(t) || !pyHandlesFiles(t)) return out;
      for (const name of ['HttpResponse', 'StreamingHttpResponse']) for (const { at, args } of calls(t, name)) {
        const v = pyKw(args, 'content_type');
        if (v === undefined || /^\s*['"]/.test(v)) continue;
        const said = pySaysAttachment(file, at); if (said === null) break;
        if (!said) out.push(hit(t, at, `${name}(..., content_type=${v.trim()}) with no Content-Disposition: attachment in this function or what it uses`));
      }
      return out;
    },
  },
  {
    id: 'FR-T01/django-media-serve', rule: 'FR-T01', kinds: ['python'],
    run(file) {
      const t = prep(file); const out = [];
      if (!/django\.views\.static|\bimport\s+serve\b|\bserve\b/.test(t)) return out;
      const debug = pyDebugLines(t);
      for (const m of t.matchAll(/['"]?document_root['"]?\s*[:=]\s*settings\.MEDIA_ROOT/g)) {
        if (/\bstatic\s*\([^)]*$/.test(t.slice(Math.max(0, m.index - 200), m.index))) continue; // static() serves nothing outside DEBUG
        if (debug.has(lineAt(t, m.index))) continue;
        out.push(hit(t, m.index, 'django.views.static.serve over MEDIA_ROOT: uploads served inline from the app\'s origin'));
      }
      return out;
    },
  },
  {
    id: 'FR-T01/starlette-file-response', rule: 'FR-T01', kinds: ['python'],
    run(file) {
      const t = prep(file); const out = [];
      if (!/\b(from|import)\s+(fastapi|starlette)\b/.test(t) || !pyHandlesFiles(t)) return out;
      for (const { at, args } of calls(t, 'FileResponse')) {
        // Starlette sends Content-Disposition: attachment when filename= is given, unless told inline.
        const disposition = /^\s*['"](\w+)['"]\s*$/.exec(pyKw(args, 'content_disposition_type') ?? '')?.[1];
        if (disposition === 'attachment' || (pyKw(args, 'filename') !== undefined && disposition !== 'inline')) continue;
        if (pySafeLiteralType(pyKw(args, 'media_type'))) continue;
        const said = pySaysAttachment(file, at); if (said === null) break; if (said) continue;
        out.push(hit(t, at, disposition === 'inline' ? 'FileResponse(..., content_disposition_type="inline"): served inline' : 'FileResponse(...) without filename=: served inline, type taken from the path'));
      }
      return out;
    },
  },
  {
    id: 'FR-T01/starlette-response', rule: 'FR-T01', kinds: ['python'],
    run(file) {
      const t = prep(file); const out = [];
      if (!/\b(from|import)\s+(fastapi|starlette)\b/.test(t) || !pyHandlesFiles(t)) return out;
      for (const name of ['Response', 'StreamingResponse']) for (const { at, args } of calls(t, name)) {
        const v = pyKw(args, 'media_type');
        if (v === undefined || /^\s*['"]/.test(v)) continue;
        const said = pySaysAttachment(file, at); if (said === null) break;
        if (!said) out.push(hit(t, at, `${name}(..., media_type=${v.trim()}) with no Content-Disposition: attachment in this function or what it uses`));
      }
      return out;
    },
  },
  {
    id: 'FR-T01/starlette-static-uploads', rule: 'FR-T01', kinds: ['python'],
    run(file) {
      const t = prep(file); const out = [];
      for (const { at, args } of calls(t, 'StaticFiles')) {
        const d = pyKw(args, 'directory') ?? splitTop(args)[0];
        if (d && /upload|media|user[_-]?files|attachments/i.test(d)) out.push(hit(t, at, `StaticFiles(directory=${d.trim()}): uploads served inline from the app's origin`));
      }
      return out;
    },
  },
];

// How each signed download of the project is served, for the note on FR-U04: 'attachment' (the
// browser saves it), 'inline' (the signature asks for no attachment, the browser may open it), 'variable' (the download
// option has a value only known at run time), 'changed' (the file may change the URL after signing it)
// 'maybe' (a GetObjectCommand that may not be signed at all) or 'unknown' (options this lexical reading cannot work out). Not a detector: it raises nothing.
export function signedDownloads(file) {
  if (file.kind !== 'js') return [];
  const t = prep(file); const out = [];
  const push = (at, how, service) => out.push({ file: file.rel, line: lineAt(t, at), how, service });
  // Supabase reads download= outside the signature, so code can add or remove it after signing (N216).
  const changed = changesSignedUrl(t);
  for (const name of ['createSignedUrl', 'createSignedUrls']) for (const { at, args } of calls(t, name)) {
    const add = (i, how) => push(i, changed ? 'changed' : how, 'supabase');
    const options = splitTop(args)[2]?.trim();
    if (!options) { add(at, 'inline'); continue; }
    if (!options.startsWith('{') || /\.\.\./.test(options)) { add(at, 'unknown'); continue; }
    const props = splitTop(options.slice(1, -1));
    if (props.some((p) => /^\s*\[/.test(p))) { add(at, 'unknown'); continue; } // a computed key
    const prop = props.map((p) => /^\s*['"]?download['"]?\s*(?::\s*([\s\S]+))?$/.exec(p)).find(Boolean);
    if (!prop) { add(at, 'inline'); continue; }
    add(at, downloadOption(prop[1]?.trim() ?? ''));
  }
  if (!/\bgetSignedUrl\s*\(/.test(t)) return out;
  const signed = signsCommand(t);
  for (const { at, args } of calls(t, 'GetObjectCommand')) {
    const is = signed(at);
    if (is === 'no') continue; // read by the server, not a download link
    const add = (i, how) => push(i, is === 'yes' ? how : 'maybe', 's3');
    const m = /\bResponseContentDisposition\s*(?::\s*([^\n]+))?/.exec(args);
    if (!m) { add(at, /^\s*\{/.test(args) && !/\.\.\./.test(args) ? 'inline' : 'unknown'); continue; }
    const literal = /^(['"`])\s*(\w+)/.exec(m[1] ?? '');
    add(at, !literal ? 'unknown' : /^attachment$/i.test(literal[2]) ? 'attachment' : 'inline');
  }
  return out;
}

// Whether the command built at an offset goes to getSignedUrl: 'yes', 'no' (it goes to .send) or
// 'maybe'. It is written inside one of those calls, or kept in a name whose next use, before the name
// gets another value, is one of them. A file often signs one command and sends another.
function signsCommand(t) {
  const events = new Map(); const on = (name, at, what) => { if (!events.has(name)) events.set(name, []); events.get(name).push({ at, what }); };
  const inside = []; let reach = -1; // where getSignedUrl calls start and how far they go
  for (const { at, end, args } of calls(t, 'getSignedUrl')) {
    reach = Math.max(reach, end); inside.push({ at, reach });
    const name = /^\s*([A-Za-z_$][\w$]*)\s*(?:!|\bas\b[\s\S]*)?$/.exec(splitTop(args)[1] ?? '')?.[1];
    if (name) on(name, at, 'yes');
  }
  for (const m of t.matchAll(/\.send\s*\(\s*([A-Za-z_$][\w$]*)/g)) on(m[1], m.index, 'no');
  for (const m of t.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\s*(?::[^=;\n]{0,200})?=(?![=>])/g)) on(m[1], m.index, 'set');
  for (const list of events.values()) list.sort((a, b) => a.at - b.at);
  const last = (list, at) => { let lo = -1; let hi = list.length; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (list[mid].at <= at) lo = mid; else hi = mid; } return lo; };
  return (at) => {
    const before = t.slice(Math.max(0, at - 120), at);
    if (/\.send\s*\(\s*(?:new\s+)?$/.test(before)) return 'no';
    const i = last(inside, at); if (i >= 0 && inside[i].reach > at) return 'yes';
    const name = /(?<![\w$.])([A-Za-z_$][\w$]*)\s*(?::[^=;\n]*)?=\s*(?:new\s+)?$/.exec(before)?.[1];
    const list = name ? events.get(name) ?? [] : [];
    const uses = new Set(); let first = null;
    for (let j = last(list, at) + 1; j < list.length && list[j].what !== 'set'; j++) { first ??= list[j].what; uses.add(list[j].what); }
    return first === 'no' && uses.has('yes') ? 'maybe' : first ?? 'maybe';
  };
}

// What Supabase's download option does. true or a name asks for an attachment; false, null, undefined
// and an empty name leave download= out of the URL, and nothing asks for an attachment.
function downloadOption(v) {
  if (/^(false|null|undefined|''|""|``)$/.test(v)) return 'inline';
  if (v === 'true' || /^'[^']+'$|^"[^"]+"$/.test(v)) return 'attachment';
  if (/^`[^`]*`$/.test(v) && v.slice(1, -1).replace(/\$\{[^{}]*\}/g, '') && !/\$\{[^}]*\{/.test(v)) return 'attachment'; // fixed text in it: never empty
  return 'variable';
}

// Code that sets the download parameter of some URL. In another file than the signing call it only
// takes back "nothing asks for an attachment".
export function setsDownloadParam(file) {
  return file.kind === 'js' && SETS_DOWNLOAD.test(prep(file));
}
const SETS_DOWNLOAD = /\bsearchParams\s*\.\s*(?:set|append)\s*\(\s*['"`]download['"`]|[?&]download=/;

// The file may change a URL after signing it: any write to a URL's query, or text added to or replaced
// in a value called signedUrl or one assigned from it.
function changesSignedUrl(t) {
  if (SETS_DOWNLOAD.test(t) || /\bsearchParams\s*\.\s*(?:set|append|delete)\s*\(|\.search\s*\+?=(?!=)/.test(t)) return true;
  const aliases = new Set(); const is = (n) => /^signed_?url$/i.test(n) || aliases.has(n);
  for (const part of t.split(/[;\n]/)) { // url = data.signedUrl
    const last = [...part.matchAll(/\bsigned_?url\b/gi)].at(-1);
    const m = last && /(?<![\w$])([A-Za-z_$][\w$]*)\s*(?::[^=]{0,200})?=(?![=>])/.exec(part.slice(0, last.index));
    if (m) aliases.add(m[1]);
  }
  for (const m of t.matchAll(/\bsigned_?url\s*:\s*([A-Za-z_$][\w$]*)/gi)) aliases.add(m[1]); // { signedUrl: url }
  for (const m of t.matchAll(/(?<![\w$])([A-Za-z_$][\w$]*)\s*(?:[!?]\s*)?(?:\+(?!\+)|\??\.\s*(?:replace|replaceAll|concat|split|slice|substring)\s*\()/g)) if (is(m[1])) return true;
  for (const m of t.matchAll(/\$\{([^}]*)/g)) { // `${signedUrl}&...`
    if (/^\}[?&$\w]/.test(t.slice(m.index + m[0].length, m.index + m[0].length + 2)) && (m[1].match(/[A-Za-z_$][\w$]*/g) ?? []).some(is)) return true;
  }
  return false;
}

// The value after "name =" or "name:", up to the end of the statement, the next property or
// argument, or a parenthesis that closes one opened before it (a TypeScript annotation such as
// "(code: string)" ends there, and the function body after it is not its value).
function assignedValue(rest) {
  let depth = 0; let q = null;
  for (let i = 0; i < rest.length; i++) {
    const c = rest[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; continue; }
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') { if (depth === 0) return rest.slice(0, i); depth--; }
    else if (depth === 0 && (c === ';' || c === ',' || c === '}' || c === '{')) return rest.slice(0, i);
  }
  return rest;
}

// Python helpers. A keyword argument's text, or undefined.
function pyKw(args, name) {
  for (const p of splitTop(args)) { const m = new RegExp(`^\\s*${name}\\s*=(?!=)([\\s\\S]*)$`).exec(p); if (m) return m[1]; }
  return undefined;
}
// The boto3 client method: the first positional string or ClientMethod=.
function pyMethod(args) {
  const first = splitTop(args)[0] ?? '';
  return (/^\s*['"](\w+)['"]\s*$/.exec(first) ?? /^\s*['"](\w+)['"]/.exec(pyKw(args, 'ClientMethod') ?? ''))?.[1];
}
// A fixed type that cannot run in a browser.
function pySafeLiteralType(v) {
  const m = v === undefined ? null : /^\s*['"]([^'"]+)['"]\s*$/.exec(v);
  return !!m && !/html|svg|xml|javascript|ecmascript/i.test(m[1]);
}
// The function that serves the file, or what it uses, sets Content-Disposition: attachment or nosniff.
// The keyword arguments that do it per call (as_attachment=, content_disposition_type=) are judged
// per call, not here. null: there was too much to read.
function pySaysAttachment(file, at) {
  const scope = speaksFor(file, at);
  return scope === null ? null : scope(SAYS_ATTACHMENT, (t) => t.replace(/\bas_attachment\s*=\s*\w+/g, '').replace(/\bcontent_disposition_type\s*=\s*['"]\w+['"]/g, ''));
}
function pyHandlesFiles(t) {
  return /(default_storage|\bstorages?\b|FileField|ImageField|UploadFile|request\.FILES|get_object|download_file|download_fileobj|\bbucket\b|MEDIA_ROOT|\.file\.open\(|\.open\(\s*['"]rb['"]\s*\)|upload)/i.test(t);
}
// The numbers of the lines that sit under an `if settings.DEBUG:` block (by indentation).
function pyDebugLines(t) {
  const under = new Set(); const open = []; // the lines that enclose the current one
  t.split('\n').forEach((l, i) => {
    if (!l.trim()) return;
    const indent = /^\s*/.exec(l)[0].length;
    while (open.length && open[open.length - 1].indent >= indent) open.pop();
    const above = open.length > 0 && open[open.length - 1].debug;
    if (above) under.add(i + 1);
    open.push({ indent, debug: above || /^\s*if\s+(settings\.)?DEBUG\s*:/.test(l) });
  });
  return under;
}

// A file that answers requests: a route handler, a server action, a tRPC procedure, a loader.
const ANSWERS = new RegExp(`${REQUEST.source}|export\\s+(?:async\\s+)?function\\s+(?:GET|POST|PUT|PATCH|DELETE|loader|action)\\b|\\b(?:app|router|server|fastify)\\s*\\.\\s*(?:get|post|route)\\s*\\(|\\b(?:publicProcedure|protectedProcedure|createTRPCRouter)\\b|^\\s*['"]use server['"]`, 'm');

function handlesFiles(t) {
  return /(GetObjectCommand|PutObjectCommand|DeleteObjectCommand|getSignedUrl|createPresignedPost|\.storage\.from\(|@vercel\/blob|uploadthing|\.bucket\(|createReadStream|formData\(\)|multer|busboy|formidable)/.test(t);
}

// Conditions given as a name: true if its last assignment before `at` in this file holds a
// content-length-range, false if it does not, null if the name is not assigned here (unknown).
// For example: const postConditions = maxSize ? [["content-length-range", 0, maxSize]] : undefined.
function jsAssigned(t, value, at) {
  const name = /^\s*([A-Za-z_$][\w$]*)\s*,?\s*$/.exec(value)?.[1];
  if (!name) return false;
  const all = [...t.slice(0, at).matchAll(new RegExp(`\\b(?:const|let|var)\\s+${name}\\b[^=]*=|(?<![\\w$.])${name}\\s*=(?!=)`, 'g'))];
  if (!all.length) return null;
  const last = all[all.length - 1]; const from = last.index + last[0].length;
  return /content-length-range/.test(t.slice(from, statementEnd(t, from)));
}
function pyAssigned(t, value, at) {
  const name = /^\s*([A-Za-z_]\w*)\s*$/.exec(value)?.[1];
  if (!name) return false;
  const all = [...t.slice(0, at).matchAll(new RegExp(`(?<![\\w.])${name}\\s*=(?!=)`, 'g'))];
  if (!all.length) return null;
  const last = all[all.length - 1]; const from = last.index + last[0].length;
  return /content-length-range/.test(t.slice(from, statementEnd(t, from)));
}
// The end of an assignment's value: the first ; or newline outside brackets.
function statementEnd(t, from) {
  let depth = 0;
  for (let i = from; i < t.length; i++) {
    const c = t[i];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) { if (depth === 0) return i; depth--; }
    else if (c === ';' && depth === 0) return i;
    else if (c === '\n' && depth === 0 && t.slice(from, i).trim()) {
      // A line break ends the value unless the expression goes on: maxSize\n ? [...] : undefined.
      const before = t.slice(from, i).trimEnd().slice(-1); const after = t.slice(i).trimStart()[0] ?? '';
      if (!/[?:.,+\-*/&|=(\[{]/.test(before) && !/[?:.,+\-*/&|)\]}]/.test(after)) return i;
    }
  }
  return t.length;
}
function splitTop(args) {
  const parts = []; let depth = 0; let q = null; let cur = '';
  for (const c of args) {
    if (q) { cur += c; if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; cur += c; continue; }
    if ('([{'.includes(c)) depth++;
    if (')]}'.includes(c)) depth--;
    if (c === ',' && depth === 0) { parts.push(cur); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) parts.push(cur);
  return parts;
}
