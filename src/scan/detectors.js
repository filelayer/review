// Static detectors. Each one has an id (<rule>/<key>), the file kinds it reads, and a function
// that returns hits {line, evidence}. Each is kept narrow on purpose: a static finding the user
// has to argue with costs more than one it does not raise. Every detector has a bad and a good
// fixture under test/fixtures/<rule>/, and tools/check-mutation.mjs removes each detector in turn
// and requires its bad fixture to stop raising the rule.
import { blankStrings, blankJsComments, blankHashComments, blankSqlComments, blankPyComments, pyNumericConsts, pySeconds, lineAt, balanced, closings, evalNumber, numericConsts } from './text.js';

const ONE_HOUR = 3600;
const cut = (s, n = 140) => s.replace(/\s+/g, ' ').trim().slice(0, n);
const hit = (text, offset, evidence, extra = {}) => ({ line: lineAt(text, offset), evidence: cut(evidence), ...extra });

const REQUEST = /(searchParams\.get\(|\breq\.(body|query|params|headers)\b|\brequest\.(body|query|params)\b|\bctx\.(query|params|request\.body)\b|\bc\.req\.(query|param|header|json)\b|\b(req|request)\.headers\.get\(|\breq\.get\(|\bformData\.get\(|\bbody\.[A-Za-z_]|\bfile\.type\b)/;

// Strips comments once per file and kind.
const prepared = new WeakMap();
function prep(file) {
  if (!prepared.has(file)) {
    const t = file.kind === 'js' ? blankJsComments(file.text)
      : file.kind === 'sql' ? blankSqlComments(file.text)
      : file.kind === 'python' ? blankPyComments(file.text)
      : file.kind === 'terraform' || file.kind === 'yaml' || file.kind === 'firebase' ? blankHashComments(file.text)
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
        const s = evalNumber(m[2], consts);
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
        const s = parts[1] !== undefined ? evalNumber(parts[1], consts) : null;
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
        const ms = m ? evalNumber(m[1], consts) : null;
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
        if (!/content-length-range/.test(args)) out.push(hit(t, at, 'createPresignedPost without a content-length-range condition'));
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
      const t = prep(file); const out = [];
      if (!/s3:(GetObject|\*)|"s3:\*"|'s3:\*'/.test(t)) return out;
      // A statement is the smallest block holding Effect, Principal and Action.
      const re = /Principal["']?\s*[:=]\s*(?:"\*"|'\*'|\*|\{\s*"?AWS"?\s*[:=]\s*(?:"\*"|'\*'|\[\s*"\*"\s*\])\s*\})/g;
      for (const m of t.matchAll(re)) {
        const window = t.slice(Math.max(0, m.index - 400), m.index + 400);
        if (!/Allow/.test(window) || !/s3:(GetObject|\*)/.test(window)) continue;
        if (/Condition/.test(window)) continue; // a condition may limit it; left to a human
        out.push(hit(t, m.index, `Effect Allow, ${m[0]}, s3:GetObject`));
      }
      for (const m of t.matchAll(/principals\s*\{[^{}]*identifiers\s*=\s*\[\s*"\*"\s*\]/g)) {
        const window = t.slice(Math.max(0, m.index - 600), m.index + 600);
        if (/s3:(GetObject|\*)/.test(window) && !/condition\s*\{/.test(window) && !/effect\s*=\s*"Deny"/.test(window)) out.push(hit(t, m.index, 'policy document principals identifiers ["*"] with s3:GetObject'));
      }
      return out;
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
      const i = t.indexOf('PublicAccessBlockConfiguration');
      if (i < 0) return out;
      const body = t.slice(i, i + 400);
      const off = /(BlockPublicAcls|IgnorePublicAcls|BlockPublicPolicy|RestrictPublicBuckets)["']?\s*:\s*["']?false/.exec(body);
      if (off) out.push(hit(t, i + off.index, off[0]));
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
    run(file) {
      const t = prep(file); const out = [];
      for (const m of t.matchAll(/insert\s+into\s+"?storage"?\."?buckets"?\s*\(([^()]*)\)\s*values([^;]*)(?:;|$)/gi)) {
        const cols = m[1].split(',').map((c) => c.trim().replace(/"/g, '').toLowerCase());
        const idx = cols.indexOf('public');
        if (idx < 0) continue;
        const rows = m.index + m[0].indexOf(')') + 1 + m[0].slice(m[0].indexOf(')') + 1).search(/values/i) + 6;
        for (const row of m[2].matchAll(/\(([^)]*)(\)|$)/g)) {
          if (!row[2]) continue;
          const vals = row[1].split(',').map((v) => v.trim().toLowerCase());
          if (vals[idx] === 'true') out.push(hit(t, rows + row.index, `insert into storage.buckets ... public = true (${cut(vals[cols.indexOf('id')] ?? vals[0], 40)})`));
        }
      }
      for (const m of t.matchAll(/update\s+"?storage"?\."?buckets"?\s+set\s+"?public"?\s*=\s*true/gi)) out.push(hit(t, m.index, m[0]));
      return out;
    },
  },
  {
    id: 'FR-B04/gcs', rule: 'FR-B04', kinds: ['js', 'terraform'],
    run(file) {
      const t = prep(file); const out = [];
      if (file.kind === 'js') {
        for (const m of t.matchAll(/\.makePublic\s*\(|predefinedAcl\s*:\s*['"]publicRead['"]/g)) out.push(hit(t, m.index, m[0]));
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
    run(file) {
      const t = prep(file); const out = [];
      // CREATE POLICY name ON table, read to the end of that statement and no further (N222). Only what
      // follows the table is judged, not the name, and without the quotes that supabase db diff and db
      // dump write around every name: "storage"."objects", "auth"."uid"().
      for (const m of t.matchAll(/create\s+policy\s+(?:"(?:[^"]|"")*"|[^\s";]+)\s+on\s+"?storage"?\."?objects(?:"|\b)([^;]*)(?:;|$)/gi)) {
        const s = m[1].replace(/"(\w+)"/g, '$1');
        if (/\bto\s+(service_role|postgres)\b/i.test(s)) continue;
        if (!/\b(using|with\s+check)\s*\(/i.test(s)) continue;
        if (/auth\.(uid|jwt)\s*\(|auth\.role\s*\(\)\s*=\s*'service_role'|owner(_id)?\s*=|foldername|current_setting|exists\s*\(/i.test(s)) continue;
        // A function of the project (is_workspace_member(...)) may check the user inside its body,
        // which scan does not read: not raised (cold measurement of 0.1.0, 18 Dec).
        const fns = projectFunctionCalls(s.slice(s.search(/\b(using|with\s+check)\s*\(/i)));
        if (fns.length) { out.push(hit(t, m.index, `policy on storage.objects depends on ${[...new Set(fns)].join(', ')}`, { notChecked: `whether it checks the user depends on ${[...new Set(fns)].join(', ')}, whose body scan does not read` })); continue; }
        const forWhat = /\bfor\s+(select|insert|update|delete|all)\b/i.exec(s)?.[1] ?? 'all';
        out.push(hit(t, m.index, `policy on storage.objects for ${forWhat.toLowerCase()} checks no user: ${cut(m[0], 90)}`));
      }
      return out;
    },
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

  // FR-C01: bucket CORS that lets any origin write.
  {
    id: 'FR-C01/terraform', rule: 'FR-C01', kinds: ['terraform'],
    run(file) {
      const t = prep(file); const out = [];
      for (const { m, body } of blocks(t, /cors_rule\s*\{/g)) {
        if (/allowed_origins\s*=\s*\[[^\][]*"\*"/.test(body) && /allowed_methods\s*=\s*\[[^\][]*"(PUT|POST|DELETE)"/.test(body)) out.push(hit(t, m.index, 'cors_rule allowed_origins ["*"] with a write method'));
      }
      return out;
    },
  },
  {
    id: 'FR-C01/json-yaml', rule: 'FR-C01', kinds: ['json', 'yaml'],
    run(file) {
      const t = prep(file); const out = [];
      const writes = (methods) => methods.some((m) => /^(PUT|POST|DELETE)$/i.test(String(m)));
      const any = (origins) => origins.some((o) => String(o).trim() === '*');
      if (file.kind === 'json') {
        let data; try { data = JSON.parse(t); } catch { return out; }
        let cursor = 0;
        const stack = [data]; // not recursive: a file may nest deeper than the call stack
        while (stack.length) {
          const v = stack.pop();
          if (!v || typeof v !== 'object') continue;
          if (Array.isArray(v.AllowedOrigins)) {
            const at = t.indexOf('"AllowedOrigins"', cursor);
            cursor = at < 0 ? t.length : at + 1;
            if (Array.isArray(v.AllowedMethods) && any(v.AllowedOrigins) && writes(v.AllowedMethods)) out.push(hit(t, Math.max(at, 0), `AllowedOrigins ["*"] with ${v.AllowedMethods.join(', ')}`));
          }
          const inside = Object.values(v); for (let i = inside.length - 1; i >= 0; i--) stack.push(inside[i]);
        }
        return out;
      }
      // YAML: each rule runs from one AllowedOrigins (or list item) to the next.
      const starts = [...t.matchAll(/^[ \t]*(?:-[ \t]*)?AllowedOrigins\s*:/gm)].map((m) => m.index);
      const items = [...t.matchAll(/\n-/g)].map((m) => m.index); let item = -1;
      for (const [i, st] of starts.entries()) {
        while (item + 1 < items.length && items[item + 1] <= st) item++;
        const from = item < 0 ? 0 : items[item]; const to = starts[i + 1] ?? t.length;
        if (!spend(to - from, st)) break;
        const block = t.slice(from, to);
        const origins = /AllowedOrigins\s*:(\s*\[[^\][]*\]|(?:\s*\n[ \t]*-[^\n]+)+)/.exec(block)?.[1] ?? '';
        const methods = /AllowedMethods\s*:(\s*\[[^\][]*\]|(?:\s*\n[ \t]*-[^\n]+)+)/.exec(block)?.[1] ?? '';
        if (/(^|[\s\[,-])["']?\*["']?(\s|,|\]|$)/m.test(origins) && /\b(PUT|POST|DELETE)\b/.test(methods)) out.push(hit(t, st, 'AllowedOrigins * with a write method'));
      }
      return out;
    },
  },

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
      const fileHasList = /allowed(Origins)?\s*\.(includes|has)\(|ALLOWED_ORIGINS/i.test(t);
      for (const m of t.matchAll(/['"]Access-Control-Allow-Origin['"]\s*[,:]\s*([^\n]+)/gi)) {
        if (/(headers\.get\(\s*['"]origin['"]\s*\)|headers\.origin|headers\[\s*['"]origin['"]\s*\]|\bget\(\s*['"]origin['"]\s*\))/i.test(m[1])) {
          if (!fileHasList) out.push(hit(t, m.index, `Access-Control-Allow-Origin set to the request origin, with credentials`));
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

  // FR-A04: the workspace taken from what the browser sends, in a file that handles files.
  {
    id: 'FR-A04/request-workspace', rule: 'FR-A04', kinds: ['js'],
    run(file) {
      const t = prep(file); const out = [];
      if (!handlesFiles(t)) return out;
      if (/\b(isMember|membership|memberships|members\.find|assertMember|requireMember|hasAccess|checkAccess|authorize|can\(|ability|permission)/i.test(t)) return out;
      const re = /(headers\.get\(\s*['"]x-(workspace|org|organization|tenant|team|account)[\w-]*['"]\s*\)|req\.headers\[\s*['"]x-(workspace|org|organization|tenant|team|account)[\w-]*['"]\s*\]|searchParams\.get\(\s*['"](workspace|org|organization|tenant|team)(_?id)?['"]\s*\)|req\.query\.(workspace|org|organization|tenant|team)(_?[iI]d)?\b|c\.req\.(header|query)\(\s*['"](x-)?(workspace|org|organization|tenant|team)[\w-]*['"]\s*\))/gi;
      for (const m of t.matchAll(re)) out.push(hit(t, m.index, `${m[0]} with no membership check in this file`));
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
        if (m && /\b(role|permission|accessLevel)\s*[:=]/i.test(l)) out.push({ line: i + 1, evidence: cut(l) });
      });
      return out;
    },
  },

  // FR-U04: content type taken from the client for an upload or a signed download.
  {
    id: 'FR-U04/client-type', rule: 'FR-U04', kinds: ['js'],
    run(file) {
      const t = prep(file); const out = [];
      if (!/PutObjectCommand|createPresignedPost|GetObjectCommand|\.upload\(|\.put\(/.test(t)) return out;
      if (/\b(ALLOWED_TYPES|allowedTypes|allowedMimeTypes|ALLOWED_MIME|acceptedTypes)\b|\.includes\(\s*\w*[tT]ype\s*\)/.test(t)) return out;
      const fromBody = new Set();
      for (const m of t.matchAll(/(?:const|let|var)\s*\{([^{}]*)\}\s*=\s*(?:await\s+)?(?:req\.body|request\.json\(\)|req\.json\(\)|c\.req\.json\(\)|body)(?![\w$])/g)) {
        for (const name of m[1].split(',').map((s) => s.split(':').pop().trim())) if (/type/i.test(name)) fromBody.add(name);
      }
      for (const m of t.matchAll(/\b(ContentType|ResponseContentType|contentType)\s*:\s*([^,}\n]+)/g)) {
        const v = m[2].trim();
        if (REQUEST.test(v) || fromBody.has(v)) out.push(hit(t, m.index, `${m[1]}: ${v} comes from the request`));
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
      if (/attachment|nosniff/i.test(t)) return out;
      for (const m of t.matchAll(/['"]Content-Type['"]\s*[,:]\s*([^)\n,}]+)/gi)) {
        const v = m[1].trim();
        if (/^['"`]/.test(v)) continue; // a fixed literal type
        // Only a header on a response to the browser; a header on a request to the bucket is not served.
        const before = t.slice(Math.max(0, m.index - 300), m.index);
        if (!/(new\s+(Next)?Response\s*\(|\.setHeader\s*\(|\.writeHead\s*\(|\bres\.(set|header|type)\s*\(|\bc\.header\s*\(|\breply\.(header|type)\s*\(|\b(res|response)\.headers\.set\s*\()/.test(before)) continue;
        if (/\bfetch\s*\(|method\s*:\s*['"](PUT|POST)['"]/.test(before.slice(-150))) continue;
        out.push(hit(t, m.index, `Content-Type: ${v} with no Content-Disposition: attachment in this file`));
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
        const s = e === undefined ? null : pySeconds(e, consts);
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
        if (!/content-length-range/.test(args)) out.push(hit(t, at, 'generate_presigned_post without a content-length-range condition'));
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
      if (!/\b(from|import)\s+django\b/.test(t) || !pyHandlesFiles(t) || pyFileSaysAttachment(t)) return out;
      for (const { at, args } of calls(t, 'FileResponse')) {
        if (/\bas_attachment\s*=\s*True\b/.test(args)) continue;
        if (pySafeLiteralType(pyKw(args, 'content_type'))) continue;
        out.push(hit(t, at, 'FileResponse(...) without as_attachment=True: served inline, type taken from the stored name'));
      }
      return out;
    },
  },
  {
    id: 'FR-T01/django-http-response', rule: 'FR-T01', kinds: ['python'],
    run(file) {
      const t = prep(file); const out = [];
      if (!/\b(from|import)\s+django\b/.test(t) || !pyHandlesFiles(t) || pyFileSaysAttachment(t)) return out;
      for (const name of ['HttpResponse', 'StreamingHttpResponse']) for (const { at, args } of calls(t, name)) {
        const v = pyKw(args, 'content_type');
        if (v !== undefined && !/^\s*['"]/.test(v)) out.push(hit(t, at, `${name}(..., content_type=${v.trim()}) with no Content-Disposition: attachment in this file`));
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
      if (!/\b(from|import)\s+(fastapi|starlette)\b/.test(t) || !pyHandlesFiles(t) || pyFileSaysAttachment(t)) return out;
      for (const { at, args } of calls(t, 'FileResponse')) {
        // Starlette sends Content-Disposition: attachment when filename= is given, unless told inline.
        const disposition = /^\s*['"](\w+)['"]\s*$/.exec(pyKw(args, 'content_disposition_type') ?? '')?.[1];
        if (disposition === 'attachment' || (pyKw(args, 'filename') !== undefined && disposition !== 'inline')) continue;
        if (pySafeLiteralType(pyKw(args, 'media_type'))) continue;
        out.push(hit(t, at, disposition === 'inline' ? 'FileResponse(..., content_disposition_type="inline"): served inline' : 'FileResponse(...) without filename=: served inline, type taken from the path'));
      }
      return out;
    },
  },
  {
    id: 'FR-T01/starlette-response', rule: 'FR-T01', kinds: ['python'],
    run(file) {
      const t = prep(file); const out = [];
      if (!/\b(from|import)\s+(fastapi|starlette)\b/.test(t) || !pyHandlesFiles(t) || pyFileSaysAttachment(t)) return out;
      for (const name of ['Response', 'StreamingResponse']) for (const { at, args } of calls(t, name)) {
        const v = pyKw(args, 'media_type');
        if (v !== undefined && !/^\s*['"]/.test(v)) out.push(hit(t, at, `${name}(..., media_type=${v.trim()}) with no Content-Disposition: attachment in this file`));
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

// Calls in a policy condition to functions of the project: schema-qualified outside pg_catalog and
// storage (public.is_member), or a name that is not a known PostgreSQL function. A known function
// (concat, date_trunc) does not move a policy to not checked (N206): it still raises FR-B05.
const PG_FUNCTIONS = new Set(['using', 'check', 'and', 'or', 'not', 'in', 'any', 'all', 'some', 'array', 'row', 'cast', 'coalesce', 'nullif', 'greatest', 'least',
  'lower', 'upper', 'initcap', 'trim', 'btrim', 'ltrim', 'rtrim', 'length', 'char_length', 'octet_length', 'left', 'right', 'substr', 'substring', 'split_part', 'position', 'strpos',
  'replace', 'translate', 'concat', 'concat_ws', 'format', 'repeat', 'reverse', 'lpad', 'rpad', 'starts_with', 'md5', 'encode', 'decode', 'quote_literal', 'quote_ident',
  'now', 'current_date', 'current_time', 'current_timestamp', 'localtimestamp', 'date_trunc', 'date_part', 'extract', 'age', 'to_char', 'to_date', 'to_timestamp', 'make_date', 'make_interval',
  'abs', 'round', 'floor', 'ceil', 'ceiling', 'mod', 'power', 'sqrt', 'random', 'gen_random_uuid', 'uuid_generate_v4',
  'array_length', 'array_position', 'array_positions', 'array_to_string', 'string_to_array', 'unnest', 'cardinality', 'array_append', 'array_cat']);
const PG_PREFIX = /^(regexp_|json_|jsonb_|to_json|to_jsonb|array_|pg_catalog\.)/;
function projectFunctionCalls(cond) {
  return [...cond.matchAll(/(?<![\w."])([a-z_]\w*(?:\.[a-z_]\w*)?)\s*\(/gi)].map((m) => m[1].toLowerCase()).filter((n) => {
    if (n.startsWith('storage.')) return false;
    return !PG_FUNCTIONS.has(n) && !PG_PREFIX.test(n);
  });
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
// The file sets Content-Disposition: attachment or nosniff itself. The keyword arguments that do it
// per call (as_attachment=, content_disposition_type=) are judged per call, not here, so one download
// served as an attachment does not hide another served inline in the same file.
function pyFileSaysAttachment(t) {
  return /attachment|nosniff/i.test(t.replace(/\bas_attachment\s*=\s*\w+/g, '').replace(/\bcontent_disposition_type\s*=\s*['"]\w+['"]/g, ''));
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

function handlesFiles(t) {
  return /(GetObjectCommand|PutObjectCommand|DeleteObjectCommand|getSignedUrl|createPresignedPost|\.storage\.from\(|@vercel\/blob|uploadthing|\.bucket\(|createReadStream|formData\(\)|multer|busboy|formidable)/.test(t);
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
