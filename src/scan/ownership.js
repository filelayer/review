// Ownership (D196 item 7): files with no clear owner, and files of different customers mixed.
//   FR-O01 a table of user files with no column for its owner or workspace (SQL, Prisma, Drizzle)
//   FR-O02 a storage key built for an upload with nothing of the owner or workspace in it
//   FR-O03 a listing of user files with no owner or workspace in its filter
// Each reader takes the text a detector prepared (comments blanked) and returns { at, evidence }.
// They read names, not meaning, so every rule is "suspected" and says what it depends on.
import { balanced } from './text.js';

// A name that says whose a row or an object is. Compared with underscores removed, lower case, so
// owner_id, ownerId, "OwnerID" and workspace_uuid all match. The owner word starts the name (or
// uploaded_by, created_by, owned_by does, as in created_by_user_id), so storage_account or namespace, which
// end in one, do not count (06 on PR 2, O2).
const WHO = '(?:user|owner|uploader|author|creator|account|workspace|tenant|org|organization|organisation|team|company|customer|member|project|profile|space|group)';
const OWNER = new RegExp(`^(?:(?:uploaded|created|owned)by${WHO}*|${WHO}+)s?(?:id|uuid|key|ref)?$`);
export const ownerName = (name) => OWNER.test(String(name).replace(/[_"`'\s-]/g, '').toLowerCase());
// The same words anywhere in an expression (a filter, a key template).
const OWNER_WORD = /(?<![a-z])(user|owner|uploader|author|creator|account|workspace|tenant|org(?:anization|anisation)?|team|company|customer|member|project|profile|space|group|session|auth|actor|principal|viewer|me|scope)(?![a-z])/i;
export const mentionsOwner = (expr) => OWNER_WORD.test(String(expr).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' '));
// A table or model that holds user files: files, user_files, Attachment, uploads, documents, media,
// assets, blobs. Not file_versions or attachment_links: those hang off a file row and inherit it.
const FILE_TABLE = /^(?:[a-z]+_)?(files?|attachments?|uploads?|documents?|media|assets?|blobs?)$/;
const tableWord = (name) => String(name).replace(/([a-z])([A-Z])/g, '$1_$2').replace(/["`']/g, '').toLowerCase().split('.').pop();
export const fileTable = (name) => FILE_TABLE.test(tableWord(name));
/** The name a table is known by across files: like tableWord, but with its schema, so app.files and
 *  other.files stay apart; public, the default schema, is dropped, so public.files is files. */
export const tableKey = (name) => String(name).replace(/([a-z])([A-Z])/g, '$1_$2').replace(/["`'\s]/g, '').toLowerCase().replace(/^public\./, '');
// A column that points at stored bytes, so the table really is a table of files.
const STORED = /(storagekey|objectkey|s3key|bucketkey|blobkey|key|path|filepath|storagepath|url|fileurl|bucket|mimetype|contenttype|size|bytes|filesize|sizebytes)$/;
const storedName = (name) => STORED.test(String(name).replace(/[_"`'\s-]/g, '').toLowerCase());

/** Splits a list on its top-level commas (or newlines with byNewline), ignoring brackets and strings. */
export function topLevel(body, byNewline = false) {
  const parts = []; let depth = 0; let q = null; let cur = ''; let from = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (q) { cur += c; if (c === '\\') { cur += body[++i] ?? ''; continue; } if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; cur += c; continue; }
    if ('([{'.includes(c)) depth++;
    if (')]}'.includes(c)) depth--;
    if (depth === 0 && (c === ',' || (byNewline && c === '\n'))) { parts.push({ text: cur, at: from }); cur = ''; from = i + 1; continue; }
    cur += c;
  }
  if (cur.trim()) parts.push({ text: cur, at: from });
  // Each part's offset is where its first non-blank character is, so a line number points at it.
  return parts.map((p) => ({ text: p.text, at: p.at + (p.text.length - p.text.trimStart().length) }));
}

const table = (kind, name, at, columns, extra = []) => {
  const names = columns.filter(Boolean);
  if (!fileTable(name) || !names.some(storedName) || names.some(ownerName) || extra.some(Boolean)) return [];
  return [{ at, name: tableKey(name), evidence: `${kind} ${name} has ${names.filter(storedName).slice(0, 3).join(', ')} and no column for its owner or workspace` }];
};

const CREATE = /\bcreate\s+(?:(?:global\s+|local\s+)?(?:temporary|temp)\s+|unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?((?:"[^"]+"|[\w$]+)(?:\.(?:"[^"]+"|[\w$]+))?)\s*\(/gi;

/** FR-O01 in SQL: CREATE TABLE of files with no owner column. Ownership added or dropped later in
 *  the project (ALTER TABLE) is looked for by the caller across every SQL file: see ownerEvents. */
export function sqlFileTables(t) {
  const out = [];
  for (const m of t.matchAll(CREATE)) {
    const body = balanced(t, m.index + m[0].length - 1);
    const cols = topLevel(body).map(({ text }) => text.trim())
      .filter((c) => !/^(constraint|primary|unique|foreign|check|exclude|like)\b/i.test(c))
      .map((c) => (/^("[^"]+"|[\w$]+)/.exec(c) ?? [])[1]);
    // A REFERENCES to a users/workspaces table in a column with another name still says whose it is.
    const refs = topLevel(body).map(({ text }) => /\breferences\s+((?:"[^"]+"|[\w$]+)(?:\.(?:"[^"]+"|[\w$]+))?)/i.exec(text)?.[1]).map((r) => r && ownerName(tableWord(r).replace(/s$/, '')));
    out.push(...table('table', m[1], m.index, cols, refs));
  }
  return out;
}

/** What this SQL text does to the owner columns of tables, in the order it does it: a CREATE TABLE of
 *  files (its owner columns, by name or by a REFERENCES to a users or workspaces table), and ALTER
 *  TABLE ... ADD, DROP or RENAME of a column. The caller replays them across the project's SQL files
 *  in path order, so a later DROP COLUMN of the owner counts (06 on PR 2, O3). */
const COLUMN = '("[^"]+"|[\\w$]+)';
const colKey = (c) => String(c).replace(/"/g, '').toLowerCase();
export function ownerEvents(t) {
  const out = [];
  for (const m of t.matchAll(CREATE)) {
    if (!fileTable(m[1])) continue;
    const parts = topLevel(balanced(t, m.index + m[0].length - 1)).map(({ text }) => text.trim())
      .filter((c) => !/^(constraint|primary|unique|foreign|check|exclude|like)\b/i.test(c));
    const cols = parts.map((c) => (/^("[^"]+"|[\w$]+)/.exec(c) ?? [])[1]).filter(Boolean);
    if (!cols.some(storedName)) continue;
    const owners = parts.filter((c) => { const name = (/^("[^"]+"|[\w$]+)/.exec(c) ?? [])[1]; const ref = /\breferences\s+((?:"[^"]+"|[\w$]+)(?:\.(?:"[^"]+"|[\w$]+))?)/i.exec(c)?.[1]; return name && (ownerName(name) || (ref && ownerName(tableWord(ref).replace(/s$/, '')))); })
      .map((c) => colKey(/^("[^"]+"|[\w$]+)/.exec(c)[1]));
    out.push({ at: m.index, table: tableKey(m[1]), kind: 'create', owners });
  }
  for (const m of t.matchAll(/\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?((?:"[^"]+"|[\w$]+)(?:\.(?:"[^"]+"|[\w$]+))?)([^;]*)/gi)) {
    const table = tableKey(m[1]); const from = m.index + m[0].length - m[2].length;
    const actions = new RegExp(`\\b(?:add\\s+(?:column\\s+)?(?:if\\s+not\\s+exists\\s+)?(?!constraint\\b)${COLUMN}|drop\\s+(?:column\\s+)?(?:if\\s+exists\\s+)?(?!constraint\\b|default\\b|not\\b|expression\\b|identity\\b)${COLUMN}|rename\\s+(?:column\\s+)?${COLUMN}\\s+to\\s+${COLUMN})`, 'gi');
    for (const a of m[2].matchAll(actions)) {
      const at = from + a.index;
      if (a[1]) { if (ownerName(a[1])) out.push({ at, table, kind: 'add', column: colKey(a[1]) }); }
      else if (a[2]) out.push({ at, table, kind: 'drop', column: colKey(a[2]) });
      else { out.push({ at, table, kind: 'drop', column: colKey(a[3]) }); if (ownerName(a[4])) out.push({ at, table, kind: 'add', column: colKey(a[4]) }); }
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** FR-O01 in a Prisma schema: a model of files with no owner field, by name or by relation type. */
export function prismaFileModels(t) {
  const out = [];
  for (const m of t.matchAll(/^\s*model\s+(\w+)\s*\{/gm)) {
    const body = balanced(t, m.index + m[0].length - 1);
    const fields = body.split('\n').map((l) => /^\s*(\w+)\s+(\w+)(\[\])?\??/.exec(l)).filter(Boolean);
    const names = fields.map((f) => f[1]);
    const byType = fields.map((f) => !f[3] && ownerName(f[2]));
    const mapped = /@@map\(\s*"([^"]+)"/.exec(body)?.[1];
    out.push(...table('model', m[1], m.index, names, byType).map((h) => (mapped ? { ...h, also: mapped } : h)));
  }
  return out;
}

/** FR-O01 in Drizzle: pgTable/mysqlTable/sqliteTable('files', { ... }) with no owner column, or the
 *  callback form pgTable('files', (t) => ({ ... })) of drizzle-orm 0.36 and later. */
export function drizzleFileTables(t) {
  const out = [];
  for (const m of t.matchAll(/\b(?:pg|mysql|sqlite)Table\s*\(\s*(['"`])([\w.]+)\1\s*,\s*(?:(?:\(\s*\w*\s*\)|\w+)\s*=>\s*\(\s*)?\{/g)) {
    const body = balanced(t, m.index + m[0].length - 1);
    const cols = topLevel(body).flatMap(({ text }) => {
      const key = /^\s*(['"]?)(\w+)\1\s*:/.exec(text)?.[2];
      const col = /:\s*(?:\w+\s*\.\s*)?\w+\s*\(\s*['"`]([\w]+)['"`]/.exec(text)?.[1];
      return [key, col];
    });
    const refs = topLevel(body).map(({ text }) => /\.references\(\s*\(\)\s*=>\s*(\w+)\s*\./.exec(text)?.[1]).map((r) => r && ownerName(r.replace(/s$/, '')));
    out.push(...table('table', m[2], m.index, cols, refs));
  }
  return out;
}

// The calls that write an object at a key the code builds.
const KEY_ARGS = [
  { call: /\bnew\s+(PutObjectCommand|CreateMultipartUploadCommand|CopyObjectCommand|Upload)\s*\(\s*\{/g },
  { call: /\b(createPresignedPost)\s*\(\s*\w+\s*,\s*\{/g },
];
/** A template literal or a + concatenation: its literal text and its expressions. */
function keyParts(v) {
  v = v.trim();
  if (v.startsWith('`')) {
    const exprs = []; let lit = ''; let i = 1;
    while (i < v.length && v[i] !== '`') {
      if (v[i] === '$' && v[i + 1] === '{') { const e = balanced(v, i + 1); exprs.push(e); i += e.length + 3; continue; }
      lit += v[i]; i++;
    }
    return { lit, exprs };
  }
  if (/\+/.test(v) && /['"]/.test(v)) {
    const parts = v.split('+').map((s) => s.trim());
    return { lit: parts.filter((p) => /^['"]/.test(p)).join(''), exprs: parts.filter((p) => !/^['"]/.test(p)) };
  }
  return null;
}
const RANDOM = /randomUUID|uuid|nanoid|cuid|ulid|randomBytes|createId|crypto\./i;
const NAME_ONLY = /\b(?:file|upload|f|body|req\.body|input|data)\??\.(?:name|originalname|originalFilename|filename)\b|\bfile_?name\b|\bfilename\b|\boriginalName\b/i;
const TIMEISH = /\bDate\.now\(\)|\bnew Date\(\)|\btimestamp\b|\btoISOString\(\)|\bgetTime\(\)/;
const EXTENSION = /^\s*(?:ext|extension|fileExt(?:ension)?)\s*$|\.split\(['"]\.['"]\)\.pop\(\)|\bextname\(/i;
function judgeKey(v, at, call) {
  const p = keyParts(v);
  if (!p || !p.exprs.length) return [];
  // Only an expression counts: a word in the literal part (user-uploads/) is the same for every
  // user, so it says nothing of whose the object is (06 on PR 2, O2).
  if (p.exprs.some(mentionsOwner)) return [];
  // An expression that is neither the file's name nor a random or time value may hold the owner:
  // a path built by the caller (a caller may pass [workspaceId, ...].join('/') as filePath), so the
  // key is not read, as a plain variable is not (cold pass on six SaaS repositories, 30 Dec 2026).
  if (p.exprs.some((e) => !NAME_ONLY.test(e) && !RANDOM.test(e) && !TIMEISH.test(e) && !EXTENSION.test(e))) return [];
  const named = p.exprs.some((e) => NAME_ONLY.test(e)); const random = p.exprs.some((e) => RANDOM.test(e));
  const tail = named && !random ? ': built from the file name alone, so two users who upload the same name write the same object' : '';
  return [{ at, evidence: `${call} key ${v.replace(/\s+/g, ' ').slice(0, 80)} has no owner or workspace in it${tail}` }];
}

/** FR-O02: an upload's key, written where the call is, with nothing of an owner or workspace in it.
 *  A key passed as a plain variable is not read: it may be built anywhere. */
export function uploadKeys(t) {
  const out = [];
  for (const { call } of KEY_ARGS) for (const m of t.matchAll(call)) {
    const body = balanced(t, m.index + m[0].length - 1);
    for (const { text, at } of topLevel(body)) {
      const kv = /^\s*Key\s*:\s*([\s\S]+)$/.exec(text);
      if (kv) out.push(...judgeKey(kv[1], m.index + m[0].length + at, m[1]));
    }
  }
  // Supabase: storage.from('bucket').upload(path, ...); Vercel Blob: put(pathname, body, ...).
  // put( only as Vercel Blob's bare function, in a file that imports it: axios.put(`...`) or a test's
  // request.put(`...`) sends an HTTP request and writes no object (cold pass, 30 Dec 2026).
  // A file that also imports a put from another module (idb-keyval, a test helper) is not read.
  const blob = /from\s+['"]@vercel\/blob['"]|require\(\s*['"]@vercel\/blob['"]\s*\)/.test(t)
    && !/import\s*\{[^}]*\bput\b[^}]*\}\s*from\s*['"](?!@vercel\/blob['"])/.test(t);
  for (const m of t.matchAll(/\.storage\s*\.from\(\s*[^)]*\)\s*\.upload\s*\(|(?<![\w$.])put\s*\((?=\s*`)/g)) {
    if (!/upload/.test(m[0]) && !blob) continue;
    const args = balanced(t, m.index + m[0].length - 1);
    const first = topLevel(args)[0];
    if (first) out.push(...judgeKey(first.text, m.index, /upload/.test(m[0]) ? 'storage upload' : 'put'));
  }
  return out;
}

const BY_ID = /^\s*(?:id\s*(?::|,|$)|\w+(?:Id|_id)\s*:\s*\{\s*in\s*:)/;
/** The object literal last assigned to `name` before `at` (const x = {...}), or null if none. */
export function assignedObject(t, name, at) {
  const all = [...t.slice(0, at).matchAll(new RegExp(`\\b(?:const|let|var)\\s+${name}\\b[^=;]*=\\s*\\{`, 'g'))];
  if (!all.length) return null;
  const last = all[all.length - 1];
  return `{${balanced(t, last.index + last[0].length - 1)}}`;
}

/** FR-O03: a listing of a file model or table with nothing of an owner or workspace in its filter.
 *  Read only in files that answer requests; a job or a script may list everything on purpose. */
export function unscopedListings(t) {
  const out = [];
  // Prisma: prisma.file.findMany({ where: { ... } }) or db.attachment.findMany().
  for (const m of t.matchAll(/\b(\w+)\s*\.\s*(\w+)\s*\.\s*(findMany|count|aggregate|groupBy)\s*\(/g)) {
    if (!fileTable(m[2])) continue;
    const args = balanced(t, m.index + m[0].length - 1);
    // Only the where of the call's own object: an include, an orderBy or a select that names a user
    // says nothing of which rows are listed (06 on PR 2, O2).
    const obj = /^\s*\{/.exec(args) ? balanced(args, args.indexOf('{')) : '';
    let where = topLevel(obj).map(({ text }) => /^\s*where\s*:([\s\S]*)$/.exec(text)?.[1]).find((v) => v !== undefined);
    // where: baseWhere, a name assigned above in this file: read what it holds; a name
    // not assigned here is built elsewhere, unknown, and not raised.
    const named = where !== undefined && /^\s*([A-Za-z_$][\w$]*)\s*,?\s*$/.exec(where)?.[1];
    if (named) { const v = assignedObject(t, named, m.index); if (v === null) continue; where = v; }
    if (where !== undefined && mentionsOwner(where)) continue;
    // Rows asked for by id ({ id }, { documentId: { in: ids } }): a lookup of rows the code already
    // holds, not a listing of everyone's files. Whether the ids are the user's is FR-A01, read by the skill.
    if (where !== undefined && /^\s*\{/.test(where) && topLevel(balanced(where, where.indexOf('{'))).some(({ text }) => BY_ID.test(text))) continue;
    if (where === undefined && /^\s*\w+\s*$/.test(args)) continue; // findMany(query): built elsewhere
    out.push({ at: m.index, evidence: `${m[1]}.${m[2]}.${m[3]}(${where !== undefined ? 'where without an owner or workspace' : ''}) lists files with no owner or workspace in its filter` });
  }
  // Drizzle: db.select(...).from(files) with no .where(...) naming an owner, up to the end of the statement.
  for (const m of t.matchAll(/\.from\(\s*(\w+)\s*\)/g)) {
    if (!fileTable(m[1])) continue;
    const before = t.slice(Math.max(0, m.index - 200), m.index).split(/;|\n\s*\n/).pop();
    if (!/\bselect(Distinct)?\s*\(/.test(before)) continue;
    const rest = t.slice(m.index, m.index + 600).split(/;|\n\s*\n/)[0];
    const where = /\.where\s*\(/.exec(rest);
    if (where && mentionsOwner(balanced(rest, where.index + where[0].length - 1))) continue;
    out.push({ at: m.index, evidence: `select from ${m[1]}${where ? ' where without an owner or workspace' : ' with no where'} lists files with no owner or workspace in its filter` });
  }
  return out;
}
